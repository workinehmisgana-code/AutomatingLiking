// When does the every-minute pool job rescore and publish? (lib/poolStore
// publishPlan.) No database: the rule is a pure function.
//
//   node scripts/run-ts-check.mjs scripts/check-pool-spacing.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
let fails = 0
const ok = (cond: boolean, name: string) => {
  if (!cond) fails++
  console.log(`   ${cond ? 'ok  ' : 'FAIL'} ${name}`)
}
async function main(): Promise<void> {
  const { publishPlan, PUBLISH_EVERY_MS, RESCORE_EVERY_MS } = await import('../lib/poolStore')
  const db = await import('../lib/db')
  const now = 1_000_000_000
  const base = {
    now, force: false, ver: 10, published: 10, publishedAt: now - 60_000, urgentVer: 0,
    wantScore: 5, scoredVer: 5, rescoreTriedAt: now - 60_000, urgentScore: 0,
  }
  const is = (p: { score: boolean; publish: boolean }, score: boolean, publish: boolean) =>
    p.score === score && p.publish === publish
  ok(is(publishPlan(base), false, false), 'nothing changed: nothing to do')
  ok(is(publishPlan({ ...base, ver: 11 }), false, false), 'a change one minute after a publish waits')
  ok(is(publishPlan({ ...base, ver: 11, publishedAt: now - PUBLISH_EVERY_MS }), false, true),
    'the same change once the spacing has passed is published')
  ok(is(publishPlan({ ...base, ver: 11, urgentVer: 11 }), false, true), 'an urgent change is published at once')
  ok(is(publishPlan({ ...base, ver: 11, urgentVer: 10 }), false, false),
    'an urgency that has already been published does not jump the queue again')
  ok(is(publishPlan({ ...base, ver: 11, force: true }), false, true), 'an admin asking by hand is published at once')
  ok(is(publishPlan({ ...base, wantScore: 6 }), false, false), 'a rescore asked for a minute after the last one waits')
  ok(is(publishPlan({ ...base, wantScore: 6, rescoreTriedAt: now - RESCORE_EVERY_MS }), true, false),
    'and runs once the spacing has passed')
  ok(is(publishPlan({ ...base, wantScore: 6, urgentScore: 6 }), true, false), 'the Recluster button is not made to wait')
  ok(is(publishPlan({ ...base, wantScore: 60, scoredVer: 5, ver: 70, publishedAt: now - PUBLISH_EVERY_MS }), false, true),
    'sixty uploads in a row: published on the spacing, rescored later — not sixty times')
  ok(is(publishPlan({ ...base, publishedAt: 0, rescoreTriedAt: 0, ver: 11, wantScore: 6 }), true, true),
    'first run after the deploy (no stamps yet): both are due')
  ok(PUBLISH_EVERY_MS >= 5 * 60_000 && RESCORE_EVERY_MS >= PUBLISH_EVERY_MS, 'the spacings are minutes, not seconds')
  await db.pool.end()
  console.log(fails ? `\n${fails} FAILURE(S)` : '\nall correct')
  process.exit(fails ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
