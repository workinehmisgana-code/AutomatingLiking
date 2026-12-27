import { genreOfUrl } from '@/lib/videos'
import { PRODUCT_GENRE, DEFAULT_GENRE } from '@/lib/config'
import { NextRequest, NextResponse } from 'next/server'
import { isTiktokVerified } from '@/lib/profileGate'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { profileGate } from '@/lib/profileGate'
import { isProduct, platformFromUrl, CLICK_PLATFORMS, VERIFY_VIDEO_URL, VERIFY_GATE_ENABLED } from '@/lib/config'
import { serveCommentReliably, retirePriorityExhausted } from '@/lib/serveComment'
import { inRemovalMode } from '@/lib/commentRemoval'
import {
  getClickedUrls,
  recordClick,
  recordCleanSessionClick,
  getServeOnlyClean,
  countRecentClicks,
  getEffectivePlatformLimit,

  isTestUser,
} from '@/lib/db'

export const dynamic = 'force-dynamic'

async function requireUserId(): Promise<string | null> {
  const session = await auth.api.getSession({ headers: await headers() })
  return session?.user?.id ?? null
}

// List the URLs the signed-in user has already clicked.
export async function GET() {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const gate = await profileGate(userId)
  if (gate) return gate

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

  try {
    const urls = await getClickedUrls(userId)
    return NextResponse.json({ urls })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

// Record a click. The link is thereafter hidden from this user.
export async function POST(req: NextRequest) {
  const userId = await requireUserId()
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const gate = await profileGate(userId)
  if (gate) return gate

  let servedProduct: string | null = null
  let url = ''
  let searchQuery: string | null = null
  let platform: string | null = null
  try {
    const body = await req.json()
    url = String(body?.url ?? '').trim()
    searchQuery = body?.search_query ? String(body.search_query) : null
    platform = body?.platform ? String(body.platform) : null
    // A `product` here means the page already copied that product's comment
    // itself; otherwise the server picks one fairly for this link below.
    const raw = String(body?.product ?? '').trim()
    servedProduct = isProduct(raw) ? raw : null
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  if (!url) return NextResponse.json({ error: 'Missing url' }, { status: 400 })
  // Comment removal mode: no work is recorded until their listed comments are gone.
  if (await inRemovalMode(userId)) {
    return NextResponse.json(
      { error: 'Remove your listed comments in the app first', removalMode: true },
      { status: 409 }
    )
  }
  if (!platform || !(CLICK_PLATFORMS as readonly string[]).includes(platform)) {
    platform = platformFromUrl(url)
  }

  try {
    // Hard cap: at most `limit` links per platform per rolling window (both are
    // admin-configurable per platform; limit <= 0 means unlimited). Skipped
    // entirely when the master switch is OFF (the default) or when this one
    // platform's switch is off — platforms are enforced independently.
    if (platform) {
      const linkGenre = await genreOfUrl(url).catch(() => DEFAULT_GENRE)
      const { limit, windowMs, enforced, custom } = await getEffectivePlatformLimit(platform, linkGenre)
      // A test account is never held by the hourly limits.
      if (enforced && limit > 0 && !(await isTestUser(userId).catch(() => false))) {
        const recent = await countRecentClicks(userId, platform, windowMs, custom ? linkGenre : undefined)
        if (recent >= limit) {
          return NextResponse.json(
            { error: 'Hourly limit reached for this platform', code: 'RATE_LIMIT' },
            { status: 429 }
          )
        }
      }
    }
    // Server-side fair pick when the client didn't serve one itself. Fairness is
    // per link: the least-served product for THIS url wins (see serveCommentForUrl).
    // A product the CLIENT chose is kept only if it is in the link's own genre.
    // An older client picked from every active product, so a slides video could
    // come back "served purifytext"; that attribution is dropped (no product)
    // rather than counted as humanizer work on a slides link.
    const sameGenre =
      !!servedProduct &&
      (PRODUCT_GENRE[servedProduct] ?? DEFAULT_GENRE) ===
        (await genreOfUrl(url).catch(() => DEFAULT_GENRE))
    const served: { product: string | null; comment: string | null } = servedProduct
      ? { product: sameGenre ? servedProduct : null, comment: null }
      : await serveCommentReliably(url)

    await recordClick(userId, url, searchQuery, platform, served.product, served.comment)
    // Priority serving: the last product's last try on this link was just
    // served with none of ours found — block the link, reason recorded.
    await retirePriorityExhausted(url)
    // While "only links with none of ours" is on the permanent record is
    // ignored when serving, so without this the same link comes back on every
    // fetch of the session. Recorded alongside, never instead: the permanent
    // record still gets its row.
    if (await getServeOnlyClean().catch(() => false)) {
      await recordCleanSessionClick(userId, url).catch(() => {})
    }
    return NextResponse.json({ ok: true, product: served.product, comment: served.comment })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
