import { NextResponse, type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { isAdminEmail, isGenre } from '@/lib/config'
import {
  getOurRatioMinComments,
  getOurRatioRetirePct,
  getOurRatioRetiredUrls,
  getOurRatioRules,
  getOurRatioRuleFor,
  resetOurRatioRule,
  setOurRatioMinComments,
  setOurRatioRetirePct,
  setOurRatioSteps,
} from '@/lib/db'
import { getPoolGenreIndex } from '@/lib/videos'
import { ensureGenreRegistry } from '@/lib/genreStore'

export const dynamic = 'force-dynamic'

// Retire a TikTok link once our comments make up this share of its comments
// (see OUR_RATIO_RETIRE_DEFAULT in lib/config).
//
//   GET                          { pct, minComments, retired }
//                                retired = scanned links the rule retires now
//   POST { pct?, minComments?, steps? }  save any of them (pct 0 = off,
//                                minComments 0 = no minimum). steps = size tiers
//                                [{ upTo, pct, min }], upTo null = above the last; they
//                                replace the single pct/min; [] removes them.

async function admin(): Promise<boolean> {
  const session = await auth.api.getSession({ headers: await headers() }).catch(() => null)
  return isAdminEmail(session?.user?.email)
}

// With a genre (?genre= / body.genre): that genre's own rule — its own percentage and/or minimum
// where saved, the shared one where not — and `retired` counts only that genre's links.
// Without: the shared rule, counting the genres that follow it.
async function state(genre?: string) {
  await ensureGenreRegistry().catch(() => [])
  const { shared, byGenre } = await getOurRatioRules()
  const mine = genre ? await getOurRatioRuleFor(genre) : { ...shared, own: { pct: false, min: false, steps: false } }
  const urls = mine.pct > 0 ? await getOurRatioRetiredUrls(mine.pct, mine.min, mine.steps).catch(() => [] as string[]) : []
  const idx = await getPoolGenreIndex()
  const retired = urls.filter((u) => {
    const g = idx.get(u) ?? 'humanizer'
    return genre ? g === genre : !byGenre[g]
  }).length
  return { pct: mine.pct, minComments: mine.min, steps: mine.steps ?? [], retired, own: mine.own, shared }
}

export async function GET(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const g = req.nextUrl.searchParams.get('genre')
  await ensureGenreRegistry().catch(() => [])
  return NextResponse.json(await state(isGenre(g) ? g : undefined))
}

export async function POST(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = (await req.json().catch(() => ({}))) as { pct?: unknown; minComments?: unknown; steps?: unknown; genre?: unknown; reset?: unknown }
  try {
    await ensureGenreRegistry().catch(() => [])
    const genre = isGenre(body.genre) ? body.genre : undefined
    if (genre && body.reset === true) await resetOurRatioRule(genre)
    if (body.pct !== undefined) await setOurRatioRetirePct(body.pct, genre)
    if (body.minComments !== undefined) await setOurRatioMinComments(body.minComments, genre)
    if (body.steps !== undefined) await setOurRatioSteps(body.steps, genre)
    return NextResponse.json({ ok: true, ...(await state(genre)) })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
