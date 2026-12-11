// How many TikTok links priority serving would block right now (read-only).
//   node scripts/run-ts-check.mjs scripts/count-priority-exhausted.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { pool, getPriorityServe, activeProductsForPlatform } = await import('../lib/db')
  const { productsInGenre } = await import('../lib/config')
  const s = await getPriorityServe()
  const active = await activeProductsForPlatform('tiktok')
  console.log('priority', JSON.stringify(s), 'active tiktok', active.join(','))
  for (const g of ['humanizer', 'website', 'slides']) {
    const prods = active.filter((p) => productsInGenre(g).includes(p))
    if (!prods.length) { console.log(g, 'no active products'); continue }
    const { rows } = await pool.query<{ n: number }>(
      `WITH srv AS (
         SELECT url, product, COUNT(*) AS n FROM clicked_link
          WHERE product = ANY($1::text[]) AND url ~ 'tiktok\\.com/@[^/]+/(video|photo)/'
          GROUP BY url, product)
       SELECT COUNT(*)::int AS n FROM (
         SELECT url FROM srv WHERE n >= $2 GROUP BY url HAVING COUNT(*) = $3) x
        WHERE NOT EXISTS (SELECT 1 FROM link_product_comment c WHERE c.url = x.url AND c.product IS NOT NULL)
          AND NOT EXISTS (SELECT 1 FROM blocked_link b WHERE b.url = x.url)`,
      [prods, s.tries, prods.length]
    )
    console.log(g, prods.join('→'), 'would block now:', rows[0].n)
  }
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
