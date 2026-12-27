import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import {
  isAdminEmail,
  isProduct,
  PRODUCTS,
  DEACTIVATED_PRODUCTS,
  isLinkCategory,
  type Product,
} from '@/lib/config'
import {
  regenerateCategoryProducts,
  regenerateCategory,
  generateVoice,
  appendToCategory,
} from '@/lib/commentGen'
import {
  deleteCategoryComment,
  pruneUntaggedComments,
  setCategoryVoices,
  setEditedPrompt,
  setOptionPrompt,
} from '@/lib/db'
import { isOptionPromptKey } from '@/lib/prompts'
import { isCommentVoice } from '@/lib/config'

export const dynamic = 'force-dynamic'
// Allow up to ~60s: rewriting several products calls the LLM sequentially.
export const maxDuration = 60

// Comments exist per PRODUCT and per AUDIENCE, and nowhere else — every route
// here therefore names an audience, or means "all three of them".
//
// DELETE { product, category, text } → drop one comment from that audience's set.
//
// POST {}                                  → regenerate all three audiences of
//                                            every active product.
// POST { product }                         → all three audiences of that product.
// POST { product, category }               → just that one audience.
// POST { product, category, append: true } → ADD another batch to that audience,
//                                            in the voice currently set, keeping
//                                            what is already there.
// POST { product, category, voice, finalize? }
//                                          → write ONE voice's batch into that
//                                            audience's tab for it, replacing what
//                                            the voice held. The page calls this once
//                                            per voice when Generate is pressed, so no
//                                            request holds more than one model call.
//                                            finalize: true on the last voice of a
//                                            complete pass drops the older lines that
//                                            belong to no voice.
// POST { product, category, voices: [] }   → set the VOICES that audience is
//                                            rebuilt from. The comments already
//                                            written are left alone.
export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!isAdminEmail(session?.user?.email)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  let product: string | null = null
  let category: string | null = null
  let append = false
  // `voices` carries two different requests and the caller has to say which:
  //
  //   recipeOnly    edit the recipe, generate nothing (the × and "rebuild from
  //                 <voice> only" buttons)
  //   otherwise     regenerate in exactly these voices — what the page sends when
  //                 somebody presses Regenerate with a voice selected
  //
  // Read here with the rest of the body, because the body is not in scope below.
  let voices: unknown[] | null = null
  let recipeOnly = false
  let voice: string | null = null
  let finalize = false
  try {
    const body = await req.json().catch(() => ({}))
    product = body?.product ? String(body.product) : null
    category = body?.category ? String(body.category) : null
    append = body?.append === true
    voices = Array.isArray(body?.voices) ? (body.voices as unknown[]) : null
    recipeOnly = body?.recipeOnly === true
    voice = body?.voice ? String(body.voice) : null
    finalize = body?.finalize === true
  } catch {
    product = null
  }

  // Edit the recipe without touching the text. Checked before `append` and
  // before the regenerate paths, because it is the only one that generates
  // nothing at all.
  if (voices !== null && recipeOnly) {
    if (!product || !isProduct(product)) {
      return NextResponse.json({ error: 'Unknown product' }, { status: 400 })
    }
    if (!isLinkCategory(category)) {
      return NextResponse.json({ error: 'Unknown audience' }, { status: 400 })
    }
    const wanted = voices.map((v) => String(v))
    if (wanted.length === 0) {
      // An empty recipe would silently fall back to the current voice, which is
      // not what "remove every voice" looks like it should do.
      return NextResponse.json({ error: 'A set needs at least one voice.' }, { status: 400 })
    }
    try {
      const saved = await setCategoryVoices(product, category, wanted)
      if (saved.length === 0) {
        return NextResponse.json({ error: 'None of those voices are known.' }, { status: 400 })
      }
      return NextResponse.json({ ok: true, product, category, voices: saved })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }

  // ONE VOICE of one audience: the unit the page's Generate button loops over.
  if (voice !== null) {
    if (!product || !isProduct(product)) {
      return NextResponse.json({ error: 'Unknown product' }, { status: 400 })
    }
    if (!isLinkCategory(category)) {
      return NextResponse.json({ error: 'Unknown audience' }, { status: 400 })
    }
    if (!isCommentVoice(voice)) {
      return NextResponse.json({ error: 'Unknown voice' }, { status: 400 })
    }
    try {
      const count = await generateVoice(product, category, voice, { pruneUntagged: finalize })
      // A last-voice request whose own batch came back empty still closes the pass.
      if (finalize && count === 0) await pruneUntaggedComments(product, category).catch(() => 0)
      return NextResponse.json({ ok: true, product, category, voice, count })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }

  // ADD to an audience's set rather than replacing it, so a set can be built
  // from more than one voice. The voice used is whatever is set right now —
  // switching it and pressing Add again is how a mix is made.
  if (append) {
    if (!product || !isProduct(product)) {
      return NextResponse.json({ error: 'Unknown product' }, { status: 400 })
    }
    if (!isLinkCategory(category)) {
      return NextResponse.json({ error: 'Unknown audience' }, { status: 400 })
    }
    try {
      const { added, total } = await appendToCategory(product, category)
      return NextResponse.json({ ok: true, product, category, added, total })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }

  // One audience of one product. Kept separate from the bulk path because it is
  // a single LLM call and reports its own count, so the page can refresh just
  // that panel.
  if (category) {
    if (!product || !isProduct(product)) {
      return NextResponse.json({ error: 'Unknown product' }, { status: 400 })
    }
    if (!isLinkCategory(category)) {
      return NextResponse.json({ error: 'Unknown category' }, { status: 400 })
    }
    try {
      // The admin overruling the set's recipe — see regenerateCategory. Absent,
      // the recipe stands, which is what the cron relies on.
      const asked = voices ? voices.map((v) => String(v)) : undefined
      const count = await regenerateCategory(product, category, asked)
      return NextResponse.json({ ok: true, product, category, count, voices: asked })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }

  let targets: readonly Product[]
  if (product) {
    if (!isProduct(product)) {
      return NextResponse.json({ error: 'Unknown product' }, { status: 400 })
    }
    targets = [product]
  } else {
    targets = PRODUCTS.filter((p) => !DEACTIVATED_PRODUCTS.includes(p))
  }

  try {
    // Every audience of every target. Sequential inside, because concurrent
    // rewrites of one product exhaust the Groq tokens-per-minute budget.
    // Every voice of every audience is more than one request can hold, so this
    // stops starting new work shortly before the limit and says what was not
    // reached. The daily plan (/api/cron/comments) is the complete version.
    const results = await regenerateCategoryProducts(targets, undefined, Date.now() + 48_000)
    const partial = Object.values(results).some((r) => !r.ok)
    return NextResponse.json({ ok: true, partial, results })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

// Remove ONE comment an admin does not want, by its exact text.
//
// By text rather than position: the page can be a regeneration behind the
// stored set, and deleting "number 7" would then drop whatever is seventh now.
// A string that no longer matches removes nothing and says so, which is the
// right outcome when the two have diverged.
export async function DELETE(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!isAdminEmail(session?.user?.email)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const body = (await req.json().catch(() => ({}))) as {
    product?: unknown
    category?: unknown
    text?: unknown
  }
  const product = String(body.product ?? '')
  const text = String(body.text ?? '')
  if (!isProduct(product)) return NextResponse.json({ error: 'Unknown product' }, { status: 400 })
  if (!text) return NextResponse.json({ error: 'No comment given' }, { status: 400 })

  const category = String(body.category ?? '')
  if (!isLinkCategory(category)) {
    return NextResponse.json({ error: 'Unknown audience' }, { status: 400 })
  }
  try {
    const removed = await deleteCategoryComment(product, category, text)
    return NextResponse.json({ ok: true, removed, category })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

// PATCH { product, category, prompt } → save the admin's own wording for that
// audience's prompt; regenerating then sends it instead of the built one.
// PATCH { product, category, prompt: null } (or blank) → back to the built one.
const PROMPT_MAX = 20_000
export async function PATCH(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!isAdminEmail(session?.user?.email)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const body = await req.json().catch(() => ({}))
  const product = String(body?.product ?? '')
  // PATCH { product, option, text } → the wording of one option's piece of the
  // prompt (Emoji, Name inside the sentence, a voice). text null → the built one.
  if (body?.option !== undefined) {
    if (!isProduct(product) || !isOptionPromptKey(body.option)) {
      return NextResponse.json({ error: 'Unknown product or option' }, { status: 400 })
    }
    const text = body?.text == null ? null : String(body.text)
    if (text && text.length > PROMPT_MAX) {
      return NextResponse.json({ error: `Too long (max ${PROMPT_MAX} characters).` }, { status: 400 })
    }
    try {
      await setOptionPrompt(product, body.option, text)
      return NextResponse.json({ ok: true })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }
  const category = String(body?.category ?? '')
  if (!isProduct(product) || !isLinkCategory(category)) {
    return NextResponse.json({ error: 'Unknown product or audience' }, { status: 400 })
  }
  const prompt = body?.prompt == null ? null : String(body.prompt)
  if (prompt && prompt.length > PROMPT_MAX) {
    return NextResponse.json({ error: `The prompt is too long (max ${PROMPT_MAX} characters).` }, { status: 400 })
  }
  try {
    await setEditedPrompt(product, category, prompt)
    return NextResponse.json({ ok: true, edited: !!(prompt && prompt.trim()) })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
