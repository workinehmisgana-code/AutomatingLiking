// Why the revive rule covers the number of links it does: each filter in turn.
//   node scripts/run-ts-check.mjs scripts/explain-revive.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  await (await import('../lib/genreStore')).ensureGenreRegistry(true)
  const db = await import('../lib/db')
  const cfg = await import('../lib/config')
  const { loadVideosJson } = await import('../lib/videos')
  const rule = await db.getReviveRule()
  console.log('rule', rule)
  const genre = cfg.genreOfProduct(rule.product)
  console.log('product genre', genre)

  // The click-side funnel, step by step.
  const q = async (sql: string) => Number((await db.pool.query(sql, [rule.product, rule.minUsers])).rows[0].n)
  const base = `SELECT url, count(*) FILTER (WHERE product IS DISTINCT FROM $1) AS others FROM clicked_link GROUP BY url`
  console.log('links opened by >', rule.minUsers, 'workers:', await q(`SELECT count(*) n FROM (${base}) c WHERE c.others > $2`))
  console.log('… and none of our other products found on it:', await q(
    `SELECT count(*) n FROM (${base}) c WHERE c.others > $2
       AND NOT EXISTS (SELECT 1 FROM link_product_comment p WHERE p.url = c.url AND p.product <> $1)`))
  console.log('… and scanned:', await q(
    `SELECT count(*) n FROM (${base}) c WHERE c.others > $2
       AND NOT EXISTS (SELECT 1 FROM link_product_comment p WHERE p.url = c.url AND p.product <> $1)
       AND EXISTS (SELECT 1 FROM link_comment_scan s WHERE s.url = c.url)`))

  const hit = await db.getReviveUrls(rule)
  const videos = await loadVideosJson()
  const inPool = videos.filter((v) => hit.has(String(v.url ?? '')))
  console.log('rule hits', hit.size, '| still in the pool', inPool.length)
  const byGenre: Record<string, number> = {}
  for (const v of inPool) { const g = cfg.genreOfRow(v); byGenre[g] = (byGenre[g] || 0) + 1 }
  console.log('… by pool genre', byGenre)
  const sameGenre = inPool.filter((v) => cfg.genreOfRow(v) === genre)
  const pct = await db.getOurRatioRetirePct().catch(() => 0)
  const crowded = new Set(pct > 0 ? await db.getOurRatioRetiredUrls(pct) : [])
  const notCrowded = sameGenre.filter((v) => !crowded.has(String(v.url)))
  console.log('… in', genre, sameGenre.length, '| not crowded by ours', notCrowded.length, `(ratio rule ${pct}%)`)
  const byPlat: Record<string, number> = {}
  for (const v of notCrowded) byPlat[String(v.platform)] = (byPlat[String(v.platform)] || 0) + 1
  for (const p of Object.keys(byPlat)) {
    const act = await db.activeProductsForPlatform(p)
    console.log(`… on ${p}: ${byPlat[p]} link(s); ${rule.product} active there: ${act.includes(rule.product)}  (active: ${act.join(', ')})`)
  }
  console.log('reviveSet size', (await db.reviveSet(videos)).size)
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
