// Read the pool once a minute instead of once a request.
//
// WHAT THIS IS FOR, measured on the live database before it existed:
//
//   20.5 BILLION rows read by sequential scans
//     blocked_link   74,238 full scans  ×  ~100k rows  =  7.40 billion
//     clicked_link   79,057 full scans  ×   ~73k rows  =  5.75 billion
//     link_category  21,174 full scans                 =  3.08 billion
//     link_title     16,607 full scans                 =  2.35 billion
//
// The database is 368 MB. Shipping 1.38 TB out of it in a month means reading the
// whole thing about 3,750 times over, and that egress was 58% of the bill — with
// the compute charge on top of it, because an instance being handed a hundred
// full-table scans a minute never suspends.
//
// The cause was structural rather than careless: a dozen loaders each read one
// whole table (`SELECT url FROM blocked_link`), the link pool is assembled from
// them in JavaScript, and BOTH the worker feed and every admin links view call
// that assembly on every request. Nothing was cached anywhere — no
// `unstable_cache`, no `revalidate`, and every route is `force-dynamic`.
//
// WHY A CACHE IS THE RIGHT ANSWER HERE, and not a workaround. These tables are
// written by a scraper, a nightly categoriser and an admin pressing buttons —
// minutes to hours apart. They are read several times a second. A reader that
// re-derives the same 257 MB for every request is not fresher in any way anybody
// can observe; it is the same answer, bought again.
//
// TWO PROPERTIES IT MUST HAVE, and a plain `let cache = ...` has neither:
//
//   SINGLE FLIGHT. Twenty requests arriving on a cold entry must make ONE query,
//   not twenty. That is exactly when the load is worst, so a cache that only
//   helps after the first result is the least useful shape.
//
//   INVALIDATION ON WRITE. An admin who blocks a link and sees it still listed
//   will press the button again. Time-based expiry alone cannot promise that, so
//   the writers drop the entries they invalidate and the next read rebuilds.
//
// PER INSTANCE, NOT SHARED. Serverless gives each warm instance its own memory,
// so the saving is "one build per instance per TTL" rather than one globally.
// With a handful of instances that is still a ~50-100x cut, and it needs no
// Redis, no new failure mode and no key to rotate.

interface Entry<T> {
  value?: T
  at: number
  /** The in-flight read, so concurrent callers wait on one query. */
  inflight?: Promise<T>
}

const store = new Map<string, Entry<unknown>>()

/** Cleared caches, for the check script and the admin's own sanity. */
export const cacheStats = {
  hits: 0,
  misses: 0,
  invalidations: 0,
  /** Watched reads that were due a check and found nothing written. */
  kept: 0,
  /** Watched reads brought up to date from only the rows that changed. */
  deltas: 0,
  /** Full loads of watched reads, by key. */
  loads: {} as Record<string, number>,
}

/**
 * Memoise a whole-table read for `ttlMs`, with one query per cold entry.
 *
 * Errors are never cached: a failed read leaves nothing behind, so the next
 * caller tries again rather than being handed the same failure for a minute.
 */
export function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const now = Date.now()
  const hit = store.get(key) as Entry<T> | undefined
  if (hit?.inflight) return hit.inflight
  if (hit && hit.value !== undefined && now - hit.at < ttlMs) {
    cacheStats.hits++
    return Promise.resolve(hit.value)
  }
  cacheStats.misses++
  const inflight = fn()
    .then((value) => {
      store.set(key, { value, at: Date.now() })
      return value
    })
    .catch((e) => {
      // Drop the placeholder so the failure is not served to anybody else.
      store.delete(key)
      throw e
    })
  store.set(key, { at: now, inflight, value: hit?.value })
  return inflight
}

/**
 * Forget one key, or every key starting with a prefix.
 *
 * Called by the writers. Cheap enough to be generous with: dropping an entry
 * costs one rebuild, keeping a stale one costs somebody's trust in the page.
 */
export function invalidate(prefix: string): void {
  for (const k of Array.from(store.keys())) {
    if (k === prefix || k.startsWith(prefix)) {
      store.delete(k)
      cacheStats.invalidations++
    }
  }
}

/** Everything. For a write that could touch anything (a pool import, a reset). */
export function invalidateAll(): void {
  cacheStats.invalidations += store.size
  store.clear()
}

/**
 * How long each kind of answer may be reused.
 *
 * Chosen by how fast the underlying table actually changes and what a stale read
 * would cost, not by a round number:
 *
 *   pool     titles, categories, bios, stats — written by the scraper and the
 *            nightly categoriser. Minutes of staleness is invisible.
 *   blocked  an admin blocking a link wants it gone from the next page load, so
 *            this is short AND invalidated on write.
 *   clicks   changes on every click, and is used for retirement thresholds and
 *            ordering. A minute behind moves nothing anybody can see.
 *   scan     comment-scan coverage, rewritten by a scan run in progress.
 */
export const TTL = {
  pool: 5 * 60_000,
  blocked: 60_000,
  clicks: 60_000,
  scan: 2 * 60_000,
  build: 30_000,
} as const

// ── Watched reads: reload only when the table was actually written ───────────
//
// WHY THE TTL ALONE WAS NOT ENOUGH, measured on 2026-12-21: 4,286 GB left the
// database in three weeks. The tables had grown five-fold since the cache above
// was written (link_title alone is a 135 MB download), and a TTL re-downloads a
// table every few minutes on every warm instance WHETHER OR NOT ANYTHING IN IT
// CHANGED. In a six-minute sample: link_title 4 times, link_category 5,
// blocked_link 16 — about 2 GB to learn what was already in memory.
//
// So after `checkMs` a watched read does not reload. It asks Postgres one tiny
// question — how many rows have been inserted, updated and deleted in the
// tables this answer is built from (pg_stat_user_tables) — and:
//
//   nothing written        keep the value; cost: one row per table.
//   only added / changed   `delta` folds in just the rows that moved.
//   anything else          the full load, as before.
//
// The counters are Postgres's own, so no writer can forget to say it wrote —
// which is what a hand-kept version number gets wrong the first time somebody
// adds a new UPDATE. They trail a commit by about a second; that is added to
// `checkMs`, and a writer in THIS instance still calls invalidate().
//
// WHAT KEEPS A DELTA HONEST. It may only run when the counters prove no row
// was deleted (and, where the rows carry no change time, none updated), it
// re-reads a margin behind its own watermark, and every value is thrown away
// and loaded whole after `maxAgeMs` regardless.

export interface TableWrites {
  ins: number
  upd: number
  del: number
}

export interface WriteSnapshot {
  /** When the database process started: its counters restart with it. */
  boot: string
  tables: Record<string, TableWrites>
}

/** Reads the write counters. Set by lib/db, which owns the connection. */
export type WriteProbe = (tables: string[]) => Promise<WriteSnapshot>

let writeProbe: WriteProbe | null = null

export function setWriteProbe(p: WriteProbe | null): void {
  writeProbe = p
  probed = null
}

const watchedTables = new Set<string>()
let probed: { at: number; tables: Set<string>; p: Promise<WriteSnapshot | null> } | null = null
/** Entries that expire together share one probe. */
const PROBE_REUSE_MS = 5_000

function readWrites(need: string[]): Promise<WriteSnapshot | null> {
  if (!writeProbe) return Promise.resolve(null)
  const now = Date.now()
  if (probed && now - probed.at < PROBE_REUSE_MS && need.every((t) => probed!.tables.has(t))) {
    return probed.p
  }
  const tables = Array.from(watchedTables)
  // A probe that fails means "unknown", which reloads — never "unchanged".
  const p = writeProbe(tables).catch(() => null)
  probed = { at: now, tables: new Set(tables), p }
  return p
}

/** Which kinds of write each table has seen since the value was loaded. */
export type Changed = Record<string, { ins: boolean; upd: boolean; del: boolean }>

export interface WatchSpec<T> {
  /** Every table the answer is read from. */
  tables: string[]
  /** How often to ask whether they were written. */
  checkMs: number
  /** Load whole at least this often, whatever the counters say. */
  maxAgeMs?: number
  load: () => Promise<T>
  /**
   * Fold what changed into `prev` and return the new value — or null when this
   * kind of change needs the full load (a delete, usually).
   */
  delta?: (prev: T, changed: Changed) => Promise<T | null>
}

interface WatchEntry<T> extends Entry<T> {
  stamp?: WriteSnapshot | null
  loadedAt?: number
}

const DEFAULT_MAX_AGE_MS = 2 * 60 * 60_000

/** What moved between two readings; null when they cannot be compared. */
function compare(before: WriteSnapshot, after: WriteSnapshot, tables: string[]): Changed | null {
  if (before.boot !== after.boot) return null
  const out: Changed = {}
  for (const t of tables) {
    const a = before.tables[t]
    const b = after.tables[t]
    if (!a || !b) return null
    // A counter that went backwards was reset; what happened meanwhile is unknown.
    if (b.ins < a.ins || b.upd < a.upd || b.del < a.del) return null
    out[t] = { ins: b.ins > a.ins, upd: b.upd > a.upd, del: b.del > a.del }
  }
  return out
}

export function watched<T>(key: string, spec: WatchSpec<T>): Promise<T> {
  for (const t of spec.tables) watchedTables.add(t)
  const now = Date.now()
  const hit = store.get(key) as WatchEntry<T> | undefined
  if (hit?.inflight) return hit.inflight
  if (hit && hit.value !== undefined && now - hit.at < spec.checkMs) {
    cacheStats.hits++
    return Promise.resolve(hit.value)
  }
  const run = async (): Promise<{ value: T; stamp: WriteSnapshot | null; loadedAt: number }> => {
    // Read BEFORE the data: a write that lands during the load is then newer
    // than the stamp, so the next check sees it. Never the other way round.
    const stamp = await readWrites(spec.tables)
    const young = hit?.loadedAt !== undefined && now - hit.loadedAt < (spec.maxAgeMs ?? DEFAULT_MAX_AGE_MS)
    if (hit && hit.value !== undefined && hit.stamp && stamp && young) {
      const changed = compare(hit.stamp, stamp, spec.tables)
      if (changed) {
        if (!Object.values(changed).some((c) => c.ins || c.upd || c.del)) {
          cacheStats.kept++
          return { value: hit.value, stamp: hit.stamp, loadedAt: hit.loadedAt! }
        }
        if (spec.delta) {
          // A delta that throws is not an answer; the full load is.
          const next = await spec.delta(hit.value, changed).catch(() => null)
          if (next !== null && next !== undefined) {
            cacheStats.deltas++
            return { value: next, stamp, loadedAt: hit.loadedAt! }
          }
        }
      }
    }
    cacheStats.misses++
    cacheStats.loads[key] = (cacheStats.loads[key] ?? 0) + 1
    return { value: await spec.load(), stamp, loadedAt: Date.now() }
  }
  const inflight = run()
    .then((r) => {
      const entry: WatchEntry<T> = { value: r.value, at: Date.now(), stamp: r.stamp, loadedAt: r.loadedAt }
      store.set(key, entry)
      return r.value
    })
    .catch((e) => {
      store.delete(key)
      throw e
    })
  const pending: WatchEntry<T> = { at: now, inflight, value: hit?.value, stamp: hit?.stamp, loadedAt: hit?.loadedAt }
  store.set(key, pending)
  return inflight
}

/**
 * Make every entry (or those under a prefix) due for its check NOW, keeping the
 * value. For the check scripts: it is how a watched read's delta is exercised
 * without waiting out `checkMs`.
 */
export function expireForCheck(prefix = ''): void {
  for (const [k, e] of Array.from(store.entries())) {
    if (k.startsWith(prefix) && !e.inflight) e.at = 0
  }
}
