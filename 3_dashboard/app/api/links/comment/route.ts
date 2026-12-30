import { NextResponse, type NextRequest } from 'next/server'
import {
  activeProductsForPlatform,
  getLinkCategory,
  pickFairProductForUrl,
  getLinkCommentTexts,
  getLikerServedTexts,
  recordLikerServed,
} from '@/lib/db'
import { pickForLink } from '@/lib/commentStyleSig'
import { getProductCommentSettings } from '@/lib/db'
import { withBrandCom, COMMENT_WORD_MIN, COMMENT_WORD_MAX } from '@/lib/config'
import { DEFAULT_GENRE, productsInGenre } from '@/lib/config'
import { genreOfUrl } from '@/lib/videos'
import { getFreshCategoryComments, commentInStyle } from '@/lib/commentGen'
import {
  isProduct,
  isLinkCategory,
  fallbackCategory,
  FALLBACK_COMMENT_CATEGORY,
  platformFromUrl,
  type LinkCategory,
} from '@/lib/config'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// One comment to post on one link, for the liker.
//
// Authenticated with LINKS_EXPORT_TOKEN, the same token the liker already uses
// to pull its links — it runs from the operator's own accounts, not a worker's,
// so it has no app session and there is no user to attribute anything to.
//
// It DOES NOT record a click. The click table drives per-user counts, quotas and
// pay; a liker's comment is none of those, and writing one would inflate a
// worker's numbers with work they did not do. The consequence is that the
// dashboard does not know about the comment until the next "Extract comments"
// scan finds it — which is the honest outcome, and self-correcting.
//
// The comment comes from the link's own AUDIENCE set, the same one the app and
// the web dashboard serve from.
//
//   GET /api/links/comment?token=…&url=…            fair pick, as the app gets
//   GET /api/links/comment?token=…&url=…&product=purifytext   that product
//   GET /api/links/comment?token=…&url=…&emoji=1&split=0&inSentence=1&quote=0
//       a comment written in that style (the control center's Comment tab)

export async function GET(req: NextRequest) {
  const token = process.env.LINKS_EXPORT_TOKEN
  const provided =
    req.nextUrl.searchParams.get('token') ||
    (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token || provided !== token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const url = String(req.nextUrl.searchParams.get('url') ?? '').trim()
  if (!url) return NextResponse.json({ error: 'url is required' }, { status: 400 })

  const wanted = String(req.nextUrl.searchParams.get('product') ?? '').trim()
  // Scoped to this link's platform, exactly as the app and the dashboard scope
  // it — the liker posts into the same comment sections.
  const allowed = await activeProductsForPlatform(platformFromUrl(url)).catch(
    () => [] as string[]
  )
  // Narrowed to the link's own genre, the same wall serveCommentForUrl puts
  // up: a product from another genre under this video is a stranger talking
  // about something else. Applied BEFORE the fair pick so a video whose
  // leader is out of genre gets the next product in line rather than none.
  const inGenre = new Set(productsInGenre(await genreOfUrl(url).catch(() => DEFAULT_GENRE)))
  const active = allowed.filter((p) => inGenre.has(p))

  // An explicitly named product is honoured even when it is switched off for the
  // workers: the caller asked for that one, and silently substituting another
  // would post a comment for a product nobody chose.
  let product: string | null = null
  if (wanted) {
    if (!isProduct(wanted)) {
      return NextResponse.json({ error: `Unknown product: ${wanted}` }, { status: 400 })
    }
    product = wanted
  } else {
    if (active.length === 0) {
      return NextResponse.json(
        { error: `No comment products are active for ${platformFromUrl(url)}` },
        { status: 409 }
      )
    }
    product = await pickFairProductForUrl(url, active).catch(() => null)
  }
  if (!product) return NextResponse.json({ error: 'No product to serve' }, { status: 409 })

  // The audience the link was sorted into decides WHICH comments apply, exactly
  // as it does for the app and the web dashboard — the liker posts into the same
  // comment sections. A link with no category of its own gets
  // FALLBACK_COMMENT_CATEGORY.
  const stored = await getLinkCategory(url).catch(() => null)

  // THE STYLE CHOSEN BY THE CALLER (the control center's Comment tab): any of
  // emoji / split / inSentence / quote given as 0 or 1 asks for a comment
  // WRITTEN in that style (lib/commentGen commentInStyle), whatever the product's
  // own switches say. The audience fallback is the genre's, as the app's is.
  const sp = req.nextUrl.searchParams
  if (['emoji', 'split', 'inSentence', 'quote'].some((k) => sp.has(k))) {
    const on = (k: string) => sp.get(k) === '1' || sp.get(k) === 'true'
    const genre = await genreOfUrl(url).catch(() => DEFAULT_GENRE)
    const cat: LinkCategory = isLinkCategory(stored) ? stored : fallbackCategory(genre)
    const got = isProduct(product)
      ? await commentInStyle(product, cat, {
          emoji: on('emoji'),
          splitBrand: on('split'),
          quoteBrand: on('quote'),
          inSentence: on('inSentence'),
        }).catch(() => null)
      : null
    if (!got) {
      return NextResponse.json({ error: `No ${cat} comments for ${product}` }, { status: 409 })
    }
    return NextResponse.json({ ok: true, url, product, category: cat, comment: got.comment, styled: got.styled })
  }

  const category: LinkCategory = isLinkCategory(stored) ? stored : FALLBACK_COMMENT_CATEGORY

  const { comments } = await getFreshCategoryComments(product, category).catch(() => ({
    comments: [] as string[],
    generatedAt: null,
  }))
  const clean = comments.map((c: string) => String(c || '').trim()).filter(Boolean)
  if (clean.length === 0) {
    return NextResponse.json(
      { error: `No ${category} comments stored for ${product}` },
      { status: 409 }
    )
  }

  // A STYLE THE LINK DOES NOT HAVE YET, as the app's serving does it: what of
  // this product is already under the video (found by the comment scan, handed
  // out to the workers, or handed to the liker in the last day) decides which
  // style is next, so a question is not followed by another question until the
  // other styles have been used there. A failed read means no preference.
  const [seen, handed] = await Promise.all([
    getLinkCommentTexts(url, product).catch(() => ({ found: [] as string[], served: [] as string[] })),
    getLikerServedTexts(url, product).catch(() => [] as string[]),
  ])
  const chosen = pickForLink(
    clean.map((text) => ({ text })),
    product,
    seen.found,
    [...seen.served, ...handed],
    ['quoted', 'split'] // the name's form is not a style to rotate
  )
  const picked = chosen?.pick.text ?? clean[Math.floor(Math.random() * clean.length)]
  // The name as "name.com" or alone, per the product's setting on the comments page.
  const { style: nameStyle } = await getProductCommentSettings(product, {
    min: COMMENT_WORD_MIN,
    max: COMMENT_WORD_MAX,
  }).catch(() => ({ style: { brandCom: 'off' as const } }))
  const comment = withBrandCom(picked, product, nameStyle.brandCom)
  await recordLikerServed(url, product, comment).catch(() => undefined)

  return NextResponse.json({
    ok: true,
    url,
    product,
    category,
    comment,
    style: chosen?.style ?? null,
    pool: clean.length,
  })
}
