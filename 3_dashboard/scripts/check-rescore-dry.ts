// Can the rescore get through the whole pool? Works everything out exactly as
// the every-minute job does and WRITES NOTHING (rescorePool dryRun).
//
//   node scripts/run-ts-check.mjs scripts/check-rescore-dry.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { rescorePool } = await import('../lib/poolStore')
  const db = await import('../lib/db')
  const t0 = Date.now()
  let peak = 0
  const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss) }, 200)
  const r = await rescorePool(undefined, (stage, pct, label) => {
    console.log(`   ${String(Math.round((Date.now() - t0) / 1000)).padStart(4)}s  ${stage} ${Math.round(pct)}%  ${label}`)
  }, { dryRun: true })
  clearInterval(timer)
  console.log(JSON.stringify({ ...r, weights: undefined, seconds: Math.round((Date.now() - t0) / 1000), peakRssMb: Math.round(peak / 1048576) }))
  await db.pool.end()
}
main().catch((e) => { console.error(e); process.exit(1) })
