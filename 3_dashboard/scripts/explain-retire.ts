// Why a TikTok link is (or is not) retired by the comment-share rule, and when
// it was served relative to the scans.
//   node scripts/run-ts-check.mjs scripts/explain-retire.ts <url>
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const url = process.argv[2]
  if (!url) throw new Error('usage: explain-retire.ts <url>')
  await (await import('../lib/genreStore')).ensureGenreRegistry(true)
  const db = await import('../lib/db')
  const pct = await db.getOurRatioRetirePct()
  const min = await db.getOurRatioMinComments().catch(() => 0)
  console.log('setting: pct', pct, '| min of ours', min)
  const scan = await db.pool.query('SELECT * FROM link_comment_scan WHERE url = $1', [url])
  console.log('scan row:', scan.rows[0] ?? '(never scanned)')
  const ours = await db.pool.query(
    'SELECT product, rank, username, left(text, 60) AS text FROM link_product_comment WHERE url = $1 ORDER BY rank', [url])
  console.log('our comments found:', ours.rows.length)
  for (const r of ours.rows.slice(0, 20)) console.log('  ', r)
  const retired = new Set(await db.getOurRatioRetiredUrls(pct))
  console.log('in the ratio-retired set:', retired.has(url))
  const rule = await db.getReviveRule()
  const revive = await db.getReviveUrls(rule).catch(() => new Set<string>())
  console.log('revive rule', rule.enabled ? `on (${rule.product})` : 'off', '| covers this link:', revive.has(url))
  const clicks = await db.pool.query(
    `SELECT clicked_at, product, user_id FROM clicked_link WHERE url = $1 ORDER BY clicked_at`, [url])
  console.log('served', clicks.rows.length, 'time(s):')
  const scannedAt = scan.rows[0]?.scanned_at ?? scan.rows[0]?.updated_at ?? null
  for (const r of clicks.rows) {
    console.log('  ', new Date(r.clicked_at).toISOString(), r.product,
      scannedAt ? (new Date(r.clicked_at) > new Date(scannedAt) ? '(after last scan)' : '(before last scan)') : '')
  }
  const { loadVideosJson } = await import('../lib/videos')
  const v = (await loadVideosJson()).find((x) => String(x.url) === url)
  console.log('pool row:', v ? { platform: v.platform, genre: v.genre, search_rank: v.search_rank, date_only: v.date_only } : '(not in pool)')
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
