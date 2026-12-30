// Live engagement counts from TikTok's embed page.
//
// https://www.tiktok.com/embed/v2/<videoId> renders a __FRONTITY_CONNECT_STATE__
// script tag holding videoData.itemInfos — diggCount (likes), playCount (views),
// commentCount. It is a plain HTTP GET: no browser, no login, no API key, which
// is why the bio backfill uses the same page.
//
// The counts are stored in the link_stat table rather than written back into
// videos.json, so refreshing a batch is a handful of upserts instead of a 24 MB
// blob rewrite. They are overlaid onto the pool wherever it is read.

import type { LinkStat } from './db'

const STATE_RE = /<script[^>]*id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'

// Instagram serves the embed's media data only to a crawler; as a browser the
// same URL returns the page with everything stripped out.
const CRAWLER_UA = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)'

/** The numeric video id in a TikTok URL, or null for anything else. */
export function tiktokVideoId(url: string): string | null {
  const m = url.match(/tiktok\.com\/@[^/]+\/(?:video|photo)\/(\d+)/i)
  return m?.[1] ?? null
}

/**
 * First numeric value stored under `key`, anywhere in the embed state.
 *
 * The blob's shape has changed before (itemInfos has lived at different depths),
 * so this walks rather than indexing a fixed path. Depth-capped because the
 * state is large and deeply self-referential in places.
 */
function findNumber(node: unknown, key: string, depth = 0): number | null {
  if (depth > 12 || node === null || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const v of node) {
      const r = findNumber(v, key, depth + 1)
      if (r !== null) return r
    }
    return null
  }
  const obj = node as Record<string, unknown>
  const direct = obj[key]
  if (typeof direct === 'number' && Number.isFinite(direct) && direct >= 0) return direct
  // Counts are sometimes serialised as strings.
  if (typeof direct === 'string' && /^\d+$/.test(direct)) return Number(direct)
  for (const v of Object.values(obj)) {
    const r = findNumber(v, key, depth + 1)
    if (r !== null) return r
  }
  return null
}

export interface FetchedStat {
  url: string
  hearts: number | null
  views: number | null
  // True for a TikTok "photo mode" post (an image carousel, not a video). Null
  // when the embed could not be read, so an unreadable link never overwrites a
  // known answer. Read from the same response as the counts — no extra request.
  isPhoto: boolean | null
  /** Video length in seconds. Null for photo posts and anything unreadable. */
  duration?: number | null
}

/**
 * Is this embed state a photo post?
 *
 * A photo post carries videoData.imagePostInfo.displayImages and an empty video
 * (urls: [], duration: 0); a real video has a populated video block. TikTok
 * serves photo posts under /video/<id> in search results and only rewrites the
 * URL to /photo/<id> in the browser, so the URL alone cannot tell them apart.
 *
 * BOTH answers need positive evidence. The embed for a deleted, private or
 * region-blocked post still returns HTTP 200 with the full page shape — a
 * videoData block whose imagePostInfo is null, whose video is
 * {urls: [], duration: 0}, and whose counts are all zero. This used to read as
 * "there is a videoData block and no images, therefore a video", which states a
 * fact we do not have. Those come back null now, which is what null is for:
 * unknown, so the next refresh tries again instead of leaving a guess in place.
 */
function isPhotoPost(state: unknown): boolean | null {
  const images = (findNode(state, 'imagePostInfo') as { displayImages?: unknown } | null)
    ?.displayImages
  if (Array.isArray(images) && images.length > 0) return true

  // A real video names at least one playback URL or a non-zero duration. An
  // empty video block is the deleted-post stub, not evidence of a video.
  const video = findNode(state, 'video') as
    | { urls?: unknown; videoMeta?: { duration?: unknown } }
    | null
    | undefined
  const urls = Array.isArray(video?.urls) ? video.urls.length : 0
  const duration = Number(video?.videoMeta?.duration ?? 0)
  if (urls > 0 || (Number.isFinite(duration) && duration > 0)) return false

  return null
}

/** First value stored under `key` anywhere in the state, or undefined. */
function findNode(node: unknown, key: string, depth = 0): unknown {
  if (depth > 12 || node === null || typeof node !== 'object') return undefined
  if (Array.isArray(node)) {
    for (const v of node) {
      const r = findNode(v, key, depth + 1)
      if (r !== undefined) return r
    }
    return undefined
  }
  const obj = node as Record<string, unknown>
  if (key in obj) return obj[key]
  for (const v of Object.values(obj)) {
    const r = findNode(v, key, depth + 1)
    if (r !== undefined) return r
  }
  return undefined
}

/**
 * Fetch one link's counts. Never throws — a failure is reported as nulls so a
 * single dead video can't abort a batch. Returning nulls also means the upsert
 * leaves any previously-stored value untouched.
 */
/** The shortcode in an Instagram post URL — /p/, /reel/ and /tv/ all carry one. */
export function instagramShortcode(url: string): string | null {
  return url.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reel|tv)\/([A-Za-z0-9_-]+)/i)?.[1] ?? null
}

/**
 * One Instagram post's counts and whether it is a video.
 *
 * INSTAGRAM'S URL SAYS NOTHING. /p/ is the generic permalink and serves single
 * images, carousels AND reels alike; only /reel/ is video-specific, and a reel
 * is reachable at /p/<code>/ too. Every Instagram link in this pool is a /p/
 * link, so guessing from the path classified all of them as photos — including
 * 45-second reels.
 *
 * www.instagram.com/p/<code>/embed/ answers it without a login, but only for a
 * crawler User-Agent: fetched as a browser the same page comes back with the
 * media data stripped out. Its JSON is escaped inside a script string, so keys
 * appear as \"is_video\" — hence the optional backslashes in every pattern.
 */
export async function fetchInstagramStat(url: string, timeoutMs = 12000): Promise<FetchedStat> {
  const code = instagramShortcode(url)
  if (!code) return { url, hearts: null, views: null, isPhoto: null }
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(`https://www.instagram.com/p/${code}/embed/`, {
      headers: { 'User-Agent': CRAWLER_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: ctl.signal,
      cache: 'no-store',
    })
    if (!res.ok) return { url, hearts: null, views: null, isPhoto: null }
    const html = await res.text()
    // BS matches an optional backslash: the embed's JSON lives inside a script
    // string, so its keys appear as \"is_video\" rather than "is_video".
    const BS = '\\\\?'
    const num = (key: string): number | null => {
      const m = html.match(new RegExp(`${BS}"${key}${BS}":\\s*(\\d+)`))
      const n = m ? Number(m[1]) : NaN
      return Number.isFinite(n) ? n : null
    }
    // __typename is the most direct statement: GraphVideo / GraphImage /
    // GraphSidecar (a carousel, which counts as a photo post). is_video backs
    // it up when the typename is missing.
    const typename =
      html.match(new RegExp(`${BS}"__typename${BS}":\\s*${BS}"(Graph[A-Za-z]+)`))?.[1] ?? null
    const videoRe = (v: string) => new RegExp(`${BS}"is_video${BS}":\\s*${v}`).test(html)
    const isVideoFlag = videoRe('true') ? true : videoRe('false') ? false : null
    let isPhoto: boolean | null = null
    if (typename === 'GraphVideo') isPhoto = false
    else if (typename === 'GraphImage' || typename === 'GraphSidecar') isPhoto = true
    else if (isVideoFlag !== null) isPhoto = !isVideoFlag
    return {
      url,
      // Instagram exposes the like count on the embed as edge_liked_by.count.
      hearts: num('count'),
      views: num('video_view_count'),
      isPhoto,
    }
  } catch {
    return { url, hearts: null, views: null, isPhoto: null }
  } finally {
    clearTimeout(timer)
  }
}

// ── The video's own page: counts, kind and LENGTH ────────────────────────────
//
// https://www.tiktok.com/embed/v2/<id> used to carry the counts in a
// __FRONTITY_CONNECT_STATE__ block. It no longer does (2026-12-30: a 40 KB page
// with only a player shell — which is why link_stat stopped updating in
// October). The video's own page does carry them, in
// __UNIVERSAL_DATA_FOR_REHYDRATION__ → webapp.video-detail.itemInfo.itemStruct:
//
//   video.duration   length in SECONDS (exact; a photo post has none)
//   imagePost        present on a photo-mode post
//   stats            diggCount / playCount / commentCount / shareCount
//
// A removed or private post answers 200 with statusCode 10204 and no itemStruct,
// and a bot challenge is a ~1.5 KB page with no state at all. Neither says
// anything about the post's length, so both come back as nulls.
const UNIVERSAL_RE =
  /<script[^>]*id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/

export interface PageInfo {
  hearts: number | null
  views: number | null
  isPhoto: boolean | null
  /** Seconds; null for a photo post or an unreadable page. */
  duration: number | null
  /** TikTok answered "item doesn't exist" (10204): deleted, private or blocked. */
  gone: boolean
  /** The rest of what the verify list wants about a new link. */
  account: string
  title: string
  bio: string
  comments: number | null
  shares: number | null
  /** Seconds since epoch, or null. */
  createdAt: number | null
}

/** The numbers in a video page's HTML, or null when the page has no state in it. */
const EMPTY_PAGE: PageInfo = {
  hearts: null, views: null, isPhoto: null, duration: null, gone: false,
  account: '', title: '', bio: '', comments: null, shares: null, createdAt: null,
}

export function parseVideoPage(html: string): PageInfo | null {
  const m = UNIVERSAL_RE.exec(html)
  if (!m) return null
  let scope: Record<string, unknown>
  try {
    scope = (JSON.parse(m[1]) as { __DEFAULT_SCOPE__?: Record<string, unknown> }).__DEFAULT_SCOPE__ ?? {}
  } catch {
    return null
  }
  const detail = (scope['webapp.video-detail'] ?? {}) as {
    statusCode?: number
    itemInfo?: { itemStruct?: Record<string, unknown> }
  }
  const item = detail.itemInfo?.itemStruct
  if (!item) {
    return { ...EMPTY_PAGE, gone: detail.statusCode === 10204 }
  }
  const video = (item.video ?? {}) as { duration?: unknown }
  const stats = (item.stats ?? {}) as Record<string, unknown>
  const num = (v: unknown): number | null => {
    const n = typeof v === 'string' && /^\d+$/.test(v) ? Number(v) : v
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
  }
  const seconds = num(video.duration)
  const photo = item.imagePost != null
  const author = (item.author ?? {}) as Record<string, unknown>
  const text = (v: unknown): string => (typeof v === 'string' ? v : '')
  return {
    account: text(author.uniqueId),
    title: text(item.desc),
    bio: text(author.signature),
    comments: num(stats.commentCount),
    shares: num(stats.shareCount),
    createdAt: num(item.createTime),
    hearts: num(stats.diggCount),
    views: num(stats.playCount),
    // Positive evidence either way, as isPhotoPost wants: images, or a length.
    isPhoto: photo ? true : seconds !== null && seconds > 0 ? false : null,
    duration: photo ? null : seconds !== null && seconds > 0 ? seconds : null,
    gone: false,
  }
}

// THE USER-AGENT MATTERS HERE. Node's TLS handshake is not Chrome's, and TikTok
// compares the two: a UA claiming the full Chrome string (with "(KHTML, like
// Gecko)") from a non-Chrome handshake is answered with a 1.5 KB challenge page,
// while this plainer one is served the page (measured 2026-12-30, same video,
// same IP: full string → challenge, this → 457 KB with the state). If the length
// ever stops arriving, look at the response size first.
const PAGE_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/148.0.0.0 Safari/537.36'

/** Fetch one TikTok video page and read it. Null when it could not be read. */
export async function fetchVideoPage(url: string, timeoutMs = 15000): Promise<PageInfo | null> {
  const handle = url.match(/tiktok\.com\/(@[^/?#]+)\/(?:video|photo)\/(\d+)/i)
  if (!handle) return null
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(`https://www.tiktok.com/${handle[1]}/video/${handle[2]}`, {
      headers: { 'User-Agent': PAGE_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: ctl.signal,
      cache: 'no-store',
    })
    if (!res.ok) return null
    return parseVideoPage(await res.text())
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function fetchStat(url: string, timeoutMs = 12000): Promise<FetchedStat> {
  if (instagramShortcode(url)) return fetchInstagramStat(url, timeoutMs)
  const none = { url, hearts: null, views: null, isPhoto: null, duration: null }
  if (!tiktokVideoId(url)) return none
  const p = await fetchVideoPage(url, timeoutMs)
  if (!p) return none
  return { url, hearts: p.hearts, views: p.views, isPhoto: p.isPhoto, duration: p.duration }
}

/**
 * Fetch a list with a fixed number of workers in flight.
 *
 * `deadline` (epoch ms) stops the pass early and returns what finished, so the
 * route can always answer inside its own time budget instead of being killed
 * mid-write. Whatever was not reached is simply picked up by the next batch.
 */
export async function fetchStats(
  urls: string[],
  concurrency: number,
  deadline: number
): Promise<{ stats: FetchedStat[]; consumed: number }> {
  const stats: FetchedStat[] = []
  let next = 0
  let consumed = 0
  const worker = async () => {
    for (;;) {
      if (Date.now() >= deadline) return
      const i = next++
      if (i >= urls.length) return
      const s = await fetchStat(urls[i])
      consumed = Math.max(consumed, i + 1)
      stats.push(s)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker))
  return { stats, consumed }
}

// ── Is the link still there? ────────────────────────────────────────────────
//
// THREE ANSWERS, not two. "alive" and "broken" are both claims about the post;
// "unknown" is the honest answer when we could not find out, and it has to stay
// separate or a rate limit becomes a mass deletion.
//
//   alive    the embed returned the post: a video with a playback URL or a
//            duration, or a photo post with images.
//   broken   the embed loaded and the post is NOT in it. A deleted, private or
//            region-blocked post still answers 200 with the whole page shape —
//            an empty video block, no images, every count zero. That shell is
//            the evidence; it is what a removed post looks like.
//   unknown  the request failed, timed out, was refused, or came back without
//            the state block at all. Says nothing about the post.
export type Liveness = 'alive' | 'broken' | 'unknown'

/**
 * Consecutive dead readings before a link is actually withheld from users.
 *
 * Two, not one. A single dead reading is a suspicion: the same empty response
 * comes back from a rate limit or a bad minute, and one bad sweep must not be
 * able to empty the pool. Any reading that answers clears the count, so only a
 * link that is dead on two separate passes is taken out.
 */
export const BROKEN_AFTER_MISSES = 2

export interface LivenessResult {
  url: string
  state: Liveness
  /** Short human reason, stored so the modal can say WHY. */
  reason: string
}

/** Is one link still served by its platform? */
export async function checkLiveness(url: string, timeoutMs = 12000): Promise<LivenessResult> {
  const ig = instagramShortcode(url)
  const tt = tiktokVideoId(url)
  if (!ig && !tt) return { url, state: 'unknown', reason: 'not a link we can check' }

  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    if (ig) {
      const res = await fetch(`https://www.instagram.com/p/${ig}/embed/`, {
        headers: { 'User-Agent': CRAWLER_UA, 'Accept-Language': 'en-US,en;q=0.9' },
        signal: ctl.signal,
        cache: 'no-store',
      })
      if (res.status === 404 || res.status === 410) {
        return { url, state: 'broken', reason: `instagram returned ${res.status}` }
      }
      if (!res.ok) return { url, state: 'unknown', reason: `instagram returned ${res.status}` }
      const html = await res.text()
      // The embed of a live post names its media; the embed of a removed one is
      // a stub with none of it. "Sorry, this page isn't available" is the other
      // shape Instagram serves for a deleted post.
      if (/\\?"__typename\\?":\s*\\?"Graph/.test(html) || /\\?"shortcode\\?":/.test(html)) {
        return { url, state: 'alive', reason: '' }
      }
      if (/isn'?t available|removed|Page Not Found/i.test(html)) {
        return { url, state: 'broken', reason: 'instagram says the page is gone' }
      }
      return { url, state: 'unknown', reason: 'instagram embed had no post data' }
    }

    // The video's own page (the embed no longer carries the post). Its three
    // answers are the same three as before: the post is in it (alive), the page
    // rendered and says the item does not exist (broken), or there is no readable
    // state — a challenge page, a bad response — which says nothing (unknown).
    const handle = url.match(/tiktok\.com\/(@[^/?#]+)\//i)?.[1]
    if (!handle) return { url, state: 'unknown', reason: 'no handle in the link' }
    const res = await fetch(`https://www.tiktok.com/${handle}/video/${tt}`, {
      headers: { 'User-Agent': PAGE_UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: ctl.signal,
      cache: 'no-store',
    })
    if (res.status === 404 || res.status === 410) {
      return { url, state: 'broken', reason: `tiktok returned ${res.status}` }
    }
    if (!res.ok) return { url, state: 'unknown', reason: `tiktok returned ${res.status}` }
    const page = parseVideoPage(await res.text())
    if (!page) return { url, state: 'unknown', reason: 'tiktok page did not render' }
    if (page.isPhoto === true || (page.duration ?? 0) > 0) return { url, state: 'alive', reason: '' }
    if (page.gone) return { url, state: 'broken', reason: 'deleted, private or region-blocked' }
    return { url, state: 'unknown', reason: 'tiktok page had no post and no verdict' }
  } catch (e) {
    const msg = String((e as Error)?.name === 'AbortError' ? 'timed out' : (e as Error)?.message)
    return { url, state: 'unknown', reason: msg.slice(0, 80) }
  } finally {
    clearTimeout(timer)
  }
}

/** Check many links at once, stopping at `deadline`. Mirrors fetchStats. */
export async function checkLivenessBatch(
  urls: string[],
  concurrency: number,
  deadline: number
): Promise<{ results: LivenessResult[]; consumed: number }> {
  const results: LivenessResult[] = []
  let next = 0
  let consumed = 0
  const worker = async () => {
    for (;;) {
      if (Date.now() >= deadline) return
      const i = next++
      if (i >= urls.length) return
      const r = await checkLiveness(urls[i])
      consumed = Math.max(consumed, i + 1)
      results.push(r)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, concurrency) }, worker))
  return { results, consumed }
}

/**
 * Overlay refreshed counts onto pool rows, in place. Returns how many changed.
 *
 * A refreshed heart count replaces BOTH heart_count and like_count: they are the
 * same measure (see lib/dateScore.ts), and like_count is what the links table
 * shows and what retireThreshold reads, so leaving it stale would show one number
 * and score another.
 */
export function overlayStats(
  rows: { url?: unknown; [k: string]: unknown }[],
  stats: Record<string, LinkStat>
): number {
  let n = 0
  for (const r of rows) {
    const s = stats[String(r.url ?? '')]
    if (!s) continue
    if (s.hearts !== null) {
      r.heart_count = s.hearts
      r.like_count = s.hearts
    }
    if (s.views !== null) r.view_count = s.views
    n++
  }
  return n
}

// ── Channel listing ──────────────────────────────────────────────────────────
// https://www.tiktok.com/embed/@<handle> renders the channel's most recent
// videos in its __FRONTITY_CONNECT_STATE__ (videoList: id, desc, playCount).
// The profile page proper is blocked to plain GETs — it returns a ~1.4 KB stub —
// so this embed page is the only browserless way to list a channel's videos.
//
// ROUGHLY A DOZEN IS THE CEILING (8–13 observed): count and cursor query params
// are accepted but ignored, so there is no paging. That is enough to catch up a
// channel that posted a handful since the last run; it cannot backfill a channel
// we have never scraped properly — that still needs scrape_channels.py.

const CHANNEL_STATE_RE =
  /<script[^>]*id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/

export interface ChannelVideo {
  id: string
  url: string
  title: string
  views: number | null
  /** The channel's bio, from the same listing (the same for every video). */
  bio?: string
}

/**
 * A TikTok video's upload date (YYYY-MM-DD), read from its id.
 *
 * The id's top 32 bits ARE the upload time in Unix seconds, so this needs no
 * fetch at all. It is how the verify list keeps a posted date now that the
 * per-video embed page (fetchVideoDetail) comes back as an empty shell: in
 * November 2026 TikTok moved its data client-side, every detail fetch returned
 * null, and every harvested link was staged with no posted date. '' when the
 * id does not decode to a plausible date.
 */
export function tiktokPostedDate(id: string): string {
  if (!/^\d{15,25}$/.test(id)) return ''
  try {
    const secs = Number(BigInt(id) >> BigInt(32))
    // TikTok began in 2016; nothing is posted in the future.
    if (secs < 1451606400 || secs > Date.now() / 1000 + 86400) return ''
    return new Date(secs * 1000).toISOString().slice(0, 10)
  } catch {
    return ''
  }
}

/**
 * Which sites we can list a channel's recent posts from, without a login.
 *
 * TIKTOK ONLY, and not for want of trying. Instagram has no unauthenticated
 * route to a profile's posts — measured on 2026-09-15 against real handles from
 * the pool:
 *
 *   /api/v1/users/web_profile_info/  HTTP 429, empty body
 *   /<handle>/?__a=1&__d=dis         HTTP 400
 *   /<handle>/ as a browser          HTTP 200, 626 KB of JS shell, no post codes
 *   /<handle>/ as facebookexternalhit HTTP 200, 727 KB, no post codes
 *
 * A single POST is readable (/p/<code>/embed/ — see fetchInstagramStat), which
 * is why link stats work for Instagram and listing does not: reading a post you
 * already know about is a different question from asking what a profile has
 * posted. YouTube is the same story for a different reason — a Shorts URL
 * carries no handle, so we do not even know whose channel to ask about.
 *
 * Exported so callers can SKIP those channels deliberately instead of spending
 * a request each to be told nothing. Returning [] for them made an unsupported
 * site indistinguishable from a dead channel, and a sweep of 535 Instagram
 * channels reported 535 failures.
 */
export const LISTABLE_SITES = new Set(['tiktok'])

/** Can this channel's recent posts be listed at all? */
export function canListChannel(site: string): boolean {
  return LISTABLE_SITES.has(String(site ?? '').toLowerCase())
}

/** What a channel listing attempt came back with. */
export interface ChannelListing {
  videos: ChannelVideo[]
  /**
   * TikTok refused the request rather than answering it.
   *
   * THE DISTINCTION THAT WAS MISSING. This function returned an empty array for
   * every kind of failure, and its own docstring called that fine because "a
   * channel that is gone, renamed or rate-limited must not abort a sweep". It
   * must not abort one — but a throttled channel is not an empty one, and
   * conflating them is why pressing Extract on two freshly added channels staged
   * nothing and reported them as having no new videos.
   *
   * TikTok answers a throttle with HTTP 503 and the body "overload-protect
   * triggered". Measured: three requests to /embed/@tiktok in twelve seconds
   * gave 503, 503, then 200 with the real page. So it is worth waiting for.
   */
  throttled: boolean
}

/** How long to wait before each retry of a throttled listing, in ms. */
const LISTING_BACKOFF_MS = [700, 1800, 4000]

/** HTTP codes that mean "ask again", not "there is nothing here". */
const RETRYABLE = new Set([429, 500, 502, 503, 504])

/**
 * The channel's ten most recent videos, newest first, with whether TikTok
 * refused to answer.
 *
 * Retries a refusal a few times with a growing wait — see ChannelListing.
 * Anything else (a gone channel, a renamed one, a page with no video list)
 * comes back as no videos and not throttled, which is the honest answer.
 *
 * TikTok only; see LISTABLE_SITES. Callers must check canListChannel() first,
 * or an Instagram channel looks exactly like a TikTok one that has vanished.
 */
export async function fetchChannelListing(
  handle: string,
  timeoutMs = 15000
): Promise<ChannelListing> {
  const clean = handle.replace(/^@/, '').trim()
  if (!/^[A-Za-z0-9._]{1,80}$/.test(clean)) return { videos: [], throttled: false }

  for (let attempt = 0; ; attempt++) {
    const got = await listOnce(clean, timeoutMs)
    if (!got.throttled || attempt >= LISTING_BACKOFF_MS.length) return got
    await new Promise((r) => setTimeout(r, LISTING_BACKOFF_MS[attempt]))
  }
}

/**
 * The channel's ten most recent videos, newest first. Empty on any failure.
 *
 * Kept for callers that only want the videos and have nothing useful to do with
 * a throttle. Anything that REPORTS a result to somebody should use
 * fetchChannelListing instead, so "TikTok would not answer" does not reach the
 * screen as "this channel has nothing new".
 */
export async function fetchChannelVideos(
  handle: string,
  timeoutMs = 15000
): Promise<ChannelVideo[]> {
  return (await fetchChannelListing(handle, timeoutMs)).videos
}

async function listOnce(clean: string, timeoutMs: number): Promise<ChannelListing> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(`https://www.tiktok.com/embed/@${clean}`, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
      signal: ctl.signal,
      cache: 'no-store',
    })
    if (!res.ok) return { videos: [], throttled: RETRYABLE.has(res.status) }
    const m = CHANNEL_STATE_RE.exec(await res.text())
    // A 200 with no state blob is the anti-bot shell, not an empty channel —
    // worth asking again for the same reason a 503 is.
    if (!m) return { videos: [], throttled: true }
    const state = JSON.parse(m[1]) as {
      source?: { data?: Record<string, { videoList?: unknown }> }
    }
    const data = state.source?.data ?? {}
    // The page keys its payload by its own path, so find it rather than guess.
    const key = Object.keys(data).find((k) => k.toLowerCase().startsWith('/embed/@'))
    const list = key ? data[key]?.videoList : null
    if (!Array.isArray(list)) return { videos: [], throttled: false }
    // The channel's bio rides along in the same payload.
    const info = (key ? (data[key] as { userInfo?: { signature?: unknown } })?.userInfo : null) ?? null
    const bio = typeof info?.signature === 'string' ? info.signature : ""

    const out: ChannelVideo[] = []
    for (const v of list) {
      const row = v as { id?: unknown; desc?: unknown; playCount?: unknown }
      const id = String(row.id ?? '')
      if (!/^\d{15,25}$/.test(id)) continue
      const views = Number(row.playCount)
      out.push({
        id,
        url: `https://www.tiktok.com/@${clean}/video/${id}`,
        title: typeof row.desc === 'string' ? row.desc : '',
        views: Number.isFinite(views) && views >= 0 ? views : null,
        bio,
      })
    }
    return { videos: out, throttled: false }
  } catch {
    // A timeout or a dropped connection is worth one more go.
    return { videos: [], throttled: true }
  } finally {
    clearTimeout(timer)
  }
}

export interface VideoDetail {
  url: string
  account: string
  title: string
  bio: string
  hearts: number | null
  views: number | null
  comments: number | null
  shares: number | null
  /** Real posted date as YYYY-MM-DD, from createTime — not a relative string. */
  postedDate: string
}

/**
 * Everything the verify list wants about one video, from its embed page.
 *
 * This is the same page fetchStat reads, so a new link arrives with its real
 * like/view/comment/share counts, its caption, its channel's bio, and an EXACT
 * posted date — none of the "5-19" ambiguity the search scraper produces.
 */
export async function fetchVideoDetail(
  url: string,
  timeoutMs = 15000
): Promise<VideoDetail | null> {
  const p = await fetchVideoPage(url, timeoutMs)
  // A removed or unreadable post has nothing to list; the caller already treats
  // null as "skip this one".
  if (!p || p.gone || (p.isPhoto === null && p.hearts === null && !p.account)) return null
  return {
    url,
    account: p.account,
    title: p.title,
    bio: p.bio,
    hearts: p.hearts,
    views: p.views,
    comments: p.comments,
    shares: p.shares,
    // createTime is seconds since epoch; the verify table stores a date string.
    postedDate: p.createdAt ? new Date(p.createdAt * 1000).toISOString().slice(0, 10) : '',
  }
}

/** First string value stored under `key`, anywhere in the state. */
function findString(node: unknown, key: string, depth = 0): string | null {
  if (depth > 12 || node === null || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const v of node) {
      const r = findString(v, key, depth + 1)
      if (r !== null) return r
    }
    return null
  }
  const obj = node as Record<string, unknown>
  if (typeof obj[key] === 'string') return obj[key] as string
  for (const v of Object.values(obj)) {
    const r = findString(v, key, depth + 1)
    if (r !== null) return r
  }
  return null
}

// ── Reading a video's comments ───────────────────────────────────────────────
// https://www.tiktok.com/api/comment/list/?aweme_id=<id>&count=50&cursor=0&aid=1988
// answers a PLAIN GET with the comment list — text, author handle, likes, time.
// No browser, no login, and (unlike /api/post/item_list) no signed parameters.
//
// It is SLOW compared with the embed page: 1–5s per video, occasionally ~19s,
// and concurrency does not help much. Fine for checking one user's handful of
// links; useless for sweeping the pool.

/**
 * Resolve a vt.tiktok.com / vm.tiktok.com share link to its canonical URL.
 *
 * This matters more than it looks: users submit their proof links from the
 * TikTok APP, which produces short links exclusively — every one of the 298
 * sample URLs on record is a vt.tiktok.com link. Without this the video id
 * cannot be read and verification silently checks nothing at all.
 *
 * Returns the input unchanged when it is already canonical or cannot resolve.
 */
export async function resolveShortLink(url: string, timeoutMs = 20000): Promise<string> {
  if (!/\/\/(?:vt|vm)\.tiktok\.com\//i.test(url)) return url
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    // `redirect: 'follow'` and read res.url — a HEAD with manual redirect works
    // too, but following lets one call cope with a chain of hops.
    const res = await fetch(url, {
      method: 'GET',
      headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' },
      redirect: 'follow',
      signal: ctl.signal,
      cache: 'no-store',
    })
    const final = res.url || url
    // Strip TikTok's share tracking params so the result is a clean video URL.
    return tiktokVideoId(final) ? final.split('?')[0] : url
  } catch {
    return url
  } finally {
    clearTimeout(timer)
  }
}

export interface VideoComment {
  /** Commenter's @handle, lowercased, without the '@'. */
  username: string
  text: string
  likes: number
  /**
   * The commenter's numeric TikTok account id.
   *
   * Worth carrying because it is the ONLY place this number is obtainable: the
   * embed page, the full profile page, oEmbed and /api/user/detail all withhold
   * it, and it is a snowflake — its top 32 bits are the second the account was
   * created. See accountCreatedAt in lib/tiktokId.
   */
  uid: string
  /**
   * When the comment was POSTED, as ISO, or null when TikTok did not say.
   *
   * It is in `create_time` on every comment object, a unix timestamp, and it has
   * been in the bytes we already fetch all along — the parse simply threw it
   * away with the other forty fields. It costs no extra request.
   *
   * Worth having because every date we had until now was OUR clock: when a scan
   * happened to read the link. "Comments from the last 30 days" could only mean
   * "links we looked at in the last 30 days", which is a different question and
   * quietly the wrong one.
   */
  postedAt: string | null
}

export interface CommentRead {
  comments: VideoComment[]
  /** What TikTok says the video has, or null when we never got an answer. */
  total: number | null
  /** True when we read every comment TikTok reports. */
  complete: boolean
  /** The share link could not be resolved to a video at all. */
  unresolved: boolean
  /**
   * TikTok said there were no more top-level pages (as opposed to the read
   * stopping on a page limit, an error or a throttled empty reply). Every
   * top-level comment was read — replies are not in the list either way.
   */
  exhausted?: boolean
}

/**
 * Comments on one video, with enough metadata to judge the result.
 *
 * The extra fields exist because ABSENCE is the risky answer here: a video with
 * 540 comments returns 150 in three pages, so "their name isn't in what we read"
 * is not "they didn't comment". A caller deciding whether someone gets paid has
 * to be able to tell a complete read from a partial one, and both from a link
 * that never resolved.
 */
export async function fetchComments(
  videoUrl: string,
  maxPages = 3,
  timeoutMs = 20000
): Promise<CommentRead> {
  // Share links (vt.tiktok.com/...) carry no video id until resolved, and that
  // is the only form users actually submit.
  const canonical = tiktokVideoId(videoUrl) ? videoUrl : await resolveShortLink(videoUrl)
  const id = tiktokVideoId(canonical)
  if (!id) return { comments: [], total: null, complete: false, unresolved: true }
  const out: VideoComment[] = []
  const seen = new Set<string>()
  let cursor = 0
  let total: number | null = null
  let exhausted = false

  for (let page = 0; page < maxPages; page++) {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeoutMs)
    try {
      const res = await fetch(
        `https://www.tiktok.com/api/comment/list/?aweme_id=${id}&count=50&cursor=${cursor}&aid=1988`,
        {
          headers: { 'User-Agent': UA, Referer: canonical, 'Accept-Language': 'en-US,en;q=0.9' },
          signal: ctl.signal,
          cache: 'no-store',
        }
      )
      if (!res.ok) break
      const body = await res.text()
      // A throttled request answers 200 with an empty body rather than an error.
      if (!body.trim()) break
      const data = JSON.parse(body) as {
        comments?: {
          cid?: unknown
          text?: unknown
          digg_count?: unknown
          create_time?: unknown
          user?: { unique_id?: unknown; uid?: unknown }
        }[]
        has_more?: unknown
        cursor?: unknown
        total?: unknown
      }
      if (total === null && Number.isFinite(Number(data.total))) total = Number(data.total)
      const list = Array.isArray(data.comments) ? data.comments : []
      for (const c of list) {
        const cid = String(c.cid ?? '')
        if (cid && seen.has(cid)) continue
        if (cid) seen.add(cid)
        const username = String(c.user?.unique_id ?? '').trim().toLowerCase()
        if (!username) continue
        // Seconds, not milliseconds — and guarded, because a zero or a wild
        // value would be worse than no date at all.
        const secs = Number(c.create_time)
        const postedAt =
          Number.isFinite(secs) && secs > 1_000_000_000 && secs < 4_000_000_000
            ? new Date(secs * 1000).toISOString()
            : null
        out.push({
          username,
          text: String(c.text ?? ''),
          likes: Number(c.digg_count) || 0,
          uid: String(c.user?.uid ?? '').trim(),
          postedAt,
        })
      }
      if (!data.has_more || list.length === 0) {
        exhausted = true
        break
      }
      cursor = Number(data.cursor) || cursor + list.length
    } catch {
      break
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    comments: out,
    total,
    // Complete needs BOTH: TikTok said there was no more, AND we hold as many
    // as it reports. `has_more: 0` alone is not enough — `total` counts REPLIES,
    // which the top-level list never returns, so a video can report 122 and hand
    // back 78 with no more pages. Someone who replied to a comment rather than
    // posting their own is in that gap, and calling it complete would turn
    // "we cannot see replies" into "they did not comment".
    complete: exhausted && (total === null || out.length >= total),
    unresolved: false,
    exhausted,
  }
}
