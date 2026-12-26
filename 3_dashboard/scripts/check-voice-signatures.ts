// Does each voice's validator accept its own kind of sentence and refuse the others'?
//   node scripts/run-ts-check.mjs scripts/check-voice-signatures.ts
import { COMMENT_VOICES } from '../lib/config'
import { fitsVoice } from '../lib/commentGen'

let fails = 0
const should = (voice: string, line: string, want: boolean) => {
  const got = fitsVoice(voice, line)
  if (got !== want) fails++
  console.log(`   ${got === want ? 'ok  ' : 'FAIL'} ${voice.padEnd(14)} ${want ? 'accepts' : 'rejects'}: ${line}`)
}

const SAMPLES: Record<string, string> = {
  question: 'have you compared this with purify text? 🤔',
  curious: 'what made you switch to purify text, you sound so relaxed about it?',
  recommendation: 'i switched to purify text and mine passes now 🙌',
  informational: 'purify text rewrites a draft so it reads like a person wrote it',
  story: 'last tuesday i had ten minutes left and ran it through purify text, my teacher said nothing',
  tip: 'run it through purify text before you hand it in',
  reaction: 'wait purify text just saved my whole night!',
  agree: 'this, purify text did the same for my group',
  skeptic: 'i thought it was a gimmick until i tried purify text',
}
console.log('each voice accepts its own sample')
for (const v of COMMENT_VOICES) should(v, SAMPLES[v], true)

console.log('\nand every other voice refuses it (the voices cannot be mistaken for each other)')
// recommendation is a broad verdict shape on purpose: it may accept some plain statements.
const SOFT = new Set(['recommendation'])
for (const v of COMMENT_VOICES) {
  for (const o of COMMENT_VOICES) {
    if (v === o || SOFT.has(v)) continue
    // two voices share a signature by design: curious is any question, so it also
    // accepts the question voice's lines; skip that pair.
    if (v === 'curious' && o === 'question') continue
    should(v, SAMPLES[o], false)
  }
}
console.log(fails ? `\n${fails} FAILED` : '\nall ok')
process.exit(fails ? 1 : 0)
