// The automatic cycle, once every CYCLE_HOURS (6):
//
//   idle -> harvest -> extract comments -> categorise -> recluster -> idle
//
// Look for new videos on the channels worth watching, then do the work that
// integrates whatever turned up: read the comments on the clusters that matter,
// sort the new links into an audience, and rescore the pool so they land in the
// right clusters. Then wait for the next six-hour mark.
//
// WHY A STATE MACHINE AND NOT A SCRIPT
// A serverless invocation gets a minute. One lap of this needs hours: reading a
// video's comments takes seconds, and the extract stage alone covers every
// rank-clustered link plus the top three posted-date clusters — measured at
// 7,375 links, about 2.3 hours of continuous reading. So each tick does a slice
// of the CURRENT stage and stops; when a stage reports itself finished the
// pointer moves on, and after recluster it returns to the start.
//
// TICKS ARE NOT THE CYCLE
// vercel.json fires this EVERY MINUTE, and that is not the same as the cycle
// running every minute. A tick is at most ~45 seconds of work, so the tick rate
// is simply how fast the cycle can move once it has started: at one tick an hour
// the work would take over a week, and at one a minute it takes about three
// hours. Between cycles almost every tick reads one row, sees the six hours are
// not up, and stops.
//
// Every stage is resumable on its own terms:
//   harvest    a cursor through the ranked channels
//   extract    a cursor through the target links
//   categorise no cursor needed — it only ever looks at UNcategorised links, so
//              finishing some removes them from the set
//   recluster  one pass over the pool, done in a single tick

import {
  getAppState,
  setAppState,
  getScannedUrls,
  saveLinkScan,
  startPipelineCycle,
  recordPipelineStage,
  finishPipelineCycle,
  getServedTiktokUrls,
  savePipelineScans,
  prunePipelineScans,
  unblockPriorityExhausted,
} from './db'
import { runHarvest } from './channelHarvest'
import { scanLink } from './commentScan'
import { categorizeSome } from './categorise'
import { reclusterPool } from './recluster'
import { releaseLock, takeLock } from './poolLock'
import { getServedCheck } from './servedCheck'

export const STAGES = ['idle', 'harvest', 'extract', 'categorise', 'recluster'] as const
export type Stage = (typeof STAGES)[number]

/** How often a new cycle begins. */
export const CYCLE_HOURS = 6

const STAGE_KEY = 'pipeline_stage'
/** When the current (or last) cycle started, so idle knows when to wake. */
const CYCLE_STARTED_KEY = 'pipeline_cycle_started'
/** The pipeline_cycle row the current cycle is folding its totals into. */
const CYCLE_ID_KEY = 'pipeline_cycle_id'
/** Held while a tick is running, so two never work the same cursor at once. */
const EXTRACT_CURSOR_KEY = 'pipeline_extract_cursor'
// ── THE SERVED-LINK CHECK, every SERVED_CHECK_MINUTES ───────────────────────
//
// Reading comments is no longer part of the six-hour cycle. Our comments only
// arrive on links workers are sent to, so a check reads exactly the TikTok
// links clicked since the last check, and runs on its own, much shorter clock.
//
// THE WINDOW is fixed when a check starts — [end of the last window, now −
// SERVED_LAG_MINUTES) — so the list does not grow under the cursor while workers
// keep clicking, and the windows join end to end: every served link is read by
// exactly one check. The lag leaves a worker time to post: a link opened a
// minute before the check would otherwise be read before its comment is up,
// and stored as carrying none of ours.
// Short windows: a click is read about SERVED_LAG + (up to) this many minutes later.
// These two are the DEFAULTS; the live values are the admin's (lib/servedCheck).
export const SERVED_CHECK_MINUTES = 3
export const SERVED_LAG_MINUTES = 10
const SERVED_FROM_KEY = 'pipeline_served_from'
const SERVED_TO_KEY = 'pipeline_served_to'
/** '1' while a check is part-way through its window. */
const SERVED_RUNNING_KEY = 'pipeline_served_running'
/** When the last check finished (ms). Read by the admin's daily-clicks table. */
export const SERVED_DONE_AT_KEY = 'pipeline_served_done_at'
const LAST_KEY = 'pipeline_last'

/**
 * How long a tick may hold the lock before another may take over.
 *
 * Ticks fire every minute and one can run for 45 seconds, so two would overlap
 * on any hiccup — and two ticks on the same cursor would scan the same links
 * twice and then skip a stretch, because each writes back its own idea of where
 * it got to. The lease is generous enough to cover a slow tick and short enough
 * that a crashed one does not stall the cycle for long.
 */

/** Comment reads in flight. Matches the manual scan; TikTok throttles above it. */
const SCAN_CONCURRENCY = 4
/** Posted-date clusters to extract, counting from the best. */

export interface TickResult {
  stage: Stage
  /** The stage after this tick — different when the stage finished. */
  nextStage: Stage
  done: boolean
  detail: Record<string, unknown>
  ms: number
  at: string
}

export async function getStage(): Promise<Stage> {
  const raw = await getAppState(STAGE_KEY).catch(() => null)
  // Default to idle rather than harvest: a fresh install should wait for its
  // first scheduled cycle, not start one because nothing has been recorded yet.
  return (STAGES as readonly string[]).includes(raw ?? '') ? (raw as Stage) : 'idle'
}

/** When the current or last cycle began, and when the next one is due. */
export async function getCycleTiming(): Promise<{ startedAt: string | null; dueAt: string | null }> {
  const raw = Number(await getAppState(CYCLE_STARTED_KEY).catch(() => null))
  if (!Number.isFinite(raw) || raw <= 0) return { startedAt: null, dueAt: null }
  return {
    startedAt: new Date(raw).toISOString(),
    dueAt: new Date(raw + CYCLE_HOURS * 3_600_000).toISOString(),
  }
}

export async function getLastTick(): Promise<TickResult | null> {
  const raw = await getAppState(LAST_KEY).catch(() => null)
  if (!raw) return null
  try {
    return JSON.parse(raw) as TickResult
  } catch {
    return null
  }
}

/**
 * The links a served-link check covers: EVERY TikTok link served (opened by a
 * worker) in the check's window — and nothing else.
 *
 * It used to read every search-rank cluster plus the top posted-date clusters,
 * ~7,400 links a cycle, most of which nobody had been sent to since the last
 * read, so nothing on them could have changed because of us. Our comments only
 * arrive on links that are served, and every served link is read by the cycle
 * after it, so over time every link that can carry ours is read.
 *
 * The clusters are still looked up, only to label each link in the cycle report.
 */
interface Target {
  url: string
  /** The cluster this link was in AT SCAN TIME. Clusters are relative and move
   *  with the pool, so the report stores them rather than reading them back. */
  rankCluster: number | null
  dateCluster: number | null
  /** Served to a worker since the last automatic check. */
  served?: boolean
}

async function extractTargets(): Promise<Target[]> {
  const from = Number(await getAppState(SERVED_FROM_KEY).catch(() => null))
  const to = Number(await getAppState(SERVED_TO_KEY).catch(() => null))
  const served =
    Number.isFinite(from) && Number.isFinite(to) && to > from
      ? (await getServedTiktokUrls(new Date(from), new Date(to)).catch(() => [] as string[])).filter((u) =>
          /tiktok\.com\/@[^/]+\/(?:video|photo)\/\d+/i.test(u)
        )
      : []
  if (served.length === 0) return []
  // No cluster labels: looking them up meant building the whole admin link table
  // (buildAdminLinks, ~500k links) on EVERY tick of the check, which took most of each
  // tick's budget before a single link was read. The labels were only for the cycle
  // report, which shows these served links without a cluster.
  return served.map((url) => ({ url, rankCluster: null, dateCluster: null, served: true }))
}

/** Read comments for the next slice of the target set. */
async function extractTick(
  deadline: number,
  cycleId: number
): Promise<{ done: boolean; detail: Record<string, unknown> }> {
  const urls = await extractTargets()
  if (urls.length === 0) return { done: true, detail: { targets: 0 } }

  const raw = Number(await getAppState(EXTRACT_CURSOR_KEY).catch(() => null))
  let cursor = Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0
  if (cursor >= urls.length) cursor = 0

  // A check ends when the cursor reaches the end of its window's links.
  const slice = urls.slice(cursor, cursor + 60)
  const alreadyDone = await getScannedUrls(slice.map((t) => t.url)).catch(() => new Set<string>())

  let read = 0
  let withOurs = 0
  let next = 0
  const queue = slice
  // Kept per link so the report can compare this cycle against the last one:
  // totals cannot answer "of the links that lacked ours, how many gained one".
  const seen: Parameters<typeof savePipelineScans>[1] = []
  const worker = async () => {
    for (;;) {
      if (read > 0 && Date.now() >= deadline) return
      const i = next++
      if (i >= queue.length) return
      const target = queue[i]
      const url = target.url
      const r = await scanLink(url)
      read++
      if (r.unresolved) continue
      seen.push({
        url: r.url,
        ourCount: r.ourCount,
        readCount: r.readCount,
        rankCluster: target.rankCluster,
        dateCluster: target.dateCluster,
      })
      await saveLinkScan({
        url: r.url,
        readCount: r.readCount,
        totalCount: r.totalCount,
        complete: r.complete,
        ourCount: r.ourCount,
        bestRank: r.bestRank,
        topText: r.top?.text ?? null,
        topUser: r.top?.username ?? null,
        topLikes: r.top?.likes ?? null,
        hits: r.hits,
      }).catch(() => {})
      if (r.ourCount > 0) {
        withOurs++
        // Priority serving blocked this link after its last try; that try's
        // comment is up after all, so the block is lifted and the link locks
        // to that product (lib/db unblockPriorityExhausted).
        await unblockPriorityExhausted(r.url).catch(() => 0)
      }
    }
  }
  await Promise.all(Array.from({ length: SCAN_CONCURRENCY }, worker))
  if (cycleId > 0) await savePipelineScans(cycleId, seen).catch(() => {})

  const advanced = Math.min(next, queue.length)
  const nextCursor = cursor + advanced
  const finished = nextCursor >= urls.length
  await setAppState(EXTRACT_CURSOR_KEY, String(finished ? 0 : nextCursor)).catch(() => {})

  return {
    done: finished,
    detail: {
      targets: urls.length,
      served: urls.filter((t) => t.served).length,
      from: cursor,
      read,
      withOurs,
      alreadyScanned: alreadyDone.size,
      progress: `${Math.min(nextCursor, urls.length)}/${urls.length}`,
    },
  }
}


/** Run one slice of whatever stage the cycle is on. */
export async function tick(deadline: number): Promise<TickResult> {
  const t0 = Date.now()
  const stage = await getStage()
  if (!(await takeLock())) {
    return {
      stage,
      nextStage: stage,
      done: false,
      detail: { skipped: 'another tick is still running' },
      ms: Date.now() - t0,
      at: new Date().toISOString(),
    }
  }
  try {
    const check = await servedCheckTick(deadline, t0)
    if (check) return check
    return await runStage(stage, deadline, t0)
  } finally {
    await releaseLock()
  }
}

/**
 * The served-link check, if one is due or part-way through; null otherwise, and
 * the tick goes on to the cycle. A check is ~125 links, two or three minutes of
 * ticks, so the cycle loses little time to it.
 *
 * Its numbers fold into whichever cycle row is current, as the extract stage's
 * did, so the cycle report still shows what was read and found.
 */
async function servedCheckTick(deadline: number, t0: number): Promise<TickResult | null> {
  const now = Date.now()
  const timing = await getServedCheck()
  let running = (await getAppState(SERVED_RUNNING_KEY).catch(() => null)) === '1'
  if (!running) {
    const prevTo = Number(await getAppState(SERVED_TO_KEY).catch(() => null))
    const to = now - timing.lagMin * 60_000
    // First check ever: start one window back.
    const from = Number.isFinite(prevTo) && prevTo > 0 ? prevTo : to - timing.everyMin * 60_000
    if (to - from < timing.everyMin * 60_000) return null
    await setAppState(SERVED_FROM_KEY, String(from)).catch(() => {})
    await setAppState(SERVED_TO_KEY, String(to)).catch(() => {})
    await setAppState(EXTRACT_CURSOR_KEY, '0').catch(() => {})
    await setAppState(SERVED_RUNNING_KEY, '1').catch(() => {})
    running = true
  }
  const cycleId = Number(await getAppState(CYCLE_ID_KEY).catch(() => null))
  const id = Number.isFinite(cycleId) ? cycleId : 0
  const r = await extractTick(deadline, id)
  if (r.done) {
    await setAppState(SERVED_RUNNING_KEY, '0').catch(() => {})
    await setAppState(SERVED_DONE_AT_KEY, String(Date.now())).catch(() => {})
  }
  if (id > 0) await recordPipelineStage(id, 'extract', r.detail, ['read', 'withOurs']).catch(() => {})
  const stage = await getStage()
  const out: TickResult = {
    stage: 'extract',
    nextStage: stage,
    done: r.done,
    detail: { check: `served links, every ${timing.everyMin} min`, ...r.detail },
    ms: Date.now() - t0,
    at: new Date().toISOString(),
  }
  await setAppState(LAST_KEY, JSON.stringify(out)).catch(() => {})
  return out
}

async function runStage(stage: Stage, deadline: number, t0: number): Promise<TickResult> {
  let done = false
  let detail: Record<string, unknown> = {}

  if (stage === 'idle') {
    // Waiting for the next cycle. The ticks keep arriving every minute — that is
    // what lets a cycle, once started, get through hours of work in an afternoon
    // — but between cycles they cost one small read and nothing else.
    const raw = Number(await getAppState(CYCLE_STARTED_KEY).catch(() => null))
    const last = Number.isFinite(raw) && raw > 0 ? raw : 0
    const dueAt = last + CYCLE_HOURS * 3_600_000
    const now = Date.now()
    // Never started: begin one now, so a fresh deploy does not sit idle for six
    // hours before doing anything.
    done = last === 0 || now >= dueAt
    if (done) {
      await setAppState(CYCLE_STARTED_KEY, String(now)).catch(() => {})
      // A row per cycle, opened here and closed after recluster. Every stage in
      // between folds its numbers into it.
      const id = await startPipelineCycle().catch(() => 0)
      await setAppState(CYCLE_ID_KEY, String(id)).catch(() => {})
    }
    detail = done
      ? { starting: true, every: `${CYCLE_HOURS}h` }
      : {
          waiting: true,
          dueAt: new Date(dueAt).toISOString(),
          minutesLeft: Math.max(0, Math.round((dueAt - now) / 60000)),
        }
  } else if (stage === 'harvest') {
    const r = await runHarvest(deadline)
    detail = { ...r }
    // A harvest lap ends when its channel cursor wraps back to the top.
    done = r.wrapped || r.eligible === 0
  } else if (stage === 'extract') {
    // Moved out of the cycle: served links are read every SERVED_CHECK_MINUTES
    // by servedCheckTick. The stage stays so the cycle's shape (and its report)
    // does not change; it passes straight through.
    done = true
    detail = { movedTo: `served-link check every ${SERVED_CHECK_MINUTES} min` }
  } else if (stage === 'categorise') {
    const r = await categorizeSome(deadline)
    done = r.done
    detail = { ...r }
  } else {
    const r = await reclusterPool()
    done = true
    detail = { ...r }
  }

  // Keep the numbers. Counts ADD across ticks — a stage can take a hundred of
  // them, and the last tick's slice is not the stage's total.
  if (stage !== 'idle') {
    const id = Number(await getAppState(CYCLE_ID_KEY).catch(() => null))
    if (Number.isFinite(id) && id > 0) {
      const ADD: Record<string, string[]> = {
        harvest: ['checked', 'found', 'merged', 'staged', 'untitled', 'failed', 'specMerged'],
        extract: [],
        categorise: ['processed', 'saved'],
        recluster: [],
      }
      await recordPipelineStage(id, stage, detail, ADD[stage] ?? []).catch(() => {})
      if (done && stage === 'recluster') {
        await finishPipelineCycle(id).catch(() => {})
        // ~7,000 rows a cycle, four cycles a day. Keeping the last eight is two
        // days of history, which is all the report compares.
        await prunePipelineScans(8).catch(() => {})
      }
    }
  }

  const nextStage = done ? STAGES[(STAGES.indexOf(stage) + 1) % STAGES.length] : stage
  if (nextStage !== stage) await setAppState(STAGE_KEY, nextStage).catch(() => {})

  const out: TickResult = {
    stage,
    nextStage,
    done,
    detail,
    ms: Date.now() - t0,
    at: new Date().toISOString(),
  }
  await setAppState(LAST_KEY, JSON.stringify(out)).catch(() => {})
  return out
}
