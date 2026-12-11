// Read-only: what each product database stores about a subscription.
//   node scripts/run-ts-check.mjs scripts/inspect-support-dbs.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { allProjects: listProjects } = await import('../lib/support/projects') as any
  const { q } = await import('../lib/support/db')
  const projects = (listProjects ? listProjects() : []) as any[]
  for (const p of projects) {
    const { getProject } = await import('../lib/support/projects')
    const full = getProject(p.id)
    if (!full?.databaseUrl) { console.log(p.id, 'no db'); continue }
    const url = full.databaseUrl
    try {
      const cols = await q<{ table_name: string; column_name: string }>(url,
        `SELECT table_name, column_name FROM information_schema.columns
          WHERE table_schema='public' AND (table_name ILIKE '%subscr%' OR column_name ILIKE '%subscr%' OR column_name ILIKE '%period%'
                OR column_name ILIKE '%expir%' OR column_name ILIKE '%renew%' OR column_name ILIKE '%reset%' OR column_name ILIKE '%interval%' OR column_name ILIKE '%ends%')
          ORDER BY 1,2`)
      console.log('==', p.id, cols.map((c) => `${c.table_name}.${c.column_name}`).join(', '))
      const t = await q<{ t: string; plan: string; n: number }>(url,
        `SELECT "subscriptionType" t, "subscriptionPlan" plan, COUNT(*)::int n FROM "user" GROUP BY 1,2 ORDER BY 3 DESC LIMIT 12`)
      console.log('   type/plan:', t.map((r) => `${r.t}/${r.plan}:${r.n}`).join('  '))
      const s = await q<{ t: string; created: Date; reset: Date }>(url,
        `SELECT "subscriptionType" t, "updatedAt" created, "nextResetDate" reset FROM "user"
          WHERE "subscriptionType" IS NOT NULL AND "nextResetDate" IS NOT NULL ORDER BY "updatedAt" DESC LIMIT 4`)
      for (const r of s) console.log('   ', r.t, 'updated', r.created?.toISOString?.().slice(0, 10), 'reset', r.reset?.toISOString?.().slice(0, 10))
    } catch (e) { console.log(p.id, 'error', String(e).slice(0, 120)) }
  }
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
