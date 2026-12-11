// Read-only: EXPLAIN (plans, never runs) every statement lib/support/accountSync
// and the downgrade route send, against each product database.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { allProjects } = await import('../lib/support/projects')
  const { q } = await import('../lib/support/db')
  const SQL: [string, string, unknown[]][] = [
    ['end access', `UPDATE "user" SET credits = 0, "extraCredits" = CASE WHEN $2 THEN 0 ELSE "extraCredits" END,
       "subscriptionPlan" = NULL, "subscriptionType" = NULL, "productId" = NULL, "nextResetDate" = NULL,
       "maxWordsPerRequest" = 600 WHERE id = $1`, ['x', false]],
    ['downgrade', `UPDATE "user" SET credits = $2, "productId" = $3, "subscriptionPlan" = COALESCE($4, "subscriptionPlan"),
       "maxWordsPerRequest" = COALESCE($5, "maxWordsPerRequest"), "subscriptionType" = COALESCE($6, "subscriptionType") WHERE id = $1`,
      ['x', 1, 'p', 'pro', 1000, 'monthly']],
    ['entitlement expire', `UPDATE user_fs_entitlement SET expiration = now() AT TIME ZONE 'UTC', "isCanceled" = true
       WHERE "userId" = $1 AND type::text = 'subscription' AND (expiration IS NULL OR expiration > now() AT TIME ZONE 'UTC') RETURNING id`, ['x']],
    ['entitlement cancel', `UPDATE user_fs_entitlement SET "isCanceled" = true
       WHERE "userId" = $1 AND type::text = 'subscription' AND (expiration IS NULL OR expiration > now() AT TIME ZONE 'UTC') RETURNING id`, ['x']],
  ]
  for (const p of allProjects()) {
    if (!p.databaseUrl) continue
    const t = await q<{ t: string | null }>(p.databaseUrl, `SELECT to_regclass('public.user_fs_entitlement')::text AS t`)
    const out: string[] = []
    for (const [name, sql, params] of SQL) {
      if (name.startsWith('entitlement') && !t[0]?.t) continue
      try { await q(p.databaseUrl, 'EXPLAIN ' + sql, params); out.push(`${name} ok`) }
      catch (e) { out.push(`${name} FAIL ${String(e).slice(0, 100)}`) }
    }
    console.log(p.id, '|', out.join(' · '))
  }
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
