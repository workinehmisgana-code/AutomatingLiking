// Read-only: what in the database is big, and which statements return the most rows.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const db = await import('../lib/db')
  const q = async (label: string, sql: string) => {
    try {
      const { rows } = await db.pool.query(sql)
      console.log(`\n## ${label}`)
      for (const r of rows) console.log(JSON.stringify(r))
    } catch (e) { console.log(`\n## ${label}: ${String(e).slice(0, 200)}`) }
  }
  await q('delta indexes', `SELECT indexname FROM pg_indexes WHERE indexname LIKE '%\_at\_idx' ORDER BY 1`)
  await q('pool counters', `SELECT key, left(value, 60) v, updated_at FROM app_kv WHERE key LIKE 'pool_%' ORDER BY key`)
  await db.pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
