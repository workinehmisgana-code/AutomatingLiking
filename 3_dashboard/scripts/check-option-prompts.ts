// The options' own prompt wording: built wording unchanged when nothing is
// saved, saved wording replaces it, and the database round trip (dummy product).
//   node scripts/run-ts-check.mjs scripts/check-option-prompts.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const pr = await import('../lib/prompts')
  const cfg = await import('../lib/config')
  const db = await import('../lib/db')
  let ok = true
  const check = (name: string, cond: boolean) => { console.log(cond ? 'ok  ' : 'FAIL', name); ok = ok && cond }
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim()
  const band = { min: 6, max: 9 }

  for (const product of ['pptera', 'purifytext']) {
    for (const voice of cfg.COMMENT_VOICES) {
      for (const emoji of [true, false]) {
        for (const inSentence of [true, false]) {
          const style = { ...cfg.DEFAULT_COMMENT_STYLE, voice, emoji, inSentence, splitBrand: true }
          const built = pr.buildAudiencePrompt(product, 'generic', band, style)
          // Saving the built wording itself must give the same prompt.
          const same: Record<string, string> = {}
          for (const k of pr.OPTION_PROMPT_KEYS) same[k] = pr.defaultOptionPrompt(k, product)
          const viaSaved = pr.buildAudiencePrompt(product, 'generic', band, style, same)
          if (norm(built) !== norm(viaSaved)) {
            check(`${product} ${voice} emoji=${emoji} inSentence=${inSentence}: saved default == built`, false)
          }
        }
      }
    }
  }
  check('saving the built wording changes nothing (all voices × emoji × in-sentence)', ok)

  const style = { ...cfg.DEFAULT_COMMENT_STYLE, voice: 'recommendation' as const, emoji: true, inSentence: true, splitBrand: true }
  const mine = pr.buildAudiencePrompt('purifytext', 'generic', band, style, {
    emoji_on: 'Finish with exactly one 🔥.',
    in_sentence: 'Use {name} like a normal noun.',
    voice_recommendation: 'Sound like a friend telling {product} tips.',
  })
  check('emoji wording replaced', mine.includes('Finish with exactly one 🔥.') && !mine.includes('upbeat emoji'))
  check('in-sentence wording replaced, {name} filled', mine.includes('Use purify text like a normal noun.') && !mine.includes('HOW "purify text" SITS'))
  check('voice wording replaced, {product} filled', mine.includes('Sound like a friend telling purifytext tips.'))
  check('JSON line still there', mine.includes('"comments"'))
  const empty = pr.buildAudiencePrompt('purifytext', 'generic', band, style, { in_sentence: '' })
  check('saved empty = says nothing', !empty.includes('SITS IN THE SENTENCE'))

  const P = '__option_test__'
  await db.setOptionPrompt(P, 'emoji_on', 'x {name}')
  check('db: saved', (await db.getOptionPrompts(P)).emoji_on === 'x {name}')
  await db.setOptionPrompt(P, 'emoji_on', null)
  check('db: cleared', (await db.getOptionPrompts(P)).emoji_on === undefined)
  console.log(ok ? 'all ok' : 'FAILED')
  process.exit(ok ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
