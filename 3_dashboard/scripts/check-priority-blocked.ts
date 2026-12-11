// Read-only: the priority-blocked count and list queries run against the DB.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { getPriorityBlockedCounts, getPriorityBlockedLinks } = await import('../lib/db')
  console.log('counts', JSON.stringify(await getPriorityBlockedCounts()))
  console.log('links', (await getPriorityBlockedLinks('', 20)).map((l) => l.blockedAt + ' ' + l.genre + ' ' + l.url).join('\n'))
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
