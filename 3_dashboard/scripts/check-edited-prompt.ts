// Edited comment prompts: save, read, fill, clear — on a dummy product.
//   node scripts/run-ts-check.mjs scripts/check-edited-prompt.ts
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}
async function main(): Promise<void> {
  const db = await import('../lib/db')
  const { fillEditedPrompt } = await import('../lib/prompts')
  const cfg = await import('../lib/config')
  let ok = true
  const check = (name: string, cond: boolean) => { console.log(cond ? 'ok  ' : 'FAIL', name); ok = ok && cond }

  const P = '__prompt_test__', C = 'generic'
  await db.setEditedPrompt(P, C, 'Write about {product} ({name}), {min}-{max} words.')
  check('saved and read back', (await db.getEditedPrompt(P, C)) === 'Write about {product} ({name}), {min}-{max} words.')
  check('listed per audience', !!(await db.getEditedPrompts(P))[C])
  await db.setEditedPrompt(P, C, '   ')
  check('blank clears it', (await db.getEditedPrompt(P, C)) === null)

  const style = { ...cfg.DEFAULT_COMMENT_STYLE, splitBrand: true }
  const filled = fillEditedPrompt('Write about {product} ({name}), {min}-{max} words.', 'purifytext', { min: 7, max: 14 }, style)
  console.log('   ', filled.replace(/\n/g, ' | '))
  check('placeholders filled', filled.startsWith('Write about purifytext (purify text), 7-14 words.'))
  check('JSON line added back', filled.includes('"comments"'))
  const kept = fillEditedPrompt('x. Return {"comments": []}', 'purifytext', { min: 7, max: 14 }, style)
  check('JSON line not doubled', kept.split('"comments"').length === 2)
  check('real products untouched', Object.keys(await db.getEditedPrompts('purifytext')).length === 0)
  console.log(ok ? 'all ok' : 'FAILED')
  process.exit(ok ? 0 : 1)
}
main().catch((e) => { console.error(e); process.exit(1) })
