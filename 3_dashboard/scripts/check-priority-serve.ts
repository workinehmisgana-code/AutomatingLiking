// Priority serving: the choice for one link from its found and served counts.
//   node scripts/run-ts-check.mjs scripts/check-priority-serve.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const { choosePriorityProduct, clampPriorityServe } = await import('../lib/db')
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

  check('fresh link: first in the list', pick({}, {}), { product: 'prohumanly', locked: false })
  check('still trying the first', pick({}, { prohumanly: 2 }), { product: 'prohumanly', locked: false })
  check('first used up, none found: second', pick({}, { prohumanly: 3 }), { product: 'purifytext', locked: false })
  check('second used up: third', pick({}, { prohumanly: 3, purifytext: 3 }), { product: 'acoustictext', locked: false })
  check('all used up: back to the top', pick({}, { prohumanly: 3, purifytext: 3, acoustictext: 3 }), { product: 'prohumanly', locked: false })
  check('found: locked to it', pick({ purifytext: 1 }, { prohumanly: 3, purifytext: 1 }), { product: 'purifytext', locked: true })
  check('found two: most found wins', pick({ purifytext: 1, acoustictext: 2 }, {}), { product: 'acoustictext', locked: true })
  check('found tie: higher in the list wins', pick({ purifytext: 1, prohumanly: 1 }, {}), { product: 'prohumanly', locked: true })
  check('found an inactive product: not locked to it', pick({ humlexic: 4 }, {}), { product: 'prohumanly', locked: false })
  check('unlisted products come last, by name',
    choosePriorityProduct(['b', 'a', 'z'], { order: ['z'], tries: 1 }, {}, { z: 1 }), { product: 'a', locked: false })
  check('clamp', clampPriorityServe({ enabled: true, order: ['A', 'a', ' b '], tries: 0 }), { enabled: true, order: ['a', 'b'], tries: 1 })
  console.log(ok ? 'all ok' : 'FAILED')
  process.exit(ok ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
