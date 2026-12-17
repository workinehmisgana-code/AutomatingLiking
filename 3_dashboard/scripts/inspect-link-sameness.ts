// Read-only: what our comments on one link look like — the ones served for it
// and the ones the scan found there — for the links with the most of them.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const db = await import('../lib/db')
  const top = await db.pool.query<{ url: string; product: string; n: number }>(
    `SELECT url, product, COUNT(*)::int n FROM clicked_link
      WHERE clicked_at > now() - interval '5 days' AND served_comment IS NOT NULL AND product IS NOT NULL
      GROUP BY url, product HAVING COUNT(*) >= 4 ORDER BY random() LIMIT 5`)
  for (const t of top.rows) {
    console.log(`\n=== ${t.url}  [${t.product}] served ${t.n}`)
    const s = await db.pool.query<{ served_comment: string }>(
      `SELECT served_comment FROM clicked_link WHERE url=$1 AND product=$2 AND served_comment IS NOT NULL
        AND clicked_at > now() - interval '5 days' ORDER BY clicked_at`, [t.url, t.product])
    for (const r of s.rows) console.log('  S:', r.served_comment)
    const f = await db.pool.query<{ text: string }>(
      `SELECT text FROM link_product_comment WHERE url=$1 AND product=$2 AND text IS NOT NULL`, [t.url, t.product])
    for (const r of f.rows) console.log('  F:', r.text)
  }
  for (const p of ['humlexic', 'purifytext', 'prohumanly']) {
    const st = await db.getProductCommentSettings(p, { min: 1, max: 99 }).catch(() => null)
    if (!st) continue
    const best = st.top.enabled ? await db.getTopCommentsForProduct(p, st.top).catch(() => []) : []
    console.log(`\n### ${p}: top list ${st.top.enabled ? 'ON' : 'off'}, ${best.length} entries; style`, JSON.stringify(st.style))
    for (const b of best.slice(0, 40)) console.log(`   ${(b as { chance?: number }).chance?.toFixed?.(3)}  ${b.text}`)
  }
  await db.pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
