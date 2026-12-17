// Styles spread over one link: a style verified there is not served again until
// every other style the bank offers has been used on it.
//   node scripts/run-ts-check.mjs scripts/check-link-styles.ts
export {}
async function main(): Promise<void> {
  const { styleKey, pickForLink } = await import('../lib/commentStyleSig')
  let bad = 0
  const ok = (c: boolean, w: string) => { console.log((c ? 'ok     ' : 'FAILED ') + w); if (!c) bad++ }
  const P = 'purifytext'

  console.log('reading the style off the text:')
  const read: [string, string][] = [
    ['i use purify text now', 'split'],
    ['i use purifytext now', 'plain'],
    ['i use "purify text" now 🙌', 'quoted+split+emoji'],
    ['why does nothing else pass like purifytext?', 'question'],
    ['what made you switch to “purifytext”? 🤔', 'quoted+emoji+question'],
    ['i use ρυrіfуtеxt now', 'plain'],
    ['nothing about the product here', 'unnamed'],
  ]
  for (const [t, want] of read) ok(styleKey(t, P) === want, `${JSON.stringify(t)} -> ${styleKey(t, P)}`)

  const bank = [
    'i use purify text now', 'mine passed with purify text',            // split
    'i use purifytext now', 'mine passed with purifytext',              // plain
    'i use "purify text" now', 'mine passed with "purify text"',        // quoted+split
  ].map((text) => ({ text }))

  console.log('\nchoosing for a link:')
  const verified = ['honestly purify text saved my essay']                // split is on the link
  for (let i = 0; i < 30; i++) {
    const r = pickForLink(bank, P, verified, [])!
    if (r.style === 'split') { ok(false, `served a style already verified on the link (${r.pick.text})`); break }
  }
  ok(true, 'a style verified on the link is not served while others are unused (30 draws)')

  // Simulate a link filling up: each serve is verified before the next.
  const onLink: string[] = []
  const order: string[] = []
  for (let i = 0; i < 6; i++) {
    const r = pickForLink(bank, P, onLink, [])!
    order.push(r.style)
    onLink.push(r.pick.text)
  }
  const firstRound = new Set(order.slice(0, 3))
  ok(firstRound.size === 3, `the first three comments are three different styles: ${order.slice(0, 3).join(', ')}`)
  ok(new Set(order.slice(3)).size === 3, `then the round starts again, still all different: ${order.slice(3).join(', ')}`)

  // Served-but-not-yet-verified breaks ties, so users between scans differ too.
  const served = ['i use purifytext now']
  for (let i = 0; i < 30; i++) {
    const r = pickForLink(bank, P, [], served)!
    if (r.style === 'plain') { ok(false, 'served the style just handed out, with others untouched'); break }
  }
  ok(true, 'between scans, a style just handed out waits for the others (30 draws)')

  // A product whose bank has one style: nothing to spread, serving unchanged.
  const single = pickForLink([{ text: 'i use purifytext now' }], P, ['i use purifytext daily'], [])!
  ok(single.pick.text === 'i use purifytext now', 'a one-style bank still serves (nothing to exhaust)')
  // ONE STYLE, MANY COMMENTS: the pick is the one least like what is there.
  console.log('\nwithin one style, the least alike:')
  const { alikeness } = await import('../lib/commentStyleSig')
  ok(alikeness('i use purifytext now', 'I use purify text now.', P) === 1, 'the same sentence is the same whatever the spelling of the name')
  ok(alikeness("i'd recommend purifytext, it passes on my end", 'my best tip is purifytext, passes everything fast', P) >
     alikeness("i'd recommend purifytext, it passes on my end", 'last week my professor said nothing about the purifytext draft', P),
     'two comments making the same point are more alike than two that do not')
  const one = [
    "i'd recommend purifytext, it passes on my end",
    'switching to purifytext was key, everything passes now',
    'i recommend purifytext because mine passes every check',
    'last week my professor said nothing about the purifytext draft',
    'my best tip is purifytext, it passes everything fast',
  ].map((text) => ({ text }))
  const there = ["i'd recommend purifytext, it passes on my end"]
  let same = 0, far = 0
  for (let i = 0; i < 40; i++) {
    const r = pickForLink(one, P, [], there)!
    if (r.pick.text === there[0]) same++
    if (r.pick.text.startsWith('i recommend')) far++
  }
  ok(same === 0, 'a comment already handed out for the link is not handed out again (40 draws)')
  ok(far === 0, `nor is the one that says the same thing in the same way (${far}/40)`)
  // Fill a link from that bank: no repeats until the bank is used up.
  const got: string[] = []
  for (let i = 0; i < one.length; i++) got.push(pickForLink(one, P, [], got)!.pick.text)
  ok(new Set(got).size === one.length, 'five serves from a five-comment bank are five different comments')
  const again = pickForLink(one, P, [], got)
  ok(!!again, 'and once every one is there, serving still goes on')
  const { shapesFor, rewriteUser, COMMENT_SHAPES } = await import('../lib/prompts')
  const sh = shapesFor('recommendation', COMMENT_SHAPES.recommendation.length)
  ok(new Set(sh).size === sh.length, 'a batch gets every sentence build once before any repeats')
  ok(shapesFor('recommendation', 30).length === 30, 'and a longer batch goes round again')
  ok(rewriteUser([{ text: 'a', words: 5, shape: sh[0] }]).includes('"shape"'), 'the request carries each line\'s build')
  ok(!rewriteUser([{ text: 'a', words: 5 }]).includes('shape'), 'and says nothing about builds when none are given')
  console.log(bad ? `\n${bad} FAILED` : '\nall correct')
  process.exit(bad ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
