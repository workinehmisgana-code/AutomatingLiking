// Do the watched reads (lib/poolCache) reload only when they must — and does a
// delta give the same answer as loading the table whole?
//
//   node scripts/run-ts-check.mjs scripts/check-watched-cache.ts
//
// Part 1 needs no database. Part 2 reads the live one (and writes nothing).
import { readFileSync } from 'fs'
import { join } from 'path'
for (const line of readFileSync(join(process.cwd(), '.env'), 'utf8').split('\n')) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/)
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '')
}

let fails = 0
const ok = (cond: boolean, name: string, extra = '') => {
  if (!cond) fails++
  console.log(`   ${cond ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`)
}

async function main(): Promise<void> {
  const cache = await import('../lib/poolCache')
  const { watched, setWriteProbe, expireForCheck, invalidate, cacheStats } = cache

  console.log('the rule, against a pretend database:')
  const w = { t: { ins: 10, upd: 0, del: 0 } }
  let boot = 'b1'
  let probes = 0
  let fail = false
  setWriteProbe(async () => {
    probes++
    if (fail) throw new Error('probe down')
    return { boot, tables: { t: { ...w.t } } }
  })
  let loads = 0
  let deltas = 0
  const read = () =>
    watched<{ n: number }>('test:k', {
      tables: ['t'],
      checkMs: 60_000,
      load: async () => ({ n: ++loads * 100 }),
      delta: async (prev, ch) => {
        if (ch.t.del) return null
        deltas++
        prev.n += 1
        return prev
      },
    })
  const again = async () => { expireForCheck('test:'); await new Promise((r) => setTimeout(r, 5100)); return read() }
  ok((await read()).n === 100 && loads === 1, 'the first read loads')
  ok((await read()).n === 100 && loads === 1 && probes === 1, 'a read inside checkMs asks nothing')
  ok((await again()).n === 100 && loads === 1 && deltas === 0, 'due, nothing written: kept without loading')
  w.t.ins++
  ok((await again()).n === 101 && loads === 1 && deltas === 1, 'rows added: the delta, not a load')
  w.t.upd++
  ok((await again()).n === 102 && loads === 1 && deltas === 2, 'rows updated: the delta')
  w.t.del++
  ok((await again()).n === 200 && loads === 2, 'a delete: the delta declines, full load')
  boot = 'b2'
  ok((await again()).n === 300 && loads === 3, 'the database restarted: full load')
  w.t.ins = 0
  ok((await again()).n === 400 && loads === 4, 'a counter went backwards: full load')
  fail = true
  ok((await again()).n === 500 && loads === 5, 'the probe failed: full load, never "unchanged"')
  fail = false
  await again()
  const before = loads
  invalidate('test:k')
  ok((await read()).n === (before + 1) * 100, 'invalidate() still forces a load')
  const twenty = await Promise.all(Array.from({ length: 20 }, () => { invalidate('nothing'); return read() }))
  ok(twenty.every((v) => v === twenty[0]), 'concurrent readers share one answer')
  setWriteProbe(null)
  const noProbe = loads
  expireForCheck('test:')
  await read()
  ok(loads === noProbe + 1, 'no probe at all: behaves as the plain TTL did')

  console.log('\nthe live tables — a delta against a full load of the same table:')
  const db = await import('../lib/db')
  // The real probe was replaced above; put a pretend one in that says "rows were
  // added and updated, none deleted", which is what sends each read to its delta.
  let tick = 1
  const allTables = ['clicked_link', 'blocked_link', 'link_title', 'link_category', 'channel_bio', 'link_stat',
    'link_comment_scan', 'link_product_comment', 'unrelated_link', 'verify_link']
  setWriteProbe(async () => ({
    boot: 'x',
    tables: Object.fromEntries(allTables.map((t) => [t, { ins: tick, upd: tick, del: 0 }])),
  }))
  // clicked_link deltas need "no updates": a second probe shape for those.
  const size = (v: unknown): number =>
    Array.isArray(v) ? v.length : v && typeof v === 'object' ? Object.keys(v as object).length : 0
  const flat = (v: unknown): Map<string, string> => {
    const m = new Map<string, string>()
    if (Array.isArray(v)) for (const x of v) m.set(typeof x === 'string' ? x : JSON.stringify(x), '1')
    else for (const [k, x] of Object.entries(v as object)) m.set(k, JSON.stringify(x))
    return m
  }
  const reads: [string, string, () => Promise<unknown>, boolean][] = [
    ['blockedUrls', 'every block', () => db.getBlockedPairs(), false],
    ['linkTitles', 'titles', () => db.getLinkTitles(), false],
    ['linkCategories', 'categories', () => db.getLinkCategories(), false],
    ['channelBios', 'channel bios', () => db.getChannelBios(), false],
    ['linkStats', 'like counts', () => db.getLinkStats(), false],
    ['scanCoverage', 'scan coverage', () => db.getScanCoverage(), false],
    ['urlsWithOurs', 'links carrying ours', () => db.getUrlsWithProductComments(), false],
    ['ourCountsByUrl', 'our comments per link', () => db.getProductCommentCountsByUrl(), false],
    ['clickCounts', 'click counts', () => db.getClickCountsByUrl(), true],
    ['clickCountsByProduct', 'click counts by product', () => db.getClickCountsByProductAndUrl(), true],
  ]
  for (const [key, label, fn, insertOnly] of reads) {
    setWriteProbe(async () => ({
      boot: 'x',
      tables: Object.fromEntries(allTables.map((t) => [t, { ins: tick, upd: insertOnly ? 0 : tick, del: 0 }])),
    }))
    const t0 = Date.now()
    await fn()
    const loadMs = Date.now() - t0
    const d0 = cacheStats.deltas
    tick++
    expireForCheck(key)
    await new Promise((r) => setTimeout(r, 5100))
    const t1 = Date.now()
    const viaDelta = flat(await fn())
    const deltaMs = Date.now() - t1
    const usedDelta = cacheStats.deltas === d0 + 1
    invalidate(key)
    const whole = flat(await fn())
    let differ = 0
    whole.forEach((v, k) => { if (viaDelta.get(k) !== v) differ++ })
    viaDelta.forEach((_v, k) => { if (!whole.has(k)) differ++ })
    // The table is live: a click or a scan between the two reads is a real
    // difference, not a wrong delta. A wrong delta is off by far more than this.
    const tolerance = Math.max(25, Math.round(whole.size * 0.0005))
    ok(usedDelta && differ <= tolerance, label,
      `${size(Array.from(whole.keys())).toLocaleString()} entries, ${differ} differ after the delta ` +
      `(load ${loadMs} ms, delta ${deltaMs} ms)${usedDelta ? '' : ' — THE DELTA DID NOT RUN'}`)
  }
  console.log(`\nfull loads this run, by key: ${JSON.stringify(cacheStats.loads)}`)
  await db.pool.end()
  console.log(fails ? `\n${fails} FAILURE(S)` : '\nall correct')
  process.exit(fails ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })
