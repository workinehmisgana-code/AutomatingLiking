import { NextRequest, NextResponse } from 'next/server'
import {
  getAppState,
  getScanRunUrlsTopUp,
  getServedTiktokUrls,
  pool,
  recordScanRunBatch,
  saveLinkScan,
  setAppState,
  startScanRun,
  unblockPriorityExhausted,
} from '@/lib/db'
import { scanLink } from '@/lib/commentScan'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Nightly: once a day is over, read the comments of EVERY TikTok link that was
// served to a worker that day and write what is found into the link registry
// (saveLinkScan: link_comment_scan + link_product_comment, the same record the
// admin's "Extract comments" and "Read served links" buttons write).
//
// WHY AFTER MIDNIGHT. A day's served set is only complete when the day is over,
// so this reads YESTERDAY (UTC, the day boundary clicked_link and the other
// nightly jobs use). ?day=YYYY-MM-DD runs any past day by hand, which is what to
// use after a missed night.
//
// RESUMABLE, BECAUSE A DAY IS BIGGER THAN ONE REQUEST. One invocation reads what
// fits in ~42 seconds and stops. The cron fires every minute through the early
// morning; each run picks up where the last stopped (the day's job is kept in
// app_kv, and every link read is written to a scan run as it goes, so nothing is
// read twice and a timeout or a deploy loses nothing). Once the day is finished
// every later run answers at once.
//
// ONE RUN AT A TIME. A lease row stops two overlapping invocations from reading
// the same links twice.
//
// A link TikTok will not answer for (deleted, private) is tried again on a second
// sweep and then given up on, counted and not fatal - otherwise one dead link
// would hold the day open for ever.
//
// Vercel sends `Authorization: Bearer $CRON_SECRET`; anything else is rejected.

const BUDGET_MS = 42_000
const CONCURRENCY = 4
const PER_RUN = 60
const MAX_SWEEPS = 2
const LEASE_KEY = 'daily_served_scan_lease'
const TIKTOK = /tiktok\.com\/@[^/]+\/(?:video|photo)\/\d+/i

interface DayJob {
  day: string
  runId: number
  total: number
  /** Where the next run starts in the day's sorted list. */
  offset: number
  /** Complete passes over the list; the day closes after MAX_SWEEPS. */
  sweeps: number
  withOurs: number
  unreadable: number
  startedAt: number
  finishedAt: number | null
}

const dayKey = (day: string) => `daily_served_scan:${day}`

/** Yesterday, as YYYY-MM-DD in UTC: the most recent day that is over. */
function yesterdayUtc(): string {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

async function readJob(day: string): Promise<DayJob | null> {
  try {
    const j = JSON.parse((await getAppState(dayKey(day))) || 'null')
    return j && typeof j.runId === 'number' ? (j as DayJob) : null
  } catch {
    return null
  }
}

async function claimLease(): Promise<boolean> {
  await getAppState(LEASE_KEY).catch(() => null) // makes sure app_kv exists
  const r = await pool.query(
    `INSERT INTO app_kv (key, value) VALUES ($1, 'running')
     ON CONFLICT (key) DO UPDATE SET value = 'running', updated_at = now()
       WHERE app_kv.updated_at < now() - interval '55 seconds'`,
    [LEASE_KEY]
  )
  return (r.rowCount ?? 0) > 0
}

async function releaseLease(): Promise<void> {
  await pool
    .query(`UPDATE app_kv SET updated_at = now() - interval '1 hour' WHERE key = $1`, [LEASE_KEY])
    .catch(() => {})
}

/** Three tries, a breath apart: a database hiccup must not lose a read link. */
async function stubborn<T>(fn: () => Promise<T>): Promise<T | null> {
  for (let i = 0; i < 3; i++) {
    try {
      return await fn()
    } catch {
      await new Promise((r) => setTimeout(r, 400 * (i + 1)))
    }
  }
  return null
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = req.headers.get('authorization')
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }
  const asked = req.nextUrl.searchParams.get('day') || ''
  if (asked && !/^\d{4}-\d{2}-\d{2}$/.test(asked)) {
    return NextResponse.json({ error: 'day must be YYYY-MM-DD' }, { status: 400 })
  }
  const day = asked || yesterdayUtc()

  try {
    const existing = await readJob(day)
    if (existing?.finishedAt) {
      return NextResponse.json({ ok: true, day, finished: true, total: existing.total, withOurs: existing.withOurs })
    }
    if (!(await claimLease())) return NextResponse.json({ ok: true, day, skipped: 'another run is reading' })

    try {
      const from = new Date(`${day}T00:00:00.000Z`)
      const to = new Date(from.getTime() + 24 * 3600_000)
      const urls = (await getServedTiktokUrls(from, to)).filter((u) => TIKTOK.test(u))

      let job = existing
      if (!job) {
        const runId = await startScanRun(`daily|day=${day}`, `daily · served ${day} UTC (all genres)`)
        job = {
          day, runId, total: urls.length, offset: 0, sweeps: 0,
          withOurs: 0, unreadable: 0, startedAt: Date.now(), finishedAt: null,
        }
      }
      job.total = urls.length

      const done = await getScanRunUrlsTopUp(job.runId)
      const finish = async () => {
        job!.finishedAt = Date.now()
        await setAppState(dayKey(day), JSON.stringify(job))
        return NextResponse.json({
          ok: true, day, finished: true, total: job!.total,
          withOurs: job!.withOurs, unreadable: urls.filter((u) => !done.has(u)).length,
        })
      }
      if (urls.length === 0 || urls.every((u) => done.has(u))) return await finish()

      // Walk forward from where the last run stopped, skipping what is read.
      const queue: string[] = []
      let cursor = Math.min(job.offset, urls.length)
      while (cursor < urls.length && queue.length < PER_RUN) {
        const u = urls[cursor++]
        if (!done.has(u)) queue.push(u)
      }

      const deadline = Date.now() + BUDGET_MS
      let next = 0
      let unreadable = 0
      let withOurs = 0
      const batch: { url: string; readCount: number; ourCount: number; products: Record<string, number> }[] = []
      const worker = async () => {
        for (;;) {
          if (next > 0 && Date.now() >= deadline) return
          const i = next++
          if (i >= queue.length) return
          let r = await scanLink(queue[i]).catch(() => null)
          if ((!r || r.unresolved) && Date.now() < deadline) {
            await new Promise((res) => setTimeout(res, 1500))
            r = await scanLink(queue[i]).catch(() => null)
          }
          if (!r || r.unresolved) { unreadable++; continue }
          const read = r
          const saved = await stubborn(() =>
            saveLinkScan({
              url: read.url,
              readCount: read.readCount,
              totalCount: read.totalCount,
              complete: read.complete,
              ourCount: read.ourCount,
              bestRank: read.bestRank,
              topText: read.top?.text ?? null,
              topUser: read.top?.username ?? null,
              topLikes: read.top?.likes ?? null,
              hits: read.hits,
            }).then(() => true)
          )
          if (!saved) { unreadable++; continue }
          if (read.ourCount > 0) {
            withOurs++
            await unblockPriorityExhausted(read.url).catch(() => 0)
          }
          const products: Record<string, number> = {}
          for (const h of read.hits) products[h.product] = (products[h.product] ?? 0) + 1
          batch.push({ url: read.url, readCount: read.readCount, ourCount: read.ourCount, products })
        }
      }
      await Promise.all(Array.from({ length: CONCURRENCY }, worker))
      const recorded = batch.length === 0 ? true : await stubborn(() => recordScanRunBatch(job!.runId, batch).then(() => true))
      if (recorded) {
        job.withOurs += withOurs
        for (const b of batch) done.add(b.url)
      }

      // Cut short by the deadline: come back to the first link not reached.
      const reached = Math.min(next, queue.length)
      job.offset = reached >= queue.length ? cursor : urls.indexOf(queue[reached])
      if (job.offset >= urls.length) {
        // End of the list: links still unread are the unreadable ones. One more
        // sweep for them, then the day is closed.
        job.offset = 0
        job.sweeps += 1
        job.unreadable = urls.filter((u) => !done.has(u)).length
        if (job.unreadable === 0 || job.sweeps >= MAX_SWEEPS) return await finish()
      }
      await setAppState(dayKey(day), JSON.stringify(job))
      return NextResponse.json({
        ok: true, day, finished: false, total: urls.length,
        done: urls.filter((u) => done.has(u)).length, withOurs: job.withOurs, unreadable,
      })
    } finally {
      await releaseLease()
    }
  } catch (e) {
    return NextResponse.json({ error: `Daily extract failed: ${String(e)}` }, { status: 500 })
  }
}
