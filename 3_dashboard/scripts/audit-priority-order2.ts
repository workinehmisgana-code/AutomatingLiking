// Read-only drill-down for audit-priority-order: why each out-of-order serve happened.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const db = await import('../lib/db')
  const { pool, getPriorityServe, activeProductsForPlatform, priorityOrder, applyReviveRule } = db
  const { productsInGenre } = await import('../lib/config')
  const s = await getPriorityServe()
  const kv = await pool.query<{ updated_at: Date }>(`SELECT updated_at FROM app_kv WHERE key = 'priority_serve'`)
  const since = kv.rows[0].updated_at
  const active = (await activeProductsForPlatform('tiktok')).filter((p) => productsInGenre('humanizer').includes(p))
  const ranked = priorityOrder(active, s.order)
  const { rows } = await pool.query<{ url: string; product: string; clicked_at: Date; user_id: string }>(
    `SELECT url, product, clicked_at, user_id FROM clicked_link
      WHERE clicked_at >= $1 AND product = ANY($2::text[]) AND url ~ 'tiktok\\.com/@[^/]+/(video|photo)/'
      ORDER BY clicked_at`, [since, ranked])
  const reasons: Record<string, number> = {}
  for (const r of rows) {
    const c = await pool.query<{ product: string; n: number }>(
      `SELECT product, COUNT(*)::int n FROM clicked_link WHERE url=$1 AND clicked_at < $2 AND product IS NOT NULL GROUP BY product`, [r.url, r.clicked_at])
    const served: Record<string, number> = {}
    for (const x of c.rows) served[x.product] = x.n
    const fd = await pool.query<{ product: string; n: number }>(
      `SELECT product, COUNT(*)::int n FROM link_product_comment WHERE url=$1 GROUP BY product`, [r.url])
    const found: Record<string, number> = {}
    for (const x of fd.rows) found[x.product] = x.n
    const revived = await applyReviveRule(r.url, ranked).catch(() => ranked)
    const want = db.choosePriorityProduct(revived, s, found, served, db.priorityBlocksFor(s, ranked))
    if (want && want.product === r.product) { reasons['as the rule says (now)'] = (reasons['as the rule says (now)'] ?? 0) + 1; continue }
    const key = revived.length !== ranked.length ? `revive rule narrowed to ${revived.join(',')}` :
      `rule now says ${want?.product}${want?.locked ? ' (locked)' : ''}${want?.exhausted ? ' (exhausted)' : ''}, served ${r.product}`
    reasons[key] = (reasons[key] ?? 0) + 1
    console.log(r.clicked_at.toISOString(), r.url.slice(23), 'user', r.user_id.slice(0, 6), 'served', r.product, 'found', JSON.stringify(found), 'before', JSON.stringify(served), '->', key)
  }
  console.log(reasons)
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
