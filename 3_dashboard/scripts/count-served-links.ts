// Read-only: how many distinct TikTok links have been served, by window.
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const db = await import('../lib/db')
  for (const [label, days] of [['ever', 100000], ['30 days', 30], ['7 days', 7], ['1 day', 1]] as const) {
    const urls = await db.getServedTiktokUrls(new Date(Date.now() - days * 86400000), new Date())
    console.log(label, urls.length)
  }
  await db.pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
