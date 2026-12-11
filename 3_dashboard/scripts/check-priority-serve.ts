// Priority serving: the choice for one link from its found and served counts.
//   node scripts/run-ts-check.mjs scripts/check-priority-serve.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { choosePriorityProduct, clampPriorityServe, priorityBlocksFor } = await import('../lib/db')
  let ok = true
  const check = (name: string, got: unknown, want: unknown) => {
    const pass = JSON.stringify(got) === JSON.stringify(want)
    console.log(pass ? 'ok  ' : 'FAIL', name, pass ? '' : `got ${JSON.stringify(got)} want ${JSON.stringify(want)}`)
    ok = ok && pass
  }
  const cands = ['purifytext', 'acoustictext', 'prohumanly']
  const s = { order: ['prohumanly', 'purifytext', 'acoustictext'], tries: 3 }
  const pick = (found: Record<string, number>, served: Record<string, number>) =>
    choosePriorityProduct(cands, s, found, served)

  check('fresh link: first in the list', pick({}, {}), { product: 'prohumanly', locked: false, exhausted: false })
  check('still trying the first', pick({}, { prohumanly: 2 }), { product: 'prohumanly', locked: false, exhausted: false })
  check('first used up, none found: second', pick({}, { prohumanly: 3 }), { product: 'purifytext', locked: false, exhausted: false })
  check('second used up: third', pick({}, { prohumanly: 3, purifytext: 3 }), { product: 'acoustictext', locked: false, exhausted: false })
  check('all used up, none found: exhausted', pick({}, { prohumanly: 3, purifytext: 3, acoustictext: 3 }), { product: 'acoustictext', locked: false, exhausted: true })
  check('last one still has a try left: not exhausted', pick({}, { prohumanly: 3, purifytext: 3, acoustictext: 2 }), { product: 'acoustictext', locked: false, exhausted: false })
  check('all used up but one of ours (inactive) found: never exhausted', pick({ humlexic: 1 }, { prohumanly: 3, purifytext: 3, acoustictext: 3 }), { product: 'prohumanly', locked: false, exhausted: false })
  check('all used up and found: locked, not exhausted', pick({ purifytext: 1 }, { prohumanly: 3, purifytext: 3, acoustictext: 3 }), { product: 'purifytext', locked: true, exhausted: false })
  check('found: locked to it', pick({ purifytext: 1 }, { prohumanly: 3, purifytext: 1 }), { product: 'purifytext', locked: true, exhausted: false })
  check('found two: most found wins', pick({ purifytext: 1, acoustictext: 2 }, {}), { product: 'acoustictext', locked: true, exhausted: false })
  check('found tie: higher in the list wins', pick({ purifytext: 1, prohumanly: 1 }, {}), { product: 'prohumanly', locked: true, exhausted: false })
  check('found an inactive product: not locked to it', pick({ humlexic: 4 }, {}), { product: 'prohumanly', locked: false, exhausted: false })
  check('unlisted products come last, by name',
    choosePriorityProduct(['b', 'a', 'z'], { order: ['z'], tries: 1 }, {}, { z: 1 }), { product: 'a', locked: false, exhausted: false })
  check('blocking off: all used up goes back to the top',
    choosePriorityProduct(cands, s, {}, { prohumanly: 3, purifytext: 3, acoustictext: 3 }, false), { product: 'prohumanly', locked: false, exhausted: false })
  check('clamp (old setting gets the default switch)', clampPriorityServe({ enabled: true, order: ['A', 'a', ' b '], tries: 0 }), { enabled: true, order: ['a', 'b'], tries: 1, blockExhausted: { humanizer: true } })
  check('clamp keeps the switches', clampPriorityServe({ tries: 3, blockExhausted: { Humanizer: true, website: false, slides: 'yes' } }).blockExhausted, { humanizer: true, website: false, slides: false })
  const sw = { blockExhausted: { humanizer: true, website: false } }
  check('switch: humanizer products block', priorityBlocksFor(sw, ['purifytext', 'prohumanly']), true)
  check('switch: website products do not', priorityBlocksFor(sw, ['cocodly']), false)
  check('switch: slides (absent) does not', priorityBlocksFor(sw, ['pptera']), false)
  console.log(ok ? 'all ok' : 'FAILED')
  process.exit(ok ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
