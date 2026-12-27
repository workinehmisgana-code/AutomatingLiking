import { genreOfUrl } from '@/lib/videos'
import { PRODUCT_GENRE, DEFAULT_GENRE } from '@/lib/config'
import { NextRequest, NextResponse } from 'next/server'
import { isTiktokVerified } from '@/lib/profileGate'
import { userIdFromApp } from '@/lib/appAuth'
import {
  countRecentClicks,
  recordClick,
  recordLinkPace,
  recordCleanSessionClick,
  getServeOnlyClean,
  getEffectivePlatformLimit,

  isTestUser,
} from '@/lib/db'
import { isProduct, platformFromUrl, CLICK_PLATFORMS, VERIFY_VIDEO_URL, VERIFY_GATE_ENABLED } from '@/lib/config'
import { serveCommentReliably, retirePriorityExhausted } from '@/lib/serveComment'
import { inRemovalMode } from '@/lib/commentRemoval'

export const dynamic = 'force-dynamic'

// POST { url, platform, search_query } — record that the user opened a link.
// Same as the dashboard: enforces the rolling hourly per-platform cap (returns
// 429 without recording when the platform is at its limit), otherwise records
// the click so the link is removed from the user's list.
export async function POST(req: NextRequest) {
  const userId = await userIdFromApp(req)
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // THE ACCOUNT-AGE VERIFICATION (tiktok_verification), the same check the web
  // dashboard and userIdFromApp use. This read the OLD comment-validity table
  // (user_validity), which nobody is written to any more, so once the gate was
  // switched on it refused every worker — verified or not — links and clicks.
  if (VERIFY_GATE_ENABLED && !(await isTiktokVerified(userId).catch(() => false))) {
    return NextResponse.json(
      { error: 'Comment on the verification video first', verifyRequired: true, verifyUrl: VERIFY_VIDEO_URL },
      { status: 403 }
    )
  }


  let b: Record<string, unknown>
  try {
    b = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  const url = String(b?.url ?? '').trim()
  // A platform the server does not know (an older app build sends '' for a
  // Reddit link) is read from the URL instead, so the click lands in the
  // right tab and the right quota rather than in 'unknown'.
  const sent = String(b?.platform ?? '').trim()
  const platform = (CLICK_PLATFORMS as readonly string[]).includes(sent) ? sent : platformFromUrl(url)
  const searchQuery = b?.search_query ? String(b.search_query) : null
  // Which product's comment to serve for this link.
  //
  // Normally the SERVER decides, fairly and per link (see serveCommentForUrl),
  // and returns the comment for the app to paste — that keeps the choice and the
  // attribution in one place and lets us balance a link's comment mix.
  //
  // A `product` in the body means an OLDER app build already picked from its own
  // cached pool and pasted that comment; honour it, or we'd record a product the
  // user never actually posted about.
  const rawProduct = String(b?.product ?? '').trim()
  const clientProduct = isProduct(rawProduct) ? rawProduct : null
  if (!url.startsWith('http')) return NextResponse.json({ error: 'Bad url' }, { status: 400 })
  // In comment removal mode no work is recorded: a list fetched before the admin
  // added their links must not keep earning (lib/commentRemoval).
  if (await inRemovalMode(userId)) {
    return NextResponse.json(
      { error: 'Remove your listed comments first', removalMode: true },
      { status: 409 }
    )
  }

  try {
    // Quota enforcement is skipped when THIS platform's own Hourly switch is off
    // — each platform is enforced independently, and there is no master switch.
    // The link's genre decides whose rule applies: a genre with its own quota is held to
    // it (counting only that genre's clicks), every other genre to the shared one.
    const linkGenre = await genreOfUrl(url).catch(() => DEFAULT_GENRE)
    const lim = await getEffectivePlatformLimit(platform, linkGenre)
    // A test account is never held by the hourly limits.
    const enforced = lim.enforced && !(await isTestUser(userId).catch(() => false))
    const { limit, windowMs } = lim
    let recent = 0
    if (enforced) {
      recent = await countRecentClicks(userId, platform, windowMs, lim.custom ? linkGenre : undefined)
      if (limit > 0 && recent >= limit) {
        // Rejected — pick nothing, so a blocked tap doesn't consume a product's
        // turn in this link's rotation.
        return NextResponse.json(
          { error: `Hourly limit reached for ${platform}`, limited: true, platform },
          { status: 429 }
        )
      }
    }

    // Only choose when the client didn't already serve something itself.
    // A product the CLIENT chose is kept only if it is in the link's own genre.
    // An older client picked from every active product, so a slides video could
    // come back "served purifytext"; that attribution is dropped (no product)
    // rather than counted as humanizer work on a slides link.
    const sameGenre =
      !!clientProduct &&
      (PRODUCT_GENRE[clientProduct] ?? DEFAULT_GENRE) ===
        (await genreOfUrl(url).catch(() => DEFAULT_GENRE))
    const served: { product: string | null; comment: string | null } = clientProduct
      ? { product: sameGenre ? clientProduct : null, comment: null }
      : await serveCommentReliably(url)

    await recordClick(userId, url, searchQuery, platform, served.product, served.comment)
    // Priority serving: the last product's last try on this link was just
    // served with none of ours found — block the link, reason recorded.
    await retirePriorityExhausted(url)
    // How long since this user's previous link (lib/db recordLinkPace). The
    // phone's own tap-to-tap time when the app sends one (newer APKs), else the
    // server's. Never allowed to fail the click.
    const sentGap = Number(b?.gap_ms)
    await recordLinkPace(userId, Number.isFinite(sentGap) && sentGap > 0 ? sentGap : null).catch(() => null)
    // While "only links with none of ours" is on the permanent record is
    // ignored when serving, so without this the same link comes back on every
    // fetch of the session. Recorded alongside, never instead: the permanent
    // record still gets its row.
    if (await getServeOnlyClean().catch(() => false)) {
      await recordCleanSessionClick(userId, url).catch(() => {})
    }
    return NextResponse.json({
      ok: true,
      // The app pastes this; absent when an older build already picked its own.
      product: served.product,
      // LEFT OUT, never sent as null, when there is no comment. The Android app
      // reads it with org.json's optString, which turns a JSON null into the
      // four-letter string "null" — and workers pasted exactly that under
      // videos. A missing key reads as "", which the app already treats as none.
      ...(served.comment ? { comment: served.comment } : {}),
      ...(enforced ? { hourlyCount: recent + 1, limit } : {}),
    })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
