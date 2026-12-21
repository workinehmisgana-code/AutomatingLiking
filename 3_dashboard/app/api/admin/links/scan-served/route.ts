import { NextResponse, type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { DEFAULT_GENRE, genreLabel, isAdminEmail } from '@/lib/config'
import { getAdminGenreScope } from '@/lib/adminGenre'
import { getPoolGenreIndex } from '@/lib/videos'
import {
  getAppState,
  getScanRunUrlsTopUp,
  getServedTiktokUrls,
  recordScanRunBatch,
  saveLinkScan,
  setAppState,
  startScanRun,
  unblockPriorityExhausted,
} from '@/lib/db'
import { scanLink } from '@/lib/commentScan'
import { cached } from '@/lib/poolCache'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// Read the comments of every TikTok link that has been SERVED to a worker —
// from the beginning, or since a time the admin picks — and save, per link,
// our products' comments on it and the count and top comment of everybody
// else's (saveLinkScan: the same record "Extract comments" writes).
//
// THE GENRE SWITCH DECIDES WHOSE LINKS. Like everything else on the Links page:
// on Humanizer only humanizer links are read, on All every genre's. A link's
// genre is the pool's (a link the pool no longer has counts as the default
// genre, as it does everywhere else). The job remembers its genre, so it only
// carries on under the same one.
//
// ONE JOB, KEPT ON THE SERVER, SO A FAILURE COSTS NOTHING. The job (app_kv
// `served_scan_job`) fixes the window when it starts — `since` as asked, `until`
// the moment of the press — and owns a scan run. Every link read is written to
// that run as it goes, so whatever stops it (a timeout, a closed tab, a dropped
// connection, a deploy), pressing the button again with the same start time
// carries on with the links the run has NOT read, and reads none twice.
//
// A link TikTok will not answer for is retried once on the spot and otherwise
// left unread, not recorded: the next pass tries it again, and a link that
// stays unreadable (deleted, private) is counted and said, never fatal.

const JOB_KEY = 'served_scan_job'
const BUDGET_MS = 42_000
const CONCURRENCY = 4
const PER_REQUEST = 40
const TIKTOK = /tiktok\.com\/@[^/]+\/(?:video|photo)\/\d+/i

interface Job {
  /** ms since epoch; 0 = every link ever served. */
  since: number
  until: number
  /** '' = every genre. */
  genre: string
  runId: number
  startedAt: number
  finishedAt: number | null
  withOurs: number
}

async function readJob(): Promise<Job | null> {
  try {
    const j = JSON.parse((await getAppState(JOB_KEY)) || 'null')
    return j && typeof j.runId === 'number' ? (j as Job) : null
  } catch {
    return null
  }
}

async function urlsFor(since: number, until: number, genre: string): Promise<string[]> {
  const urls = (await getServedTiktokUrls(new Date(since), new Date(until))).filter((u) => TIKTOK.test(u))
  if (!genre) return urls
  const index = await getPoolGenreIndex()
  return urls.filter((u) => (index.get(u) ?? DEFAULT_GENRE) === genre)
}

/**
 * A JOB'S list, kept for the life of the instance. Its window is fixed when it
 * starts (since..until), so the list is the same on every one of its requests
 * — and it was being read out of the database again on each: 69,000 URLs,
 * 1,700 times over, for one full extraction.
 */
function jobUrls(job: { since: number; until: number; genre?: string }): Promise<string[]> {
  const g = job.genre ?? ''
  return cached(`servedUrls:${job.since}:${job.until}:${g}`, 60 * 60_000, () => urlsFor(job.since, job.until, g))
}

function sinceOf(v: unknown): number | null {
  if (v === '' || v === null || v === undefined || v === 0 || v === '0') return 0
  const n = typeof v === 'number' ? v : Date.parse(String(v))
  return Number.isFinite(n) && n >= 0 ? n : null
}

async function admin(): Promise<boolean> {
  const session = await auth.api.getSession({ headers: await headers() })
  return isAdminEmail(session?.user?.email)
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

// GET ?since=<iso|''> — how many served links that start time covers, and the
// unfinished job if there is one (so the page can offer to carry on).
export async function GET(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    const genre = await getAdminGenreScope()
    const job = await readJob()
    let jobInfo: (Job & { total: number; done: number; genreLabel: string }) | null = null
    if (job && !job.finishedAt) {
      const g = job.genre ?? ''
      const [urls, done] = await Promise.all([jobUrls(job), getScanRunUrlsTopUp(job.runId)])
      jobInfo = {
        ...job, genre: g, total: urls.length, done: urls.filter((u) => done.has(u)).length,
        genreLabel: g ? genreLabel(g) : 'all genres',
      }
    }
    const raw = req.nextUrl.searchParams.get('since')
    const since = raw === null ? null : sinceOf(raw)
    const total = since === null ? null : (await urlsFor(since, Date.now(), genre)).length
    return NextResponse.json({ job: jobInfo, total, genre, genreLabel: genre ? genreLabel(genre) : 'all genres' })
  } catch (e) {
    return NextResponse.json({ error: `Could not read the job: ${String(e)}` }, { status: 500 })
  }
}

// POST { since, fresh?, offset?, finish? } — read the next slice.
export async function POST(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = (await req.json().catch(() => ({}))) as {
    since?: unknown; fresh?: unknown; offset?: unknown; finish?: unknown
  }
  const since = sinceOf(body.since)
  if (since === null) return NextResponse.json({ error: 'That start time is not a date.' }, { status: 400 })
  const offset = Math.max(0, Number(body.offset) || 0)

  try {
    const genre = await getAdminGenreScope()
    let job = await readJob()
    const resumable =
      !!job && !job.finishedAt && job.since === since && (job.genre ?? '') === genre && !body.fresh
    if (!resumable) {
      const until = Date.now()
      const label =
        `${genre ? genreLabel(genre) : 'all genres'} · ` +
        (since
          ? `served since ${new Date(since).toISOString().slice(0, 16).replace('T', ' ')} UTC`
          : 'every served link')
      const runId = await startScanRun(`served|genre=${genre || 'all'}|since=${since}|until=${until}`, label)
      job = { since, until, genre, runId, startedAt: until, finishedAt: null, withOurs: 0 }
      await setAppState(JOB_KEY, JSON.stringify(job))
    }
    const j = job as Job

    const [urls, done] = await Promise.all([jobUrls(j), getScanRunUrlsTopUp(j.runId)])
    const total = urls.length
    const doneBefore = urls.filter((u) => done.has(u)).length

    // The page says the job is over (every link read, or the rest unreadable).
    if (body.finish) {
      j.finishedAt = Date.now()
      await setAppState(JOB_KEY, JSON.stringify(j))
      return NextResponse.json({ ok: true, total, done: doneBefore, finished: true, withOurs: j.withOurs })
    }

    // Walk forward from the offset, skipping what this job has read.
    const queue: string[] = []
    let cursor = Math.min(offset, total)
    while (cursor < total && queue.length < PER_REQUEST) {
      const u = urls[cursor]
      cursor++
      if (!done.has(u)) queue.push(u)
    }

    const deadline = Date.now() + BUDGET_MS
    let next = 0
    let tried = 0
    let unreadable = 0
    let withOurs = 0
    const batch: { url: string; readCount: number; ourCount: number; products: Record<string, number> }[] = []
    const worker = async () => {
      for (;;) {
        if (tried > 0 && Date.now() >= deadline) return
        const i = next++
        if (i >= queue.length) return
        tried++
        let r = await scanLink(queue[i]).catch(() => null)
        if ((!r || r.unresolved) && Date.now() < deadline) {
          // Once more, after a pause: most failed reads are TikTok being busy.
          await new Promise((res) => setTimeout(res, 1500))
          r = await scanLink(queue[i]).catch(() => null)
        }
        if (!r || r.unresolved) { unreadable++; continue }
        const read = r
        const saved = await stubborn(() => saveLinkScan({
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
        }).then(() => true))
        // Not saved is not read: it stays out of the run and is tried again.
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
    const recorded = batch.length === 0 ? true : await stubborn(() => recordScanRunBatch(j.runId, batch).then(() => true))
    if (recorded && withOurs > 0) {
      j.withOurs += withOurs
      await setAppState(JOB_KEY, JSON.stringify(j)).catch(() => {})
    }

    const reached = Math.min(next, queue.length)
    // Cut short by the deadline: come back to the first link not reached.
    const nextOffset = reached >= queue.length ? cursor : urls.indexOf(queue[reached])
    return NextResponse.json({
      ok: true,
      total,
      done: doneBefore + (recorded ? batch.length : 0),
      nextOffset,
      passEnd: nextOffset >= total,
      unreadable,
      withOurs: j.withOurs,
      since: j.since,
      until: j.until,
      resumed: resumable,
      finished: false,
    })
  } catch (e) {
    return NextResponse.json({ error: `Extract failed: ${String(e)}` }, { status: 500 })
  }
}
