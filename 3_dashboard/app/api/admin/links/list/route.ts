import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { getAdminGenreScope } from '@/lib/adminGenre'
import { isAdminEmail } from '@/lib/config'
import {
  buildAdminLinks,
  hydrateAdminLinks,
  needsFor,
  filterAdminLinks,
  parseLinkQuery,
  sortAdminLinks,
  type LinkQuery,
} from '@/lib/adminLinks'

export const dynamic = 'force-dynamic'
export const maxDuration = 300

// How many rows one request may return. The page renders a window; the totals
// and the filtering are computed over the whole pool regardless.
const MAX_ROWS = 1000

// The page's filters, parsed by the one shared parser, plus the paging this
// endpoint alone needs. Every other endpoint that scopes work to "the links
// currently filtered" reads the same query the same way.
async function parseQuery(sp: URLSearchParams): Promise<LinkQuery> {
  return {
    ...parseLinkQuery(sp),
    // THE MASTER SWITCH, not the query string: every admin list is one
    // genre's, and a stale tab sending another genre must not mix them. ''
    // (the switch's All) is every genre, which filterAdminLinks already reads.
    genre: await getAdminGenreScope(),
    offset: Math.max(0, Number(sp.get('offset')) || 0),
    limit: Math.min(MAX_ROWS, Math.max(1, Number(sp.get('limit')) || MAX_ROWS)),
  }
}

// GET — one window of the admin links list, plus pool-wide counts and the
// filter option lists. `urls=1` instead returns EVERY matching URL and no rows:
// the bulk Delete/Block actions operate on the whole filtered set, not just the
// window, so they need the full list without paying for the row payload.
export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!isAdminEmail(session?.user?.email)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  }
  try {
    const qy = await parseQuery(req.nextUrl.searchParams)
    // The retired count needs the click table whole; the page asks for it on its own
    // so the rows do not wait for it.
    if (req.nextUrl.searchParams.get('counts') === '1') {
      const full = await buildAdminLinks(qy.product ?? '')
      return NextResponse.json({ counts: full.counts })
    }
    // Only the tables this query's filters and sort read are loaded whole; the
    // window's other columns are looked up by URL (hydrateAdminLinks).
    const needs = needsFor(qy)
    const built = await buildAdminLinks(qy.product ?? '', needs)
    const matched = sortAdminLinks(filterAdminLinks(built.rows, qy, built.retirePlatforms), qy)

    if (req.nextUrl.searchParams.get('urls') === '1') {
      return NextResponse.json({ urls: matched.map((l) => l.url), matched: matched.length })
    }

    const offset = Math.min(qy.offset ?? 0, Math.max(0, matched.length - 1))
    return NextResponse.json({
      rows: await hydrateAdminLinks(
        matched.slice(offset, offset + (qy.limit ?? MAX_ROWS)),
        qy.product ?? '',
        new Set(needs),
        built.retirePlatforms,
        built.retireTable
      ),
      matched: matched.length,
      offset,
      limit: qy.limit ?? MAX_ROWS,
      counts: built.counts,
      keywords: built.keywords,
      // Which genre pools have links, so the filter cannot offer an empty one.
      genres: built.genres,
      uploadDays: built.uploadDays,
      products: built.products,
      retirePlatforms: built.retirePlatforms,
    })
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
