// New accounts per day, last 7 days — what the admin's "Joined" card shows.
//   node scripts/run-ts-check.mjs scripts/check-daily-signups.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const db = await import('../lib/db')
  const days = await db.getDailySignups(7)
  for (const d of days) console.log(d.day, String(d.count).padStart(4), d.names.length === d.count ? '' : 'NAMES MISMATCH')
  const { rows } = await db.pool.query<{ n: number }>(
    `SELECT count(*)::int n FROM "user" WHERE "createdAt"::date >= CURRENT_DATE - 6`)
  const sum = days.reduce((n, d) => n + d.count, 0)
  console.log(`total ${sum}; direct count ${rows[0].n}; ${sum === rows[0].n && days.length === 7 ? 'ok' : 'FAILED'}`)
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
