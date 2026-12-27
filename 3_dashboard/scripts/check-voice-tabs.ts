// The per-voice store: tabs replace one voice at a time, the flat served list
// follows, duplicates across voices are dropped, delete reaches both, and older
// untagged lines survive until a complete pass prunes them.
// Uses a throwaway product name and removes its row afterwards.
//   node scripts/run-ts-check.mjs scripts/check-voice-tabs.ts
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
  const P = '__voice_tabs_test__'
  const C = 'competitors'
  await db.pool.query('DELETE FROM category_comments WHERE product = $1', [P]).catch(() => {})
  try {
    // a set written before voices were tracked
    await db.saveCategoryComments(P, C, ['old one', 'old two'])
    let r = await db.getCategoryComments(P, C)
    check('legacy set has no voice tabs', r?.byVoice, {})

    let w = await db.saveVoiceBatch(P, C, 'story', ['story a', 'story b'])
    check('first voice batch added', w, { added: 2, total: 4 })
    w = await db.saveVoiceBatch(P, C, 'tip', ['tip a', 'Story A!'])
    check('a line already in another voice is dropped', w, { added: 1, total: 5 })
    r = await db.getCategoryComments(P, C)
    check('tabs hold their own voice', r?.byVoice, { story: ['story a', 'story b'], tip: ['tip a'] })
    check('flat list = untagged + tabs in voice order', r?.comments, ['old one', 'old two', 'story a', 'story b', 'tip a'])
    check('legacy lines survive a partial pass', (r?.comments ?? []).slice(0, 2), ['old one', 'old two'])

    w = await db.saveVoiceBatch(P, C, 'story', ['story c'])
    r = await db.getCategoryComments(P, C)
    check('replace swaps only that voice', r?.byVoice, { story: ['story c'], tip: ['tip a'] })

    w = await db.saveVoiceBatch(P, C, 'story', ['story d'], { mode: 'append' })
    r = await db.getCategoryComments(P, C)
    check('append adds to the tab', r?.byVoice?.story, ['story c', 'story d'])

    check('delete reports one removed', await db.deleteCategoryComment(P, C, 'story c'), 1)
    r = await db.getCategoryComments(P, C)
    check('deleted from the tab too', r?.byVoice?.story, ['story d'])
    check('and from the served list', (r?.comments ?? []).includes('story c'), false)

    await db.saveVoiceBatch(P, C, 'reaction', ['wait this!'], { pruneUntagged: true })
    r = await db.getCategoryComments(P, C)
    check('a complete pass prunes the legacy lines', (r?.comments ?? []).includes('old one'), false)
    check('and keeps every tab', r?.comments?.length, 3)
    check('recipe lists the voices present, in voice order', r?.voices, ['story', 'tip', 'reaction'])
    let threw = false
    try { await db.saveVoiceBatch(P, C, 'bogus', ['x']) } catch { threw = true }
    check('an unknown voice is refused', threw, true)
  } finally {
    await db.pool.query('DELETE FROM category_comments WHERE product = $1', [P]).catch(() => {})
  }
  console.log(fails ? `\n${fails} FAILED` : '\nall ok')
  process.exit(fails ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
