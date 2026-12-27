import { headers } from 'next/headers'
import { redirect, notFound } from 'next/navigation'
import { auth } from '@/lib/auth'
import { getAdminGenreScope } from '@/lib/adminGenre'
import {
  getProductCommentSettings,
  getVoiceOrder,
  getCategoryComments,
  getCommentSetSizes,
  getActiveCommentProducts,
  getEditedPrompts,
  getOptionPrompts,
} from '@/lib/db'
import {
  audiencesForProduct,
  isAdminEmail,
  isProduct,
  genreOfProduct,
  productsInScope,
  COMMENT_WORD_MIN,
  COMMENT_WORD_MAX,
  DEFAULT_COMMENT_STYLE,
  DEFAULT_TOP_LIST,
  LINK_CATEGORIES,
} from '@/lib/config'
import Login from '@/components/Login'
import AdminProductComments from '@/components/AdminProductComments'

export const dynamic = 'force-dynamic'

export default async function AdminProductCommentsPage({
  params,
}: {
  params: { product: string }
}) {
  let session
  try {
    session = await auth.api.getSession({ headers: await headers() })
  } catch {
    session = null
  }
  if (!session) return <Login />
  if (!isAdminEmail(session.user.email)) redirect('/')

  const product = params.product
  if (!isProduct(product)) notFound()

  // The master genre switch. A product of another genre is not this page's
  // business while the switch says otherwise, so flipping the switch while
  // looking at purifytext lands on the selected genre's first product rather
  // than leaving a humanizer page under a "Website builder" switch.
  //
  // IN THE SWITCH'S ALL ('') there is no other genre to land on: the page is
  // about this product, and so about its own genre (its audiences, its voice).
  // The switcher then offers every product.
  const genre = await getAdminGenreScope()
  const genreProducts = productsInScope(genre)
  if (genre && genreOfProduct(product) !== genre && genreProducts.length > 0) {
    redirect(`/admin/comments/${genreProducts[0]}`)
  }

  // Read what's currently stored (no generation here — that only happens when
  // the admin clicks Regenerate).
  const { band, style, top, voiceBands } = await getProductCommentSettings(product, {
    min: COMMENT_WORD_MIN,
    max: COMMENT_WORD_MAX,
  }).catch(() => ({
    band: { min: COMMENT_WORD_MIN, max: COMMENT_WORD_MAX },
    style: DEFAULT_COMMENT_STYLE,
    top: DEFAULT_TOP_LIST,
    voiceBands: {} as Record<string, { min: number; max: number }>,
  }))
  // The audience sets this product's genre uses (lib/linkCategory.ts) — three
  // for a humanizer, one for the others, because the classifier is not run on
  // them and every link in them is 'generic'. Each is read, never generated
  // here: generation only happens when the admin asks for it.
  // The admin's own prompt wording, per audience, where one is saved.
  const optionPrompts = await getOptionPrompts(product).catch(() => ({}) as Record<string, string>)
  const edited = await getEditedPrompts(product).catch(
    () => ({}) as Record<string, { prompt: string; updatedAt: string }>
  )
  const perCategory = await Promise.all(
    audiencesForProduct(product).map(async (category) => {
      const row = await getCategoryComments(product, category).catch(() => null)
      return {
        category,
        comments: row?.comments ?? [],
        generatedAt: row?.generated_at ? new Date(row.generated_at).toISOString() : null,
        // The voices this set is rebuilt from. Empty means "the product's
        // current voice", which is what every set did before mixes were kept.
        voices: row?.voices ?? [],
        // The comments by voice - one tab each on the page.
        byVoice: row?.byVoice ?? {},
        editedPrompt: edited[category]?.prompt ?? null,
        editedAt: edited[category]?.updatedAt ?? null,
      }
    })
  )

  // Every product, with how many comments it holds and whether it is being
  // served — enough for the switcher to say which are empty or switched off
  // without another page load to find out.
  const [sizes, active] = await Promise.all([
    getCommentSetSizes().catch(() => ({}) as Record<string, number>),
    getActiveCommentProducts().catch(() => [] as string[]),
  ])
  const activeSet = new Set(active)
  const products = genreProducts.map((id) => ({
    id,
    count: sizes[id] ?? 0,
    active: activeSet.has(id),
  }))

  return (
    <AdminProductComments
      product={product}
      wordMin={band.min}
      wordMax={band.max}
      style={style}
      voiceBands={voiceBands}
      voiceOrder={await getVoiceOrder(product).catch(() => [])}
      top={top}
      perCategory={perCategory}
      products={products}
      optionPrompts={optionPrompts}
    />
  )
}
