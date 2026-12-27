// Voice order: stored cleaned, read back, cleared. Throwaway product, row removed after.
//   node scripts/run-ts-check.mjs scripts/check-voice-order.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main() {
  const { getVoiceOrder, setVoiceOrder, pool } = await import('../lib/db')
  const P = '__voice_order_test__'
  const a = await setVoiceOrder(P, ['tip', 'bogus', 'question', 'tip', 'story'])
  const b = await getVoiceOrder(P)
  const ok = JSON.stringify(a) === '["tip","question","story"]' && JSON.stringify(b) === JSON.stringify(a)
  const c = await setVoiceOrder(P, [])
  await pool.query('DELETE FROM product_comment_setting WHERE product = $1', [P])
  console.log(ok && c.length === 0 ? 'all ok' : 'FAIL ' + JSON.stringify([a, b, c]))
  await pool.end()
}
main()
