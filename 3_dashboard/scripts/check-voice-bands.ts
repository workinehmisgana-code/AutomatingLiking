// Word ranges per voice: stored, read back, cleared, and chosen per voice.
// Uses a throwaway product name and removes its row afterwards.
//   node scripts/run-ts-check.mjs scripts/check-voice-bands.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
let fails = 0
const check = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) fails++
  console.log(`   ${ok ? 'ok  ' : 'FAIL'} ${name}: ${JSON.stringify(got)}${ok ? '' : ` (want ${JSON.stringify(want)})`}`)
}
async function main(): Promise<void> {
  const db = await import('../lib/db')
  const P = '__voice_bands_test__'
  const D = { min: 6, max: 16 }
  await db.pool.query('DELETE FROM product_comment_setting WHERE product = $1', [P]).catch(() => {})
  try {
    let s = await db.getProductCommentSettings(P, D)
    check('no row: no voice ranges', s.voiceBands, {})
    check('a voice without one uses the product range', db.bandForVoice(D, s.voiceBands, 'tip'), D)

    await db.setProductVoiceBands(P, { reaction: { min: 3, max: 7 }, story: { min: 14, max: 9 } })
    s = await db.getProductCommentSettings(P, D)
    check('stored per voice (and a reversed range is ordered)', s.voiceBands, { story: { min: 9, max: 14 }, reaction: { min: 3, max: 7 } })
    check('that voice gets its own range', db.bandForVoice(s.band, s.voiceBands, 'reaction'), { min: 3, max: 7 })
    check('another voice still uses the product range', db.bandForVoice(s.band, s.voiceBands, 'tip'), s.band)

    await db.setProductVoiceBands(P, { reaction: null, tip: { min: 99, max: 200 } })
    s = await db.getProductCommentSettings(P, D)
    check('null clears one voice, others stay, numbers are clamped to 1-60', s.voiceBands, { story: { min: 9, max: 14 }, tip: { min: 60, max: 60 } })

    await db.setProductVoiceBands(P, { nonsense: { min: 1, max: 2 } as never })
    s = await db.getProductCommentSettings(P, D)
    check('an unknown voice is ignored', Object.keys(s.voiceBands).sort(), ['story', 'tip'])
  } finally {
    await db.pool.query('DELETE FROM product_comment_setting WHERE product = $1', [P]).catch(() => {})
  }
  console.log(fails ? `\n${fails} FAILED` : '\nall ok')
  process.exit(fails ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
