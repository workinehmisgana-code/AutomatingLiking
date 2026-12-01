// Moving links from the verify staging list into the main pool (videos.json).
//
// Lifted out of the admin route so the hourly channel harvest can merge without
// impersonating an admin over HTTP. One implementation, two callers: a second
// copy of this would drift, and the thing it would drift on is what the pool
// contains.

import { fetchPoolRows } from './videos'
import { ensurePoolReady, getPoolRowsByKeys, markPoolChanged, poolCount, poolKey, upsertPoolRows } from './poolStore'
import { DEFAULT_GENRE, platformFromUrl } from './config'
import {
  getVerifyLinksByUrls,
  getVerifyLinksByAccounts,
  deleteVerifyLinks,
  saveLinkTitles,
  getBlockedIndex,
  type VerifyLinkRow,
} from './db'

export type Video = Record<string, unknown> & { url?: unknown }

export interface MergeResult {
  added: number
  updated: number
  removed: number
  skippedBlocked: number
  count: number
}

/** Dedup key: the pool's own (lib/poolStore poolKey). */
export function urlKey(v: Video): string {
  return poolKey(v)
}

export async function loadVideos(): Promise<Video[]> {
  // lib/videos fetchPoolRows: the lightest way to read the 140 MB pool.
  return (await fetchPoolRows()) as Video[]
}

/** The pool row a staged link becomes when it is merged. */
export function verifyRowToVideo(r: VerifyLinkRow, now: string): Video {
    // FROM A KEYWORD SEARCH (a Control Center upload the title check held
    // back): it joins the SEARCH clusters, with its keyword and rank, exactly
    // as it would have had the check passed it. A channel-harvested link has
    // no rank and stays posted-date only.
    const fromSearch = r.search_rank > 0
    return {
    url: r.url,
    platform: platformFromUrl(r.url),
    author: (r.account ?? '').replace(/^@/, ''),
    search_query: fromSearch ? r.search_query ?? '' : '',
    search_rank: fromSearch ? r.search_rank : 0, // no rank — clusters by posted date only
    // A search link's like_count is what the search grid showed (views on
    // TikTok), as for every other search link in the pool.
    like_count: fromSearch && r.view_count > 0 ? r.view_count : r.heart_count,
    // Explicit LIKE count. TikTok's search grid only exposes views, so a link's
    // like_count means views for search-scraped links and likes for these —
    // indistinguishable once stored. Channel scrapes give the real diggCount, so
    // record it under its own name and let the scoring rely on it.
    heart_count: r.heart_count,
    posted_date: r.posted_date ?? '',
    scraped_at: now,
    // Search links are not date-only: they belong in the rank clusters.
    ...(fromSearch ? { source: 'search' } : { date_only: true }), // date_only: exclude from rank clusters
    // THE STAGED ROW'S OWN GENRE, inherited from the channel it came from when
    // that channel was added by hand. It was a constant here while verify_link
    // had no genre column; it has one now, so a cocodly channel's videos reach
    // the cocodly pool instead of the humanizer one.
    //
    // A row staged before the column existed reads as the default, which is
    // what every channel harvested so far actually is.
    genre: r.genre || DEFAULT_GENRE,
  }
}

/**
 * Merge verify-list links into the pool.
 *
 * Give it URLs, or channel handles to take everything those channels still have
 * staged. Returns what changed; merging nothing is not an error.
 */
export async function mergeVerifyLinks(opts: {
  urls?: string[]
  accounts?: string[]
  /** Only staged links of this genre (the admin's switch); all when omitted. */
  genre?: string
}): Promise<MergeResult> {
  const urls = (opts.urls ?? []).map((u) => String(u ?? '').trim()).filter(Boolean)
  const accounts = (opts.accounts ?? []).map((a) => String(a ?? '').trim()).filter(Boolean)
  if (urls.length === 0 && accounts.length === 0) {
    return { added: 0, updated: 0, removed: 0, skippedBlocked: 0, count: 0 }
  }

  const fetched = accounts.length
    ? await getVerifyLinksByAccounts(accounts)
    : await getVerifyLinksByUrls(urls)
  const allRows = opts.genre
    ? fetched.filter((r) => (r.genre || DEFAULT_GENRE) === opts.genre)
    : fetched
  if (allRows.length === 0) {
    return { added: 0, updated: 0, removed: 0, skippedBlocked: 0, count: 0 }
  }

  // A blocked link must never be merged back into the pool — every serve path
  // filters it out anyway, so it would be dead weight in videos.json and would
  // contradict the Links page, where it already reads as blocked. It still
  // LEAVES the verify list: blocking IS a decision, so it should not come back
  // for judging a second time.
  //
  // Blocked FOR THE GENRE IT IS BEING MERGED INTO. A link blocked as unrelated
  // to humanizers, staged again from a website-builder channel, is a website
  // candidate and merges.
  const blocked = await getBlockedIndex().catch(() => new Map<string, Set<string>>())
  const verifyRows = allRows.filter((r) => !blocked.get(r.url)?.has(r.genre || DEFAULT_GENRE))
  const skippedBlocked = allRows.length - verifyRows.length
  const mergedUrls = allRows.map((r) => r.url)

  const now = new Date().toISOString()
  const incoming: Video[] = verifyRows.map((r) => verifyRowToVideo(r, now))

  // Append, de-duped by URL. A URL already in the pool keeps its stored row
  // (clicks, title, search rank and the rest stay intact) and only has its
  // engagement refreshed — and only with a valid positive value, so a scrape
  // that returned 0 never wipes a real count.
  // Only the stored rows these links name — the pool is in Postgres now
  // (lib/poolStore), and reading all of it is what ran functions out of memory.
  await ensurePoolReady()
  const byUrl = (await getPoolRowsByKeys(incoming.map(urlKey))) as Map<string, Video>
  const write = new Map<string, Video>()
  let added = 0
  let updated = 0
  for (const v of incoming) {
    const k = urlKey(v)
    if (!k) continue
    const stored = byUrl.get(k)
    if (!stored) {
      if (!write.has(k)) added++
      byUrl.set(k, v)
      write.set(k, v)
      continue
    }
    let changed = false
    const nextLikes = Number(v.like_count)
    if (Number.isFinite(nextLikes) && nextLikes > 0 && nextLikes !== Number(stored.like_count)) {
      stored.like_count = nextLikes
      changed = true
    }
    // Backfill the real like count on rows merged before heart_count was written
    // here. Without this the field only ever lands on newly-inserted rows.
    const nextHearts = Number(v.heart_count)
    if (Number.isFinite(nextHearts) && nextHearts > 0 && nextHearts !== Number(stored.heart_count)) {
      stored.heart_count = nextHearts
      changed = true
    }
    if (Number(v.search_rank) > 0 && !(Number(stored.search_rank) > 0)) {
      stored.search_rank = v.search_rank
      stored.search_query = v.search_query
      delete stored.date_only
      changed = true
    }
    if (!String(stored.posted_date ?? '') && String(v.posted_date ?? '')) {
      stored.posted_date = v.posted_date
      changed = true
    }
    if (changed) {
      updated++
      write.set(k, stored)
    }
  }

  // New links go to the end of the pool; videos.json follows within a minute.
  await upsertPoolRows(Array.from(write.values()))
  if (write.size > 0) await markPoolChanged()

  // Cache their titles so the main list shows them, then drop from the verify list.
  const titles: Record<string, string> = {}
  for (const r of verifyRows) if (r.title) titles[r.url] = r.title
  await saveLinkTitles(titles).catch(() => {})
  const removed = await deleteVerifyLinks(mergedUrls)

  return { added, updated, removed, skippedBlocked, count: await poolCount().catch(() => 0) }
}
