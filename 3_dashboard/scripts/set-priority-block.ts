// Set priority serving's per-genre "block when used up" switches; nothing else changes.
//   node scripts/run-ts-check.mjs scripts/set-priority-block.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { getPriorityServe, setPriorityServe } = await import('../lib/db')
  const { GENRES } = await import('../lib/config')
  const cur = await getPriorityServe()
  const blockExhausted: Record<string, boolean> = {}
  for (const g of GENRES) blockExhausted[g] = g === 'humanizer'
  const saved = await setPriorityServe({ ...cur, blockExhausted })
  console.log(JSON.stringify(saved))
  process.exit(0)
}
main().catch((e) => { console.error(e); process.exit(1) })
