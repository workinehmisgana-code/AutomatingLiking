import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { getAdminGenreScope } from '@/lib/adminGenre'
import { isAdminEmail, productsFilterFor } from '@/lib/config'
import { getUserClicks, getUserLinkPace, removeAllUserClicks, LINK_PACE_BREAK_MS } from '@/lib/db'

export const dynamic = 'force-dynamic'

// GET /api/admin/user-clicks?userId=<id> — every link the user has clicked
// (opened), newest first. Admin only.
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!isAdminEmail(session?.user?.email)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  const userId = (req.nextUrl.searchParams.get('userId') || '').trim()
  if (!userId) return NextResponse.json({ error: 'Missing userId' }, { status: 400 })
  try {
    // The switch's genre only (every product in All).
    const clicks = await getUserClicks(userId, productsFilterFor(await getAdminGenreScope()))
    // Daily average time between consecutive links (lib/db recordLinkPace).
    const pace = await getUserLinkPace(userId).catch(() => [])
    return NextResponse.json({ clicks, pace, paceBreakMin: LINK_PACE_BREAK_MS / 60_000 })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

// DELETE { userId } — remove all of this user's clicks, giving back one click of
// quota to each link they clicked (used for unverified users). Admin only.
export async function DELETE(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!isAdminEmail(session?.user?.email)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  let userId = ''
  try {
    const b = await req.json()
    userId = String(b?.userId ?? '').trim()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }
  if (!userId) return NextResponse.json({ error: 'Missing userId' }, { status: 400 })
  try {
    const removed = await removeAllUserClicks(userId)
    return NextResponse.json({ removed })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
