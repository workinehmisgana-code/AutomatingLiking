// Hourly harvest: pull new videos from the channels worth watching, and sort
// them without asking anyone.
//
// WHICH PLATFORMS
// Whichever the admin has left switched on, per platform, on the Links page.
// Off means the harvest never visits that platform's channels at all — no
// listing fetch, no staging, no merge. Nothing else about the platform changes:
// its links stay in the pool and keep being served, and its own hourly and
// retirement switches are untouched. The switch is read on every slice, so it
// takes effect on the next tick rather than the next deploy.
//
// WHICH CHANNELS
// Of those platforms, the ones whose links mostly SURVIVE: at least
// HARVEST_MIN_ACTIVE_PCT (50) per
// cent of everything we have ever held for that channel is still active rather
// than blocked. Channels below that line are left alone for a person to extract
// and filter by hand.
//
// An absolute bar, not a relative one. It used to be "the top half by rank
// score" — four percentiles blended — which always admits half the channels
// however bad they all are, and would keep harvesting from a channel whose
// every link had been blocked simply because the others were worse. Measured on
// the live pool: 1,138 of 5,448 channels clear 50%, and 3,993 sit at 0-9% —
// channels whose work has been thrown out almost in its entirety.
//
// rankChannels still decides the ORDER — it returns best-first — so the most
// promising of the eligible channels are visited first on each pass.
//
// WHAT HAPPENS TO WHAT IT FINDS
// Everything new is staged in verify_link first, exactly as the manual Extract
// button does. Then the titles are classified:
//
//   humanizer / AI-detector related  ->  merged straight into the pool
//   anything else, or NO TITLE       ->  left in the verify list for a person
//
// A missing title is deliberately NOT sent to the model. It would be guessing
// from an empty string, and the answer decides whether a link reaches real users
// without anyone seeing it. No title means a human looks.
//
// RESUMABLE
// One channel costs a listing fetch plus a detail fetch per new video, so a
// 60-second invocation covers a handful. The cursor into the ranked list is
// stored, and each run picks up where the last stopped and wraps around.

import { rankChannels } from './channelRank'
import { fetchChannelVideos, fetchVideoDetail, tiktokPostedDate } from './linkStats'
import { classifyRelatedByGenre, type Item } from './titleClassify'
import { mergeVerifyLinks } from './verifyMerge'
import { urlsMatchingSpecs } from './autoMerge'
import { loadVideosJson } from './videos'
import {
  saveVerifyLinks,
  getAllVerifyLinkUrls,
  getBlockedUrls,
  getAppState,
  setAppState,
  getHarvestPlatforms,
} from './db'
import { CHANNEL_SITE_PLATFORMS, DEFAULT_GENRE, GENRES } from './config'

/**
 * The share of a channel's links that must still be active for the automatic
 * harvest to take it. Below this, the channel is a person's job.
 *
 * "Active" is measured against every link we have ever held for the channel,
 * blocked ones included, even those long gone from the pool — a channel is not
 * rehabilitated by its bad links being deleted.
 */
export const HARVEST_MIN_ACTIVE_PCT = 50


/** Where the last run stopped, so the next one carries on. */
const CURSOR_KEY = 'channel_harvest_cursor'
/** The last run's summary, for the admin page and for "has this ever run?". */
const LAST_RUN_KEY = 'channel_harvest_last'
/** Whether the harvest's title check is working — see ClassifyStatus. */
const CLASSIFY_STATUS_KEY = 'channel_harvest_classify_status'

/**
 * THE TITLE CHECK'S HEALTH, kept apart from the last slice's summary.
 *
 * A slice that finds nothing new classifies nothing, so its summary cannot
 * say whether the check works — and the next empty slice would overwrite a
 * failure with a clean record. This is written only when titles were actually
 * judged: a failure records when it started and how many links it has left
 * unsorted since, a success clears it. The Links to verify page shows it.
 */
export interface ClassifyStatus {
  ok: boolean
  /** When the check last ran (either way). */
  at: string
  /** Failing: the error, the first failure, and links left unsorted since. */
  error?: string
  since?: string
  unsorted?: number
}

export async function getClassifyStatus(): Promise<ClassifyStatus | null> {
  const raw = await getAppState(CLASSIFY_STATUS_KEY).catch(() => null)
  if (!raw) return null
  try {
    return JSON.parse(raw) as ClassifyStatus
  } catch {
    return null
  }
}

export async function recordClassify(error: string, judged: number): Promise<void> {
  const now = new Date().toISOString()
  if (!error) {
    await setAppState(CLASSIFY_STATUS_KEY, JSON.stringify({ ok: true, at: now })).catch(() => {})
    return
  }
  const prev = await getClassifyStatus()
  const failing = prev && !prev.ok
  const next: ClassifyStatus = {
    ok: false,
    at: now,
    error,
    since: failing ? prev.since ?? now : now,
    unsorted: (failing ? prev.unsorted ?? 0 : 0) + judged,
  }
  await setAppState(CLASSIFY_STATUS_KEY, JSON.stringify(next)).catch(() => {})
}

/** Channel listings fetched at once. */
const CHANNEL_CONCURRENCY = 4
/** Detail fetches per new video, within one channel. */
const DETAIL_CONCURRENCY = 4

export interface HarvestResult {
  /** Channels above the score threshold, in rank order. */
  eligible: number
  /** Channels skipped because their platform's harvest switch is off. */
  offPlatform: number
  /** The platforms currently switched on, for the admin panel to report. */
  platforms: string[]
  /** Channels actually looked at this run. */
  checked: number
  /** Videos we had never seen before. */
  found: number
  /** Of those, judged humanizer-related and merged into the pool. */
  merged: number
  /** Left in the verify list for a person: unrelated, or no title to judge. */
  staged: number
  /** Staged because there was no title at all. */
  untitled: number
  /** Channels whose listing came back empty. */
  failed: number
  /**
   * Staged links merged because their channel meets the genre's auto-merge
   * spec (lib/autoMerge.ts) — new ones and ones waiting from before alike,
   * with no related check.
   */
  specMerged: number
  /**
   * Why the title check could not run, when it could not ('' = it ran).
   *
   * It used to fail in silence: an error read as "nothing is related", so every
   * new link went to the verify list and nothing was merged — for days, with a
   * summary that looked like a strict classifier rather than a broken one (an
   * invalid GEMINI_API_KEY did exactly this).
   */
  classifyError: string
  /** Where the next run starts. */
  nextCursor: number
  /** True when this run wrapped past the end of the list. */
  wrapped: boolean
}

export interface LastRun extends HarvestResult {
  at: string
  ms: number
}

export async function getLastHarvest(): Promise<LastRun | null> {
  const raw = await getAppState(LAST_RUN_KEY).catch(() => null)
  if (!raw) return null
  try {
    return JSON.parse(raw) as LastRun
  } catch {
    return null
  }
}

/**
 * Run one slice of the harvest.
 *
 * `deadline` is an epoch-ms cutoff: no new channel is started past it, so the
 * caller always gets an answer inside its own time limit.
 */
export async function harvestOnce(deadline: number): Promise<HarvestResult> {
  const [ranked, shared] = await Promise.all([
    rankChannels(),
    getHarvestPlatforms().catch(() => new Set<string>()),
  ])
  // Each genre's own switches where it has them (Settings → Link limits, genre switch
  // on); a genre without its own follows the shared ones.
  const onByGenre = new Map<string, Set<string>>()
  for (const g of GENRES) {
    onByGenre.set(g, await getHarvestPlatforms(g).catch(() => shared))
  }
  const on = new Set<string>(shared)
  Array.from(onByGenre.values()).forEach((s) => s.forEach((p) => on.add(p)))

  // A channel belongs to a SITE while every switch is per click platform, and
  // for YouTube those are not the same thing: one channel's uploads are Shorts
  // and ordinary videos both, and which a new upload is cannot be known before
  // it is fetched. So a site is on while any of its click platforms is.
  const siteIsOn = (site: string, genre: string) =>
    (CHANNEL_SITE_PLATFORMS[site] ?? []).some((p) => (onByGenre.get(genre) ?? shared).has(p))

  // rankChannels returns best-first, so filtering keeps that order: the most
  // promising eligible channel is visited first on each pass.
  //
  // A null ratio means the channel has neither an active nor a blocked link —
  // nothing to judge it on — and it is excluded rather than assumed good.
  //
  // WITH ONE EXCEPTION: a channel somebody added by hand that we hold no links
  // from. It has no ratio for the same reason it has no anything — we have
  // never scraped it — so the rule above would leave it out for ever, which is
  // the opposite of what adding it meant. A person typing a handle in is a
  // better reason to visit a channel than 50% of its links surviving. It stops
  // being an exception the moment its first links land, because then it has a
  // ratio like everyone else.
  const qualified = ranked.filter(
    (c) => (c.added && c.links === 0) || (c.activePct !== null && c.activePct >= HARVEST_MIN_ACTIVE_PCT)
  )
  const eligible = qualified.filter((c) => siteIsOn(c.platform, c.genre ?? DEFAULT_GENRE))
  const platforms = Array.from(on).sort()

  const empty: HarvestResult = {
    eligible: eligible.length,
    offPlatform: qualified.length - eligible.length,
    platforms,
    checked: 0,
    found: 0,
    merged: 0,
    staged: 0,
    untitled: 0,
    failed: 0,
    specMerged: 0,
    classifyError: '',
    nextCursor: 0,
    wrapped: false,
  }

  // THE AUTO-MERGE SPECS. Every staged link of a channel meeting its genre's
  // spec, whether staged by this pass, an earlier one or the Extract button.
  // Read here, once, because the ranking is already in hand.
  const spec = await urlsMatchingSpecs(ranked).catch(() => ({ urls: [] as string[] }))
  const specUrls = new Set(spec.urls)
  /** Merge just the spec's links, for the passes that find nothing new. */
  const specOnly = async (): Promise<number> => {
    if (specUrls.size === 0) return 0
    const r = await mergeVerifyLinks({ urls: Array.from(specUrls) }).catch(() => null)
    return r?.added ?? 0
  }

  if (eligible.length === 0) return { ...empty, specMerged: await specOnly() }

  const cursorRaw = Number(await getAppState(CURSOR_KEY).catch(() => null))
  let cursor = Number.isFinite(cursorRaw) && cursorRaw > 0 ? Math.floor(cursorRaw) : 0
  if (cursor >= eligible.length) cursor = 0

  // Everything we already know about, by video id. Matching on the numeric id
  // rather than the URL: the same video appears with and without query strings,
  // and as /video/ or /photo/.
  const [videos, staged, blocked] = await Promise.all([
    loadVideosJson().catch(() => []),
    getAllVerifyLinkUrls().catch(() => [] as string[]),
    getBlockedUrls().catch(() => [] as string[]),
  ])
  const known = new Set<string>()
  const add = (u: string) => {
    const m = u.match(/\/(?:video|photo)\/(\d+)/)
    if (m) known.add(m[1])
  }
  for (const v of videos) add(String((v as { url?: unknown }).url ?? ''))
  for (const u of staged) add(u)
  for (const u of blocked) add(u)

  // THE CHANNEL'S GENRE, so the rows it stages carry one and the marker below
  // asks the right question about them. Without it every harvested link was
  // staged as the default and then judged against the humanizer definition —
  // which marks a website channel's whole output unrelated and blocks it.
  const genreOfChannel = new Map<string, string>()
  for (const c of ranked) genreOfChannel.set(c.handle.toLowerCase(), c.genre)

  const rows: Parameters<typeof saveVerifyLinks>[0] = []
  let checked = 0
  let failed = 0
  let next = cursor
  let wrapped = false

  const worker = async () => {
    for (;;) {
      if (Date.now() >= deadline) return
      const i = next++
      if (i >= eligible.length) return
      const handle = eligible[i].handle
      checked = Math.max(checked, i - cursor + 1)
      const listed = await fetchChannelVideos(handle)
      if (listed.length === 0) {
        failed++
        continue
      }
      const fresh = listed.filter((v) => !known.has(v.id))
      for (let k = 0; k < fresh.length; k += DETAIL_CONCURRENCY) {
        if (Date.now() >= deadline) return
        const chunk = fresh.slice(k, k + DETAIL_CONCURRENCY)
        const details = await Promise.all(chunk.map((v) => fetchVideoDetail(v.url)))
        details.forEach((d, n) => {
          const v = chunk[n]
          // Claim the id even on a detail failure, so two channels sharing a
          // repost cannot stage it twice in one pass.
          if (known.has(v.id)) return
          known.add(v.id)
          rows.push({
            url: v.url,
            account: d?.account || handle,
            view_count: d?.views ?? v.views ?? 0,
            heart_count: d?.hearts ?? 0,
            comment_count: d?.comments ?? 0,
            share_count: d?.shares ?? 0,
            // From the id when the detail page gave none — see tiktokPostedDate.
            posted_date: d?.postedDate || tiktokPostedDate(v.id),
            title: d?.title || v.title || '',
            bio: d?.bio || v.bio || '',
            genre: genreOfChannel.get(String(handle).toLowerCase()) ?? DEFAULT_GENRE,
          })
        })
      }
    }
  }
  await Promise.all(Array.from({ length: CHANNEL_CONCURRENCY }, worker))

  const reached = Math.min(next, eligible.length)
  let nextCursor = reached
  if (nextCursor >= eligible.length) {
    nextCursor = 0
    wrapped = true
  }

  if (rows.length === 0) {
    await setAppState(CURSOR_KEY, String(nextCursor)).catch(() => {})
    return { ...empty, checked: reached - cursor, failed, nextCursor, wrapped, specMerged: await specOnly() }
  }

  // Stage everything first, exactly as the manual button does, so a crash
  // between here and the merge leaves the links waiting rather than lost.
  await saveVerifyLinks(rows)

  // Only titled links can be judged. An untitled one goes to a person — asking
  // a model to classify an empty string and then merging on its answer would put
  // links in front of users that nobody ever read.
  const titled: (Item & { genre?: string })[] = rows
    .filter((r) => String(r.title ?? '').trim())
    .map((r) => ({
      url: String(r.url),
      title: String(r.title),
      genre: String((r as { genre?: unknown }).genre ?? ''),
      bio: String((r as { bio?: unknown }).bio ?? ''),
    }))
  const untitled = rows.length - titled.length

  let related: string[] = []
  let classifyError = ''
  if (titled.length > 0) {
    // Each link judged against its own genre: one harvest pass can cover
    // channels of several genres, and one question would bin the others.
    // A FAILED check leaves every link staged for a person — safe — but says so.
    related = await classifyRelatedByGenre(titled).catch((e) => {
      classifyError = String(e instanceof Error ? e.message : e).slice(0, 300)
      console.error('[harvest] title check failed:', classifyError)
      return [] as string[]
    })
    await recordClassify(classifyError, titled.length)
  }

  // ONE MERGE for both reasons: the pool file is rewritten once per pass.
  // This pass's new rows were staged above, so the spec's links are re-read to
  // include any of them whose channel meets a spec.
  const fresh = await urlsMatchingSpecs(ranked).catch(() => ({ urls: [] as string[] }))
  fresh.urls.forEach((u) => specUrls.add(u))
  const relatedSet = new Set(related)
  const bySpec = Array.from(specUrls).filter((u) => !relatedSet.has(u))
  let merged = 0
  let specMerged = 0
  if (related.length > 0 || bySpec.length > 0) {
    const res = await mergeVerifyLinks({ urls: [...related, ...bySpec] }).catch(() => null)
    const added = res?.added ?? 0
    // Attributed in proportion: the merge reports one total for the batch.
    const total = related.length + bySpec.length
    specMerged = total ? Math.round((added * bySpec.length) / total) : 0
    merged = added - specMerged
  }

  await setAppState(CURSOR_KEY, String(nextCursor)).catch(() => {})

  return {
    eligible: eligible.length,
    offPlatform: qualified.length - eligible.length,
    platforms,
    checked: reached - cursor,
    found: rows.length,
    merged,
    staged: rows.length - merged,
    untitled,
    failed,
    specMerged,
    classifyError,
    nextCursor,
    wrapped,
  }
}

/** Run a slice and record what happened. */
export async function runHarvest(deadline: number): Promise<LastRun> {
  const t0 = Date.now()
  const r = await harvestOnce(deadline)
  const record: LastRun = { ...r, at: new Date().toISOString(), ms: Date.now() - t0 }
  await setAppState(LAST_RUN_KEY, JSON.stringify(record)).catch(() => {})
  return record
}
