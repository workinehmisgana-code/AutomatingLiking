import { NextResponse, type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { genreOfProduct, isAdminEmail, PRODUCTS } from '@/lib/config'
import {
  getActiveCommentProducts,
  getPriorityServe,
  setPriorityServe,
  getPriorityBlockedCounts,
  getPriorityBlockedLinks,
} from '@/lib/db'
import { ensureGenreRegistry } from '@/lib/genreStore'

export const dynamic = 'force-dynamic'

// Priority serving (lib/db PriorityServe): the admin's product ranking and the
// number of serves each product gets on a link before the next one is tried.
//
//   GET                { setting, products: [{ id, genre, active }], blockedCounts: { genre: n } }
//   GET ?blocked=1[&genre=g]   { links: [...] } — the links it blocked, newest first
//   POST { setting }   save it; returns the same

async function admin(): Promise<boolean> {
  const session = await auth.api.getSession({ headers: await headers() }).catch(() => null)
  return isAdminEmail(session?.user?.email)
}

async function state() {
  await ensureGenreRegistry().catch(() => [])
  const [setting, active, blockedCounts] = await Promise.all([
    getPriorityServe(),
    getActiveCommentProducts().catch(() => [] as string[]),
    getPriorityBlockedCounts().catch(() => ({}) as Record<string, number>),
  ])
  const products = [...PRODUCTS].map((id) => ({ id, genre: genreOfProduct(id), active: active.includes(id) }))
  return { setting, products, blockedCounts }
}

export async function GET(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  if (req.nextUrl.searchParams.get('blocked') === '1') {
    const genre = String(req.nextUrl.searchParams.get('genre') ?? '').trim().toLowerCase()
    try {
      return NextResponse.json({ links: await getPriorityBlockedLinks(genre) })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }
  return NextResponse.json(await state())
}

export async function POST(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = (await req.json().catch(() => ({}))) as { setting?: unknown }
  try {
    await setPriorityServe(body.setting)
    return NextResponse.json({ ok: true, ...(await state()) })
  } catch (e) {
    return NextResponse.json({ error: (e as Error)?.message || String(e) }, { status: 400 })
  }
}
