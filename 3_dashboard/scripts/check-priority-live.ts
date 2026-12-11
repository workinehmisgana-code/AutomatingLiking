// Read-only: with the NEW serve code, which product would each recently served
// humanizer TikTok link get now? Checks no link is handed a lower product while a
// higher one has tries left, and that revive-covered links follow the order too.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const db = await import('../lib/db')
  const { productOrderForUrl } = await import('../lib/serveComment')
  const { productsInGenre } = await import('../lib/config')
  const s = await db.getPriorityServe()
  const ranked = db.priorityOrder((await db.activeProductsForPlatform('tiktok')).filter((p) => productsInGenre('humanizer').includes(p)), s.order)
  const rule = await db.getReviveRule()
  const covered = await db.getReviveUrls(rule)
  const { rows } = await db.pool.query<{ url: string }>(
    `SELECT DISTINCT url FROM clicked_link WHERE clicked_at > now() - interval '6 hours'
       AND product = ANY($1::text[]) AND url ~ 'tiktok\\.com/@[^/]+/(video|photo)/' LIMIT 60`, [ranked])
  const urls = [...rows.map((r) => r.url), ...Array.from(covered).slice(0, 15)]
  let bad = 0
  const tally: Record<string, number> = {}
  for (const url of urls) {
    const { order } = await productOrderForUrl(url)
    const c = await db.pool.query<{ product: string; n: number }>(
      `SELECT product, COUNT(*)::int n FROM clicked_link WHERE url=$1 AND product IS NOT NULL GROUP BY product`, [url])
    const served: Record<string, number> = {}
    for (const x of c.rows) served[x.product] = x.n
    const f = await db.pool.query(`SELECT 1 FROM link_product_comment WHERE url=$1 LIMIT 1`, [url])
    const p = order[0]
    const key = `${covered.has(url) ? 'covered' : 'normal'}:${order.length === 0 ? 'nothing (exhausted)' : order.length > 1 ? 'MULTI' : p}`
    tally[key] = (tally[key] ?? 0) + 1
    if (p && !f.rowCount) {
      const k = ranked.indexOf(p)
      const earlier = ranked.slice(0, k).find((q) => (served[q] ?? 0) < s.tries)
      if (earlier || order.length > 1) { bad++; console.log('BAD', url, order, served) }
    }
  }
  console.log('checked', urls.length, 'out of order:', bad, tally)
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
