// The time-between-links ledger: first link, the phone's gap, the server's gap,
// a break, and the daily average — on a dummy user, cleaned up after.
//   node scripts/run-ts-check.mjs scripts/check-link-pace.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const db = await import('../lib/db')
  let ok = true
  const check = (name: string, cond: boolean, extra?: unknown) => {
    console.log(cond ? 'ok  ' : 'FAIL', name, extra === undefined ? '' : JSON.stringify(extra))
    ok = ok && cond
  }
  const U = '__pace_test__'
  try {
    check('first link ever: no gap', (await db.recordLinkPace(U, null)) === null)
    check('phone gap used', (await db.recordLinkPace(U, 45_000)) === 45_000)
    await new Promise((r) => setTimeout(r, 1200))
    const g = await db.recordLinkPace(U, null)
    check('server gap used without a phone gap', g !== null && g >= 1000 && g < 10_000, g)
    check('a 30-minute gap is a break', (await db.recordLinkPace(U, 30 * 60_000)) === null)
    await db.recordLinkPace(U, 15_000)
    const [today] = await db.getUserLinkPace(U)
    const expect = Math.round(((45_000 + (g ?? 0) + 15_000) / 3) / 100) / 10
    check('daily row', today.gaps === 3 && today.breaks === 1 && today.avgSec === expect, today)
    check('min/max', today.maxSec === 45 && today.minSec !== null && today.minSec < 10, today)
  } finally {
    await db.pool.query('DELETE FROM link_pace_daily WHERE user_id = $1', [U])
    await db.pool.query('DELETE FROM link_pace_last WHERE user_id = $1', [U])
  }
  console.log(ok ? 'all ok' : 'FAILED')
  process.exit(ok ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
