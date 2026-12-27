import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { isAdminEmail, isGenre, genreOfRow, CLICK_PLATFORMS } from '@/lib/config'
import {
  getBlockedPoolUrls,
  getEffectivePlatformLimits,
  getRetiringClickCounts,
  ourRatioRetiredSet,
  reviveSet,
} from '@/lib/db'
import { loadVideosJson, retiredUrlSet } from '@/lib/videos'
import { ensureGenreRegistry } from '@/lib/genreStore'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// How many links are retired right now, per platform, for the "Link limits per platform" panel.
//
// The same sets the worker feeds use (app/api/app/links): retired by the click rule (platform and
// genre retirement numbers), plus the TikTok links our comments crowd (the comment-share rule), minus
// the links the revive rule brings back. Blocked links are left out of both numbers, as they are
// hidden from workers whatever their state.
//
// GET ?genre=website: that genre's links only. No genre: every genre.
//   { platforms: { tiktok: { total, retired, byClicks, byShare } , ... } }

export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() }).catch(() => null)
  if (!isAdminEmail(session?.user?.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    await ensureGenreRegistry().catch(() => [])
    const g = req.nextUrl.searchParams.get('genre')
    const genre = isGenre(g) ? g : ''
    const [all, eff, counts, blockedList] = await Promise.all([
      loadVideosJson().catch(() => []),
      getEffectivePlatformLimits(),
      getRetiringClickCounts().catch(() => ({}) as Record<string, number>),
      getBlockedPoolUrls().catch(() => [] as string[]),
    ])
    const blocked = new Set(blockedList)
    const videos = all.filter(
      (v) => v.url && !blocked.has(String(v.url)) && (!genre || genreOfRow(v as { genre?: unknown }) === genre)
    )
    const byClicks = retiredUrlSet(videos, counts, eff.retireTokens, eff.retireTable)
    const byShare = await ourRatioRetiredSet(videos).catch(() => new Set<string>())
    const revived = await reviveSet(videos).catch(() => new Set<string>())
    const platforms: Record<string, { total: number; retired: number; byClicks: number; byShare: number }> = {}
    for (const p of CLICK_PLATFORMS) platforms[p] = { total: 0, retired: 0, byClicks: 0, byShare: 0 }
    for (const v of videos) {
      const p = String(v.platform ?? '')
      const row = platforms[p]
      if (!row) continue
      const url = String(v.url)
      row.total++
      const c = byClicks.has(url)
      const s = byShare.has(url)
      if (c) row.byClicks++
      if (s) row.byShare++
      if ((c || s) && !revived.has(url)) row.retired++
    }
    return NextResponse.json({ ok: true, genre, platforms })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
