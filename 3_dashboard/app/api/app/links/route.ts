import { NextRequest, NextResponse } from 'next/server'
import { isTiktokVerified } from '@/lib/profileGate'
import { userIdFromApp } from '@/lib/appAuth'
import {
  getClickedUrls,
  getRetiringClickCounts,
  getBlockedPoolUrls,
  getConfirmedBrokenUrls,
  getServeOnlyClean,
  getUrlsWithProductComments,
  getCleanSessionClicks,
  getApk,
  getEffectivePlatformLimits,
  getUnrelatedUrls,

  getGenreMix,
  ourRatioRetiredSet,
  reviveSet,
  getRecentClickGenres,
  getUserPausedGenres,
  getServingGenreWeights,
  getUserProfile,
  needsTiktokProfileFix,
  getLinkCategoriesFor,
  getLinkScans,
  getClusterDateShare,
  getPhotoRankPenalty,
  type LinkScanRow,
} from '@/lib/db'
import { loadVideosJson, retiredUrlSet, type RawVideo } from '@/lib/videos'
import { missingProducts } from '@/lib/commentScan'
import { clusterAndOrder } from '@/lib/cluster'
import { BROKEN_AFTER_MISSES } from '@/lib/linkStats'
import { interleaveByWeight } from '@/lib/userFeed'
import { mixOrderings, seedFrom, DEFAULT_DATE_SHARE, withPhotoPenalty } from '@/lib/clusterMix'
import {
  GENRES,
  genreOfRow,
  isGenre,
  genreWeights,
  withoutGenres,
  isAppOutdated,
  VERIFY_VIDEO_URL,
  VERIFY_GATE_ENABLED,
  APP_LINK_BATCH,
  FALLBACK_COMMENT_CATEGORY,
} from '@/lib/config'
import { ensureGenreRegistry } from '@/lib/genreStore'
import { commentCoverage } from '@/lib/serveComment'
import { pendingRemovals } from '@/lib/commentRemoval'

export const dynamic = 'force-dynamic'

// Platform processing order when no filter is set: drain one platform before
// the next (the app switches when a platform's hourly quota is used up).
const PLATFORM_ORDER = ['tiktok', 'youtube_shorts', 'youtube_videos', 'instagram', 'reddit']

// There is deliberately no rank-only platform list here any more.
//
// There used to be one, holding 'instagram', on the grounds that Instagram links
// carry no posted date. That was true when every Instagram link came off the
// keyword-search grid. It has not been true for a long time: links now arrive
// through scrape_channels.py and the verify list, which records the date — and
// those links are marked date_only, meaning they have no search RANK.
//
// So the rule had inverted. clusterAndOrder('rank') drops every date_only link
// by design, and measured on the live pool that left the Instagram tab with
// EXACTLY ZERO links for every user: 11,947 usable Instagram links, all of them
// date_only, all of them dropped — while the 3,647 genuinely ranked ones had
// every last one retired at the 5-user Instagram cap. The phone said
// "No links — reopen to reload" and it was right about what it had been sent.
//
// Every platform now goes through the same mix. Nothing special-cases a site:
// a link with no date sorts last in the date ordering, and a link with no rank
// sorts last in the rank ordering, which is what those orderings already do.

// GET — the signed-in user's available links, same behavior as the web
// dashboard: already-opened + retired links removed; the rest ordered by
// clustering (search-rank clusters interleaved with posted-date clusters). With
// ?platform=X only that platform; otherwise platforms are grouped in order
// (all of one platform, then the next) so the app can finish one at a time.
export async function GET(req: NextRequest) {
  // The added genres, current to the minute, before GENRES is read.
  await ensureGenreRegistry().catch(() => {})
  const userId = await userIdFromApp(req)
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // A TIKTOK LINK WITH NO @USERNAME IN IT IS CHECKED FIRST, because the
  // verification gate below cannot answer for such a user: it reads the handle
  // out of tiktok_url and looks for it among a video's commenters, and there is
  // no handle to read. Left to the gate, the app told these people to go and
  // comment on the verification video — which they could do all day without
  // ever passing. The real reason is a link only they can replace.
  const profile = await getUserProfile(userId).catch(() => null)
  if (needsTiktokProfileFix(profile)) {
    return NextResponse.json({
      profileFixRequired: true,
      message:
        'Your saved TikTok link does not show your @username, so your comments cannot be ' +
        'checked. Open the dashboard and send your profile link again ' +
        '(tiktok.com/@yourusername).',
      count: 0,
      links: [],
    })
  }

  // Comment-verification gate — the app gets no links until the user has proved
  // they can comment from their registered account (see VerifyGate on the web).
  // THE ACCOUNT-AGE VERIFICATION (tiktok_verification), the same check the web
  // dashboard and userIdFromApp use. This read the OLD comment-validity table
  // (user_validity), which nobody is written to any more, so once the gate was
  // switched on it refused every worker — verified or not — links and clicks.
  if (VERIFY_GATE_ENABLED && !(await isTiktokVerified(userId).catch(() => false))) {
    return NextResponse.json({
      verifyRequired: true,
      verifyUrl: VERIFY_VIDEO_URL,
      message:
        'Comment anything on the verification video from your registered TikTok account, then reopen the app.',
      count: 0,
      links: [],
    })
  }


  // Version gate: an app older than the latest published APK gets NO links — the
  // user must update first. (Compared by versionCode, falling back to versionName.)
  const appVersion = req.headers.get('x-app-version')
  const appCodeRaw = Number(req.headers.get('x-app-version-code'))
  const appCode = Number.isFinite(appCodeRaw) && appCodeRaw > 0 ? appCodeRaw : null
  const apk = await getApk().catch(() => null)
  if (apk && isAppOutdated(appVersion, appCode, apk.version, apk.versionCode)) {
    return NextResponse.json({
      count: 0,
      links: [],
      updateRequired: true,
      latestVersion: apk.version,
      update: apk.version && apk.url ? { versionName: apk.version, url: `${apk.url}?download=1` } : null,
      message: `Please update the app to v${apk.version ?? 'the latest version'} to keep getting links.`,
    })
  }

  // COMMENT REMOVAL MODE (lib/commentRemoval): while the admin has listed links
  // this worker must delete their comment from, they get those instead of work.
  // After the version gate, so an old build is sent to update first — it would
  // not know what to do with the list.
  const removals = await pendingRemovals(userId).catch(() => [])
  if (removals.length > 0) {
    return NextResponse.json({
      removalMode: true,
      removals,
      message: `Remove your comment from ${removals.length} link(s) before you get new links. Your payment will not be reduced for the comments you remove.`,
      count: 0,
      links: [],
    })
  }

  // Retirement counts every distinct user who opened the link, across all
  // products — users aren't assigned to a product, so there is no per-product
  // audience to scope it to.
  const [clicked, clickCounts, videos, blocked, effective, unrelated, broken, onlyClean] =
    await Promise.all([
      getClickedUrls(userId).catch(() => [] as string[]),
      getRetiringClickCounts().catch(() => ({}) as Record<string, number>),
      loadVideosJson(),
      getBlockedPoolUrls().catch(() => [] as string[]),
      getEffectivePlatformLimits(),
      getUnrelatedUrls(userId).catch(() => [] as string[]),
      // Links the platform no longer serves. Confirmed ones only — a single
      // dead reading is a suspicion, and withholding on it would let one bad
      // minute on TikTok's side shrink everyone's list.
      getConfirmedBrokenUrls(BROKEN_AFTER_MISSES).catch(() => [] as string[]),
      // Off by default; on, links already carrying one of ours are withheld.
      getServeOnlyClean().catch(() => false),
    ])
  // Read only when the setting is on: it is a full scan of link_product_comment
  // and pointless on every request when the answer is not used.
  // ?clean=1 — the Comment Tester app asks for clean links only, whatever the
  // setting says: it exists to test comments on videos that carry none of ours.
  const testerClean = req.nextUrl.searchParams.get('clean') === '1'
  const alreadyOurs = onlyClean || testerClean
    ? await getUrlsWithProductComments().catch(() => [] as string[])
    : []
  // What this user has opened since the setting was switched on. It takes the
  // place of the permanent record while the setting is on — otherwise the same
  // link comes back on every fetch of the session.
  const sessionClicks = onlyClean
    ? await getCleanSessionClicks(userId).catch(() => [] as string[])
    : []
  // Withheld: clicked (already opened), retired (quota done), admin-blocked, and
  // links THIS user flagged as unrelated.
  //
  // The unrelated flag has to be honoured here or the button does the opposite of
  // what it says: flagging also deletes the user's click (so it stops counting
  // toward the quota), and without this filter the link is no longer "clicked"
  // and comes straight back into their list on the next fetch.
  //
  // Retirement applies per platform (hourly quotas are a separate switch).
  const retired = retiredUrlSet(videos, clickCounts, effective.retireTokens, effective.retireTable)
  // AND THE TIKTOK LINKS OUR COMMENTS ALREADY CROWD: retired by the ratio
  // setting (getOurRatioRetirePct), whatever their click count.
  ;(await ourRatioRetiredSet(videos).catch(() => new Set<string>())).forEach((u) => retired.add(u))
  // EXCEPT the links the revive rule brings back for its product (lib/db
  // ReviveRule): opened by many, none of our comments stuck.
  ;(await reviveSet(videos).catch(() => new Set<string>())).forEach((u) => retired.delete(u))
  // ALREADY-OPENED LINKS COME BACK when "only links with none of ours" is on.
  //
  // That setting only ever serves a link the extraction has NOT found one of
  // ours on. A link this user opened before and that still carries none of ours
  // is a link they opened without leaving a comment that stuck — so withholding
  // it is withholding exactly the work the setting exists to hand out. The
  // moment a comment does appear on it, the setting withholds it anyway.
  const hidden = new Set<string>(onlyClean ? sessionClicks : clicked)
  retired.forEach((u) => hidden.add(u))
  blocked.forEach((u) => hidden.add(u))
  unrelated.forEach((u) => hidden.add(u))
  broken.forEach((u) => hidden.add(u))
  alreadyOurs.forEach((u) => hidden.add(u))
  const platform = req.nextUrl.searchParams.get('platform')

  // How the two clusterings are mixed: a percentage set on the admin Links page
  // (default 75% posted-date, 25% search-rank). It used to be a five-minute
  // clock that handed everyone the same dimension at the same instant; now it is
  // a per-link draw, seeded by the user so two people working at the same second
  // get different blends while one person's own feed stays stable.
  const dateShare = await getClusterDateShare().catch(() => DEFAULT_DATE_SHARE)
  // Photos rank later in the search-rank ordering by this factor (admin Links page; 1 = none).
  const photoPenalty = await getPhotoRankPenalty().catch(() => 1)
  // The genre shares, normalised. Nothing set reads as all-humanizer, which is
  // what every link in the pool was before genres existed.
  // ?genre=<g> — ONE genre only, whatever the mix says. The Comment Tester asks
  // for humanizer links: the rest of the mix is for the workers' feed.
  const onlyGenre = req.nextUrl.searchParams.get('genre')
  // MINUS THIS WORKER'S PAUSED GENRES: the comment check found too few of their
  // comments on those links while another genre's were fine (noCommentVerdict),
  // so the other genres fill their list instead.
  // The mix itself is TILTED toward genres many busy workers are paused from,
  // so the team's clicks still land on the shares set (getServingGenreWeights).
  const genreMix =
    onlyGenre && isGenre(onlyGenre)
      ? withoutGenres({ [onlyGenre]: 1 }, await getUserPausedGenres(userId).catch(() => []))
      : await getServingGenreWeights(userId).catch(async () =>
          withoutGenres(
            genreWeights(await getGenreMix().catch(() => null)),
            await getUserPausedGenres(userId).catch(() => [])
          )
        )
  const seed = seedFrom(userId)
  // Where this worker is in the genre blocks (see interleaveByWeight).
  const recentGenres = await getRecentClickGenres(userId).catch(
    () => ({}) as Record<string, string[]>
  )

  // NO COMMENT, NO LINK: a genre whose products have nothing to serve on this
  // platform is left out entirely (commentCoverage), rather than handed to a
  // worker who would then be given nothing to paste.
  const canServe = await commentCoverage()
  const available = videos.filter(
    (v) =>
      v.url && v.url.startsWith('http') && !hidden.has(v.url) &&
      (!onlyGenre || !isGenre(onlyGenre) || genreOfRow(v) === onlyGenre) &&
      canServe(genreOfRow(v), v.url)
  )

  // Ordering WITHIN each clustering is the score and nothing else — search rank
  // in a rank cluster, date score in a date cluster. Neither what "Extract
  // comments" found on a link nor how many people have opened it has any say in
  // where it sits; clickCounts is still fetched above, but only for RETIREMENT.
  //
  // The two orderings are then blended at `dateShare`. A link never jumps ahead
  // of a better-scoring link from its own clustering; the only random thing is
  // which of the two the next link comes from.
  const mixed = (pool: RawVideo[]) =>
    mixOrderings(
      // The rank ordering sees photos' ranks scaled; what comes out is the original rows.
      photoPenalty > 1
        ? (() => {
            const byUrl = new Map(pool.map((v) => [v.url, v]))
            return clusterAndOrder(withPhotoPenalty(pool, photoPenalty), undefined, 'rank').map((v) => byUrl.get(v.url) ?? v)
          })()
        : clusterAndOrder(pool, undefined, 'rank'),
      clusterAndOrder(pool, undefined, 'date'),
      dateShare,
      seed,
      APP_LINK_BATCH
    )
  // ── ONE ORDERING PER GENRE, THEN MIXED ─────────────────────────
  //
  // Same reasoning as the web feed: clusterAndOrder is relative to the pool it
  // is given, so the genres are ordered separately and only the finished
  // orderings are interleaved. Clustering them together would rank cocodly's
  // handful of links against three hundred humanizer ones.
  //
  // mixOrderings above blends the two CLUSTERINGS of one pool; this blends three
  // POOLS. Different axes, both proportional, composed in that order.
  const forPlatform = (p: string) => {
    const ofPlatform = available.filter((v) => String(v.platform ?? '') === p)
    const byGenre = new Map<string, RawVideo[]>()
    for (const g of GENRES) byGenre.set(g, [])
    for (const v of ofPlatform) {
      const bucket = byGenre.get(genreOfRow(v))
      if (bucket) bucket.push(v)
    }
    const ordered = new Map<string, RawVideo[]>()
    for (const [g, rows] of Array.from(byGenre.entries())) {
      if (rows.length > 0) ordered.set(g, mixed(rows))
    }
    return interleaveByWeight(ordered, genreMix, APP_LINK_BATCH, recentGenres[p] ?? [])
  }

  // The feed is CAPPED (APP_LINK_BATCH). The app holds the batch on the device
  // and re-reads it on every tap, so handing it the whole pool is what makes the
  // bubble lag. The cap is well above what a session can consume, and each app
  // open fetches a fresh batch with already-clicked links filtered out.
  let ordered: RawVideo[]
  if (platform) {
    ordered = forPlatform(platform).slice(0, APP_LINK_BATCH)
  } else {
    // Split the budget evenly across platforms rather than truncating the tail:
    // a flat slice would spend the whole batch on the first platform and leave
    // the app with nothing to rotate to once that one hits its hourly quota.
    const share = Math.max(1, Math.ceil(APP_LINK_BATCH / (PLATFORM_ORDER.length + 1)))
    ordered = []
    for (const p of PLATFORM_ORDER) ordered.push(...forPlatform(p).slice(0, share))
    // Anything with an unrecognised platform goes last.
    const known = new Set(PLATFORM_ORDER)
    ordered.push(
      ...mixed(available.filter((v) => !known.has(String(v.platform ?? '')))).slice(0, share)
    )
    ordered = ordered.slice(0, APP_LINK_BATCH)
  }

  // Each link carries the audience it was categorised into, so the app copies a
  // comment written for that kind of video. Uncategorised links fall back to
  // FALLBACK_COMMENT_CATEGORY ('competitors') — the audience most of the pool
  // turned out to belong to, and the one whose comments assume least about a
  // video we never managed to read.
  // Asked for THIS BATCH ONLY. The whole table is 608k rows (56 MB) and every
  // instance serving the feed used to hold a copy just to label ~100 links.
  const categories = await getLinkCategoriesFor(ordered.map((v) => String(v.url))).catch(
    () => ({}) as Record<string, string>
  )

  // What "Extract comments" found on each link — used ONLY to choose which
  // PRODUCT to serve on it, never to decide where the link sits in the queue.
  // Read for the batch being returned rather than the whole pool, since that is
  // all these fields are attached to.
  const scanRows = await getLinkScans(ordered.map((v) => String(v.url))).catch(
    () => ({}) as Record<string, LinkScanRow>
  )
  const links = ordered.map((v) => ({
    url: v.url,
    platform: v.platform ?? '',
    search_query: v.search_query ?? '',
    posted_date: v.posted_date ?? '',
    category: categories[String(v.url)] ?? FALLBACK_COMMENT_CATEGORY,
    // Products whose comment is ALREADY on this video, so the app can pick one
    // that is not — a video ending up with five variants of the same pitch helps
    // nobody. Empty when the link has not been scanned.
    hasProducts: scanRows[String(v.url)]?.products ?? [],
    // What to serve instead. Precomputed here so every client agrees.
    preferProducts: missingProducts(scanRows[String(v.url)]?.products ?? []),
  }))

  // `available` is what the user could still work through in total; `count` is
  // what this batch actually carries, so the app can tell "batch done, reopen"
  // apart from "genuinely out of links".
  return NextResponse.json({
    count: links.length,
    batchLimit: APP_LINK_BATCH,
    totalAvailable: available.length,
    links,
  })
}
