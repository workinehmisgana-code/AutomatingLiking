// The link pool, kept in Postgres.
//
// WHY. The pool used to live only in one blob, videos.json, and every change —
// an upload of 1,800 links, a merge of 20, deleting one — downloaded all of it,
// changed it in memory and wrote all of it back. At 417k links (140 MB) that
// stopped fitting in a function: /api/upload was killed for running out of
// memory on 2026-12-01.
//
// NOW. pool_link holds one row per link (the same object a videos.json entry
// is, as JSONB), and a change touches only its own rows. videos.json is still
// what every READER downloads — the worker feed, the admin pages, the scripts —
// but it is a SNAPSHOT of this table, written by publishPoolSnapshot() from the
// every-minute /api/cron/pool once something has changed — at once when the
// change is urgent (an admin is looking), otherwise at most every
// PUBLISH_EVERY_MS, so a run of uploads is published together. Readers then
// keep their copy for five minutes.
//
// Never write videos.json any other way now: the next publish overwrites it
// from this table, so a direct write is lost within a minute.
//
// THE MOVE. The first time production runs this code the table is filled from
// the blob as it stands then (syncPoolFromBlob), so nothing written by the old
// code before the deploy is lost. Until that has happened every writer waits
// for it (ensurePoolReady).

import { put } from '@vercel/blob'
import { pool, getAppState, setAppState } from './db'
import { fetchPoolRows, invalidatePoolFile } from './videos'
import { genreOfRow, type DateWeights } from './config'

export type PoolRow = Record<string, unknown> & { url?: unknown }

/**
 * The identity a link is stored under: the URL without its query and trailing
 * slash, so near-identical URLs collapse to one. YouTube watch URLs keep their
 * ?v=, which is the video — without it every one would be ".../watch".
 */
export function poolKey(v: { url?: unknown }): string {
  const raw = String(v.url ?? '').trim()
  if (!raw) return ''
  const vid = raw.match(/[?&]v=([A-Za-z0-9_-]{6,})/)
  if (vid && /youtube\.com\/watch/i.test(raw)) {
    return raw.split('?')[0].replace(/\/+$/, '') + '?v=' + vid[1]
  }
  return raw.split('?')[0].replace(/\/+$/, '')
}

/** In the posted-date clusters only (no search rank) — what an upload may not touch. */
export function isDateOnly(v: PoolRow): boolean {
  return v.date_only === true || !(Number(v.search_rank) > 0)
}

// ── The table ────────────────────────────────────────────────────────────────

let ensured: Promise<void> | null = null

export function ensurePoolTable(): Promise<void> {
  if (!ensured) {
    ensured = pool
      .query(`
        CREATE SEQUENCE IF NOT EXISTS pool_link_pos_seq;
        CREATE TABLE IF NOT EXISTS pool_link (
          url_key    TEXT PRIMARY KEY,
          -- Order in videos.json. New links go to the end, as they always did.
          pos        BIGINT NOT NULL,
          -- The link exactly as a videos.json entry holds it.
          data       JSONB NOT NULL,
          url        TEXT GENERATED ALWAYS AS (data->>'url') STORED,
          platform   TEXT GENERATED ALWAYS AS (data->>'platform') STORED,
          -- A SEARCH-RANK link (the only kind an upload replaces). A prefilter:
          -- isDateOnly() in JS has the last word.
          is_rank    BOOLEAN GENERATED ALWAYS AS (
            COALESCE(data->>'date_only', '') <> 'true'
            AND COALESCE(data->>'search_rank', '') ~ '^ *[0-9]+(\\.[0-9]+)? *$'
            AND COALESCE(data->>'search_rank', '') !~ '^ *0+(\\.0+)? *$'
          ) STORED,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS pool_link_pos_idx ON pool_link (pos);
        CREATE INDEX IF NOT EXISTS pool_link_url_idx ON pool_link (url);
        CREATE INDEX IF NOT EXISTS pool_link_rank_idx ON pool_link (platform) WHERE is_rank;
      `)
      .then(() => undefined)
      .catch((e) => {
        ensured = null
        throw e
      })
  }
  return ensured
}

/** JSONB cannot hold \u0000; nothing real ever carries one. */
function toJsonb(v: PoolRow): string {
  return JSON.stringify(v).replace(/\\u0000/g, '')
}

// ── Reading ──────────────────────────────────────────────────────────────────

export async function poolCount(): Promise<number> {
  await ensurePoolTable()
  const { rows } = await pool.query<{ n: string }>('SELECT count(*) n FROM pool_link')
  return Number(rows[0]?.n ?? 0)
}

/** The stored rows for these keys (poolKey), by key. */
export async function getPoolRowsByKeys(keys: string[]): Promise<Map<string, PoolRow>> {
  await ensurePoolTable()
  const out = new Map<string, PoolRow>()
  const uniq = Array.from(new Set(keys.filter(Boolean)))
  for (let i = 0; i < uniq.length; i += 5000) {
    const { rows } = await pool.query<{ url_key: string; data: PoolRow }>(
      'SELECT url_key, data FROM pool_link WHERE url_key = ANY($1::text[])',
      [uniq.slice(i, i + 5000)]
    )
    for (const r of rows) out.set(r.url_key, r.data)
  }
  return out
}

/** Every search-rank link on these platforms, by key. */
export async function getRankRowsForPlatforms(platforms: string[]): Promise<Map<string, PoolRow>> {
  await ensurePoolTable()
  const { rows } = await pool.query<{ url_key: string; data: PoolRow }>(
    'SELECT url_key, data FROM pool_link WHERE is_rank AND platform = ANY($1::text[])',
    [platforms]
  )
  const out = new Map<string, PoolRow>()
  for (const r of rows) if (!isDateOnly(r.data)) out.set(r.url_key, r.data)
  return out
}

/** How many links on these platforms are posted-date only. */
export async function countDateOnlyForPlatforms(platforms: string[]): Promise<number> {
  await ensurePoolTable()
  const { rows } = await pool.query<{ n: string }>(
    'SELECT count(*) n FROM pool_link WHERE NOT is_rank AND platform = ANY($1::text[])',
    [platforms]
  )
  return Number(rows[0]?.n ?? 0)
}

/** Stored pool URLs among these TikTok video ids (the id is what blocks match on). */
export async function poolTiktokIdsPresent(ids: string[]): Promise<Set<string>> {
  await ensurePoolTable()
  if (ids.length === 0) return new Set()
  const { rows } = await pool.query<{ id: string }>(
    `SELECT DISTINCT substring(url from '/(?:video|photo)/([0-9]+)') AS id
       FROM pool_link
      WHERE platform = 'tiktok'
        AND substring(url from '/(?:video|photo)/([0-9]+)') = ANY($1::text[])`,
    [ids]
  )
  return new Set(rows.map((r) => r.id))
}

// ── Writing ──────────────────────────────────────────────────────────────────

const CHUNK = 2000

/**
 * Insert or replace rows. A NEW key goes to the end of the pool; an existing
 * one keeps its place unless `moveToEnd` (an upload's replace mode re-lists
 * the links it re-uploads after the rest, as rewriting the file did).
 * Rows are written in the order given.
 */
export async function upsertPoolRows(rows: PoolRow[], opts: { moveToEnd?: boolean } = {}): Promise<number> {
  await ensurePoolTable()
  const seen = new Set<string>()
  const keys: string[] = []
  const datas: string[] = []
  for (const r of rows) {
    const k = poolKey(r)
    if (!k || seen.has(k)) continue
    seen.add(k)
    keys.push(k)
    datas.push(toJsonb(r))
  }
  for (let i = 0; i < keys.length; i += CHUNK) {
    await pool.query(
      `INSERT INTO pool_link (url_key, pos, data)
       SELECT k, nextval('pool_link_pos_seq'), d
         FROM (SELECT k, d, o FROM unnest($1::text[], $2::jsonb[]) WITH ORDINALITY AS t(k, d, o) ORDER BY o) s
       ON CONFLICT (url_key) DO UPDATE
         SET data = EXCLUDED.data,
             pos = CASE WHEN $3::boolean THEN EXCLUDED.pos ELSE pool_link.pos END,
             updated_at = now()`,
      [keys.slice(i, i + CHUNK), datas.slice(i, i + CHUNK), !!opts.moveToEnd]
    )
  }
  return keys.length
}

/** Merge fields into stored rows: key → the fields to set. `onBatch` hears how
 *  many have been written so far, after each batch. */
export async function patchPoolRows(
  patches: Map<string, Record<string, unknown>>,
  onBatch?: (done: number, total: number) => void | Promise<void>
): Promise<number> {
  await ensurePoolTable()
  const keys = Array.from(patches.keys())
  let n = 0
  for (let i = 0; i < keys.length; i += 10_000) {
    const ks = keys.slice(i, i + 10_000)
    const ps = ks.map((k) => JSON.stringify(patches.get(k)))
    const res = await pool.query(
      `UPDATE pool_link p SET data = p.data || u.patch, updated_at = now()
         FROM unnest($1::text[], $2::jsonb[]) AS u(k, patch)
        WHERE p.url_key = u.k`,
      [ks, ps]
    )
    n += res.rowCount ?? 0
    if (onBatch) await onBatch(Math.min(i + ks.length, keys.length), keys.length)
  }
  return n
}

export async function deletePoolKeys(keys: string[]): Promise<number> {
  await ensurePoolTable()
  let n = 0
  for (let i = 0; i < keys.length; i += 10_000) {
    const res = await pool.query('DELETE FROM pool_link WHERE url_key = ANY($1::text[])', [keys.slice(i, i + 10_000)])
    n += res.rowCount ?? 0
  }
  return n
}

/** Delete by the exact stored URL (what the admin Links page sends). */
export async function deletePoolUrls(urls: string[]): Promise<number> {
  await ensurePoolTable()
  const res = await pool.query('DELETE FROM pool_link WHERE url = ANY($1::text[])', [urls])
  return res.rowCount ?? 0
}

// ── Telling the publisher ────────────────────────────────────────────────────
//
// Two counters in app_kv. A writer bumps pool_ver; the publisher writes the
// snapshot when pool_ver is past the one it last published. A writer whose
// change shifts the scores (an upload — they are percentiles over the pool)
// also bumps pool_rescore_ver, and the publisher rescores first.

const VER = 'pool_ver'
const PUBLISHED = 'pool_published_ver'
const RESCORE = 'pool_rescore_ver'
const RESCORED = 'pool_rescored_ver'

// ── HOW OFTEN, AND WHAT MAY JUMP THE QUEUE ───────────────────────────────────
//
// Publishing reads the WHOLE table out of the database (275 MB at 567k links)
// and a rescore reads a slice of every row. Both used to run the minute after
// ANY change — and a search session uploads a keyword a minute for hours, each
// one asking for both. That was a rescore and a full publish every minute: the
// largest single share of the 4,286 GB that left the database in three weeks.
//
// Nobody was served any fresher for it: readers keep their copy of videos.json
// for five minutes. So the automatic work is now SPACED — changes that arrive
// close together are published together — and only a person waiting on the
// result (the Recluster button, an admin deleting or restoring links) is done
// at the next minute, by marking the change URGENT.

/** Automatic publishes are at least this far apart. */
export const PUBLISH_EVERY_MS = 10 * 60_000
/** Automatic rescores — and retries of one that failed — are at least this far apart. */
export const RESCORE_EVERY_MS = 30 * 60_000

const PUBLISHED_AT = 'pool_published_at'
const RESCORE_TRIED_AT = 'pool_rescore_tried_at'
/** The pool_ver somebody is waiting to see published. */
const URGENT = 'pool_urgent_ver'
/** The pool_rescore_ver somebody is waiting to see scored. */
const RESCORE_URGENT = 'pool_rescore_urgent_ver'

async function bump(key: string): Promise<number> {
  await getAppState(key) // creates app_kv if needed
  const { rows } = await pool.query<{ value: string }>(
    `INSERT INTO app_kv (key, value) VALUES ($1, '1')
     ON CONFLICT (key) DO UPDATE
       SET value = ((CASE WHEN app_kv.value ~ '^[0-9]+$' THEN app_kv.value ELSE '0' END)::bigint + 1)::text,
           updated_at = now()
     RETURNING value`,
    [key]
  )
  return Number(rows[0]?.value ?? 0)
}

async function num(key: string): Promise<number> {
  const n = Number(await getAppState(key).catch(() => null))
  return Number.isFinite(n) ? n : 0
}

// ── HOW FAR A RESCORE HAS GOT ────────────────────────────────────────────────
//
// The Recluster button only QUEUES a rescore; the work happens in the
// every-minute job, in another request. So the job writes where it is to
// app_kv as it goes, and the page reads that to draw its progress bar
// (GET /api/admin/links/recluster?progress=1).
//
// `ver` is the pool_rescore_ver this run is working off: the page is told the
// ver its own press made, and its rescore is finished when a run with that ver
// (or a later one) says 'done'.

const PROGRESS = 'pool_rescore_progress'

export type RescoreStage = 'queued' | 'reading' | 'scoring' | 'saving' | 'publishing' | 'done' | 'failed'

export interface RescoreProgress {
  ver: number
  stage: RescoreStage
  /** 0–100 over the whole job. */
  pct: number
  label: string
  /** ms since epoch of this note. */
  at: number
  /** Filled in at the end. */
  result?: { scored: number; skippedBlocked: number; total: number; changed: number }
}

async function noteProgress(p: Omit<RescoreProgress, 'at'>): Promise<void> {
  await setAppState(PROGRESS, JSON.stringify({ ...p, pct: Math.max(0, Math.min(100, Math.round(p.pct))), at: Date.now() }))
    .catch(() => {})
}

/** Where the rescore is, and the counters that say whether one is owed. */
export async function getRescoreState(): Promise<{
  wanted: number
  scored: number
  progress: RescoreProgress | null
}> {
  const [wanted, scored, raw] = await Promise.all([num(RESCORE), num(RESCORED), getAppState(PROGRESS).catch(() => null)])
  let progress: RescoreProgress | null = null
  try {
    const p = raw ? JSON.parse(raw) : null
    if (p && typeof p === 'object' && typeof p.stage === 'string') progress = p as RescoreProgress
  } catch { /* an unreadable note is no note */ }
  return { wanted, scored, progress }
}

/**
 * Queue a rescore and say which one it is (its pool_rescore_ver). `urgent`
 * when a person is waiting for it (the Recluster button): it then runs at the
 * next minute instead of waiting out RESCORE_EVERY_MS.
 */
export async function queueRescore(opts: { urgent?: boolean } = {}): Promise<number> {
  await markPoolChanged({ rescore: true, urgent: opts.urgent })
  const ver = await num(RESCORE)
  // Only when nothing is running: a note from a run in flight is worth more
  // than "queued", and that run's end is not this press's end anyway.
  const { progress } = await getRescoreState()
  const running = progress && !['done', 'failed', 'queued'].includes(progress.stage) && Date.now() - progress.at < 6 * 60_000
  if (!running) await noteProgress({ ver, stage: 'queued', pct: 2, label: 'Queued — starting…' })
  return ver
}

/**
 * The pool changed: publish it soon. `rescore` when the scores moved too.
 * `urgent` when somebody is looking at the result — it is then published at
 * the next minute rather than with the next spaced publish.
 */
export async function markPoolChanged(opts: { rescore?: boolean; urgent?: boolean } = {}): Promise<void> {
  if (opts.rescore) {
    const r = await bump(RESCORE)
    if (opts.urgent) await setAppState(RESCORE_URGENT, String(r))
  }
  const v = await bump(VER)
  if (opts.urgent) await setAppState(URGENT, String(v))
  invalidatePoolFile()
}

// ── A lease, so two jobs never publish or move the pool at once ─────────────
//
// app_kv, not a Postgres advisory lock: production talks to Neon through its
// connection pooler, where a session lock is not held by anything.

const LEASE = 'pool_store_lease'

async function takeLease(ms: number): Promise<boolean> {
  await getAppState(LEASE)
  const now = Date.now()
  const { rows } = await pool.query(
    `INSERT INTO app_kv (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
       WHERE (CASE WHEN app_kv.value ~ '^[0-9]+$' THEN app_kv.value ELSE '0' END)::bigint < $3
     RETURNING key`,
    [LEASE, String(now + ms), now]
  )
  return rows.length > 0
}

async function dropLease(): Promise<void> {
  await setAppState(LEASE, '0').catch(() => {})
}

// ── The move from the blob ───────────────────────────────────────────────────

const LIVE = 'pool_store_live'
let live = false

/**
 * Fill the table from videos.json as it stands, once. Upserts every blob row
 * (with the blob's order) and deletes table rows the blob does not have, so a
 * table filled ahead of time is brought exactly up to date.
 */
export async function syncPoolFromBlob(opts: { markLive?: boolean } = {}): Promise<{ rows: number; deleted: number }> {
  await ensurePoolTable()
  const blob = (await fetchPoolRows()) as PoolRow[]
  if (blob.length === 0) throw new Error('videos.json is empty or unreadable — not moving an empty pool.')
  const keys: string[] = []
  const datas: string[] = []
  const seen = new Set<string>()
  for (const r of blob) {
    const k = poolKey(r)
    if (!k || seen.has(k)) continue
    seen.add(k)
    keys.push(k)
    datas.push(toJsonb(r))
  }
  blob.length = 0
  for (let i = 0; i < keys.length; i += CHUNK) {
    await pool.query(
      `INSERT INTO pool_link (url_key, pos, data)
       SELECT k, o + $3::bigint, d FROM unnest($1::text[], $2::jsonb[]) WITH ORDINALITY AS t(k, d, o)
       ON CONFLICT (url_key) DO UPDATE
         SET data = EXCLUDED.data, pos = EXCLUDED.pos, updated_at = now()
         WHERE pool_link.data IS DISTINCT FROM EXCLUDED.data OR pool_link.pos <> EXCLUDED.pos`,
      [keys.slice(i, i + CHUNK), datas.slice(i, i + CHUNK), i]
    )
  }
  const del = await pool.query('DELETE FROM pool_link WHERE NOT (url_key = ANY($1::text[]))', [keys])
  await pool.query(
    `SELECT setval('pool_link_pos_seq', GREATEST((SELECT COALESCE(max(pos), 0) FROM pool_link), 1))`
  )
  if (opts.markLive) {
    await setAppState(LIVE, new Date().toISOString())
    live = true
  }
  return { rows: keys.length, deleted: del.rowCount ?? 0 }
}

/**
 * Every writer calls this first. Once the table is live it is one cached
 * boolean. Before that, only the every-minute /api/cron/pool (canMove) does
 * the move — it takes a minute or two, longer than an upload may run — and
 * everyone else waits up to `waitMs` for it, then fails with a message that
 * says to try again (upload.py retries on its own).
 */
export async function ensurePoolReady(
  opts: { waitMs?: number; canMove?: boolean } = {}
): Promise<void> {
  if (live) return
  if (await getAppState(LIVE).catch(() => null)) {
    live = true
    return
  }
  const until = Date.now() + (opts.waitMs ?? 20_000)
  for (;;) {
    if (opts.canMove && (await takeLease(10 * 60_000))) {
      try {
        if (!(await getAppState(LIVE).catch(() => null))) await syncPoolFromBlob({ markLive: true })
        live = true
        return
      } finally {
        await dropLease()
      }
    }
    if (await getAppState(LIVE).catch(() => null)) {
      live = true
      return
    }
    if (Date.now() > until) {
      throw new Error('The link pool is being moved to the database right now — try again in a minute.')
    }
    await new Promise((r) => setTimeout(r, 3000))
  }
}

// ── Rescoring ────────────────────────────────────────────────────────────────

const SCORE_FIELDS = ['date_score', 'ds_r', 'ds_v', 'ds_h', 'heart_count', 'like_count', 'view_count'] as const

export interface RescoreResult {
  weights: DateWeights
  scored: number
  skippedBlocked: number
  total: number
  changed: number
}

/**
 * Recompute the posted-date scores over the whole pool, by the same rules the
 * Recluster button always used: link_stat's fresh counts laid over the rows
 * first, blocked links left out of the population and untouched. Only the rows
 * whose numbers moved are written.
 */
export async function rescorePool(
  explicit?: DateWeights,
  /** Told each stage as it starts (pct is 0–100 of the RESCORE alone). */
  say: (stage: RescoreStage, pct: number, label: string) => void | Promise<void> = () => {},
  /** `dryRun` works everything out and writes nothing (scripts/check-rescore-dry.ts). */
  opts: { dryRun?: boolean } = {}
): Promise<RescoreResult> {
  await say('reading', 0, 'Reading every link…')
  // The caller has made sure the pool is live (ensurePoolReady).
  const { getBlockedPairs, getDateWeights, getLinkStats } = await import('./db')
  const { overlayStats } = await import('./linkStats')
  const { computeDateScores } = await import('./dateScore')
  const weights = explicit ?? (await getDateWeights())

  // Only the fields the scoring reads or writes — a fraction of each row.
  const { rows } = await pool.query<{ url_key: string; d: PoolRow }>(
    `SELECT url_key, jsonb_build_object(
        'url', data->'url', 'platform', data->'platform',
        'posted_date', data->'posted_date', 'scraped_at', data->'scraped_at',
        'like_count', data->'like_count', 'heart_count', data->'heart_count',
        'view_count', data->'view_count', 'date_score', data->'date_score',
        'ds_r', data->'ds_r', 'ds_v', data->'ds_v', 'ds_h', data->'ds_h',
        'genre', data->'genre') AS d
       FROM pool_link ORDER BY pos`
  )
  const videos = rows.map((r) => r.d)
  const before = videos.map((v) => SCORE_FIELDS.map((f) => (v[f] === null ? undefined : v[f])))
  for (const v of videos) for (const f of SCORE_FIELDS) if (v[f] === null) delete v[f]

  await say('reading', 25, `Read ${videos.length.toLocaleString()} links — reading their like counts…`)
  const stats = await getLinkStats().catch(() => ({}) as Awaited<ReturnType<typeof getLinkStats>>)
  overlayStats(videos, stats)
  // WHICH LINKS ARE BLOCKED, FROM THE ROWS ALREADY IN HAND. A link is blocked
  // for serving when it carries a block in ITS OWN genre — and the genre is on
  // the row just read. This used to call getBlockedPoolUrls, which gets the
  // genres by downloading and parsing all of videos.json on top of the 567k
  // rows held here; from 2026-12-20 that no longer fitted in the function, the
  // job died at this line every five minutes, and because publishing came
  // after it NOTHING was published for a day.
  const pairs = await getBlockedPairs().catch(() => [] as { url: string; genre: string }[])
  const blockedIn = new Set<string>()
  for (const p of pairs) blockedIn.add(`${p.genre}\n${p.url}`)
  const active = videos.filter((v) => !blockedIn.has(`${genreOfRow(v as { genre?: unknown })}\n${String(v.url ?? '')}`))
  blockedIn.clear()
  await say('scoring', 40, `Scoring ${active.length.toLocaleString()} links…`)
  const scored = computeDateScores(active as Parameters<typeof computeDateScores>[0], weights, (u) => stats[u]?.isPhoto)

  const patches = new Map<string, Record<string, unknown>>()
  for (let i = 0; i < videos.length; i++) {
    const v = videos[i]
    let patch: Record<string, unknown> | null = null
    SCORE_FIELDS.forEach((f, j) => {
      if (v[f] !== undefined && v[f] !== before[i][j]) (patch ??= {})[f] = v[f]
    })
    if (patch) patches.set(rows[i].url_key, patch)
  }
  if (opts.dryRun) {
    return { weights, scored, skippedBlocked: videos.length - active.length, total: videos.length, changed: patches.size }
  }
  await say('saving', 50, `Saving ${patches.size.toLocaleString()} changed score(s)…`)
  const changed = await patchPoolRows(patches, (done, total) =>
    say('saving', 50 + (50 * done) / Math.max(1, total),
      `Saving changed scores: ${done.toLocaleString()} of ${total.toLocaleString()}`))
  if (changed > 0) await markPoolChanged()
  return { weights, scored, skippedBlocked: videos.length - active.length, total: videos.length, changed }
}

// ── Publishing videos.json ───────────────────────────────────────────────────

/** Write the whole table to videos.json (or `path`), in pool order. */
export async function writePoolSnapshot(
  path = 'videos.json',
  onRows?: (rows: number) => void | Promise<void>
): Promise<{ rows: number; bytes: number; url: string }> {
  await ensurePoolTable()
  const parts: Buffer[] = [Buffer.from('[')]
  let after = -1
  let n = 0
  for (;;) {
    const { rows } = await pool.query<{ pos: string; data: PoolRow }>(
      'SELECT pos, data FROM pool_link WHERE pos > $1 ORDER BY pos LIMIT 20000',
      [after]
    )
    if (rows.length === 0) break
    let s = ''
    for (const r of rows) {
      s += (n === 0 ? '' : ',') + JSON.stringify(r.data)
      n++
    }
    parts.push(Buffer.from(s))
    after = Number(rows[rows.length - 1].pos)
    if (onRows) await onRows(n)
  }
  parts.push(Buffer.from(']'))
  const body = Buffer.concat(parts)
  parts.length = 0
  const blob = await put(path, body, {
    access: 'public',
    addRandomSuffix: false,
    contentType: 'application/json',
  })
  return { rows: n, bytes: body.length, url: blob.url }
}

export interface PublishTick {
  ran: boolean
  /** 'waiting': something changed, and it is published with the next spaced run. */
  reason?: 'up-to-date' | 'busy' | 'waiting'
  rescored?: RescoreResult
  /** The rescore failed; the publish went ahead without it. */
  rescoreError?: string
  published?: { rows: number; bytes: number }
  ms?: number
}

/**
 * What the every-minute job should do now. Pure, so the rule can be checked
 * without a database (scripts/check-pool-spacing.ts).
 */
export function publishPlan(s: {
  now: number
  force: boolean
  ver: number
  published: number
  publishedAt: number
  urgentVer: number
  wantScore: number
  scoredVer: number
  rescoreTriedAt: number
  urgentScore: number
}): { score: boolean; publish: boolean } {
  const needPublish = s.ver > s.published
  const needScore = s.wantScore > s.scoredVer
  const score =
    needScore &&
    (s.force || s.urgentScore > s.scoredVer || s.now - s.rescoreTriedAt >= RESCORE_EVERY_MS)
  const publish =
    needPublish &&
    (s.force || s.urgentVer > s.published || s.now - s.publishedAt >= PUBLISH_EVERY_MS)
  return { score, publish }
}

/**
 * The every-minute job: move the pool if it has never been moved, rescore if a
 * writer asked for it, and write videos.json if anything changed since the last
 * write — each no more often than its spacing allows, unless the change is
 * urgent or `force` (an admin asking for it now). A change that lands while
 * this runs bumps the counter past the value read at the start, so a later
 * run publishes again.
 */
export async function publishPoolIfChanged(opts: { force?: boolean } = {}): Promise<PublishTick> {
  const t0 = Date.now()
  await ensurePoolReady({ canMove: true, waitMs: 5_000 })
  const [ver, published, wantScore, scoredVer, publishedAt, rescoreTriedAt, urgentVer, urgentScore] =
    await Promise.all([
      num(VER), num(PUBLISHED), num(RESCORE), num(RESCORED),
      num(PUBLISHED_AT), num(RESCORE_TRIED_AT), num(URGENT), num(RESCORE_URGENT),
    ])
  if (ver <= published && wantScore <= scoredVer) return { ran: false, reason: 'up-to-date' }
  const plan = publishPlan({
    now: t0, force: !!opts.force, ver, published, publishedAt, urgentVer,
    wantScore, scoredVer, rescoreTriedAt, urgentScore,
  })
  if (!plan.score && !plan.publish) return { ran: false, reason: 'waiting' }
  if (!(await takeLease(5 * 60_000))) return { ran: false, reason: 'busy' }
  try {
    let rescored: RescoreResult | undefined
    let rescoreError: string | undefined
    // THE PROGRESS BAR: the rescore is the first 70% of it and writing
    // videos.json the rest. Only a run that rescores reports — a plain publish
    // is not what the Recluster button is waiting for.
    const report = plan.score
    const result = () => rescored && {
      scored: rescored.scored, skippedBlocked: rescored.skippedBlocked,
      total: rescored.total, changed: rescored.changed,
    }
    if (plan.score) {
      // STAMPED BEFORE THE WORK, and the urgency spent with it. A rescore that
      // is killed outright (out of memory, out of time) runs no `catch` — and
      // without this it was simply started again every five minutes, for a
      // day, reading the whole pool each time. Now a run that dies is retried
      // when the next automatic rescore is due, and the publish below is no
      // longer held hostage by it.
      await setAppState(RESCORE_TRIED_AT, String(t0))
      if (urgentScore > scoredVer) await setAppState(RESCORE_URGENT, '0')
      try {
        rescored = await rescorePool(undefined, (stage, pct, label) =>
          noteProgress({ ver: wantScore, stage, pct: 5 + pct * 0.65, label }))
        await setAppState(RESCORED, String(wantScore))
      } catch (e) {
        // A failed rescore must not stop the pool being published: the links
        // uploaded since the last publish are worth more than fresher scores.
        rescoreError = String(e).slice(0, 200)
        await noteProgress({
          ver: wantScore, stage: 'failed', pct: 0,
          label: `Failed: ${rescoreError.slice(0, 160)} — it is tried again with the next automatic rescore.`,
        })
      }
      // A slow rescore leaves the write to the next minute rather than racing
      // the function's time limit; the counter still says it is owed, and it
      // is marked urgent so that minute does not wait out the spacing.
      if (Date.now() - t0 > 150_000) {
        const owed = await num(VER)
        if (owed > published) await setAppState(URGENT, String(owed))
        if (rescored) {
          await noteProgress({
            ver: wantScore, stage: 'done', pct: 100, result: result(),
            label: 'Scores saved. The served list is rewritten at the next minute.',
          })
        }
        return { ran: true, rescored, rescoreError, ms: Date.now() - t0 }
      }
    }
    // The rescore may have just changed the pool (it bumps pool_ver when it
    // does), and scores somebody rescored are published with them.
    const target = await num(VER)
    const publishNow = target > published && (plan.publish || (rescored?.changed ?? 0) > 0)
    if (!publishNow) {
      if (report && rescored) {
        await noteProgress({ ver: wantScore, stage: 'done', pct: 100, label: 'Done — no score moved.', result: result() })
      }
      return { ran: true, rescored, rescoreError, ms: Date.now() - t0 }
    }
    const tellPage = report && !!rescored
    try {
      const rowsTotal = rescored?.total ?? 0
      if (tellPage) await noteProgress({ ver: wantScore, stage: 'publishing', pct: 70, label: 'Writing the served list…' })
      const snap = await writePoolSnapshot('videos.json', tellPage
        ? (n) => noteProgress({
            ver: wantScore, stage: 'publishing', pct: 70 + (25 * n) / Math.max(1, rowsTotal),
            label: `Writing the served list: ${n.toLocaleString()} of ${rowsTotal.toLocaleString()} links`,
          })
        : undefined)
      await setAppState(PUBLISHED, String(target))
      await setAppState(PUBLISHED_AT, String(Date.now()))
      invalidatePoolFile()
      if (tellPage) await noteProgress({ ver: wantScore, stage: 'done', pct: 100, label: 'Done.', result: result() })
      return { ran: true, rescored, rescoreError, published: { rows: snap.rows, bytes: snap.bytes }, ms: Date.now() - t0 }
    } catch (e) {
      if (tellPage) {
        await noteProgress({
          ver: wantScore, stage: 'failed', pct: 0,
          label: `Failed: ${String(e).slice(0, 160)} — it is tried again at the next minute.`,
        })
      }
      throw e
    }
  } finally {
    await dropLease()
  }
}
