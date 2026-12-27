import { NextResponse, type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { isAdminEmail, isGenre, PRODUCTS, productsInGenre } from '@/lib/config'
import { getActiveCommentProducts, getReviveRule, getReviveRuleFor, resetReviveRule, reviveSet, reviveSetFor, setReviveRule } from '@/lib/db'
import { loadVideosJson } from '@/lib/videos'
import { ensureGenreRegistry } from '@/lib/genreStore'

export const dynamic = 'force-dynamic'

// The revive rule (lib/db ReviveRule): links opened by many workers that still
// carry none of our comments come back, served one chosen product.
//
//   GET            { rule, products, active, covered }
//   POST { rule }  save it; returns the same

async function admin(): Promise<boolean> {
  const session = await auth.api.getSession({ headers: await headers() }).catch(() => null)
  return isAdminEmail(session?.user?.email)
}

// With a genre: that genre's own rule (its product has to be one of the genre's), counted over
// its own links. Without: the shared rule, which applies to the genre its product belongs to.
async function state(genre?: string) {
  await ensureGenreRegistry().catch(() => [])
  const [mine, active, videos] = await Promise.all([
    genre ? getReviveRuleFor(genre) : getReviveRule().then((rule) => ({ rule, own: false })),
    getActiveCommentProducts().catch(() => [] as string[]),
    loadVideosJson().catch(() => []),
  ])
  const rule = mine.rule
  // Counted only when on: the pool links it is bringing back right now.
  const covered = rule.enabled ? (await reviveSetFor(rule, videos as never).catch(() => new Set<string>())).size : 0
  return { rule, own: mine.own, products: genre ? productsInGenre(genre) : [...PRODUCTS], active, covered }
}

export async function GET(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const g = req.nextUrl.searchParams.get('genre')
  return NextResponse.json(await state(isGenre(g) ? g : undefined))
}

export async function POST(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = (await req.json().catch(() => ({}))) as { rule?: unknown; genre?: unknown; reset?: unknown }
  try {
    await ensureGenreRegistry().catch(() => [])
    const genre = isGenre(body.genre) ? body.genre : undefined
    if (genre && body.reset === true) await resetReviveRule(genre)
    else await setReviveRule(body.rule, genre)
    return NextResponse.json({ ok: true, ...(await state(genre)) })
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message || String(e) }, { status: 400 })
  }
}
