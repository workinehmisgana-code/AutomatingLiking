import { NextResponse, type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { isAdminEmail } from '@/lib/config'
import { getServedCheck, setServedCheck } from '@/lib/servedCheck'

export const dynamic = 'force-dynamic'

async function admin(): Promise<boolean> {
  const session = await auth.api.getSession({ headers: await headers() })
  return isAdminEmail(session?.user?.email)
}

// GET — how often the served-link check starts and how long after a click it reads.
// POST { everyMin, lagMin } — change them; applies from the next minute.
export async function GET() {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  return NextResponse.json({ timing: await getServedCheck() })
}

export async function POST(req: NextRequest) {
  if (!(await admin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const body = await req.json().catch(() => ({}))
  return NextResponse.json({ timing: await setServedCheck(body) })
}
