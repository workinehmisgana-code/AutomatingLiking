import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { isAdminEmail, isGenre, CLICK_PLATFORMS } from '@/lib/config'
import {
  getPlatformLimits,
  setPlatformLimit,
  setPlatformEnabled,
  setPlatformRetireEnabled,
  setPlatformHarvestEnabled,
  setPlatformRetireParams,
  resetGenreLimits,
} from '@/lib/db'

export const dynamic = 'force-dynamic'

async function requireAdmin(): Promise<boolean> {
  const session = await auth.api.getSession({ headers: await headers() })
  return isAdminEmail(session?.user?.email)
}

// GET — every platform's { limit, windowMs, enabled, retireEnabled,
// harvestEnabled }. There is no global master switch: each platform is governed
// entirely by its own flags.
export async function GET(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    // ?genre=website: that genre's rules (its own where it has them, the shared ones
    // where it does not, each marked `custom`). No genre: the shared rules.
    const g = req.nextUrl.searchParams.get('genre')
    const limits = await getPlatformLimits(isGenre(g) ? g : undefined)
    return NextResponse.json({ limits })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}

// POST — one of (all are per-platform; `platform` is always required):
//   { platform, enabled }              flip that platform's HOURLY quota switch
//   { platform, retireEnabled }        flip that platform's RETIREMENT switch
//   { platform, harvestEnabled }       flip that platform's AUTOMATIC CHANNEL
//                                      EXTRACTION switch
//   { platform, limit, windowMs }      save that platform's quota + wait window
export async function POST(req: NextRequest) {
  if (!(await requireAdmin())) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  let b: Record<string, unknown>
  try {
    b = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON' }, { status: 400 })
  }

  // `genre`: the change is that genre's own, leaving every other genre and the shared
  // rules alone. Absent: the shared rules, as before. `reset: true` (with a genre) drops
  // the genre's own rule for the platform, or for every platform when none is named.
  const genre = isGenre(b?.genre) ? (b.genre as string) : undefined
  const platformArg = String(b?.platform ?? '').trim()
  if (genre && b?.reset === true) {
    try {
      await resetGenreLimits(genre, platformArg || undefined)
      return NextResponse.json({ ok: true, limits: await getPlatformLimits(genre) })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }
  const knownPlatform = CLICK_PLATFORMS.includes(platformArg as (typeof CLICK_PLATFORMS)[number])

  // Per-platform RETIREMENT NUMBERS — { platform, retireDivisor, retireMin }: likes / divisor = users
  // needed (0 = a flat number), never fewer than retireMin. Clamped on save.
  if (platformArg && (b?.retireDivisor !== undefined || b?.retireMin !== undefined)) {
    if (!knownPlatform) return NextResponse.json({ error: 'Unknown platform' }, { status: 400 })
    try {
      const cur = (await getPlatformLimits(genre))[platformArg]
      await setPlatformRetireParams(
        platformArg,
        b.retireDivisor ?? cur?.retireDivisor,
        b.retireMin ?? cur?.retireMin,
        genre
      )
      return NextResponse.json({ ok: true, limits: await getPlatformLimits(genre) })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }

  // Per-platform AUTOMATIC CHANNEL EXTRACTION toggle — { platform, harvestEnabled }.
  if (platformArg && typeof b?.harvestEnabled === 'boolean') {
    if (!knownPlatform) return NextResponse.json({ error: 'Unknown platform' }, { status: 400 })
    try {
      await setPlatformHarvestEnabled(platformArg, b.harvestEnabled, genre)
      return NextResponse.json({ ok: true, limits: await getPlatformLimits(genre) })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }

  // Per-platform RETIREMENT toggle — { platform, retireEnabled }.
  if (platformArg && typeof b?.retireEnabled === 'boolean') {
    if (!knownPlatform) return NextResponse.json({ error: 'Unknown platform' }, { status: 400 })
    try {
      await setPlatformRetireEnabled(platformArg, b.retireEnabled, genre)
      return NextResponse.json({ ok: true, limits: await getPlatformLimits(genre) })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }

  // Per-platform HOURLY-quota toggle — { platform, enabled }.
  if (platformArg && typeof b?.enabled === 'boolean') {
    if (!knownPlatform) return NextResponse.json({ error: 'Unknown platform' }, { status: 400 })
    try {
      await setPlatformEnabled(platformArg, b.enabled, genre)
      return NextResponse.json({ ok: true, limits: await getPlatformLimits(genre) })
    } catch (e) {
      return NextResponse.json({ error: String(e) }, { status: 500 })
    }
  }

  // Anything else must be a limit/window save, which is also per-platform.
  const platform = platformArg
  const limit = Math.trunc(Number(b?.limit))
  const windowMs = Math.trunc(Number(b?.windowMs))
  if (!knownPlatform) {
    return NextResponse.json({ error: 'Unknown platform' }, { status: 400 })
  }
  if (!Number.isFinite(limit) || !Number.isFinite(windowMs) || windowMs < 1000) {
    return NextResponse.json({ error: 'Invalid limit or window' }, { status: 400 })
  }
  try {
    await setPlatformLimit(platform, limit, windowMs, genre)
    return NextResponse.json({ ok: true, limits: await getPlatformLimits(genre) })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
