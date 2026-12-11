// Read-only: acoustictext's Freemius entitlement table.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { getProject } = await import('../lib/support/projects')
  const { q } = await import('../lib/support/db')
  const url = getProject('acoustictext')!.databaseUrl!
  const cols = await q<{ column_name: string; data_type: string }>(url,
    `SELECT column_name, data_type FROM information_schema.columns WHERE table_name='user_fs_entitlement' ORDER BY ordinal_position`)
  console.log(cols.map((c) => `${c.column_name}:${c.data_type}`).join(', '))
  const rows = await q<Record<string, unknown>>(url, `SELECT * FROM user_fs_entitlement ORDER BY expiration DESC NULLS LAST LIMIT 3`)
  for (const r of rows) console.log(JSON.stringify(Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && v.length > 24 ? v.slice(0, 8) + '…' : v]))))
  const n = await q<{ n: number; future: number }>(url, `SELECT COUNT(*)::int n, COUNT(*) FILTER (WHERE expiration > now())::int future FROM user_fs_entitlement`)
  console.log(n[0])
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
