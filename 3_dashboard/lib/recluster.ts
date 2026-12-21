// Recomputing the posted-date cluster scores over the whole pool.
//
// Lifted out of the admin route so the automatic pipeline reclusters by exactly
// the same rules the button does.
//
// Scoring normally happens at upload. This exists because the score is RELATIVE
// — recency and hearts are percentiles across the pool — so it drifts as links
// are blocked or added, and it is stale outright after the weights change.
// Blocked links are excluded from the population, not merely skipped: leaving
// them in would let links nobody can ever be served distort the percentiles for
// the links that are.

import { type DateWeights } from './config'
import { getAppState, getDateWeights, setAppState } from './db'
import { ensurePoolReady, poolCount, queueRescore } from './poolStore'
import { releaseLock, takeLock } from './poolLock'

export interface ReclusterResult {
  weights: DateWeights
  scored: number
  skippedBlocked: number
  total: number
  /** The rescore was handed to /api/cron/pool, which runs it within a minute or two. */
  queued?: boolean
  /** Which queued rescore this is — what the page's progress bar waits for. */
  ver?: number
}

/**
 * Ask for the whole pool to be rescored.
 *
 * The pool is in Postgres now (lib/poolStore), and the rescore itself —
 * rescorePool, by exactly the rules this function used to apply — runs in the
 * every-minute /api/cron/pool, which has the time and memory for all 400k
 * links. Callers here (the button, the hourly cron, the pipeline's last stage)
 * only queue it. Weights passed in must already be saved (setDateWeights): the
 * rescore reads the saved ones.
 */
export async function reclusterPool(
  explicit?: DateWeights,
  /** `urgent`: a person pressed the button and is watching the bar. */
  opts: { urgent?: boolean } = {}
): Promise<ReclusterResult> {
  const weights = explicit ?? (await getDateWeights())
  await ensurePoolReady()
  const ver = await queueRescore({ urgent: opts.urgent })
  return { weights, scored: 0, skippedBlocked: 0, total: await poolCount().catch(() => 0), queued: true, ver }
}


// ── The hourly recluster ─────────────────────────────────────────────────────
//
// The score is RELATIVE — recency and hearts are percentiles across the pool —
// so it goes stale on its own, without anyone touching the weights: every new
// link shifts where the existing ones sit, and every block removes one from the
// population. The six-hourly pipeline reclusters at the end of its lap, but a
// lap takes hours of working time, so between laps the clusters drift.
//
// Cheap enough to do hourly and no cheaper: it reads the whole 38 MB pool
// (133,199 links), rescores it and writes it back. That is ~1.8 GB of blob
// traffic a day, which is the reason this is hourly rather than every few
// minutes.

export const RECLUSTER_EVERY_HOURS = 1
const LAST_KEY = 'recluster_last'
/** Long enough to cover a slow read-rescore-write of the whole pool. */
const HOLD_MS = 5 * 60_000

export interface ReclusterTick {
  ran: boolean
  /** Why it did not run, when it did not. */
  reason?: 'not-due' | 'busy'
  lastAt: string | null
  dueAt: string | null
  everyHours: number
  result?: ReclusterResult
}

/**
 * Recluster if an hour has passed since the last one.
 *
 * The schedule fires on the hour, but the DUE check is what decides — a missed
 * or retried cron then costs nothing and skips nothing, and an admin hitting the
 * route by hand cannot force a rescore of the whole pool by refreshing.
 *
 * Shares the pipeline's lock. Both rewrite videos.json in full, and two of those
 * at once would mean one write silently losing the other.
 */
export async function reclusterIfDue(
  everyHours: number = RECLUSTER_EVERY_HOURS
): Promise<ReclusterTick> {
  const now = Date.now()
  const raw = Number(await getAppState(LAST_KEY).catch(() => null))
  const last = Number.isFinite(raw) && raw > 0 ? raw : 0
  const dueAt = last + everyHours * 3_600_000
  const state = {
    lastAt: last ? new Date(last).toISOString() : null,
    dueAt: last ? new Date(dueAt).toISOString() : null,
    everyHours,
  }
  // Never run before: do it now rather than waiting an hour from a deploy.
  if (last && now < dueAt) return { ran: false, reason: 'not-due', ...state }

  if (!(await takeLock(HOLD_MS))) return { ran: false, reason: 'busy', ...state }
  try {
    const result = await reclusterPool()
    // Stamped AFTER the work, so a run that dies part-way is retried on the next
    // tick instead of being counted as done.
    await setAppState(LAST_KEY, String(Date.now())).catch(() => {})
    return {
      ran: true,
      lastAt: new Date().toISOString(),
      dueAt: new Date(Date.now() + everyHours * 3_600_000).toISOString(),
      everyHours,
      result,
    }
  } finally {
    await releaseLock()
  }
}

/** Where the hourly recluster stands, without moving it. */
export async function getReclusterState(
  everyHours: number = RECLUSTER_EVERY_HOURS
): Promise<{ lastAt: string | null; dueAt: string | null; everyHours: number }> {
  const raw = Number(await getAppState(LAST_KEY).catch(() => null))
  const last = Number.isFinite(raw) && raw > 0 ? raw : 0
  return {
    lastAt: last ? new Date(last).toISOString() : null,
    dueAt: last ? new Date(last + everyHours * 3_600_000).toISOString() : null,
    everyHours,
  }
}
