import { NextRequest, NextResponse } from 'next/server'
import { saveLinkTitles, getVerifyLinkUrlsAmong, saveVerifyLinks } from '@/lib/db'
import {
  countDateOnlyForPlatforms,
  deletePoolKeys,
  ensurePoolReady,
  getPoolRowsByKeys,
  getRankRowsForPlatforms,
  isDateOnly,
  markPoolChanged,
  poolCount,
  poolKey,
  upsertPoolRows,
} from '@/lib/poolStore'
import { classifyRelatedByGenre } from '@/lib/titleClassify'
import { DEFAULT_GENRE, genreOfRow, isGenre, repairRowPlatform } from '@/lib/config'
import { ensureGenreRegistry } from '@/lib/genreStore'

// The title check (below) can take a while on a big batch: up to 100 titles a
// model call, all calls at once.
export const maxDuration = 60

/** How long the title check may take before the upload goes ahead without it. */
const CHECK_BUDGET_MS = 35_000

type Video = Record<string, unknown> & {
  url?: unknown
  search_query?: unknown
  platform?: unknown
  title?: unknown
}

/**
 * Pull the scraped `title` off each incoming row and DELETE it from the row.
 *
 * Titles are cached in the `link_title` table, never in videos.json: that blob is
 * re-read in full on every dashboard render, and ~37k captions would add several
 * MB to every one of those reads for data the pages already get from the DB.
 *
 * Mutates `rows` in place. Returns { url: title } for the ones worth keeping.
 */
function takeTitles(rows: Video[]): Record<string, string> {
  const titles: Record<string, string> = {}
  for (const v of rows) {
    const url = String(v.url ?? '').trim()
    const title = String(v.title ?? '').trim()
    // Always strip the field, even when blank, so it can never reach the blob.
    if ('title' in v) delete v.title
    if (url && title) titles[url] = title
  }
  return titles
}

function platformOf(v: Video): string {
  return String(v.platform ?? 'unknown')
}

/** Refresh a stored link's fields from a fresh upload of the same URL: the
 *  engagement (like/heart or view) count and the search rank. Each is only
 *  overwritten with a VALID POSITIVE value that differs — so a scrape that
 *  momentarily returned 0/blank never wipes a real value. Returns true if any
 *  field changed. */
function refreshLink(stored: Video, incoming: Video): boolean {
  let changed = false
  // Engagement (like/heart or view) count.
  const nextLikes = Number(incoming.like_count)
  const curLikes = Number(stored.like_count)
  if (Number.isFinite(nextLikes) && nextLikes > 0 && nextLikes !== curLikes) {
    stored.like_count = nextLikes
    changed = true
  }
  // Search rank (position in the search results for its keyword).
  const nextRank = Number(incoming.search_rank)
  const curRank = Number(stored.search_rank)
  if (Number.isFinite(nextRank) && nextRank > 0 && nextRank !== curRank) {
    stored.search_rank = nextRank
    changed = true
  }
  // THE GENRE, OR A RE-UPLOAD SILENTLY LOSES IT. This function is the only
  // thing that touches a row we already hold, and it copied two numbers — so
  // re-scraping a website keyword that happens to return a link already in the
  // pool would leave that link reading as humanizer for ever.
  //
  // Only ever SET, never cleared: an upload that forgot to say which genre it
  // was must not be able to blank one that is already right.
  if (isGenre(incoming.genre) && incoming.genre !== stored.genre) {
    stored.genre = incoming.genre
    changed = true
  }
  return changed
}

/** Dedup key: lib/poolStore poolKey — the URL without query or trailing slash
 *  (YouTube watch URLs keep their ?v=). */
const urlKey = (v: Video): string => poolKey(v)

export async function POST(req: NextRequest) {
  // The added genres, current to the minute, before GENRES is read.
  await ensureGenreRegistry().catch(() => {})
  const secret = req.headers.get('x-upload-secret')
  if (!secret || secret !== process.env.UPLOAD_SECRET) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }


  let incoming: Video[]
  try {
    const body = await req.json()
    if (!Array.isArray(body)) throw new Error('Expected array')
    incoming = body as Video[]
  } catch {
    return NextResponse.json({ error: 'Invalid JSON — expected array of video objects' }, { status: 400 })
  }

  // Harvest + strip titles before anything looks at the rows. saveLinkTitles
  // upserts, so a re-upload refreshes a title, and it drops login-wall/placeholder
  // junk on its own.
  const titles = takeTitles(incoming)
  let titlesSaved = 0

  const modeParam = req.nextUrl.searchParams.get('mode')
  const mode = modeParam === 'append' ? 'append' : modeParam === 'dedupe' ? 'dedupe' : 'replace'

  // WHICH GENRE'S POOL THIS UPLOAD IS FOR, carried as one query param rather
  // than as a column on every row: a search run has exactly one genre, so a
  // column would repeat the same word two hundred times a file and would have to
  // be threaded through four duplicated CSV writers to say it.
  //
  // An unrecognised or missing value is DEFAULT_GENRE, not an error. Uploads come
  // from a desktop app that can be older than this deploy, and refusing the whole
  // file would lose a scrape; reading it as humanizer is what every pre-genre
  // upload already means.
  const genreParam = req.nextUrl.searchParams.get('genre')
  const genre = isGenre(genreParam) ? genreParam : DEFAULT_GENRE
  for (const v of incoming) {
    v.genre = genre
    // An older upload.py tags a Reddit post 'unknown'; the URL says Reddit.
    repairRowPlatform(v)
  }

  // ── THE TITLE CHECK: is each NEW link related to its genre? ──
  //
  // A keyword search brings back plenty that is not ours. Every link this upload
  // would ADD is judged by its title (and its channel's bio) with the same rule
  // as "Mark unrelated". Related ones go into the pool, in the search clusters,
  // as always. Unrelated ones are STAGED in Links to verify instead, keeping
  // their keyword and rank: verifying one by hand merges it into the SEARCH
  // clusters (lib/verifyMerge), not the posted-date ones.
  //
  // Not judged, and so going in as before: links already in the pool (they were
  // accepted once), links with no title (nothing to judge), and the whole batch
  // when the check fails or runs out of time — an upload never loses links to a
  // model outage. A link ALREADY waiting in Links to verify stays there (its
  // rank refreshed) rather than slipping in through a re-upload.
  // THE POOL IS IN POSTGRES (lib/poolStore): only the rows this batch names
  // are read, never the whole 400k-link pool — reading all of it is what got
  // this route killed for memory.
  try {
    await ensurePoolReady()
  } catch (e) {
    return NextResponse.json({ error: String(e instanceof Error ? e.message : e) }, { status: 503 })
  }
  const storedByKey: Map<string, Video> =
    mode === 'dedupe' ? new Map() : ((await getPoolRowsByKeys(incoming.map(urlKey))) as Map<string, Video>)
  let staged = 0
  let checked = 0
  let checkError = ''
  if (mode !== 'dedupe' && incoming.length > 0) {
    const inPool = new Set(storedByKey.keys())
    // Only the uploaded URLs are asked about — not the whole staging list, which
    // is 369k rows and was downloaded once per uploaded keyword.
    const waiting = new Set(
      await getVerifyLinkUrlsAmong(incoming.map((v) => String(v.url ?? '').trim())).catch(() => [] as string[])
    )
    const toStage = new Set<string>()
    const candidates: { url: string; title: string; genre: string }[] = []
    for (const v of incoming) {
      const url = String(v.url ?? '').trim()
      if (!url || inPool.has(urlKey(v))) continue
      if (waiting.has(url)) toStage.add(url)
      else if (titles[url]) candidates.push({ url, title: titles[url], genre })
    }
    if (candidates.length > 0) {
      try {
        const related = await Promise.race([
          classifyRelatedByGenre(candidates),
          new Promise<never>((_, rej) =>
            setTimeout(() => rej(new Error(`the title check took over ${CHECK_BUDGET_MS / 1000} s`)), CHECK_BUDGET_MS)
          ),
        ])
        const rel = new Set(related)
        checked = candidates.length
        for (const c of candidates) if (!rel.has(c.url)) toStage.add(c.url)
      } catch (e) {
        checkError = String(e instanceof Error ? e.message : e).slice(0, 300)
      }
    }
    if (toStage.size > 0) {
      const rows = incoming.filter((v) => toStage.has(String(v.url ?? '').trim()))
      const written = await saveVerifyLinks(
        rows.map((v) => ({
          url: String(v.url ?? '').trim(),
          account: String(v.author ?? ''),
          // A search grid's like_count is views on TikTok (see upload.py).
          view_count: v.like_count,
          heart_count: v.heart_count,
          posted_date: v.posted_date,
          title: titles[String(v.url ?? '').trim()] ?? '',
          genre,
          search_query: v.search_query,
          search_rank: Number(v.search_rank) > 0 ? v.search_rank : 1,
        }))
      ).catch((e) => {
        checkError = checkError || `could not stage: ${String(e).slice(0, 200)}`
        return -1
      })
      // Only held back once they are safely staged; otherwise they go in as before.
      if (written >= 0) {
        incoming = incoming.filter((v) => !toStage.has(String(v.url ?? '').trim()))
        staged = toStage.size
      }
    }
  }

  let replacedPlatforms: string[] = []
  let added = 0
  let removed = 0
  let updated = 0
  let protectedDateOnly = 0

  // An upload is a search-rank scrape, and it may only touch search-rank links.
  //
  // A link with no search rank takes part ONLY in the posted-date clusters —
  // it came from the verify list, not from a keyword search — and most of the
  // pool is in that state. A platform-scoped replace used to drop every stored
  // link of the incoming platforms that was not in the batch, which for a
  // TikTok upload meant deleting 93% of the pool. Now they are neither dropped
  // nor edited: an upload cannot reach them at all.
  const dateClusteredOnly = (v: Video): boolean => isDateOnly(v)

  try {
    if (mode === 'dedupe') {
      // The pool is keyed by URL in the database, so it cannot hold a
      // duplicate any more: nothing to clean.
    } else if (mode === 'append') {
      // Add genuinely new URLs; for URLs already stored, refresh their like/view
      // count and search rank if the new upload has different (valid) values —
      // otherwise leave the existing row untouched (never duplicated).
      const write = new Map<string, Video>()
      for (const v of incoming) {
        const k = urlKey(v)
        if (!k || write.has(k)) continue
        const stored = storedByKey.get(k)
        if (!stored) {
          write.set(k, v)
          added++
        } else if (dateClusteredOnly(stored)) {
          // Already stored, and posted-date only. Leave it exactly as it is —
          // refreshing it would rewrite a link this upload has no business in.
          protectedDateOnly++
        } else if (refreshLink(stored, v)) {
          write.set(k, stored)
          updated++
        }
      }
      await upsertPoolRows(Array.from(write.values()))
    } else {
      // Platform-scoped replace: only the platforms present in the incoming
      // batch are replaced; links for other platforms are left untouched.
      //
      // A URL that is ALREADY stored is UPDATED, not re-created: its stored row
      // is kept (so everything the dashboard added to it later survives) and
      // only its like/view count, search rank and genre are refreshed. Stored
      // search-rank links of these platforms AND THIS GENRE that are absent
      // from the batch are dropped, as "replace" implies.
      //
      // ONLY THIS UPLOAD'S GENRE: scoped by platform alone, a humanizer TikTok
      // upload dropped every website-builder TikTok link in the pool (the
      // cocodly links served on 2026-10-17 left the pool by the 18th). Another
      // genre's link that this batch re-uploads is taken over (refreshLink
      // re-stamps its genre), not kept twice.
      const incomingPlatforms = new Set(incoming.map(platformOf))
      replacedPlatforms = Array.from(incomingPlatforms)
      const incomingKeys = new Set(incoming.map(urlKey).filter(Boolean))
      const sameGenre = (v: Video): boolean => genreOfRow({ genre: v.genre }) === genre

      const rankRows = (await getRankRowsForPlatforms(replacedPlatforms)) as Map<string, Video>
      const storedForPlatforms = new Map<string, Video>()
      rankRows.forEach((v, k) => {
        if (sameGenre(v) || incomingKeys.has(k)) storedForPlatforms.set(k, v)
      })
      // Posted-date-only links this upload deliberately did not touch.
      protectedDateOnly = await countDateOnlyForPlatforms(replacedPlatforms)

      const byUrl = new Map<string, Video>()
      for (const v of incoming) {
        const k = urlKey(v)
        if (!k || byUrl.has(k)) continue
        // Already stored as posted-date only: an upload never touches it.
        const any = storedByKey.get(k)
        if (any && dateClusteredOnly(any)) continue
        const stored = storedForPlatforms.get(k)
        if (stored) {
          if (refreshLink(stored, v)) updated++
          byUrl.set(k, stored)
        } else {
          byUrl.set(k, v)
          added++
        }
      }
      const drop: string[] = []
      storedForPlatforms.forEach((_, k) => {
        if (!byUrl.has(k)) drop.push(k)
      })
      removed = drop.length
      await deletePoolKeys(drop)
      // Re-listed after the rest, in the batch's order, as rewriting the file did.
      await upsertPoolRows(Array.from(byUrl.values()), { moveToEnd: true })
    }
  } catch (e) {
    return NextResponse.json({ error: `Could not write the links: ${String(e)}` }, { status: 500 })
  }

  // The posted-date scores are percentiles over the whole pool, so a batch
  // moves every link's. That rescore — and writing videos.json for the readers
  // — is done by /api/cron/pool within a minute or two, not here: it is the
  // part that needs the whole pool in memory.
  if (mode !== 'dedupe') await markPoolChanged({ rescore: true }).catch(() => {})

  // Titles live in link_title, never in the pool.
  if (Object.keys(titles).length > 0) {
    titlesSaved = await saveLinkTitles(titles).catch(() => 0)
  }

  return NextResponse.json({
    ok: true,
    mode,
    genre,
    received: incoming.length + staged,
    added,
    // The title check: new links judged, those held back in Links to verify
    // as unrelated, and why the check did not run when it did not.
    checked,
    stagedUnrelated: staged,
    checkError,
    updated,
    removed,
    // Posted-date-only links this upload deliberately did not touch. Worth
    // reporting: it is usually far larger than everything else on this line.
    protectedDateOnly,
    titlesSaved,
    scored: 0,
    // The rescore is queued for /api/cron/pool (see above).
    rescoreQueued: mode !== 'dedupe',
    count: await poolCount().catch(() => 0),
    replacedPlatforms,
  })
}
