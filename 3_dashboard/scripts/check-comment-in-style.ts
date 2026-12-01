// The control center's Comment tab: comments written in a style chosen per request.
//   node scripts/run-ts-check.mjs scripts/check-comment-in-style.ts [product]
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const G = await import('../lib/genreStore')
  await G.ensureGenreRegistry(true).catch(() => {})
  const C = await import('../lib/commentGen')
  const product = (process.argv[2] || 'purifytext') as never
  let bad = 0
  const ok = (c: boolean, w: string) => { console.log((c ? 'ok     ' : 'FAILED ') + w); if (!c) bad++ }
  const emo = new RegExp('\\p{Extended_Pictographic}', 'u')

  // Re-dressing (no model): the name's form and the emoji follow the switches.
  const t = 'i ran it through purifytext and it passed 🙌'
  const q = C.restyleComment(t, product, { emoji: false, splitBrand: true, quoteBrand: true, inSentence: false })
  console.log('  ', q)
  ok(q.includes('"purify text"') && !emo.test(q), 'quote + split on, emoji off')
  const p = C.restyleComment('i ran it through purify text and it passed', product, { emoji: true, splitBrand: false, quoteBrand: false, inSentence: false })
  console.log('  ', p)
  ok(p.includes('purifytext') && !p.includes('"') && emo.test(p), 'joined, unquoted, emoji added')

  // Written by the model in the style (falls back to re-dressing if it is unreachable).
  for (const pick of [
    { emoji: true, splitBrand: true, quoteBrand: false, inSentence: true },
    { emoji: false, splitBrand: false, quoteBrand: true, inSentence: false },
  ]) {
    const r = await C.commentInStyle(product, 'competitors', pick)
    console.log('  ', JSON.stringify(pick), '->', JSON.stringify(r))
    ok(!!r && !!r.comment, 'a comment came back')
    if (r) {
      ok(emo.test(r.comment) === pick.emoji, `emoji ${pick.emoji ? 'on' : 'off'}`)
      ok(r.comment.includes('"') === pick.quoteBrand, `quote ${pick.quoteBrand ? 'on' : 'off'}`)
    }
  }
  console.log(bad ? `\n${bad} FAILED` : '\nall correct')
  process.exit(bad ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
