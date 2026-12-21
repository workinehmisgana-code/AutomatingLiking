import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { isAdminEmail } from '@/lib/config'
import { publishPoolIfChanged } from '@/lib/poolStore'

export const dynamic = 'force-dynamic'
// The first run after the deploy moves the whole pool from videos.json into
// Postgres; after that a run is a rescore and/or one write of videos.json.
export const maxDuration = 300

// Every minute: bring videos.json up to date with the pool table.
//
// The link pool lives in Postgres (lib/poolStore). Writers — uploads, merges,
// deletes, unblocks, the Recluster button — change only their own rows and
// leave a note; this job rescores when asked and writes the snapshot every
// reader downloads. Nothing changed → it reads four counters and stops.
//
// WHO MAY CALL IT
//  * Vercel's scheduler, with `Authorization: Bearer $CRON_SECRET`.
//  * A signed-in admin (POST), to publish now instead of at the next minute.

function isCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  return !!secret && req.headers.get('authorization') === `Bearer ${secret}`
}

async function authorised(req: NextRequest): Promise<boolean> {
  if (isCron(req)) return true
  const session = await auth.api.getSession({ headers: await headers() }).catch(() => null)
  if (isAdminEmail(session?.user?.email)) return true
  // No secret configured at all: let the scheduler through rather than have
  // the pool silently never publish.
  return !process.env.CRON_SECRET
}

async function run(force = false): Promise<NextResponse> {
  try {
    return NextResponse.json({ ok: true, ...(await publishPoolIfChanged({ force })) })
  } catch (e) {
    return NextResponse.json({ error: `Pool publish failed: ${String(e)}` }, { status: 500 })
  }
}

export async function GET(req: NextRequest) {
  if (!(await authorised(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  return run()
}

export async function POST(req: NextRequest) {
  if (!(await authorised(req))) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  // An admin asking by hand means NOW, whatever the spacing says (lib/poolStore).
  return run(!isCron(req))
}
