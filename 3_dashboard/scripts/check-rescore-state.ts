// Read-only: the rescore counters and the progress note the Recluster bar reads.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { getRescoreState } = await import('../lib/poolStore')
  const db = await import('../lib/db')
  console.log(JSON.stringify(await getRescoreState(), null, 1))
  await db.pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
