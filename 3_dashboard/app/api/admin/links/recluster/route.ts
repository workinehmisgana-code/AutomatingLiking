import { NextResponse, type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { reclusterPool } from '@/lib/recluster'
import { auth } from '@/lib/auth'
import { isAdminEmail, type DateWeights, normalizeDateWeights } from '@/lib/config'
import { getDateWeights, setDateWeights } from '@/lib/db'
import { getRescoreState } from '@/lib/poolStore'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

// POST — recompute the posted-date cluster scores for every NON-BLOCKED link and
// write them back to videos.json.
//
// Scoring normally happens at upload. This button exists because the score is
// RELATIVE — recency and hearts are percentiles across the pool — so
// it drifts as links are blocked or deleted, and it is stale outright after the
// weights are changed. Blocked links are excluded from the population, not just
// skipped: leaving them in would let links nobody can ever be served distort the
// percentiles for the links that are.
// GET — the weights currently in force, so the modal opens on the real values
// rather than on the compiled defaults.
// GET ?progress=1 — how far the queued rescore has got, for the progress bar.
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!isAdminEmail(session?.user?.email)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  if (req.nextUrl.searchParams.get('progress')) {
    return NextResponse.json(await getRescoreState())
  }
  return NextResponse.json({ weights: await getDateWeights() })
}

export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!isAdminEmail(session?.user?.email)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }

  // Weights from the modal, if it sent any. They are SAVED before scoring, so an
  // upload later on scores with the same weights the admin last applied here
  // instead of quietly reverting the pool to the compiled defaults.
  let weights: DateWeights
  const body = await req.json().catch(() => null)
  if (body && typeof body === 'object' && 'weights' in body) {
    const w = normalizeDateWeights((body as { weights: Partial<DateWeights> }).weights)
    weights = await setDateWeights(w)
  } else {
    weights = await getDateWeights()
  }
  try {
    // Queued: /api/cron/pool rescores the whole pool with the weights just
    // saved, within a minute or two (lib/recluster).
    const r = await reclusterPool(weights, { urgent: true })
    return NextResponse.json({ ok: true, ...r })
  } catch (e) {
    return NextResponse.json({ error: `Recluster failed: ${String(e)}` }, { status: 500 })
  }
}
