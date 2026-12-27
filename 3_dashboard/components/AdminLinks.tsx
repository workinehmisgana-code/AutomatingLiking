'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ScrollX from '@/components/ScrollX'
import { clampShare } from '@/lib/clusterMix'
import ScanHistory from '@/components/ScanHistory'
import CommentFrequency from '@/components/CommentFrequency'
import ServedExtract from '@/components/ServedExtract'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  RETIRE_MIN_TIKTOK_YT,
  clusterCountForDimension,
  SEARCH_FIELDS,
  DEFAULT_SEARCH_FIELDS,
  CLASSIFY_BATCH,
  type SearchField,
  GENRE_LABELS,
  DEFAULT_GENRE,
  audiencesForGenre,
  retiresHere,
} from '@/lib/config'

// Default (px) widths for the resizable columns; the Link column flexes to fill.
/** Audience labels and colours, matching the categorise progress bar. */
const CATEGORY_LABEL: Record<string, string> = {
  competitors: 'Competitors',
  ai_detector: 'AI detector',
  generic: 'Generic',
}
const CATEGORY_TONE: Record<string, string> = {
  competitors: 'text-rose-200 bg-rose-600/15 border-rose-500/40',
  ai_detector: 'text-amber-200 bg-amber-600/15 border-amber-500/40',
  generic: 'text-zinc-300 bg-zinc-800 border-zinc-700',
}

const DEFAULT_CW: Record<string, number> = {
  platform: 112, cluster: 96, pos: 64, keyword: 144, title: 288, rank: 88, clicked: 112,
  ratio: 124, parts: 132, ours: 120,
}

/** "st" / "nd" / "rd" / "th" for a 1-based position. */
function ordinalSuffix(n: number): string {
  const tens = n % 100
  if (tens >= 11 && tens <= 13) return 'th'
  return { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th'
}

// Short labels for the per-product breakdown. Six full product names do not fit
// in a column, and the initials stay readable at 10px where the names would be
// truncated to nothing.
const PRODUCT_TAG: Record<string, string> = {
  purifytext: 'PT',
  acoustictext: 'AT',
  prohumanly: 'PH',
  humlexic: 'HX',
  tintfolio: 'TF',
  kinprose: 'KP',
}
const tagFor = (p: string) => PRODUCT_TAG[p] ?? p.slice(0, 2).toUpperCase()

export interface LinkRow {
  url: string
  /** The pool it is served in (AdminLinkRow.genre); several in the switch's All. */
  genre?: string
  platform: string
  search_query: string
  search_rank: number
  like_count: number
  views: number | null
  statsAt: string | null
  /** true = photo carousel, false = real video, null = the ♥ refresh has not
   *  read this link yet. Not derivable from the URL. */
  isPhoto: boolean | null
  /** Audience the link was categorised into; '' until it has been. */
  category: string
  /** The counts behind activePct, shown beside it. */
  channelActive: number
  channelBlocked: number
  /** The blended posted-date score, and the three parts behind it. */
  date_score: number | null
  dsRecency: number | null
  dsVideo: number | null
  dsHearts: number | null
  posted_date: string
  scraped_at: string // ISO timestamp when scraped/uploaded to the dashboard
  unrelated: number
  blocked: boolean
  retireAt: number
  /** Retired by our comment share (🎯), whatever its clicks. */
  ratioRetired?: boolean
  rankCluster: number
  dateCluster: number
  combinedCluster: number
  /** 1-based place inside the link's own cluster, in serving order. */
  rankPos: number
  datePos: number
  date_only?: boolean // no search rank; clusters by posted date only
  title?: string // cached video title, sent with the row
  clicks?: number // distinct-user clicks, already scoped to the selected product
  activePct?: number | null // % of this link's channel still active (not blocked)
  /** Our comments on this video per product, from "Extract comments".
   *  {} = extracted and clean, null = never extracted. Different facts. */
  ourComments?: Record<string, number> | null
  /** How much of the video the extraction actually read. A "none" from a video
   *  where 12 of 981 comments were read is far weaker than one from 3 of 3. */
  scanRead?: number | null
  scanTotal?: number | null
  scanComplete?: boolean
}

type SortCol = 'cluster' | 'clicked_by' | 'unrelated' | 'ours' | 'pos' | 'rank'
type ClusterBy = 'rank' | 'date' | 'combined'

// What the search box does, in the words someone needs while looking at it.
const SEARCH_HINT =
  'Matches anywhere in the fields ticked under "in:".\n\n' +
  'URL, Keyword and Title describe the LINK. Channel name and Channel bio ' +
  'describe the ACCOUNT, so a hit on either returns every link that channel ' +
  'posted.\n\n' +
  'A field we hold nothing for never matches: a link with no title cannot be ' +
  'found by title, and one whose channel we never learned cannot be found by ' +
  'channel.\n\n' +
  'The same menu holds "Whole word only", which stops "human" from matching ' +
  '"humanizer", and "Match case".'

// Why the Rank header sorts the way it does. Long enough to be worth naming
// rather than inlining into the JSX.
const RANK_SORT_HINT =
  "Sort by the link's placing in the search results for its keyword.\n\n" +
  'First click puts #1 at the top, since a low number is a good placing. ' +
  'Click again for the worst placings, once more to turn it off.\n\n' +
  'Links with no search rank always sit at the far end, never at the #1 end.'

const PLATFORMS: { key: string; label: string; dot: string }[] = [
  { key: 'tiktok', label: 'TikTok', dot: 'bg-pink-500' },
  { key: 'youtube_shorts', label: 'YT Shorts', dot: 'bg-orange-500' },
  { key: 'youtube_videos', label: 'YT Videos', dot: 'bg-red-500' },
  { key: 'instagram', label: 'Instagram', dot: 'bg-fuchsia-500' },
  { key: 'reddit', label: 'Reddit', dot: 'bg-amber-600' },
]

// Rows on screen at once. Divides WINDOW_SIZE exactly, which the paging relies
// on: a page must never straddle two fetched windows, or the second half of it
// would be blank until the next window arrived.
const PAGE_SIZE = 500
// Rows fetched per request. Paging inside this window costs nothing; the pool is
// ~130k links, so shipping it whole to filter in the browser is what this avoids.
const WINDOW_SIZE = 1000

/** Posted-date cluster weights, held as PERCENTAGES while being edited — typing
 *  "60" is friendlier than "0.6", and the server renormalises whatever it gets
 *  so the three boxes don't have to add up to exactly 100. */
interface Weights {
  recency: number
  isVideo: number
  hearts: number
}
const DEFAULT_WEIGHTS: Weights = { recency: 30, isVideo: 10, hearts: 60 }

/** One row of the permanent block list (read from blocked_link, not the pool). */
interface BlockedRow {
  url: string
  blockedAt: string
  title: string
  /** Still in videos.json — i.e. unblocking actually brings it back. */
  inPool: boolean
  /** Why it was blocked, when not by hand ('priority_exhausted'). */
  reason?: string | null
  reasonNote?: string | null
}
const BLOCKED_PAGE = 100

/** The block list grouped to one row per channel. */
interface BlockedChannel {
  handle: string
  blocked: number
  lastBlocked: string
  sampleUrl: string
}
const WEIGHT_FIELDS: { key: keyof Weights; label: string; hint: string }[] = [
  { key: 'hearts', label: 'Hearts', hint: "That video's own like/heart count" },
  { key: 'recency', label: 'Posted date', hint: 'How new the post is' },
  { key: 'isVideo', label: 'Video vs photo', hint: 'Videos score, photo/slideshow posts miss it' },
]

/**
 * A long job's progress bar, pinned to the bottom of the viewport.
 *
 * These used to render inline just above the pagination — i.e. below a hundred
 * table rows — so pressing a button at the top of the page appeared to do
 * nothing. Fixed positioning is the whole point: the job is started from the
 * toolbar and has to stay visible while it runs.
 */
function JobBar({
  title,
  scope,
  done,
  total,
  note,
  colour,
  running,
  onStop,
  onDismiss,
  children,
}: {
  title: string
  scope?: string
  done: number
  total: number
  note: string
  colour: string
  running: boolean
  onStop?: () => void
  /** Clears a FINISHED bar. Without it the last run stays pinned until reload. */
  onDismiss?: () => void
  children?: React.ReactNode
}) {
  const pct = total > 0 ? Math.min(100, (100 * done) / total) : 0
  return (
    <div className="w-[min(92vw,28rem)] rounded-xl border border-zinc-700 bg-zinc-900/95 shadow-2xl p-3 backdrop-blur pointer-events-auto">
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <span className="text-sm text-zinc-100 truncate">
          {title}
          {scope && <span className="text-zinc-500 font-normal"> · {scope}</span>}
        </span>
        <span className="text-xs text-zinc-500 tabular-nums shrink-0">
          {done.toLocaleString()} / {total.toLocaleString()}
          {total > 0 && ` · ${Math.floor(pct)}%`}
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-zinc-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ${running ? colour : 'bg-zinc-600'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {children}
      <div className="flex items-center justify-between gap-2 mt-2">
        <span className="text-xs text-zinc-500 truncate">{note}</span>
        {running && onStop && (
          <button
            onClick={onStop}
            className="text-xs text-zinc-200 hover:text-white border border-zinc-600 hover:border-zinc-400 rounded px-2 py-0.5 shrink-0"
          >
            Stop
          </button>
        )}
        {!running && onDismiss && (
          <button
            onClick={onDismiss}
            aria-label="Dismiss"
            className="text-xs text-zinc-500 hover:text-zinc-200 px-1.5 shrink-0"
          >
            ✕
          </button>
        )}
      </div>
    </div>
  )
}

function dotFor(platform: string): string {
  return PLATFORMS.find((p) => p.key === platform)?.dot ?? 'bg-zinc-600'
}
function labelFor(platform: string): string {
  return PLATFORMS.find((p) => p.key === platform)?.label ?? platform
}
function fmt(n: number): string {
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M'
  if (n >= 1_000) return (n / 1_000).toFixed(1) + 'K'
  return n.toLocaleString()
}

export default function AdminLinks({
  retireCap,
  instagramRetire,
  clusterCount,
  genre,
}: {
  /** The admin's master genre switch. Every query on this page is cut to it;
   *  '' is the switch's All (every genre's links, each clustered in its own). */
  genre: string
  retireCap: number
  instagramRetire: number
  clusterCount: number
}) {
  // Rows, totals and the filter option lists all come from /api/admin/links/list.
  // The pool is ~82k links; shipping it here to filter in the browser cost ~26 MB
  // per page load to render a hundred rows, so the server does that work now and
  // sends one WINDOW plus the pool-wide counts.
  const [rows, setRows] = useState<LinkRow[]>([])
  const [winStart, setWinStart] = useState(0) // row index the window begins at
  const [matched, setMatched] = useState(0) // links matching the filters
  const [loading, setLoading] = useState(true)
  const [loadErr, setLoadErr] = useState('')
  const [counts, setCounts] = useState<{
    total: number
    byPlatform: Record<string, number>
    retired: number | null // null until the click counts have been read (they load on their own)
    unrelated: number
    blocked: number
    dateOnly: number // active links with no search rank — hidden in rank mode
  }>({ total: 0, byPlatform: {}, retired: null, unrelated: 0, blocked: 0, dateOnly: 0 })
  const retiredAskedAt = useRef(0)
  const [uploadDays, setUploadDays] = useState<string[]>([])
  const [products, setProducts] = useState<string[]>([])
  const [retirePlatforms, setRetirePlatforms] = useState<string[]>([])
  const router = useRouter()
  const [platform, setPlatform] = useState('') // '' = all
  // Clicks are always counted for a specific product (retirement is per product);
  // default to the first product (purifytext). No "all products" option.
  const [productSel, setProductSel] = useState(products[0] ?? '')
  const [retiredOnly, setRetiredOnly] = useState(false)
  const [unrelatedOnly, setUnrelatedOnly] = useState(false)
  const [showTitles, setShowTitles] = useState(false) // show the Title column
  const [deletingUrl, setDeletingUrl] = useState<string | null>(null)
  const [clearingUrl, setClearingUrl] = useState<string | null>(null)
  const [blockingUrl, setBlockingUrl] = useState<string | null>(null)
  const [blockedOnly, setBlockedOnly] = useState(false)
  const [bulkDeleting, setBulkDeleting] = useState(false)
  const [bulkBlocking, setBulkBlocking] = useState(false)
  // Row selection (by URL) — bulk actions apply to the selected rows.
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkClearing, setBulkClearing] = useState(false)
  const [pinSelected, setPinSelected] = useState(false) // float selected rows to the top
  // When reviewing unrelated links, clicking one opens it AND pops this decision modal.
  const [reviewLink, setReviewLink] = useState<LinkRow | null>(null)
  // Video titles (by URL) — seeded from what's already saved in the DB, then
  // extended by "Process" (which only fetches the ones we don't have yet).
  const [titles, setTitles] = useState<Record<string, string>>({})
  // The table swaps to the focused "Title" layout in unrelated review OR when
  // the admin turns on "Show titles" (also auto-enabled by Process).
  const titleMode = unrelatedOnly || showTitles
  const [processing, setProcessing] = useState(false)
  // '' when idle, otherwise the progress to show on the button ('100/500').
  const [classifying, setClassifying] = useState('')
  const [blockingNext, setBlockingNext] = useState(false)

  // Resizable column widths (px), drag the right edge of a header cell to resize.
  const [cw, setCw] = useState<Record<string, number>>(DEFAULT_CW)
  useEffect(() => {
    try {
      const s = localStorage.getItem('adminlinks_cw')
      if (s) setCw({ ...DEFAULT_CW, ...JSON.parse(s) })
    } catch {}
  }, [])
  function startResize(key: string, e: React.MouseEvent) {
    e.preventDefault()
    const startX = e.clientX
    const startW = cw[key] ?? DEFAULT_CW[key] ?? 100
    const move = (ev: MouseEvent) =>
      setCw((p) => ({ ...p, [key]: Math.max(48, Math.round(startW + ev.clientX - startX)) }))
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      setCw((p) => {
        try { localStorage.setItem('adminlinks_cw', JSON.stringify(p)) } catch {}
        return p
      })
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }
  // The keyword column became the CATEGORY column: which audience a link
  // reaches decides what comment it should get, while the keyword it happened to
  // be scraped under says little. The keyword itself is still on the link's
  // tooltip, and still searchable in the box above.
  // The genre comes from the master switch above the page (a prop), not from a
  // dropdown here: the genres do not share links, so the whole page is about
  // one pool at a time.
  const [category, setCategory] = useState('') // '' = every audience
  // The search keyword a link was scraped under. The server already filters on
  // it exactly; the list of what exists comes back with every window, so the
  // dropdown offers only keywords that actually match something.
  const [keyword, setKeyword] = useState('') // '' = every keyword
  // Whether the video carries any of our product comments. 'none' means the
  // extraction READ it and found none — proof — while 'unscanned' means nobody
  // has looked. Kept apart on purpose; see LinkQuery.oursFilter.
  const [oursFilter, setOursFilter] = useState<'' | 'none' | 'some' | 'unscanned'>('')
  // WHICH of our products is on the video, as opposed to whether any is. The
  // answer decides what to serve next — a video already led by one product is
  // meant to stay with it — so it is worth being able to list them.
  const [oursProduct, setOursProduct] = useState('')
  const [keywords, setKeywords] = useState<string[]>([])
  const [uploadDate, setUploadDate] = useState('') // '' = all upload days (YYYY-MM-DD)
  const [titleFilter, setTitleFilter] = useState<'' | 'has' | 'none'>('')
  // TikTok serves photo-mode posts (image carousels) under /video/<id> and only
  // rewrites the URL to /photo/<id> in the browser, so the flag comes from the
  // counts refresh — 'unknown' is everything that refresh has not reached yet.
  const [mediaFilter, setMediaFilter] = useState<'' | 'photo' | 'video' | 'unknown'>('')
  // Per-channel active/blocked counts, loaded on demand by the Ratio button.
  // Kept out of the page payload because it needs videos.json + blocked_link and
  // most visits never look at it.
  // Active/blocked ratio: computed server-side per row (activePct) so it can be
  // filtered and paged like any other column. `showRatio` only controls whether
  // the column is displayed.
  const [showRatio, setShowRatio] = useState(false)
  // The Active % column also appears with titles on. Title mode hides the rank
  // and clicked columns to make room, which leaves space for it, and judging a
  // link by its title is exactly when its channel's health is worth seeing.
  // activePct is always computed server-side, so this costs nothing extra.
  const ratioColumn = showRatio || titleMode
  const [minRatio, setMinRatio] = useState('')
  const [maxRatio, setMaxRatio] = useState('')
  const [reclustering, setReclustering] = useState(false)
  const [reclusterOpen, setReclusterOpen] = useState(false)
  // The rescore a press queued, and how far it has got (polled).
  const [reProg, setReProg] = useState<{
    ver: number; pct: number; label: string; state: 'running' | 'done' | 'failed'; since: number
  } | null>(null)
  // ── Channels in the rank clusters but not the date ones ───────────────────
  // Only meaningful once the cluster filter narrows it: every ranked link also
  // gets a date cluster, so over the whole pool the answer is always zero. The
  // modal says so rather than showing an empty list that looks like a fault.
  interface RankOnlyChannel {
    channel: string
    platform: string
    handle: string
    profileUrl: string
    links: number
    bestCluster: number
    bestRank: number
    sample: string
    /** The keywords that found it, best-ranked first. */
    keywords: string[]
    /** Its ranked links, best rank first, capped by the route. Each carries
     *  everything a flat row needs, so the list can be per-video. */
    videos: {
      url: string
      title: string
      rank: number
      cluster: number
      keyword: string
      blocked: boolean
      /** Its genre (the related question is asked per genre). */
      genre?: string
    }[]
  }
  const [rankOnlyOpen, setRankOnlyOpen] = useState(false)
  const [rankOnly, setRankOnly] = useState<{
    channels: RankOnlyChannel[]
    rankLinks: number
    dateLinks: number
    rankChannels: number
    dateChannels: number
    both: number
    dateOnlyChannels: number
    clusters: number[]
  } | null>(null)
  const [rankOnlyBusy, setRankOnlyBusy] = useState(false)
  // The modal filters by site itself rather than inheriting the page's platform:
  // the comparison is worth seeing whole, then narrowed.
  const [rankOnlyPlatform, setRankOnlyPlatform] = useState('')
  const rankOnlySites = useMemo(() => {
    const n: Record<string, number> = {}
    for (const c of rankOnly?.channels ?? []) n[c.platform || 'other'] = (n[c.platform || 'other'] ?? 0) + 1
    return Object.entries(n).sort((a, b) => b[1] - a[1])
  }, [rankOnly])
  const rankOnlyShown = useMemo(
    () =>
      (rankOnly?.channels ?? []).filter(
        (c) => !rankOnlyPlatform || (c.platform || 'other') === rankOnlyPlatform
      ),
    [rankOnly, rankOnlyPlatform]
  )

  // ── The rows you actually act on ────────────────────────────────────────────
  // One row per VIDEO, not per channel. Judging one of these is reading its
  // title, so the title has to be a column you can scan down — and blocking is
  // per URL, so the row you tick has to be the thing that gets blocked.
  const [rankOnlySel, setRankOnlySel] = useState<Set<string>>(new Set())
  // Blocked from in here. Recorded locally rather than reloading the whole
  // comparison: recomputing it over 130k links takes seconds, and every row
  // below the ones you just blocked would jump under the cursor.
  const [rankOnlyBlocked, setRankOnlyBlocked] = useState<Set<string>>(new Set())
  const [rankOnlyBlocking, setRankOnlyBlocking] = useState(false)
  const [rankOnlyClassifying, setRankOnlyClassifying] = useState('')
  const [rankOnlyNote, setRankOnlyNote] = useState('')
  // Ticked rows float to the top after a classification run, so a list of 900
  // doesn't need scrolling to find the 60 the model picked.
  const [rankOnlyPin, setRankOnlyPin] = useState(false)
  // Whether blocked links count at all. This has to be asked of the SERVER, not
  // filtered here: leaving them out changes which channels qualify, because a
  // blocked link carries no posted-date score and so can only ever put its
  // channel on the rank side. Live links only is the default — with blocked
  // links in, all 829 channels the comparison found were work already done.
  const [rankOnlyWithBlocked, setRankOnlyWithBlocked] = useState(false)

  const rankOnlyRows = useMemo(() => {
    const out: {
      url: string
      title: string
      rank: number
      cluster: number
      keyword: string
      blocked: boolean
      channel: string
      platform: string
      handle: string
      profileUrl: string
      genre?: string
    }[] = []
    for (const c of rankOnlyShown) {
      for (const v of c.videos ?? []) {
        const blocked = v.blocked || rankOnlyBlocked.has(v.url)
        out.push({
          url: v.url,
          title: v.title,
          rank: v.rank,
          cluster: v.cluster,
          keyword: v.keyword,
          blocked,
          channel: c.channel,
          platform: c.platform,
          handle: c.handle,
          profileUrl: c.profileUrl,
          genre: v.genre,
        })
      }
    }
    if (!rankOnlyPin || rankOnlySel.size === 0) return out
    const sel = out.filter((r) => rankOnlySel.has(r.url))
    const rest = out.filter((r) => !rankOnlySel.has(r.url))
    return [...sel, ...rest]
  }, [rankOnlyShown, rankOnlyBlocked, rankOnlyPin, rankOnlySel])

  /** The rows blocking can still do anything to. Everything acts on these. */
  const rankOnlyOpenRows = useMemo(
    () => rankOnlyRows.filter((r) => !r.blocked),
    [rankOnlyRows]
  )
  const rankOnlyBlockedCount = rankOnlyRows.length - rankOnlyOpenRows.length

  const rankOnlyAllSel =
    rankOnlyOpenRows.length > 0 && rankOnlyOpenRows.every((r) => rankOnlySel.has(r.url))
  const toggleRankOnly = (url: string) =>
    setRankOnlySel((prev) => {
      const n = new Set(prev)
      if (n.has(url)) n.delete(url)
      else n.add(url)
      return n
    })

  /**
   * Classify every listed title with Groq and tick the ones that are NOT about
   * AI humanizers or AI detectors.
   *
   * The endpoint takes CLASSIFY_MAX_ITEMS titles at a time, and this list runs
   * to hundreds, so
   * it goes in batches with the progress on the button — a silent two-minute
   * wait reads as a hang. A batch that fails is reported and the run stops
   * rather than leaving a half-classified selection that looks complete.
   */
  async function classifyRankOnly() {
    // Each with its own genre: the related question differs per genre, and in
    // the switch's All the list holds several.
    const items = rankOnlyOpenRows.filter((r) => r.title).map((r) => ({ url: r.url, title: r.title, genre: r.genre }))
    if (items.length === 0) {
      setRankOnlyNote(
        rankOnlyBlockedCount > 0 && rankOnlyOpenRows.length === 0
          ? 'Every link listed is already blocked — there is nothing left to classify.'
          : 'None of these links has a cached title, so there is nothing to classify.'
      )
      return
    }
    setRankOnlyNote('')
    setRankOnlyClassifying(`0/${items.length}`)
    try {
      const related = new Set<string>()
      for (let i = 0; i < items.length; i += CLASSIFY_BATCH) {
        setRankOnlyClassifying(`${i}/${items.length}`)
        const res = await fetch('/api/admin/links/classify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: items.slice(i, i + CLASSIFY_BATCH) }),
        })
        const d = await res.json().catch(() => ({}))
        if (!res.ok || !Array.isArray(d.related)) {
          setRankOnlyNote(d?.error || 'Classification failed — nothing was selected.')
          return
        }
        for (const u of d.related as string[]) related.add(u)
      }
      const unrelated = items.filter((it) => !related.has(it.url)).map((it) => it.url)
      setRankOnlySel(new Set(unrelated))
      setRankOnlyPin(true)
      setRankOnlyNote(
        `Selected ${unrelated.length} humanizer-unrelated link(s) of ${items.length} — ` +
        'floated to the top. Review them, then Block selected.'
      )
    } catch {
      setRankOnlyNote('Network error while classifying.')
    } finally {
      setRankOnlyClassifying('')
    }
  }

  /** Block every ticked row. Same permanent block list as everywhere else. */
  async function blockRankOnlySelected() {
    const urls = Array.from(rankOnlySel)
    if (urls.length === 0) return
    if (!confirm(
      `Block ${urls.length} selected link(s)?\n\n` +
      'They are permanently blocked, so they stay hidden from every user even if ' +
      'a future upload re-adds them. (Not a delete — you can unblock from the ' +
      'Blocked panel on this page.)'
    )) return
    setRankOnlyBlocking(true)
    setRankOnlyNote('')
    try {
      const res = await fetch('/api/admin/links/blocked', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'block', urls, genre }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setRankOnlyNote(d?.error || 'Could not block those links.'); return }
      setRankOnlyBlocked((prev) => {
        const n = new Set(prev)
        for (const u of urls) n.add(u)
        return n
      })
      setRankOnlySel(new Set())
      setRankOnlyPin(false)
      setRankOnlyNote(`Blocked ${Number(d.changed ?? urls.length).toLocaleString()} link(s).`)
      // The table behind the modal is now out of date by that many links.
      loadWindow(winStart)
    } catch {
      setRankOnlyNote('Network error while blocking.')
    } finally {
      setRankOnlyBlocking(false)
    }
  }

  async function loadRankOnly(withBlocked = false) {
    setRankOnlyWithBlocked(withBlocked)
    setRankOnlyOpen(true)
    setRankOnlyBusy(true)
    setRankOnly(null)
    setRankOnlyPlatform('')
    setRankOnlySel(new Set())
    setRankOnlyBlocked(new Set())
    setRankOnlyPin(false)
    setRankOnlyNote('')
    try {
      const p = new URLSearchParams()
      if (clusters.size) p.set('clusters', Array.from(clusters).sort((a, b) => a - b).join(','))
      if (platform) p.set('platform', platform)
      if (keyword) p.set('keyword', keyword)
      if (oursFilter) p.set('ours', oursFilter)
      if (oursProduct) p.set('oursProduct', oursProduct)
      if (productSel) p.set('product', productSel)
      if (withBlocked) p.set('includeBlocked', '1')
      const res = await fetch(`/api/admin/links/rank-only-channels?${p.toString()}`)
      const d = await res.json()
      if (!res.ok) { setLoadErr(d?.error || 'Could not compare the clusters.'); return }
      setRankOnly(d)
    } catch {
      setLoadErr('Network error while comparing the clusters.')
    } finally {
      setRankOnlyBusy(false)
    }
  }

  async function loadYield(min?: string) {
    const raw = (min ?? yieldMin).trim()
    // An empty or unreadable box means "the default", never 0 — see yieldMin.
    const n = raw === '' || !Number.isFinite(Number(raw)) ? 25 : Math.max(1, Math.round(Number(raw)))
    setYieldOpen(true)
    setYieldBusy(true)
    setYieldData(null)
    setYieldExpanded(null)
    try {
      const res = await fetch(`/api/admin/links/comment-yield?minClicks=${n}`)
      const d = await res.json()
      if (!res.ok) { setLoadErr(d?.error || 'Could not measure the comment yield.'); return }
      setYieldData(d)
      // Only sites that actually have rows are offered, so the filter cannot be
      // set to something that shows nothing.
      setYieldPlatform((p) => (d.rows?.some((r: YieldRow) => r.platform === p) ? p : ''))
    } catch {
      setLoadErr('Network error while measuring the comment yield.')
    } finally {
      setYieldBusy(false)
    }
  }

  // ── Comment yield: channels that swallow clicks without showing a comment ──
  // The question is "which channels are we spending clicks on for nothing", and
  // the answer is a ratio: our product comments found on a channel's videos
  // divided by the clicks workers have spent opening them. Lowest first.
  interface YieldLink {
    url: string
    title: string
    clicks: number
    ours: number
    rankCluster: number | null
    dateCluster: number | null
  }
  interface YieldRow {
    channel: string
    platform: string
    handle: string
    profileUrl: string
    links: number
    clicks: number
    ours: number
    per100: number
    byProduct: Record<string, number>
    clickedLinks: number
    stale: number
    unscanned: number
    unreadable: number
    avgRankCluster: number | null
    avgDateCluster: number | null
    rankClusterLinks: number
    dateClusterLinks: number
    withOurs: YieldLink[]
    withoutOurs: YieldLink[]
  }
  /** What a link actually carries, fetched when its channel is opened. */
  interface YieldComments {
    ours: { product: string; rank: number; likes: number; username: string | null; text: string | null }[]
    top: { text: string; user: string | null; likes: number | null } | null
    read: number | null
    total: number | null
    complete: boolean
    scannedAt: string | null
    /** Every comment on the video, read from the platform on demand. Absent
     *  until somebody asks for it — see "Read every comment". */
    live?: {
      comments: { rank: number; username: string; text: string; likes: number; products: string[] }[]
      total: number | null
      complete: boolean
      unresolved: boolean
    }
  }
  interface YieldBasis {
    clickedLinks: number
    counted: number
    stale: number
    unscanned: number
    unreadable: number
    unattributed: Record<string, number>
    scansByPlatform: Record<string, number>
    channels: number
    channelsBelowFloor: number
    minClicks: number
  }
  const [yieldOpen, setYieldOpen] = useState(false)
  const [yieldBusy, setYieldBusy] = useState(false)
  const [yieldData, setYieldData] = useState<{ rows: YieldRow[]; basis: YieldBasis } | null>(null)
  // Held as text so the box can be emptied mid-edit. An empty box reloads at the
  // default rather than at zero — a floor of zero fills the table with channels
  // on one click, which is not a ratio at all.
  const [yieldMin, setYieldMin] = useState('25')
  const [yieldPlatform, setYieldPlatform] = useState('')
  const [yieldExpanded, setYieldExpanded] = useState<string | null>(null)
  // Comment text for the opened channel's links, by URL. Kept across openings so
  // going back to a row already read costs nothing.
  const [yieldComments, setYieldComments] = useState<Record<string, YieldComments>>({})
  const [yieldCommentsBusy, setYieldCommentsBusy] = useState<string | null>(null)
  // The live read of EVERY comment is opt-in: it is one request per page per
  // link against TikTok, so a 40-link channel is ~40-160 of them. Per channel:
  // whether it is running, and how many links a deadline-bounded pass left over.
  const [yieldFullBusy, setYieldFullBusy] = useState<string | null>(null)
  const [yieldFullLeft, setYieldFullLeft] = useState<Record<string, number>>({})
  const [yieldFullErr, setYieldFullErr] = useState<Record<string, string>>({})
  // Which column orders the table. The panel opens on the yield, worst first —
  // that is the question it exists to answer — and every other column sorts in
  // the direction that puts its most interesting end at the top: fewest comments
  // first, most clicks first, best (lowest) cluster first.
  type YieldCol = 'per100' | 'ours' | 'clicks' | 'links' | 'rankCluster' | 'dateCluster'
  const [yieldSort, setYieldSort] = useState<{ col: YieldCol; dir: 'asc' | 'desc' }>({
    col: 'per100',
    dir: 'asc',
  })
  const YIELD_DEFAULT_DIR: Record<YieldCol, 'asc' | 'desc'> = {
    per100: 'asc',
    ours: 'asc',
    clicks: 'desc',
    links: 'desc',
    rankCluster: 'asc',
    dateCluster: 'asc',
  }
  const sortYield = (col: YieldCol) =>
    setYieldSort((s) =>
      s.col === col
        ? { col, dir: s.dir === 'asc' ? 'desc' : 'asc' }
        : { col, dir: YIELD_DEFAULT_DIR[col] }
    )
  const yieldSites = useMemo(() => {
    const n: Record<string, number> = {}
    for (const r of yieldData?.rows ?? []) n[r.platform] = (n[r.platform] ?? 0) + 1
    return Object.entries(n).sort((a, b) => b[1] - a[1])
  }, [yieldData])
  const yieldShown = useMemo(() => {
    const rows = (yieldData?.rows ?? []).filter((r) => !yieldPlatform || r.platform === yieldPlatform)
    // A channel with no place in a cluster dimension has null there. Null sorts
    // LAST in both directions — it is an absence, and parking it at one end or
    // the other would read as "the best" or "the worst" depending on which way
    // the arrow happened to point.
    const val = (r: YieldRow): number | null => {
      switch (yieldSort.col) {
        case 'per100': return r.clicks > 0 ? r.ours / r.clicks : null
        case 'ours': return r.ours
        case 'clicks': return r.clicks
        case 'links': return r.links
        case 'rankCluster': return r.avgRankCluster
        case 'dateCluster': return r.avgDateCluster
      }
    }
    const sign = yieldSort.dir === 'asc' ? 1 : -1
    return [...rows].sort((a, b) => {
      const x = val(a)
      const y = val(b)
      if (x === null && y === null) return a.channel.localeCompare(b.channel)
      if (x === null) return 1
      if (y === null) return -1
      // Clicks break ties everywhere: two channels at the same number are not
      // equally worth acting on when one has cost five times as much.
      return sign * (x - y) || b.clicks - a.clicks || a.channel.localeCompare(b.channel)
    })
  }, [yieldData, yieldPlatform, yieldSort])

  /**
   * Read EVERY comment on a channel's links, live.
   *
   * Resumable, because the route is deadline-bounded: links it did not reach
   * come back absent, and pressing again asks only for those. So a big channel
   * takes two or three presses rather than one request that times out.
   */
  async function readAllComments(row: YieldRow) {
    const urls = [...row.withOurs, ...row.withoutOurs]
      .map((l) => l.url)
      .filter((u) => !yieldComments[u]?.live)
    if (urls.length === 0) return
    setYieldFullBusy(row.channel)
    setYieldFullErr((e) => ({ ...e, [row.channel]: '' }))
    try {
      const res = await fetch('/api/admin/links/comment-yield/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, full: true }),
      })
      const d = await res.json()
      if (!res.ok) {
        setYieldFullErr((e) => ({ ...e, [row.channel]: d?.error || 'Could not read the comments.' }))
        return
      }
      setYieldComments((prev) => ({ ...prev, ...(d.links ?? {}) }))
      setYieldFullLeft((l) => ({ ...l, [row.channel]: Number(d.remaining) || 0 }))
    } catch {
      setYieldFullErr((e) => ({
        ...e,
        [row.channel]: 'Network error. Press again to carry on from where it stopped.',
      }))
    } finally {
      setYieldFullBusy(null)
    }
  }

  /** Read what is written under a channel's links, once per channel. */
  async function openYieldChannel(row: YieldRow) {
    if (yieldExpanded === row.channel) { setYieldExpanded(null); return }
    setYieldExpanded(row.channel)
    const urls = [...row.withOurs, ...row.withoutOurs]
      .map((l) => l.url)
      .filter((u) => !(u in yieldComments))
    if (urls.length === 0) return
    setYieldCommentsBusy(row.channel)
    try {
      const res = await fetch('/api/admin/links/comment-yield/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls }),
      })
      const d = await res.json()
      if (res.ok && d?.links) setYieldComments((prev) => ({ ...prev, ...d.links }))
    } catch {
      // Left unread rather than reported: the row still shows every number it
      // showed before, and the comment panel says it could not be read.
    } finally {
      setYieldCommentsBusy(null)
    }
  }

  const [weights, setWeights] = useState<Weights>(DEFAULT_WEIGHTS)
  const [weightsLoading, setWeightsLoading] = useState(false)
  // How the two clusterings are mixed when links are served: the percentage of
  // links drawn from the posted-date ordering, the rest from search rank. Held
  // as text so the box can be cleared mid-edit without snapping back to a
  // number; an empty box saves as the default, never as 0.
  const [dateShare, setDateShare] = useState('')
  const [savedShare, setSavedShare] = useState<number | null>(null)
  const [savingShare, setSavingShare] = useState(false)
  // Photos' search ranks are multiplied by this before the rank clusters are cut, so photos land
  // in later clusters (1 = no penalty). Saved on its own, apart from the date share.
  const [photoPenalty, setPhotoPenalty] = useState('')
  const [savedPenalty, setSavedPenalty] = useState<number | null>(null)
  const [savingPenalty, setSavingPenalty] = useState(false)
  // Everything occasional — exports, title tools, the block list, the
  // pipeline controls, the rank/date mix — is one toggle away rather than
  // permanently on screen. Six stacked bands of controls used to push the
  // table itself below the fold on a laptop.
  const [toolsOpen, setToolsOpen] = useState(false)
  useEffect(() => {
    fetch('/api/admin/cluster-mix')
      .then((r) => r.json())
      .then((d) => {
        if (typeof d?.dateShare === 'number') {
          setSavedShare(d.dateShare)
          setDateShare(String(d.dateShare))
        }
        if (typeof d?.photoPenalty === 'number') {
          setSavedPenalty(d.photoPenalty)
          setPhotoPenalty(String(d.photoPenalty))
        }
      })
      .catch(() => {})
  }, [])
  async function savePenalty() {
    setSavingPenalty(true)
    try {
      const res = await fetch('/api/admin/cluster-mix', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ photoPenalty: photoPenalty.trim() === '' ? null : Number(photoPenalty) }),
      })
      const d = await res.json()
      if (typeof d?.photoPenalty === 'number') {
        setSavedPenalty(d.photoPenalty)
        setPhotoPenalty(String(d.photoPenalty))
        router.refresh()
      }
    } catch {
      /* leave the field as typed */
    } finally {
      setSavingPenalty(false)
    }
  }
  async function saveShare() {
    setSavingShare(true)
    try {
      const res = await fetch('/api/admin/cluster-mix', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dateShare: dateShare.trim() === '' ? null : Number(dateShare) }),
      })
      const d = await res.json()
      if (typeof d?.dateShare === 'number') {
        setSavedShare(d.dateShare)
        setDateShare(String(d.dateShare))
      }
    } catch {
      /* leave the field as typed so the value is not lost */
    } finally {
      setSavingShare(false)
    }
  }
  // Count refresh runs as a client-driven loop of short server batches, because
  // ~89k embed fetches cannot fit in one serverless request.
  const [refreshing, setRefreshing] = useState(false)
  const [refreshDone, setRefreshDone] = useState(0)
  const [refreshTotal, setRefreshTotal] = useState(0)
  const [refreshFailed, setRefreshFailed] = useState(0)
  const [refreshNote, setRefreshNote] = useState('')
  // Age window in days, typed freely; 0 (or empty) = every link. Held as text so
  // the box can be cleared mid-edit without snapping back to a number.
  // ── Permanent block list ───────────────────────────────────────────────────
  const [blOpen, setBlOpen] = useState(false)
  const [blRows, setBlRows] = useState<BlockedRow[]>([])
  const [blMatched, setBlMatched] = useState(0)
  const [blOffset, setBlOffset] = useState(0)
  const [blQuery, setBlQuery] = useState('')
  const [blSort, setBlSort] = useState<'recent' | 'oldest' | 'url'>('recent')
  const [blLoading, setBlLoading] = useState(false)
  const [blSel, setBlSel] = useState<Set<string>>(new Set())
  const [blBusy, setBlBusy] = useState(false)
  const [blNote, setBlNote] = useState('')

  // ── Audience categorisation ────────────────────────────────────────────────
  const [catRunning, setCatRunning] = useState(false)
  const [catDone, setCatDone] = useState(0)
  const [catTotal, setCatTotal] = useState(0)
  const [catCounts, setCatCounts] = useState<Record<string, number>>({})
  const [catNote, setCatNote] = useState('')
  const stopCat = useRef(false)
  const catAbort = useRef<AbortController | null>(null)

  function stopCatNow() {
    stopCat.current = true
    setCatNote('Stopping…')
    catAbort.current?.abort()
  }
  // Size of the WHOLE block list. counts.blocked only sees blocked links that
  // still have a pool row — about 2% of them — so it cannot label this button.
  const [blTotal, setBlTotal] = useState<number | null>(null)
  // Grouped view: one row per channel instead of per link. 100k rows is
  // unreadable link by link, and a block is nearly always a judgement about a
  // channel rather than one video.
  const [blByChannel, setBlByChannel] = useState(false)
  const [blChannels, setBlChannels] = useState<BlockedChannel[]>([])
  const [blSelChannels, setBlSelChannels] = useState<Set<string>>(new Set())
  const [blLinkCount, setBlLinkCount] = useState(0)
  useEffect(() => {
    // This genre's block list only: blocks are per genre.
    fetch(`/api/admin/links/blocked?count=1&genre=${encodeURIComponent(genre)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (d) setBlTotal(Number(d.matched) || 0) })
      .catch(() => { /* label just stays unnumbered */ })
  }, [genre])

  const [refreshDaysText, setRefreshDaysText] = useState('30')
  const refreshDays = Math.max(0, Math.floor(Number(refreshDaysText) || 0))
  // How many links the typed window covers. Only fetched once the admin actually
  // edits the box — the count needs the whole pool server-side, which is not
  // worth paying for on every visit to the Links page.
  const [windowTouched, setWindowTouched] = useState(false)
  const [windowCount, setWindowCount] = useState<number | null>(null)
  const stopRefresh = useRef(false)
  // Stop must ABORT the request in flight, not just raise a flag: a batch runs
  // for ~40 seconds, so a flag checked between batches leaves the button looking
  // broken for most of a minute.
  const refreshAbort = useRef<AbortController | null>(null)

  function stopRefreshNow() {
    stopRefresh.current = true
    setRefreshNote('Stopping…')
    refreshAbort.current?.abort()
  } // '' = all, has/none = by title presence
  const [q, setQ] = useState('')
  // Pagination is a row OFFSET (not a page index) so "Block & Bring Next batch"
  // can land on an arbitrary row after blocking removes some rows mid-list.
  const [offset, setOffset] = useState(0)

  // The day (YYYY-MM-DD) a link was scraped/uploaded to the dashboard.
  const uploadDay = (l: LinkRow) => {
    const m = (l.scraped_at || '').match(/^(\d{4}-\d{2}-\d{2})/)
    return m ? m[1] : ''
  }
  // Clicks come stamped on each row, already scoped to the selected product by
  // the server — the browser no longer holds the whole click table.
  const clicksOf = (l: LinkRow): number => l.clicks ?? 0
  // Selected clusters. EMPTY = no filter (all clusters), otherwise only these.
  const [clusters, setClusters] = useState<Set<number>>(new Set())
  const [clusterMenuOpen, setClusterMenuOpen] = useState(false)
  // Which fields the search box looks in. Starts at the three that describe the
  // LINK; channel and bio describe the ACCOUNT, so a hit on either matches
  // every one of that channel's links at once — useful on purpose, surprising
  // by default.
  const [searchIn, setSearchIn] = useState<Set<SearchField>>(
    () => new Set<SearchField>(DEFAULT_SEARCH_FIELDS)
  )
  // How the needle is matched, rather than where it is looked for. Both off by
  // default, which is the substring search this box has always been.
  const [wholeWord, setWholeWord] = useState(false)
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [searchMenuOpen, setSearchMenuOpen] = useState(false)
  const searchBoxRef = useRef<HTMLDivElement>(null)
  // COMBINED, NOT RANK. "Cluster by: rank" means only links that HAVE a search
  // rank, and the pool has stopped being mostly those: 4,443 links carry a rank
  // and 192,022 do not, because channel extraction and the verify-list merge
  // have overtaken search scraping as the source. Defaulting to rank showed 2%
  // of the pool and hid the other 98%, which is how somebody who had just
  // merged a channel's videos looked for them here, did not find them, and
  // concluded the extract button was broken.
  //
  // Combined carries both dimensions, so nothing is left out and the rank
  // ordering is still there. Rank is still selectable for when that is the
  // question being asked.
  const [clusterBy, setClusterBy] = useState<ClusterBy>('combined') // which dimension
  // The posted-date score's three parts. Only shown when the DATE dimension is
  // what orders the table — under "Search rank" these numbers explain nothing
  // about the order on screen.
  const partsColumn = clusterBy !== 'rank'
  // How many of OUR comments the video carries, as a range. Separate from the
  // none/some dropdown: "has ours" and "has at least three of ours" are
  // different questions, and the second is what says a video is already owned.
  const [minOurs, setMinOurs] = useState('')
  const [maxOurs, setMaxOurs] = useState('')
  const [minClicks, setMinClicks] = useState('')
  const [maxClicks, setMaxClicks] = useState('')

  // The cluster number for the currently selected dimension.
  const clusterOf = (l: LinkRow) =>
    clusterBy === 'rank' ? l.rankCluster : clusterBy === 'date' ? l.dateCluster : l.combinedCluster

  // Where the link sits INSIDE that cluster, 1 = served first.
  //
  // Under 'combined' the cluster is whichever dimension put the link earliest
  // (min of the two), so the position has to come from that same dimension —
  // reading the rank position beside a cluster the date dimension chose would
  // be two different numbers pretending to be one.
  const posOf = (l: LinkRow) => {
    if (clusterBy === 'rank') return l.rankPos
    if (clusterBy === 'date') return l.datePos
    if (l.date_only) return l.datePos
    return l.dateCluster < l.rankCluster ? l.datePos : l.rankPos
  }

  // How many clusters the ACTIVE dimension actually has: rank 30, date 50, and
  // combined = min(rank, date) so it tops out at the rank count. The prop is the
  // max across dimensions, which would otherwise offer clusters that can't match.
  const activeClusterCount = Math.min(clusterCount, clusterCountForDimension(clusterBy))

  // Switching dimension can leave selections above the new maximum (e.g. #45 from
  // "Posted date" while now on "Search rank"), which would silently match nothing.
  useEffect(() => {
    setClusters((prev) => {
      const kept = new Set(Array.from(prev).filter((n) => n <= activeClusterCount))
      return kept.size === prev.size ? prev : kept
    })
  }, [activeClusterCount])

  // Close the cluster popover on an outside click or Escape — it sits inside a
  // scrolling table header, so leaving it open while the user works elsewhere is
  // worse than a plain <select>.
  const clusterMenuRef = useRef<HTMLDivElement>(null)
  const clusterBtnRef = useRef<HTMLButtonElement>(null)

  // Close the field picker on any click outside it. Without this it stays open
  // over the table, and the table is the thing you opened it to change.
  useEffect(() => {
    if (!searchMenuOpen) return
    const onDown = (e: MouseEvent) => {
      if (!searchBoxRef.current?.contains(e.target as Node)) setSearchMenuOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [searchMenuOpen])
  // The table container is `overflow-hidden` for its rounded corners, which would
  // clip an absolutely-positioned panel whenever the list is short. Anchor it with
  // position:fixed to the button's on-screen box so it can never be cut off.
  const [clusterMenuPos, setClusterMenuPos] = useState<{ top: number; left: number } | null>(null)
  /** Where the panel sits, from the button's on-screen box. */
  const clusterMenuAnchor = useCallback(() => {
    const r = clusterBtnRef.current?.getBoundingClientRect()
    if (!r) return null
    const width = 160
    return {
      top: r.bottom + 4,
      // Keep it on screen if the column sits near the right edge.
      left: Math.min(r.left, window.innerWidth - width - 8),
      // Whether the button is still visible at all.
      onScreen: r.bottom > 0 && r.top < window.innerHeight,
    }
  }, [])
  const openClusterMenu = () => {
    const a = clusterMenuAnchor()
    if (a) setClusterMenuPos({ top: a.top, left: a.left })
    setClusterMenuOpen((o) => !o)
  }
  useEffect(() => {
    if (!clusterMenuOpen) return
    const onDown = (e: MouseEvent) => {
      const el = clusterMenuRef.current
      // The toggle button is outside the panel; let its own handler do the work.
      if (el && !el.contains(e.target as Node) && !(e.target as HTMLElement)?.closest?.('[aria-expanded]')) {
        setClusterMenuOpen(false)
      }
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setClusterMenuOpen(false) }
    // The panel is position:fixed, so it has to be told when the button moves
    // under it. This used to just close on any scroll — and because the listener
    // is on capture, "any scroll" included scrolling the panel's OWN list, so
    // the menu shut the moment you tried to reach cluster #30.
    //
    // A scroll that starts inside the panel is someone reading the list; leave
    // it alone. Anything else moved the page, so follow the button rather than
    // closing, and only give up once the button has left the screen — following
    // it off-screen would park the panel over unrelated rows.
    const onScroll = (e: Event) => {
      const t = e.target as Node | null
      if (t && clusterMenuRef.current?.contains(t)) return
      const a = clusterMenuAnchor()
      if (!a || !a.onScreen) {
        setClusterMenuOpen(false)
        return
      }
      setClusterMenuPos({ top: a.top, left: a.left })
    }
    const onResize = () => {
      const a = clusterMenuAnchor()
      if (!a || !a.onScreen) {
        setClusterMenuOpen(false)
        return
      }
      setClusterMenuPos({ top: a.top, left: a.left })
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onResize)
    }
  }, [clusterMenuOpen, clusterMenuAnchor])

  const toggleCluster = (n: number) =>
    setClusters((prev) => {
      const next = new Set(prev)
      if (next.has(n)) next.delete(n)
      else next.add(n)
      return next
    })

  // Compact label for the header button: "All", "#3", "#3, #7", else "N clusters".
  const clusterLabel = (() => {
    if (clusters.size === 0) return 'All'
    const sorted = Array.from(clusters).sort((a, b) => a - b)
    if (sorted.length <= 2) return sorted.map((n) => `#${n}`).join(', ')
    return `${sorted.length} clusters`
  })()
  // Sort by a column: null = original order, then desc, then asc.
  const [sort, setSort] = useState<{ col: SortCol; dir: 'asc' | 'desc' } | null>(null)

  // Engagement retirement is per platform: the "Enforce link quota limits" master
  // switch AND that platform's own retirement switch. A link on a platform with
  // retirement off is never retired, even while other platforms retire normally.
  // The per-platform hourly quotas are separate and don't affect this.
  const retireSet = useMemo(() => new Set(retirePlatforms), [retirePlatforms])
  const anyRetireOn = retireSet.size > 0
  const isRetired = (l: LinkRow) =>
    Boolean(l.ratioRetired) || (retiresHere(retireSet, l.genre ?? 'humanizer', l.platform) && clicksOf(l) >= l.retireAt)

  async function setBlocked(url: string, block: boolean, skipConfirm = false) {
    if (block && !skipConfirm && !confirm('Block this link forever? It stays hidden from all users even if a future upload re-adds it. (It is not deleted — you can unblock later.)')) return
    setBlockingUrl(url)
    try {
      const res = await fetch('/api/admin/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, action: block ? 'block' : 'unblock' }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        alert(d?.error || 'Could not update the block.')
        return
      }
      router.refresh()
    } finally {
      setBlockingUrl(null)
    }
  }

  async function clearUnrelated(url: string) {
    setClearingUrl(url)
    try {
      const res = await fetch('/api/admin/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        alert(d?.error || 'Could not clear the unrelated flag.')
        return
      }
      router.refresh()
    } finally {
      setClearingUrl(null)
    }
  }

  async function deleteLink(url: string) {
    if (!confirm('Delete this link permanently from the pool? It will disappear for all users.')) return
    setDeletingUrl(url)
    try {
      const res = await fetch('/api/admin/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      })
      if (!res.ok) {
        const d = await res.json().catch(() => ({}))
        alert(d?.error || 'Could not delete this link.')
        return
      }
      router.refresh()
    } finally {
      setDeletingUrl(null)
    }
  }

  // The channel a link belongs to — videos.json has no account column, so it is
  // derived from the URL. YouTube watch/shorts URLs carry only a video id, so
  // those rows have no channel and show "—" rather than a misleading number.
  const channelOf = (url: string): string | null => {
    const tt = url.match(/tiktok\.com\/@([A-Za-z0-9._]+)/i)
    if (tt) return tt[1].toLowerCase()
    const yt = url.match(/youtube\.com\/@([A-Za-z0-9._-]+)/i)
    if (yt) return yt[1].toLowerCase()
    const ig = url.match(/instagram\.com\/([A-Za-z0-9._]+)\/(?:p|reel)\//i)
    if (ig) return ig[1].toLowerCase()
    return null
  }

  // ── Recluster ──────────────────────────────────────────────────────────────
  // Recompute the posted-date cluster scores over the non-blocked pool. Scoring
  // normally happens at upload; this re-runs it after the weights change, or once
  // enough links have been blocked that the percentiles have drifted.

  // Opens the weight modal, seeded with the weights actually in force rather than
  // the defaults — otherwise reclustering twice in a row would quietly reset a
  // weighting the admin had already chosen.
  function openRecluster() {
    setReclusterOpen(true)
    setWeightsLoading(true)
    fetch('/api/admin/links/recluster')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const w = d?.weights
        if (!w) return
        const asPct = (n: unknown) => Math.round(Number(n) * 1000) / 10
        setWeights({ recency: asPct(w.recency), isVideo: asPct(w.isVideo), hearts: asPct(w.hearts) })
      })
      .catch(() => { /* leave the form on the defaults */ })
      .finally(() => setWeightsLoading(false))
  }

  // ── Comment scan ───────────────────────────────────────────────────────────
  // Reads the comments of the FILTERED links, recording which of our product
  // comments are already there and where they sit. Restricted to 1-5 clusters:
  // a video takes 1-5s to read, so one cluster is already ~an hour and the whole
  // pool would be days.
  const [scanning, setScanning] = useState(false)
  const [scanDone, setScanDone] = useState(0)
  const [scanTotal, setScanTotal] = useState(0)
  const [scanWithOurs, setScanWithOurs] = useState(0)
  const [historyOpen, setHistoryOpen] = useState(false)
  // Our comments grouped by what they say, counted across links. Reads what the
  // last extract saved, so it opens instantly and never scans anything.
  const [freqOpen, setFreqOpen] = useState(false)
  // The hourly channel harvest. Vercel fires a cron at its next scheduled time
  // and not at deploy, so without a way to start one by hand the first run after
  // a deploy is up to an hour away.
  const [harvesting, setHarvesting] = useState(false)
  const [harvestNote, setHarvestNote] = useState('')
  const [scanNote, setScanNote] = useState('')
  const stopScan = useRef(false)
  const scanAbort = useRef<AbortController | null>(null)

  function stopScanNow() {
    stopScan.current = true
    setScanNote('Stopping…')
    scanAbort.current?.abort()
  }

  // THE ONLY THING THAT STOPS THE SCAN IS AN UNBOUNDED ONE.
  //
  // It used to refuse above a link count as well, on the grounds that a long scan
  // is expensive. It is — but it is also resumable, stoppable, and its cost is the
  // admin's to spend: refusing to start a job somebody asked for, because it would
  // take a while, is the tool deciding what its owner may do with an evening.
  //
  // A cluster selection is different in kind. Without one the filter can match the
  // entire pool, which is not a long job but an unbounded one — and nobody presses
  // the button meaning "read every link we have ever collected". So: clusters
  // ticked and at least one link matching, and nothing else.
  const scanAllowed = matched > 0 && clusters.size > 0

  async function runHarvest() {
    if (harvesting) return
    setHarvesting(true)
    setHarvestNote('Checking channels…')
    try {
      const res = await fetch('/api/cron/pipeline', { method: 'POST' })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        setHarvestNote(d?.error || 'Harvest failed.')
        return
      }
      // One tick of whichever stage the cycle is on, so the summary has to
      // describe the stage it actually ran rather than assume a harvest.
      const dt = (d.detail ?? {}) as Record<string, unknown>
      const say: Record<string, () => string> = {
        idle: () =>
          dt.starting
            ? 'six hours are up — starting a cycle'
            : `waiting · next cycle in ${dt.minutesLeft} min`,
        harvest: () =>
          (Array.isArray(dt.platforms) && dt.platforms.length === 0
            ? 'every platform’s auto extraction is switched off — '
            : '') +
          `${dt.checked} of ${dt.eligible} channel(s) · ${dt.found} new · ` +
          `${dt.merged} merged · ${dt.staged} to verify` +
          // Says WHY a channel was passed over, so "0 of 0" is never a mystery.
          (Number(dt.offPlatform) > 0
            ? ` · ${Number(dt.offPlatform).toLocaleString()} skipped, platform off`
            : '') +
          (dt.classifyError
            ? ` · ⚠ the title check FAILED, so nothing was merged — every new link was left ` +
              `to verify by hand (${String(dt.classifyError).slice(0, 160)})`
            : ''),
        extract: () => `read ${dt.read} link(s) · ${dt.progress} · ${dt.withOurs} carry ours`,
        categorise: () => `categorised ${dt.processed} · ${dt.remaining} left`,
        recluster: () => (dt.queued ? `rescore of ${dt.total} link(s) queued` : `rescored ${dt.scored} of ${dt.total} link(s)`),
      }
      const what = say[String(d.stage)]?.() ?? JSON.stringify(dt).slice(0, 120)
      setHarvestNote(
        `${d.stage}: ${what}` + (d.done ? ` · finished, next up ${d.nextStage}` : '')
      )
      loadWindow(winStart)
    } catch (e) {
      setHarvestNote(String(e))
    } finally {
      setHarvesting(false)
    }
  }

  async function scanComments() {
    if (scanning) { stopScanNow(); return }
    if (!scanAllowed) return
    // The window offset is irrelevant here — the scan walks the whole filtered
    // set, not the visible page.
    const query = queryFor(0)
    if (!confirm(
      `Read the comments of all ${matched.toLocaleString()} filtered link(s)?\n\n` +
      'Every link is READ AGAIN — this is a fresh count, not a top-up of the last one, so ' +
      'it takes a few seconds per video however many times you have scanned before.\n\n' +
      // NO CEILING ANY MORE, so the size has to be said out loud instead: the
      // button will start whatever was asked for, and four thousand links is
      // hours.
      `At a few seconds each that is roughly ${Math.max(1, Math.round((matched * 3) / 60))} ` +
      'minute(s) of reading, in batches — it resumes by itself and you can stop it at any ' +
      'point.\n\n' +
      'The result is saved as one entry in the scan history, so you can see whether our ' +
      'comments on these links are growing. Stopping keeps what was read.'
    )) return

    stopScan.current = false
    setScanning(true)
    setScanWithOurs(0)
    setScanNote('Starting…')
    let offset = 0
    let withOurs = 0
    // The server opens a run on the first request and returns its id; echoing it
    // keeps one press to one row in the history. Without it every request would
    // open its own run and the trend would be built from fragments.
    let runId: number | null = null
    try {
      const head = await fetch(`/api/admin/links/scan-comments?${query}`)
      const info = await head.json().catch(() => ({}))
      if (!head.ok) { alert(info?.error || 'Could not start.'); return }
      setScanTotal(Number(info.total) || 0)
      setScanDone(0)
      if (Number(info.alreadyScanned) > 0) {
        setScanNote(`${Number(info.alreadyScanned).toLocaleString()} already scanned — skipping those`)
      }

      for (;;) {
        if (stopScan.current) { setScanNote('Stopped — scans so far are saved.'); break }
        const ctl = new AbortController()
        scanAbort.current = ctl
        let res: Response
        try {
          res = await fetch('/api/admin/links/scan-comments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(runId ? { offset, query, runId } : { offset, query }),
            signal: ctl.signal,
          })
        } catch {
          setScanNote(
            stopScan.current ? 'Stopped — scans so far are saved.' : 'Connection lost — scans so far are saved.'
          )
          break
        } finally {
          scanAbort.current = null
        }
        if (stopScan.current) { setScanNote('Stopped — scans so far are saved.'); break }
        const d = await res.json().catch(() => ({}))
        if (!res.ok) { setScanNote(d?.error || 'Scan failed.'); break }
        if (runId === null && Number(d.runId) > 0) runId = Number(d.runId)
        const next = Number(d.nextOffset)
        if (!Number.isFinite(next) || next <= offset) { setScanNote('Scan stalled.'); break }
        offset = next
        withOurs += Number(d.withOurs) || 0
        setScanDone(offset)
        setScanTotal(Number(d.total) || 0)
        setScanWithOurs(withOurs)
        setScanNote(`${withOurs.toLocaleString()} link(s) already carry one of our comments`)
        if (d.done) {
          setScanNote(`Done — ${withOurs.toLocaleString()} link(s) carry one of ours. Saved to the history.`)
          break
        }
      }
      loadWindow(winStart)
    } finally {
      setScanning(false)
      stopScan.current = false
    }
  }

  // ── Refresh like/view counts ───────────────────────────────────────────
  // Each POST works for ~40s and reports where to resume; this loop keeps going
  // until the server says done. Counts are written per batch, so stopping (or
  // closing the tab) keeps everything already fetched.

  // ── Broken links ────────────────────────────────────────────────────────────
  // Links the platform no longer serves — deleted, made private, taken down.
  // They are withheld from users like blocked links, but reversibly: a post that
  // comes back is restored by the next check rather than needing to be noticed.
  interface BrokenRow {
    url: string
    reason: string
    misses: number
    firstSeen: string
    lastChecked: string
  }
  const [brokenOpen, setBrokenOpen] = useState(false)
  const [brokenRows, setBrokenRows] = useState<BrokenRow[]>([])
  const [brokenTotal, setBrokenTotal] = useState(0)
  const [brokenWithheld, setBrokenWithheld] = useState(0)
  const [brokenThreshold, setBrokenThreshold] = useState(2)
  const [brokenLoading, setBrokenLoading] = useState(false)
  const [brokenNote, setBrokenNote] = useState('')
  const [brokenSel, setBrokenSel] = useState<Set<string>>(new Set())
  // The sweep, which runs in batches like the counts refresh.
  const [sweeping, setSweeping] = useState(false)
  const [sweepDone, setSweepDone] = useState(0)
  const [sweepTotal, setSweepTotal] = useState(0)
  const [sweepFound, setSweepFound] = useState(0)
  const [sweepBack, setSweepBack] = useState(0)
  const stopSweep = useRef(false)

  async function loadBroken() {
    setBrokenLoading(true)
    try {
      const res = await fetch('/api/admin/links/broken?limit=500')
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setBrokenNote(d?.error || 'Could not load the broken list.'); return }
      setBrokenRows(Array.isArray(d.rows) ? d.rows : [])
      setBrokenTotal(Number(d.total) || 0)
      setBrokenWithheld(Number(d.withheld) || 0)
      setBrokenThreshold(Number(d.threshold) || 2)
    } catch {
      setBrokenNote('Network error while loading the broken list.')
    } finally {
      setBrokenLoading(false)
    }
  }

  /** Read every link in the pool, a batch at a time. Stoppable, resumable. */
  async function sweepBroken() {
    if (sweeping) { stopSweep.current = true; return }
    if (!confirm(
      'Check every link in the pool against its platform?\n\n' +
      'This reads one page per link, so a full pass takes a while — progress is ' +
      'saved continuously and you can stop any time.\n\n' +
      `A link is only withheld after ${brokenThreshold} checks in a row find it gone, so ` +
      'a rate limit cannot empty the pool. Anything that answers is put straight back.'
    )) return
    stopSweep.current = false
    setSweeping(true)
    setSweepFound(0)
    setSweepBack(0)
    setBrokenNote('Starting…')
    let offset = 0
    let found = 0
    let back = 0
    try {
      for (;;) {
        if (stopSweep.current) { setBrokenNote('Stopped — progress saved.'); break }
        let res: Response
        try {
          res = await fetch('/api/admin/links/broken', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ offset }),
          })
        } catch {
          setBrokenNote('Connection lost — progress saved.')
          break
        }
        const d = await res.json().catch(() => ({}))
        if (!res.ok) { setBrokenNote(d?.error || 'The check failed.'); break }
        offset = Number(d.nextOffset) || offset
        found += Number(d.newlyBroken) || 0
        back += Number(d.restored) || 0
        setSweepDone(offset)
        setSweepTotal(Number(d.total) || 0)
        setSweepFound(found)
        setSweepBack(back)
        if (d.done) { setBrokenNote(`Done — ${found} broken, ${back} put back.`); break }
        // Nothing answered at all: the platform is refusing us. Stopping beats
        // walking the rest of the pool collecting readings that mean nothing.
        if (!Number(d.checked)) { setBrokenNote('No responses — stopped. Try again later.'); break }
      }
      await loadBroken()
      loadWindow(winStart)
    } finally {
      setSweeping(false)
      stopSweep.current = false
    }
  }

  /** Read the listed (or selected) broken links again; survivors come back. */
  async function recheckBroken(urls: string[]) {
    if (urls.length === 0 || brokenLoading) return
    setBrokenLoading(true)
    setBrokenNote(`Re-checking ${urls.length} link(s)…`)
    try {
      const res = await fetch('/api/admin/links/broken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recheck: urls }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setBrokenNote(d?.error || 'Re-check failed.'); return }
      setBrokenNote(
        `${Number(d.restored) || 0} back in the live list, ` +
        `${Number(d.stillBroken) || 0} still gone` +
        (Number(d.unknown) ? `, ${d.unknown} could not be read` : '') + '.'
      )
      setBrokenSel(new Set())
      await loadBroken()
      loadWindow(winStart)
    } catch {
      setBrokenNote('Network error while re-checking.')
    } finally {
      setBrokenLoading(false)
    }
  }

  /** Put links back without checking — for when you know better than the check. */
  async function restoreBroken(urls: string[]) {
    if (urls.length === 0) return
    setBrokenLoading(true)
    try {
      const res = await fetch('/api/admin/links/broken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ restore: urls }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setBrokenNote(d?.error || 'Could not restore.'); return }
      setBrokenNote(`${Number(d.restored) || 0} link(s) put back in the live list.`)
      setBrokenSel(new Set())
      await loadBroken()
      loadWindow(winStart)
    } finally {
      setBrokenLoading(false)
    }
  }

  // ── Serve only links that carry none of our comments ──────────────────────
  // Off by default. On, every link already known to carry one of ours is
  // withheld from the app and the web dashboard.
  const [onlyClean, setOnlyClean] = useState(false)
  const [onlyCleanCost, setOnlyCleanCost] = useState<{ withheld: number; remaining: number } | null>(null)
  const [onlyCleanBusy, setOnlyCleanBusy] = useState(false)

  useEffect(() => {
    fetch('/api/admin/links/only-clean')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d || d.error) return
        setOnlyClean(d.on === true)
        setOnlyCleanCost({ withheld: Number(d.withheld) || 0, remaining: Number(d.remaining) || 0 })
      })
      .catch(() => {})
  }, [])

  async function toggleOnlyClean(next: boolean) {
    if (onlyCleanBusy) return
    // Say what it costs BEFORE it is on: the pool it leaves is the whole point,
    // and it is not visible anywhere else on the page.
    if (next && onlyCleanCost && !confirm(
      'Serve only links with none of our comments?\n\n' +
      `${onlyCleanCost.withheld.toLocaleString()} link(s) already carry one of ours and ` +
      `would be withheld, leaving ${onlyCleanCost.remaining.toLocaleString()}.\n\n` +
      'Links nobody has extracted are still served — unextracted is not the same ' +
      'as empty, and withholding those too would leave only what has been read.'
    )) return
    setOnlyCleanBusy(true)
    const previous = onlyClean
    setOnlyClean(next)
    try {
      const res = await fetch('/api/admin/links/only-clean', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ on: next }),
      })
      if (!res.ok) setOnlyClean(previous)
    } catch {
      setOnlyClean(previous)
    } finally {
      setOnlyCleanBusy(false)
    }
  }

  async function refreshStats() {
    if (refreshing) { stopRefreshNow(); return }
    const scope = refreshDays > 0 ? `posted in the last ${refreshDays} days` : 'in the pool'
    if (!confirm(
      `Refresh the like and view count of every TikTok link ${scope}?\n\n` +
      'Progress is saved continuously — you can stop and resume any time. ' +
      'YouTube and Instagram links are skipped (no embed page to read).'
    )) return

    stopRefresh.current = false
    setRefreshing(true)
    setRefreshFailed(0)
    setRefreshNote('Starting…')
    let offset = 0
    let failed = 0
    try {
      const head = await fetch(`/api/admin/links/refresh-stats?days=${refreshDays}`)
      const info = await head.json().catch(() => ({}))
      if (!head.ok) { alert(info?.error || 'Could not start.'); return }
      setRefreshTotal(Number(info.total) || 0)
      setRefreshDone(0)

      for (;;) {
        if (stopRefresh.current) { setRefreshNote('Stopped — progress saved.'); break }
        const ctl = new AbortController()
        refreshAbort.current = ctl
        let res: Response
        try {
          res = await fetch('/api/admin/links/refresh-stats', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ offset, days: refreshDays }),
            signal: ctl.signal,
          })
        } catch {
          // Aborted, or the connection dropped. Counts written by earlier
          // batches are already saved; only this batch is lost.
          setRefreshNote(
            stopRefresh.current ? 'Stopped — progress saved.' : 'Connection lost — progress saved.'
          )
          break
        } finally {
          refreshAbort.current = null
        }
        if (stopRefresh.current) { setRefreshNote('Stopped — progress saved.'); break }
        const d = await res.json().catch(() => ({}))
        if (!res.ok) { setRefreshNote(d?.error || 'Refresh failed.'); break }
        offset = Number(d.nextOffset) || offset
        failed += Number(d.failed) || 0
        setRefreshDone(offset)
        setRefreshFailed(failed)
        setRefreshTotal(Number(d.total) || 0)
        if (d.done) { setRefreshNote('Done.'); break }
        // Nothing advanced: TikTok is refusing every request. Backing off here
        // beats spinning through the whole pool marking it all failed.
        if (!Number(d.processed)) { setRefreshNote('No responses — stopped. Try again later.'); break }
      }
      loadWindow(winStart)
    } finally {
      setRefreshing(false)
      stopRefresh.current = false
    }
  }

  useEffect(() => {
    if (!windowTouched || refreshing) return
    let cancelled = false
    setWindowCount(null)
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/admin/links/refresh-stats?days=${refreshDays}`)
        if (!r.ok) return
        const d = await r.json()
        if (!cancelled) setWindowCount(Number(d.total) || 0)
      } catch {
        /* preview only — a failure here must not block the button */
      }
    }, 600)
    return () => { cancelled = true; clearTimeout(t) }
  }, [refreshDays, windowTouched, refreshing])

  const loadBlocked = useCallback(
    async (offset: number, q: string, sort: string, byChannel: boolean) => {
      setBlLoading(true)
      try {
        const p = new URLSearchParams({
          offset: String(offset), limit: String(BLOCKED_PAGE), q, sort, genre,
        })
        if (byChannel) p.set('channels', '1')
        const res = await fetch(`/api/admin/links/blocked?${p}`)
        const d = await res.json().catch(() => ({}))
        if (!res.ok) { setBlNote(d?.error || 'Could not load the block list.'); return }
        if (byChannel) {
          setBlChannels(Array.isArray(d.rows) ? d.rows : [])
          setBlLinkCount(Number(d.links) || 0)
        } else {
          setBlRows(Array.isArray(d.rows) ? d.rows : [])
        }
        setBlMatched(Number(d.matched) || 0)
        setBlOffset(offset)
        setBlNote('')
      } finally {
        setBlLoading(false)
      }
    },
    [genre]
  )
  // The switch moved while the block list was open: show the new genre's.
  useEffect(() => {
    if (blOpen) { setBlSel(new Set()); loadBlocked(0, blQuery, blSort, blByChannel) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [genre])

  function openBlocked() {
    setBlOpen(true)
    setBlSel(new Set())
    loadBlocked(0, blQuery, blSort, blByChannel)
  }

  // Selecting every match needs the server: the page only holds 100 rows, and
  // "unblock everything matching this search" must mean exactly that.
  async function selectAllMatching() {
    setBlBusy(true)
    try {
      const res = await fetch(`/api/admin/links/blocked?urls=1&genre=${encodeURIComponent(genre)}&q=${encodeURIComponent(blQuery)}`)
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setBlNote(d?.error || 'Could not select all.'); return }
      setBlSel(new Set<string>(Array.isArray(d.urls) ? d.urls : []))
    } finally {
      setBlBusy(false)
    }
  }

  async function blockAction(
    action: 'unblock' | 'block',
    urls: string[],
    handles: string[] = []
  ) {
    if (urls.length === 0 && handles.length === 0) return
    // A channel unblock is expressed as handles, not URLs: the server expands
    // them, so the client never has to hold 455 URLs to undo one channel.
    const what = handles.length > 0
      ? `every blocked link of ${handles.length.toLocaleString()} channel(s)`
      : `${urls.length.toLocaleString()} link(s)`
    if (action === 'unblock' && !confirm(
      `Unblock ${what}?\n\n` +
      'Links still in the pool go straight back to users. Links no longer in the ' +
      'pool stay out of circulation until an upload re-adds them — unblocking ' +
      'just stops them being filtered.'
    )) return
    setBlBusy(true)
    try {
      const res = await fetch('/api/admin/links/blocked', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(handles.length > 0 ? { action, handles, genre } : { action, urls, genre }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setBlNote(d?.error || `Could not ${action}.`); return }
      setBlNote(
        `${action === 'unblock' ? 'Unblocked' : 'Re-blocked'} ` +
        `${Number(d.changed ?? 0).toLocaleString()} link(s)` +
        (d.restored ? `, ${Number(d.restored).toLocaleString()} put back into the active list` : '') +
        '.'
      )
      setBlSel(new Set())
      setBlSelChannels(new Set())
      await loadBlocked(blOffset, blQuery, blSort, blByChannel)
      loadWindow(winStart)
    } finally {
      setBlBusy(false)
    }
  }

  // Sort every link into competitors / ai_detector / generic from its caption and
  // its channel bio. Batched like the count refresh: each POST works ~40s and
  // says where to resume, so ~90k links fit through a 60s serverless limit.
  async function categorize(redo: boolean) {
    if (catRunning) { stopCatNow(); return }
    if (!confirm(
      redo
        ? 'Throw away EVERY category and read all links again?\n\n' +
          'Use this after changing the prompt. Otherwise the normal button only ' +
          'reads links that have no category yet.'
        : 'Categorise the links that do not have an audience yet?\n\n' +
          'Already-categorised links are skipped entirely. Each remaining link is read by ' +
          'Groq from its caption and its channel bio and sorted into competitors / ai ' +
          'detector / generic. Progress is saved continuously — you can stop and resume.'
    )) return

    stopCat.current = false
    setCatRunning(true)
    setCatNote('Starting…')
    try {
      // A redo clears the decisions first; the run below then sees the whole
      // pool as its backlog, with no separate code path.
      if (redo) {
        const wipe = await fetch('/api/admin/links/categorize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reset: true }),
        })
        if (!wipe.ok) {
          const d = await wipe.json().catch(() => ({}))
          alert(d?.error || 'Could not clear the existing categories.')
          return
        }
      }

      const head = await fetch('/api/admin/links/categorize')
      const info = await head.json().catch(() => ({}))
      if (!head.ok) { alert(info?.error || 'Could not start.'); return }
      // `total` is the BACKLOG, not the pool — so the bar measures this run's
      // work rather than crawling through 89k already-decided links.
      const backlog = Number(info.total) || 0
      setCatTotal(backlog)
      setCatDone(0)
      setCatCounts(info.counts || {})
      if (backlog === 0) {
        setCatNote(`Nothing to do — all ${Number(info.poolTotal || 0).toLocaleString()} links already categorised.`)
        return
      }
      setCatNote(
        `${backlog.toLocaleString()} link(s) without a category` +
        (info.categorised ? ` · ${Number(info.categorised).toLocaleString()} already done` : '')
      )

      let doneCount = 0
      for (;;) {
        if (stopCat.current) { setCatNote('Stopped — decisions so far are saved.'); break }
        const ctl = new AbortController()
        catAbort.current = ctl
        let res: Response
        try {
          res = await fetch('/api/admin/links/categorize', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({}),
            signal: ctl.signal,
          })
        } catch {
          setCatNote(
            stopCat.current
              ? 'Stopped — decisions so far are saved.'
              : 'Connection lost — decisions so far are saved.'
          )
          break
        } finally {
          catAbort.current = null
        }
        if (stopCat.current) { setCatNote('Stopped — decisions so far are saved.'); break }
        const d = await res.json().catch(() => ({}))
        if (!res.ok) { setCatNote(d?.error || 'Categorise failed.'); break }

        const processed = Number(d.processed) || 0
        // There is no offset any more: a batch makes progress by REMOVING links
        // from the backlog. Nothing decided means nothing can be, so stop rather
        // than spin on the same links forever.
        if (processed === 0 && !d.done) { setCatNote('No progress — stopped.'); break }
        doneCount += processed
        setCatDone(Math.min(doneCount, backlog))
        setCatCounts(d.counts || {})
        setCatNote(
          `${doneCount.toLocaleString()} of ${backlog.toLocaleString()} done · ` +
          `${Number(d.remaining || 0).toLocaleString()} left`
        )
        if (d.done) {
          setCatDone(backlog)
          setCatNote('Done — every link has an audience.')
          break
        }
      }
      loadWindow(winStart)
    } finally {
      setCatRunning(false)
      stopCat.current = false
    }
  }

  const weightTotal = weights.recency + weights.isVideo + weights.hearts

  async function recluster() {
    setReclustering(true)
    try {
      const res = await fetch('/api/admin/links/recluster', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ weights }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { alert(d?.error || 'Recluster failed.'); return }
      if (d.queued && d.ver) {
        // THE WORK IS IN ANOTHER REQUEST (the every-minute pool job). Start it
        // now rather than at the next minute — it answers only when it is
        // finished, so it is not waited for; the bar below follows it instead.
        void fetch('/api/cron/pool', { method: 'POST' }).catch(() => {})
        setReProg({ ver: Number(d.ver), pct: 2, label: 'Queued — starting…', state: 'running', since: Date.now() })
        return
      }
      setReclusterOpen(false)
      alert(
        `Reclustered ${Number(d.scored ?? 0).toLocaleString()} link(s)` +
          (d.skippedBlocked ? `, left ${Number(d.skippedBlocked).toLocaleString()} blocked link(s) untouched` : '') +
          '.'
      )
      loadWindow(winStart)
    } finally {
      setReclustering(false)
    }
  }

  // Follow the queued rescore until the run that carries it says it is done.
  const reVer = reProg?.state === 'running' ? reProg.ver : 0
  useEffect(() => {
    if (!reVer) return
    let stop = false
    const tick = async () => {
      const d = await fetch('/api/admin/links/recluster?progress=1').then((r) => (r.ok ? r.json() : null)).catch(() => null)
      if (stop || !d) return
      const p = d.progress as { ver: number; stage: string; pct: number; label: string; at: number;
        result?: { scored: number; skippedBlocked: number; total: number; changed: number } } | null
      setReProg((cur) => {
        if (!cur || cur.ver !== reVer || cur.state !== 'running') return cur
        // An earlier rescore still running: ours starts when it ends.
        if (!p || p.ver < reVer) {
          return { ...cur, pct: Math.max(cur.pct, 3), label: p && p.stage !== 'done' && p.stage !== 'failed'
            ? 'Waiting for an earlier rescore to finish…' : 'Queued — starting within a minute…' }
        }
        if (p.stage === 'failed') return { ...cur, label: p.label, pct: cur.pct }
        if (p.stage === 'done') {
          const r = p.result
          return { ...cur, pct: 100, state: 'done', label: r
            ? `Done — ${r.scored.toLocaleString()} link(s) rescored, ${r.changed.toLocaleString()} score(s) changed` +
              (r.skippedBlocked ? `, ${r.skippedBlocked.toLocaleString()} blocked left untouched` : '') + '.'
            : 'Done.' }
        }
        // Never backwards: a retry after a failure starts its count again.
        return { ...cur, pct: Math.max(cur.pct, p.pct), label: p.label }
      })
    }
    const id = setInterval(tick, 1500)
    void tick()
    return () => { stop = true; clearInterval(id) }
  }, [reVer])
  // Finished: show the new clusters.
  const reDone = reProg?.state === 'done'
  useEffect(() => {
    if (reDone) loadWindow(winStart)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reDone])


  // ── Loading the window ─────────────────────────────────────────────────────
  // Every filter is a server query parameter. The response is one WINDOW of
  // WINDOW_SIZE rows plus the pool-wide totals; paging inside that window is
  // free, and only stepping outside it costs another request.
  const queryFor = useCallback(
    (winOffset: number) => {
      const p = new URLSearchParams()
      if (platform) p.set('platform', platform)
      if (keyword) p.set('keyword', keyword)
      if (oursFilter) p.set('ours', oursFilter)
      if (oursProduct) p.set('oursProduct', oursProduct)
      if (productSel) p.set('product', productSel)
      if (retiredOnly) p.set('retired', '1')
      if (unrelatedOnly) p.set('unrelated', '1')
      if (blockedOnly) p.set('blocked', '1')
      if (genre) p.set('genre', genre)
      if (category) p.set('category', category)
      if (uploadDate) p.set('uploadDate', uploadDate)
      if (titleFilter) p.set('title', titleFilter)
      if (mediaFilter) p.set('media', mediaFilter)
      if (clusters.size) p.set('clusters', Array.from(clusters).join(','))
      p.set('clusterBy', clusterBy)
      if (minOurs.trim() !== '') p.set('minOurs', minOurs.trim())
      if (maxOurs.trim() !== '') p.set('maxOurs', maxOurs.trim())
      if (minClicks.trim() !== '') p.set('minClicks', minClicks.trim())
      if (maxClicks.trim() !== '') p.set('maxClicks', maxClicks.trim())
      if (minRatio.trim() !== '') p.set('minRatio', minRatio.trim())
      if (maxRatio.trim() !== '') p.set('maxRatio', maxRatio.trim())
      if (q.trim()) {
        p.set('q', q.trim())
        // Sent only alongside a real search: the parameter narrows nothing on
        // its own, and an empty box with it set would look like a filter.
        p.set('searchIn', Array.from(searchIn).join(','))
        if (wholeWord) p.set('wholeWord', '1')
        if (caseSensitive) p.set('caseSensitive', '1')
      }
      if (sort) { p.set('sortCol', sort.col); p.set('sortDir', sort.dir) }
      p.set('offset', String(winOffset))
      p.set('limit', String(WINDOW_SIZE))
      return p.toString()
    },
    [platform, productSel, retiredOnly, unrelatedOnly, blockedOnly, genre, category, keyword, oursFilter, oursProduct, uploadDate,
     titleFilter, mediaFilter, clusters, clusterBy, minOurs, maxOurs, minClicks, maxClicks, minRatio, maxRatio, q, searchIn, wholeWord, caseSensitive, sort]
  )

  const loadWindow = useCallback(
    async (winOffset: number) => {
      setLoading(true)
      setLoadErr('')
      try {
        const res = await fetch(`/api/admin/links/list?${queryFor(winOffset)}`)
        const d = await res.json().catch(() => ({}))
        if (!res.ok) { setLoadErr(d?.error || `Could not load links (HTTP ${res.status}${res.status === 504 ? ', timed out' : ''}).`); return }
        setRows(d.rows ?? [])
        setWinStart(d.offset ?? winOffset)
        setMatched(Number(d.matched) || 0)
        if (d.counts && d.counts.retired == null) {
          // The click table is only read whole when a filter needs it, so the retired
          // count comes from a request of its own and the rows do not wait for it.
          setCounts((c) => ({ ...d.counts, retired: c.retired }))
          if (Date.now() - retiredAskedAt.current > 60_000) {
            retiredAskedAt.current = Date.now()
            const cp = new URLSearchParams({ counts: '1' })
            if (productSel) cp.set('product', productSel)
            fetch(`/api/admin/links/list?${cp.toString()}`)
              .then((r) => r.json())
              .then((j) => {
                if (j?.counts && j.counts.retired != null) setCounts((c) => ({ ...c, retired: j.counts.retired }))
              })
              .catch(() => {})
          }
        } else {
          setCounts(d.counts ?? counts)
        }
        setUploadDays(d.uploadDays ?? [])
        // Only replace it when the server sent one: a narrow filter returns the
        // keywords of the WHOLE pool, but an error path returns none, and
        // emptying the dropdown would strand whatever is selected.
        if (Array.isArray(d.keywords) && d.keywords.length) setKeywords(d.keywords)
        setProducts(d.products ?? [])
        setRetirePlatforms(d.retirePlatforms ?? [])
        // Seed the title cache from what came back, so "Process" still only
        // fetches the ones we genuinely don't have.
        setTitles((prev) => {
          const next = { ...prev }
          for (const r of (d.rows ?? []) as LinkRow[]) if (r.title) next[r.url] = r.title
          return next
        })
      } catch {
        setLoadErr('Network error while loading links.')
      } finally {
        setLoading(false)
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryFor]
  )

  // A filter change restarts at row 0. Debounced so typing in the search box
  // doesn't fire a request per keystroke.
  useEffect(() => {
    const id = setTimeout(() => { setOffset(0); loadWindow(0) }, q.trim() ? 350 : 0)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queryFor])

  // Paging only refetches when the requested page leaves the window we hold.
  useEffect(() => {
    if (loading) return
    if (offset >= winStart && offset + PAGE_SIZE <= winStart + rows.length) return
    if (offset >= winStart && offset < winStart + rows.length && winStart + rows.length >= matched) return
    loadWindow(Math.floor(offset / WINDOW_SIZE) * WINDOW_SIZE)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offset])

  // Filtering and sorting happen on the server (see lib/adminLinks.ts) — the
  // rows we hold ARE the filtered window, so there is nothing left to narrow here.
  const filtered = rows

  // Every URL matching the current filters — NOT just the window we hold. A bulk
  // action that silently stopped at 1,000 rows would be worse than no bulk action.
  async function allFilteredUrls(): Promise<string[]> {
    const res = await fetch(`/api/admin/links/list?${queryFor(0)}&urls=1`)
    const d = await res.json().catch(() => ({}))
    if (!res.ok) { alert(d?.error || 'Could not read the filtered links.'); return [] }
    return (d.urls ?? []) as string[]
  }

  // Bulk actions on the CURRENTLY FILTERED links (narrow with the header filters first).
  async function deleteAllFiltered() {
    const urls = await allFilteredUrls()
    if (urls.length === 0) return
    if (!confirm(`Permanently DELETE all ${urls.length} filtered link(s) from the pool? This disappears for all users and cannot be undone.`)) return
    setBulkDeleting(true)
    try {
      const res = await fetch('/api/admin/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { alert(d?.error || 'Could not delete these links.'); return }
      alert(`Deleted ${d?.removed ?? urls.length} link(s).`)
      router.refresh()
    } finally {
      setBulkDeleting(false)
    }
  }

  async function blockAllFiltered() {
    const urls = await allFilteredUrls()
    if (urls.length === 0) { alert('All filtered links are already blocked.'); return }
    if (!confirm(`Permanently BLOCK all ${urls.length} filtered link(s)? They stay hidden from all users even if a future upload re-adds them. (Not a delete — you can unblock later.)`)) return
    setBulkBlocking(true)
    try {
      const res = await fetch('/api/admin/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, action: 'block' }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { alert(d?.error || 'Could not block these links.'); return }
      alert(`Blocked ${d?.blocked ?? urls.length} link(s).`)
      router.refresh()
    } finally {
      setBulkBlocking(false)
    }
  }

  // The server sorts before slicing, so the window is already in order — sorting
  // it again here would only re-order the 1,000 rows we happen to hold.
  const sorted = filtered

  // The list order stays STABLE (no global reordering) so the offset cursor and
  // "Block & Bring Next batch" math stay correct. Selected rows are floated to
  // the top of the VISIBLE page only, for review — see shownDisplay below.
  const ordered = sorted

  // `matched` is the size of the FILTERED set on the server; `ordered` is only
  // the window we currently hold, starting at `winStart`.
  const pageCount = Math.max(1, Math.ceil(matched / PAGE_SIZE))
  const clampedOffset = Math.min(Math.max(0, offset), Math.max(0, matched - 1))
  const clampedPage = Math.floor(clampedOffset / PAGE_SIZE) // for the "N / M" display only
  /**
   * Where the last page starts — what Next is allowed to reach.
   *
   * IT HAS TO COME FROM `matched`, NOT FROM `ordered.length`. Next was bounded
   * by the window we hold, which is at most WINDOW_SIZE rows: with 1,478 links
   * matching and a 1,000-row window, page 2 of 3 put the cursor at 500, 500 +
   * 500 was already the whole window, and the button went dead while the counter
   * still read "2 / 3". The last 478 links could not be reached at all.
   *
   * Paging past the window is not the problem it looks like: the effect above
   * notices the cursor has left the rows we hold and fetches the next window.
   */
  const lastOffset = Math.max(0, (pageCount - 1) * PAGE_SIZE)
  const inWindow = clampedOffset - winStart
  const shown = inWindow >= 0 ? ordered.slice(inWindow, inWindow + PAGE_SIZE) : []

  // What the table actually renders: after a Mark action (pinSelected) the
  // selected rows float to the top of the CURRENT PAGE so the admin can review
  // them before blocking. This only reorders the visible slice — it does NOT
  // touch `ordered`, so the pagination cursor is unaffected.
  const shownDisplay =
    pinSelected && selected.size > 0
      ? [...shown.filter((l) => selected.has(l.url)), ...shown.filter((l) => !selected.has(l.url))]
      : shown

  // ── Row selection ──────────────────────────────────────────────────────────
  const toggleSelect = (url: string) =>
    setSelected((prev) => {
      const n = new Set(prev)
      if (n.has(url)) n.delete(url)
      else n.add(url)
      return n
    })
  // Anchor row for shift-click range selection (index within `shown`).
  const lastIndexRef = useRef<number | null>(null)
  function handleRowCheck(index: number, url: string, shift: boolean) {
    if (shift && lastIndexRef.current !== null) {
      const a = Math.min(lastIndexRef.current, index)
      const b = Math.max(lastIndexRef.current, index)
      // Select the whole range, matching the clicked row's resulting state.
      const willSelect = !selected.has(url)
      const range = shownDisplay.slice(a, b + 1).map((l) => l.url)
      setSelected((prev) => {
        const n = new Set(prev)
        range.forEach((u) => (willSelect ? n.add(u) : n.delete(u)))
        return n
      })
    } else {
      toggleSelect(url)
    }
    lastIndexRef.current = index
  }
  const pageUrls = shown.map((l) => l.url)
  const allPageSelected = pageUrls.length > 0 && pageUrls.every((u) => selected.has(u))
  const somePageSelected = pageUrls.some((u) => selected.has(u))
  const toggleSelectPage = () =>
    setSelected((prev) => {
      const n = new Set(prev)
      if (allPageSelected) pageUrls.forEach((u) => n.delete(u))
      else pageUrls.forEach((u) => n.add(u))
      return n
    })
  const clearSelection = () => { setSelected(new Set()); setPinSelected(false) }

  // Bulk actions on the selected rows.
  async function blockSelected() {
    const urls = rows.filter((l) => selected.has(l.url) && !l.blocked).map((l) => l.url)
    if (urls.length === 0) { alert('No selected links to block (they may already be blocked).'); return }
    if (!confirm(`Permanently BLOCK ${urls.length} selected link(s)? They stay hidden even after a future upload re-adds them. (Not a delete — you can unblock later.)`)) return
    setBulkBlocking(true)
    try {
      const res = await fetch('/api/admin/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, action: 'block' }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { alert(d?.error || 'Could not block these links.'); return }
      alert(`Blocked ${d?.blocked ?? urls.length} link(s).`)
      clearSelection()
      router.refresh()
    } finally {
      setBulkBlocking(false)
    }
  }

  async function deleteSelected() {
    const urls = Array.from(selected)
    if (urls.length === 0) return
    if (!confirm(`Permanently DELETE ${urls.length} selected link(s) from the pool? This disappears for all users and cannot be undone.`)) return
    setBulkDeleting(true)
    try {
      const res = await fetch('/api/admin/links', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { alert(d?.error || 'Could not delete these links.'); return }
      alert(`Deleted ${d?.removed ?? urls.length} link(s).`)
      clearSelection()
      router.refresh()
    } finally {
      setBulkDeleting(false)
    }
  }

  async function clearUnrelatedSelected() {
    const urls = rows.filter((l) => selected.has(l.url) && l.unrelated > 0).map((l) => l.url)
    if (urls.length === 0) { alert('None of the selected links have an unrelated flag.'); return }
    if (!confirm(`Clear the unrelated flag on ${urls.length} selected link(s)? They become visible to users again.`)) return
    setBulkClearing(true)
    try {
      await Promise.all(
        urls.map((url) =>
          fetch('/api/admin/links', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url, action: 'clear-unrelated' }),
          }).catch(() => {})
        )
      )
      clearSelection()
      router.refresh()
    } finally {
      setBulkClearing(false)
    }
  }

  // Fetch the video title (from its platform) for every link on the current page.
  // TikTok blocks Vercel's datacenter IP, but its oEmbed allows CORS — so we fetch
  // TikTok titles straight from the browser (your residential IP, which TikTok
  // permits). YouTube/Instagram go through the server (YouTube works there;
  // Instagram serves a login wall so it usually can't be resolved).
  async function processTitles() {
    setShowTitles(true) // reveal the Title column
    // A selection that is entirely off this page would otherwise fetch nothing
    // and look like a dead button.
    if (selected.size > 0 && !shown.some((l) => selected.has(l.url))) {
      alert(
        `${selected.size} link(s) are selected but none of them is on this page, ` +
          'so there is nothing here to refetch. Clear the selection to do the ' +
          'whole page.'
      )
      return
    }
    setProcessing(true)
    try {
      // WHAT TO REFETCH. Titles go stale and some were wrong from the start —
      // a scrape that caught a login wall, or a caption that has since been
      // edited. Ticking those rows and pressing Process refetches exactly them;
      // with nothing ticked it still does the whole page, which is how this
      // worked before and what you want on a page you have not read yet.
      //
      // Either way the value from source overwrites the cache: this is a
      // refetch, not a fill-in-the-blanks.
      const need = selected.size > 0 ? shown.filter((l) => selected.has(l.url)) : shown
      const tiktoks = need.filter((l) => l.platform === 'tiktok')
      const others = need.filter((l) => l.platform !== 'tiktok')

      // TikTok — browser-side oEmbed, a few at a time.
      //
      // RATE LIMITED, AND IT USED TO BE SILENT. Five workers asking oEmbed for a
      // page of 500 links is enough to get `{"ratelimit triggered"}` with HTTP
      // 429 back for every one of them, and `if (r.ok)` then quietly kept the old
      // title. The button finished, nothing changed, and nothing said why — so a
      // title that was wrong stayed wrong however many times it was refetched.
      //
      // Now: fewer at a time, a retry with backoff when TikTok asks for one, and
      // a count of what could not be read, said out loud at the end.
      const tkTitles: Record<string, string> = {}
      let limited = 0
      let failed = 0
      let next = 0
      const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms))
      const worker = async () => {
        while (next < tiktoks.length) {
          const l = tiktoks[next++]
          // TikTok's oEmbed only accepts /video/ URLs — photo (slideshow) posts
          // share the same item id, so rewrite /photo/ → /video/ to get their caption.
          const oembedUrl = l.url.replace('/photo/', '/video/')
          let got = false
          // Remembered from the attempts we already made: asking again just to
          // find out why would spend another request on the limit that is the
          // problem.
          let lastStatus = 0
          for (let attempt = 0; attempt < 3 && !got; attempt++) {
            try {
              const r = await fetch(
                `https://www.tiktok.com/oembed?url=${encodeURIComponent(oembedUrl)}`
              )
              lastStatus = r.status
              if (r.ok) {
                const j = await r.json()
                if (j?.title) {
                  tkTitles[l.url] = String(j.title)
                  got = true
                }
                break
              }
              if (r.status === 429) {
                // Backing off is the only thing that helps, and it has to be
                // long enough to be worth doing: 2s, then 8s.
                if (attempt < 2) await sleep(2000 * (attempt + 1) * (attempt + 1))
                continue
              }
              break
            } catch {
              break
            }
          }
          // Which kind of miss it was decides what to tell the user: waiting
          // fixes a rate limit, nothing fixes a deleted video.
          if (!got) {
            if (lastStatus === 429) limited++
            else failed++
          }
        }
      }
      // Three at a time rather than five: the limit is on requests, and the whole
      // page is wasted when it trips.
      await Promise.all(Array.from({ length: Math.min(3, tiktoks.length) }, worker))

      // YouTube (works) + Instagram (best-effort) — server-side. The route caps
      // each request at 60 items, so send them in batches to cover the whole page.
      const serverTitles: Record<string, string> = {}
      for (let i = 0; i < others.length; i += 50) {
        const batch = others.slice(i, i + 50)
        const res = await fetch('/api/admin/links/titles', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: batch.map((l) => ({ url: l.url, platform: l.platform })) }),
        })
        const d = await res.json().catch(() => ({}))
        if (res.ok) Object.assign(serverTitles, d.titles || {})
      }

      const fresh = { ...serverTitles, ...tkTitles }
      setTitles((prev) => ({ ...prev, ...fresh }))
      // SAID, BECAUSE "NOTHING CHANGED" IS NOT A RESULT. A press that read none
      // of the titles it was asked for looks exactly like a press that found
      // them all unchanged, and the difference is the whole question when a
      // title is wrong.
      const asked = need.length
      const read = Object.keys(fresh).length
      if (limited > 0 || failed > 0) {
        alert(
          `Refetched ${read} of ${asked} title(s).\n\n` +
            (limited > 0
              ? `${limited} were refused by TikTok with a rate limit (HTTP 429). ` +
                'That is per IP and it lasts minutes, not seconds — wait, then ' +
                'press again with fewer rows selected. Their stored titles are ' +
                'unchanged.\n\n'
              : '') +
            (failed > 0
              ? `${failed} could not be read at all (deleted, private, or a ` +
                'login wall). Their stored titles are unchanged.'
              : '')
        )
      }
      // Persist the newly-fetched titles so we never fetch them again.
      if (Object.keys(fresh).length > 0) {
        fetch('/api/admin/links/titles/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ titles: fresh }),
        }).catch(() => {})
      }
    } finally {
      setProcessing(false)
    }
  }

  /**
   * Use the LLM to classify titles as humanizer/AI-detector related, then select
   * either the RELATED ones or the UNRELATED ones (and float them to the top).
   *
   * BATCHED, LIKE THE VERIFY PAGE AND THE RANK-ONLY PANEL. This sent the whole
   * page in one request — up to 500 titles — and the endpoint read the first 120.
   * The other ~380 came back absent from `related` and were therefore ticked as
   * humanizer-unrelated without ever being classified, with Block & Bring Next
   * waiting one click away. A page of 500 is five requests now, with the count on
   * the button, and a failed batch cancels the whole selection rather than
   * leaving a partial one that looks finished.
   */
  async function markByTitle(mode: 'related' | 'unrelated') {
    // Each with its own genre (see classifyRelatedByGenre): in the switch's All
    // the page holds several, and one question for all would misjudge the rest.
    // The channel's bio is added on the server (lib/titleClassify withBios):
    // a vague caption from a channel plainly about the genre is still related.
    const items = shown.filter((l) => titles[l.url]).map((l) => ({ url: l.url, title: titles[l.url], genre: l.genre }))
    if (items.length === 0) { alert('Fetch titles first (Process).'); return }
    setClassifying(`0/${items.length}`)
    try {
      const relatedSet = new Set<string>()
      for (let i = 0; i < items.length; i += CLASSIFY_BATCH) {
        setClassifying(`${i}/${items.length}`)
        const res = await fetch('/api/admin/links/classify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ items: items.slice(i, i + CLASSIFY_BATCH) }),
        })
        const d = await res.json().catch(() => ({}))
        if (!res.ok || !Array.isArray(d?.related)) {
          alert(
            (d?.error || 'Could not classify titles.') +
              `\n\nStopped after ${i} of ${items.length} — nothing was selected, ` +
              'so no half-classified page can be blocked by mistake.'
          )
          return
        }
        for (const u of d.related as string[]) relatedSet.add(u)
      }
      const pick =
        mode === 'related'
          ? items.filter((it) => relatedSet.has(it.url))
          : items.filter((it) => !relatedSet.has(it.url))
      // REPLACES the selection rather than adding to it, as the verify page does:
      // what is ticked after this is the classifier's answer and nothing else. A
      // hand-tick left over from another page used to survive into Block & Bring
      // Next.
      setSelected(new Set(pick.map((it) => it.url)))
      setPinSelected(true)
      const untitled = shown.length - items.length
      alert(
        `Selected ${pick.length} ${mode === 'related' ? 'humanizer related' : 'unrelated'} link(s) ` +
          `of ${items.length} titled link(s) on this page.` +
          (untitled > 0
            ? ` (${untitled} of ${shown.length} rows have no title — usually Instagram login-walled or a failed fetch — so they were skipped. Re-run Process to retry them.)`
            : '')
      )
    } finally {
      setClassifying('')
    }
  }

  // Block every selected link forever, then refresh so those rows drop out and
  // the next links shift up into their place — i.e. the next batch to process.
  // Used after "Mark humanizer unrelated" selects the bad titles.
  async function blockAndNext() {
    const urls = Array.from(selected)
    if (urls.length === 0) { alert('Select some links first (e.g. Mark humanizer unrelated).'); return }
    // ASKED, as the verify page asks. This is a permanent block on up to a page
    // of links, one click after a button that selects them for you.
    if (!confirm(
      `Block ${urls.length} selected link(s) forever, then load the next batch?\n\n` +
      `They stay hidden from every user even if a future upload re-adds them. ` +
      `(Not a delete — you can unblock from the block list on this page.)`
    )) return
    setBlockingNext(true)
    try {
      const res = await fetch('/api/admin/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ urls, action: 'block' }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { alert(d?.error || 'Could not block these links.'); return }
      // Advance the cursor to the rows that were BELOW the current page. On
      // refresh the blocked rows vanish and everything shifts up, so the next
      // start index = (rows above the view that survive) + (kept rows in the
      // view). This lands exactly on the next unprocessed batch — no rows are
      // re-shown and none are skipped.
      const blockedAbove = ordered.slice(0, clampedOffset).filter((l) => selected.has(l.url)).length
      const keptInView = shown.filter((l) => !selected.has(l.url)).length
      const nextOffset = Math.max(0, clampedOffset - blockedAbove + keptInView)
      setSelected(new Set())
      setPinSelected(false)
      setOffset(nextOffset)
      router.refresh()
    } finally {
      setBlockingNext(false)
    }
  }

  // Cycle a column's sort: none → desc → asc → none.
  const cycleSort = (col: SortCol) => {
    // Most columns count something, and the interesting end is the big one, so
    // they open descending. Search rank is a PLACING: #1 is the best, so it
    // opens ascending or the first click would hand back the worst links in the
    // table. The cycle is the same either way -- best, worst, off.
    const first: 'asc' | 'desc' = col === 'rank' ? 'asc' : 'desc'
    const second: 'asc' | 'desc' = first === 'desc' ? 'asc' : 'desc'
    setSort((s) =>
      !s || s.col !== col ? { col, dir: first } : s.dir === first ? { col, dir: second } : null
    )
    setOffset(0)
  }
  // How many ticked rows are on THIS page — the ones Process would refetch. A
  // selection can outlive a page change, and "12 selected" meaning twelve rows
  // somewhere else is how a button ends up claiming work it will not do.
  const selectedOnPage = shown.filter((l) => selected.has(l.url)).length

  // The placeholder says what is ticked, so the box never claims to search
  // something it is not. Two or fewer are named; more would not fit.
  const searchLabel = (() => {
    const on = SEARCH_FIELDS.filter((f) => searchIn.has(f.key))
    if (on.length === SEARCH_FIELDS.length) return 'everything'
    if (on.length <= 2) return on.map((f) => f.label.toLowerCase()).join(' or ')
    return `${on.length} fields`
  })()

  const arrowFor = (col: SortCol) =>
    sort?.col !== col ? ' ↕' : sort.dir === 'desc' ? ' ↓' : ' ↑'

  // Server export reflects the platform + keyword + retired filters (not the
  // free-text search, which is a substring match the export does not implement).
  const exportUrl = (format: 'csv' | 'xls') =>
    `/api/admin/links/export?format=${format}` +
    (platform ? `&platform=${platform}` : '') +
    (productSel ? `&product=${encodeURIComponent(productSel)}` : '') +
    (keyword ? `&keyword=${encodeURIComponent(keyword)}` : '') +
    (retiredOnly ? '&retired=1' : '')

  const reset = () => setOffset(0)
  useEffect(() => { setOffset(0); setCategory('') }, [genre])

  // Pagination controls, shown both above and below the table.
  const paginationBar = (
    <div className="flex items-center justify-between gap-2 text-sm">
      <span className="text-zinc-500">
        {matched.toLocaleString()} link{matched === 1 ? '' : 's'}
        {matched > 0 && (
          <>
            {' '}· showing {clampedOffset + 1}–{Math.min(matched, clampedOffset + PAGE_SIZE)}
          </>
        )}
        {clusterBy === 'rank' && counts.dateOnly > 0 && (
          <span className="text-amber-300/80">
            {' '}· {counts.dateOnly.toLocaleString()} hidden here — no search rank{' '}
            <button
              type="button"
              onClick={() => { setClusterBy('combined'); reset() }}
              title={
                'Channel-merged links (⬇ Extract new videos, then Merge) and restored ' +
                'blocked links carry no search rank, so they cannot belong to a rank ' +
                'cluster and this view leaves them out.\n\n' +
                'Combined shows them alongside the ranked ones.'
              }
              className="underline decoration-dotted hover:text-amber-200"
            >
              show them
            </button>
          </span>
        )}
        {loading && <span className="text-zinc-600"> · loading…</span>}
        {loadErr && <span className="text-red-400"> · {loadErr}</span>}
      </span>
      <div className="flex items-center gap-2">
        <button
          onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
          disabled={clampedOffset === 0}
          className="px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
        >
          ← Prev
        </button>
        <span className="text-zinc-500 tabular-nums">
          {clampedPage + 1} / {pageCount}
        </span>
        <button
          onClick={() => setOffset((o) => Math.min(lastOffset, o + PAGE_SIZE))}
          disabled={clampedOffset >= lastOffset}
          className="px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
        >
          Next →
        </button>
      </div>
    </div>
  )

  return (
    <div className="max-w-5xl mx-auto px-4 py-6 sm:py-8">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-1">
        <h1 className="text-xl font-bold text-white">Links</h1>
        <div className="flex items-center gap-2 shrink-0">
          <Link
            href="/admin/verify-links"
            className="text-xs text-emerald-300 hover:text-emerald-200 border border-emerald-700/50 rounded-lg px-2.5 py-1.5 hover:bg-emerald-900/20 transition-colors"
          >
            Links to verify →
          </Link>
          <Link
            href="/admin"
            className="text-xs text-zinc-400 hover:text-white border border-zinc-700 rounded-lg px-2.5 py-1.5 hover:bg-zinc-800 transition-colors"
          >
            ← Admin
          </Link>
        </div>
      </div>
      <p className="text-sm text-zinc-500 mb-4">
        All scraped links available to users. A link is <span className="text-amber-300">retired</span>{' '}
        (finished its quota) once enough distinct users have clicked it — then it&apos;s hidden from
        everyone. The quota is per link (shown in the <span className="text-zinc-300">Clicked by</span>{' '}
        column as <span className="text-zinc-300">clicks / quota</span>): TikTok{' '}
        <span className="text-zinc-400">likes ÷ 5</span> and YouTube{' '}
        <span className="text-zinc-400">views ÷ 50</span> up to {retireCap} (min{' '}
        <span className="text-white">{RETIRE_MIN_TIKTOK_YT}</span>); Instagram always {instagramRetire}.{' '}
        <span className="text-zinc-400">
          Beyond {retireCap} there is <span className="text-white">no cap</span> — the quota keeps
          growing slowly (TikTok likes ÷ 20, YouTube views ÷ 200).
        </span>{' '}
        <span className="text-zinc-400">
          Retirement is counted <span className="text-white">per product</span> — a link retired for
          one product&apos;s users stays available to another&apos;s.
        </span>
      </p>

      {/* Summary + export all */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 mb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <span className="text-zinc-300">
              <span className="font-semibold tabular-nums">{counts.total.toLocaleString()}</span> total
            </span>
            {PLATFORMS.map((p) => (
              <span key={p.key} className="flex items-center gap-1.5 text-zinc-400">
                <span className={`w-2 h-2 rounded-full ${p.dot}`} />
                {p.label}
                <span className="tabular-nums text-zinc-200">{(counts.byPlatform[p.key] ?? 0).toLocaleString()}</span>
              </span>
            ))}
            <span className="flex items-center gap-1.5 text-amber-300">
              🔒 retired
              <span className="tabular-nums">{counts.retired === null ? '…' : counts.retired.toLocaleString()}</span>
            </span>
            <span className="flex items-center gap-1.5 text-red-300">
              🚫 unrelated
              <span className="tabular-nums">{counts.unrelated.toLocaleString()}</span>
            </span>
            <span className="flex items-center gap-1.5 text-rose-400">
              ⛔ blocked
              <span className="tabular-nums">{counts.blocked.toLocaleString()}</span>
            </span>
          </div>
        </div>
      </div>

      {/* Every filter in one row: the flags, how links are clustered, the
          clicked-by range, the channel-ratio column and the text search.
          Platform / cluster / keyword are column-header dropdowns below. */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <label
          className={`flex items-center gap-2 text-sm ${anyRetireOn ? 'text-zinc-300' : 'text-zinc-600'}`}
          title={
            anyRetireOn
              ? `Links retire on: ${retirePlatforms.filter((p) => !p.includes('|')).map((p) => labelFor(p)).join(', ')}. Other platforms never retire (a genre with its own rules is set under Settings → Link limits).`
              : 'No link is retired — “Enforce link quota limits” is off, or every platform’s retirement switch is off. (The per-platform hourly quotas are separate and still apply.)'
          }
        >
          <input
            type="checkbox"
            checked={retiredOnly && anyRetireOn}
            disabled={!anyRetireOn}
            onChange={(e) => { setRetiredOnly(e.target.checked); reset() }}
            className="accent-amber-500 disabled:opacity-40"
          />
          Finished quota only (retired){anyRetireOn ? '' : ' — off (retirement off)'}
        </label>
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={unrelatedOnly}
            onChange={(e) => {
              setUnrelatedOnly(e.target.checked)
              // Turning the filter off hides the sort control, so an active
              // sort by it would carry on with nothing on screen to say why the
              // order looks the way it does, or to undo it.
              if (!e.target.checked) setSort((s) => (s?.col === 'unrelated' ? null : s))
              reset()
            }}
            className="accent-red-500"
          />
          Marked unrelated only
        </label>
        <label className="flex items-center gap-2 text-sm text-zinc-300">
          <input
            type="checkbox"
            checked={blockedOnly}
            onChange={(e) => { setBlockedOnly(e.target.checked); reset() }}
            className="accent-rose-500"
          />
          Blocked only
        </label>
        <label className="flex items-center gap-2 text-sm text-zinc-300" title="Show the fetched video titles in a column (hides some columns to make room)">
          <input
            type="checkbox"
            checked={showTitles}
            onChange={(e) => setShowTitles(e.target.checked)}
            className="accent-teal-500"
          />
          Show titles
        </label>
              <button
          type="button"
          onClick={() => { setShowRatio(true); loadWindow(winStart) }}
          disabled={loading}
          title="For each channel, what share of its links are still active rather than blocked. Shows an Active % column and recalculates it from the current blocked list."
          className="text-sm text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
        >
          {loading && showRatio ? 'Calculating…' : showRatio ? '↻ Recalculate ratio' : '📊 Channel ratio'}
        </button>
        {showRatio && (
          <button
            type="button"
            onClick={() => { setShowRatio(false); setMinRatio(''); setMaxRatio('') }}
            title="Hide the Active % column and clear its filter"
            className="text-sm text-zinc-400 hover:text-white border border-zinc-700 rounded-lg px-2.5 py-1.5 transition-colors"
          >
            Hide %
          </button>
        )}
        <div className="flex items-center gap-1.5 text-zinc-400">
          Cluster by:
          <div className="flex rounded-lg overflow-hidden border border-zinc-700">
            <button
              onClick={() => { setClusterBy('rank'); reset() }}
              title="Search-rank links only. Links merged from the verify list have no rank and are hidden here."
              className={`px-2.5 py-1.5 text-sm transition-colors ${clusterBy === 'rank' ? 'bg-teal-600 text-white' : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'}`}
            >
              Search rank
            </button>
            <button
              onClick={() => { setClusterBy('date'); reset() }}
              className={`px-2.5 py-1.5 text-sm transition-colors ${clusterBy === 'date' ? 'bg-teal-600 text-white' : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'}`}
            >
              Posted date
            </button>
            <button
              onClick={() => { setClusterBy('combined'); reset() }}
              title="The combined rank+date clustering the user dashboard actually shows"
              className={`px-2.5 py-1.5 text-sm transition-colors ${clusterBy === 'combined' ? 'bg-teal-600 text-white' : 'bg-zinc-900 text-zinc-400 hover:bg-zinc-800'}`}
            >
              Combined
            </button>
          </div>
        </div>
        <label
          className="flex items-center gap-1.5 text-zinc-400"
          title={
            'How many of OUR comments are on the video, across every product, as found ' +
            'by "Extract comments".\n\n' +
            'Links nobody has extracted are excluded from both bounds — they have no ' +
            'count, which is not a count of zero.'
          }
        >
          Ours:
          <input
            type="number"
            min={0}
            value={minOurs}
            onChange={(e) => { setMinOurs(e.target.value); reset() }}
            placeholder="min"
            className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
          />
          <span className="text-zinc-600">–</span>
          <input
            type="number"
            min={0}
            value={maxOurs}
            onChange={(e) => { setMaxOurs(e.target.value); reset() }}
            placeholder="max"
            className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
          />
          <span className="text-xs text-zinc-600">comments</span>
        </label>
        <label className="flex items-center gap-1.5 text-zinc-400">
          Clicked by:
          <input
            type="number"
            min={0}
            value={minClicks}
            onChange={(e) => { setMinClicks(e.target.value); reset() }}
            placeholder="min"
            className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
          />
          <span className="text-zinc-600">–</span>
          <input
            type="number"
            min={0}
            value={maxClicks}
            onChange={(e) => { setMaxClicks(e.target.value); reset() }}
            placeholder="max"
            className="w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
          />
          <span className="text-xs text-zinc-600">people</span>
        </label>
        <label className="flex items-center gap-1.5 text-zinc-400" title="Filter by the date the links were scraped/uploaded to the dashboard">
          Uploaded on:
          <select
            value={uploadDate}
            onChange={(e) => { setUploadDate(e.target.value); reset() }}
            className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
          >
            <option value="">All dates</option>
            {uploadDays.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-zinc-400" title="Filter by whether a link has a fetched video title yet">
          Title:
          <select
            value={titleFilter}
            onChange={(e) => { setTitleFilter(e.target.value as '' | 'has' | 'none'); reset() }}
            className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
          >
            <option value="">All</option>
            <option value="has">Has title</option>
            <option value="none">No title</option>
          </select>
        </label>
        <label
          className="flex items-center gap-1.5 text-zinc-400"
          title="Photo posts are image carousels. TikTok serves them under /video/ and only rewrites the URL to /photo/ once the page opens, so this comes from the ♥ refresh — 'Not checked' is what it has not reached yet."
        >
          Media:
          <select
            value={mediaFilter}
            onChange={(e) => { setMediaFilter(e.target.value as '' | 'photo' | 'video' | 'unknown'); reset() }}
            className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
          >
            <option value="">All</option>
            <option value="photo">🖼 Photo posts</option>
            <option value="video">▶ Videos</option>
            <option value="unknown">Not checked</option>
          </select>
        </label>
        {/* Search keyword. An exact match on the keyword the link was scraped
            under — the free-text box next to it does a substring match over the
            URL and the keyword together, which is a different question. */}
        <label
          className="flex items-center gap-1.5 text-sm text-zinc-400"
          title="Show only links found by one search keyword. The list is every keyword in the pool; the count beside it is how many links match everything else you have set."
        >
          keyword
          <select
            value={keyword}
            onChange={(e) => { setKeyword(e.target.value); reset() }}
            className={`max-w-[14rem] bg-zinc-900 border rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-emerald-500 ${
              keyword ? 'border-teal-500 text-teal-200' : 'border-zinc-700 text-zinc-300'
            }`}
          >
            <option value="">All keywords{keywords.length ? ` (${keywords.length})` : ''}</option>
            {keywords.map((k) => (
              <option key={k} value={k}>{k}</option>
            ))}
          </select>
          {keyword && (
            <button
              type="button"
              onClick={() => { setKeyword(''); reset() }}
              title="Clear the keyword filter"
              className="text-zinc-500 hover:text-white text-xs px-1"
            >
              ✕
            </button>
          )}
        </label>
        <div ref={searchBoxRef} className="relative flex-1 min-w-[220px] flex">
          <input
            value={q}
            onChange={(e) => { setQ(e.target.value); reset() }}
            placeholder={`Search ${searchLabel}…`}
            title={SEARCH_HINT}
            className="flex-1 min-w-0 bg-zinc-900 border border-zinc-700 rounded-l-lg px-3 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500"
          />
          <button
            type="button"
            onClick={() => setSearchMenuOpen((o) => !o)}
            title="Choose which fields the search looks in, and how the words are matched"
            aria-expanded={searchMenuOpen}
            className={`shrink-0 border border-l-0 border-zinc-700 rounded-r-lg px-2.5 text-sm transition-colors ${
              searchMenuOpen ? 'bg-zinc-700 text-white' : 'bg-zinc-800 text-zinc-300 hover:bg-zinc-700'
            }`}
          >
            in: {searchIn.size}
            {wholeWord && <span className="text-emerald-400 ml-1">word</span>}
            {caseSensitive && <span className="text-emerald-400 ml-1">Aa</span>}
            {' ▾'}
          </button>
          {searchMenuOpen && (
            <div className="absolute z-50 top-full right-0 mt-1 w-56 rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl p-1">
              <div className="flex items-center justify-between gap-1 px-1 pb-1 mb-1 border-b border-zinc-800">
                <span className="text-[10px] text-zinc-500">search in</span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchIn(new Set(DEFAULT_SEARCH_FIELDS))
                    setWholeWord(false)
                    setCaseSensitive(false)
                    reset()
                  }}
                  className="text-[10px] text-zinc-400 hover:text-white"
                >
                  Reset
                </button>
              </div>
              {SEARCH_FIELDS.map((f) => (
                <label
                  key={f.key}
                  className="flex items-center gap-2 px-1 py-1 rounded hover:bg-zinc-800 cursor-pointer text-sm text-zinc-200"
                >
                  <input
                    type="checkbox"
                    checked={searchIn.has(f.key)}
                    onChange={() =>
                      setSearchIn((prev) => {
                        const next = new Set(prev)
                        if (next.has(f.key)) next.delete(f.key)
                        else next.add(f.key)
                        // Never leave it empty: with no field ticked the box
                        // would match nothing and look broken. Unticking the
                        // last one puts the defaults back.
                        if (next.size === 0) return new Set(DEFAULT_SEARCH_FIELDS)
                        return next
                      })
                    }
                    className="accent-teal-500"
                  />
                  {f.label}
                </label>
              ))}
              <div className="px-1 pt-1.5 mt-1 border-t border-zinc-800">
                <span className="text-[10px] text-zinc-500">how to match</span>
              </div>
              <label
                className="flex items-center gap-2 px-1 py-1 rounded hover:bg-zinc-800 cursor-pointer text-sm text-zinc-200"
                title={
                  'Only whole words count: "human" matches "human text", "a human." ' +
                  'and "ai-human-text", and stops matching "humanizer" or "superhuman".'
                }
              >
                <input
                  type="checkbox"
                  checked={wholeWord}
                  onChange={() => { setWholeWord((v) => !v); reset() }}
                  className="accent-teal-500"
                />
                Whole word only
              </label>
              <label
                className="flex items-center gap-2 px-1 py-1 rounded hover:bg-zinc-800 cursor-pointer text-sm text-zinc-200"
                title={'Capitals have to line up: "Human" stops matching "human".'}
              >
                <input
                  type="checkbox"
                  checked={caseSensitive}
                  onChange={() => { setCaseSensitive((v) => !v); reset() }}
                  className="accent-teal-500"
                />
                Match case
              </label>
              <p className="text-[10px] text-zinc-600 px-1 pt-1.5 mt-1 border-t border-zinc-800 leading-snug">
                Channel name and bio describe the ACCOUNT — a match returns all of
                that channel&rsquo;s links.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Actions that get run often. Everything occasional lives behind
          the Tools toggle, so the table starts within a screen of the top
          instead of below six stacked bands of controls. */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <button
          type="button"
          onClick={openRecluster}
          disabled={reclustering}
          title="Set the posted-date weights and recompute the cluster score for every non-blocked link"
          className="text-sm text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
        >
          {reclustering ? 'Reclustering…' : '🧮 Recluster links'}
          {/* Scores are percentiles over the whole pool, so a recluster always
              runs over every genre at once. */}
          <span className="text-zinc-500 text-[11px] ml-1">(all genres)</span>
        </button>
        {/* The rescore in hand, when the weights box has been closed on it. */}
        {reProg && !reclusterOpen && (
          <span className="flex items-center gap-2 text-xs text-zinc-400" title={reProg.label}>
            <span className="w-32 h-2 rounded-full bg-zinc-800 overflow-hidden">
              <span
                className={`block h-full transition-all duration-700 ${reProg.state === 'done' ? 'bg-emerald-500' : 'bg-teal-500'}`}
                style={{ width: `${reProg.pct}%` }}
              />
            </span>
            <span className="tabular-nums">{reProg.state === 'done' ? 'Reclustered ✓' : `${reProg.pct}%`}</span>
            {reProg.state === 'done' && (
              <button type="button" onClick={() => setReProg(null)} className="text-zinc-600 hover:text-zinc-300">×</button>
            )}
          </span>
        )}
        {/* HUMANIZER ONLY. The audiences (competitors / ai detector) are
            humanizer audiences; every other genre's links are 'generic' by
            definition, so the button has nothing to do under another genre.
            Shown in All too ('' → the default's audiences), which includes it. */}
        {audiencesForGenre(genre || DEFAULT_GENRE).length > 1 && (
        <button
          type="button"
          onClick={() => categorize(false)}
          title="Sort every link into competitors / ai detector / generic using its caption and its channel bio, so the app serves comments written for that audience."
          className={`text-sm rounded-lg px-3 py-1.5 border transition-colors ${
            catRunning
              ? 'text-amber-200 bg-amber-600/20 border-amber-500/40 hover:bg-amber-600/30'
              : 'text-white bg-zinc-800 hover:bg-zinc-700 border-zinc-700'
          }`}
        >
          {catRunning ? '■ Stop categorising' : '🎯 Categorise links'}
        </button>
        )}
        <button
          type="button"
          onClick={scanComments}
          disabled={!scanning && !scanAllowed}
          title={
            scanAllowed || scanning
              ? "Read every filtered link's comments: which of our product comments are already " +
                'there, how far up, and their likes. Runs to a deadline and resumes, so a long ' +
                'one is many batches — stop it whenever you like and what was read is saved.'
              : matched === 0
                ? 'No links match this filter.'
                : 'Tick at least one cluster first. Without one the filter can match the whole ' +
                  'pool, and that is not a long scan but an unbounded one.'
          }
          className={`text-sm rounded-lg px-3 py-1.5 border transition-colors ${
            scanning
              ? 'text-amber-200 bg-amber-600/20 border-amber-500/40 hover:bg-amber-600/30'
              : scanAllowed
                ? 'text-white bg-zinc-800 hover:bg-zinc-700 border-zinc-700'
                : 'text-zinc-600 bg-zinc-900 border-zinc-800 cursor-not-allowed'
          }`}
        >
          {scanning
            ? '■ Stop scanning'
            : `💬 Extract comments${scanAllowed ? ` (${matched.toLocaleString()} link${matched === 1 ? '' : 's'})` : ''}`}
        </button>
        <ServedExtract onDone={() => loadWindow(winStart)} />
        <button
          type="button"
          onClick={() => setFreqOpen(true)}
          title={
            'The comments that extract has already found, grouped by what they SAY and ' +
            'ordered by how many links carry each one.\n\n' +
            'Nothing is read from TikTok: this counts what the last extract saved, so it ' +
            'is instant. A comment sitting on a hundred links is one search away from ' +
            'being found — that is the number this exists to show.'
          }
          className="text-sm rounded-lg px-3 py-1.5 border border-zinc-700 bg-zinc-900 text-zinc-300 hover:bg-zinc-800 transition-colors"
        >
          📊 Comments by frequency
        </button>
        <button
          type="button"
          onClick={() => setToolsOpen((v) => !v)}
          title="Exports, title tools, the block list, the pipeline controls and the rank/date mix"
          className={`text-sm rounded-lg px-3 py-1.5 border transition-colors ${
            toolsOpen
              ? 'text-white bg-zinc-700 border-zinc-600'
              : 'text-zinc-300 bg-zinc-900 border-zinc-700 hover:bg-zinc-800'
          }`}
        >
          ⚙ Tools {toolsOpen ? '▴' : '▾'}
        </button>
      </div>

      {toolsOpen && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 mb-4 space-y-3">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-zinc-500 mb-1.5">Pipeline &amp; reports</div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void loadRankOnly()}
                title="Channels with a search-ranked link but nothing carrying a posted-date score - they rank for a keyword and we are not ranking them. Compares the whole pool; a cluster selection narrows it."
                className="text-sm rounded-lg px-3 py-1.5 border border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700 transition-colors"
              >
                Rank-only channels
              </button>
              <button
                type="button"
                onClick={() => void loadYield()}
                title="Channels ranked by how few of our product comments survive on them per click spent. Only links that have actually been scanned - and scanned since their last click - are counted."
                className="text-sm rounded-lg px-3 py-1.5 border border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700 transition-colors"
              >
                📉 Comment yield by channel
              </button>
              <a
                href="/admin/pipeline"
                title="What the automatic six-hourly cycle has done, turn by turn"
                className="text-sm rounded-lg px-3 py-1.5 border border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700 transition-colors"
              >
                📋 Cycle report
              </a>
              <button
                type="button"
                onClick={runHarvest}
                disabled={harvesting}
                title="Advance the automatic cycle by one step: harvest new channel videos, extract comments, categorise, recluster. It runs by itself every few minutes; this is for starting it straight after a deploy."
                className="text-sm rounded-lg px-3 py-1.5 border border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700 disabled:opacity-50 transition-colors"
              >
                {harvesting ? '⏳ Running…' : '⚙️ Run pipeline step'}
                {/* The automatic cycle works every genre's channels at once. */}
                <span className="text-[11px] font-normal text-zinc-500"> · all genres</span>
              </button>
              <button
                type="button"
                onClick={() => setHistoryOpen(true)}
                title="Every past extraction and how many of our comments it found — as a trend per cluster selection"
                className="text-sm rounded-lg px-3 py-1.5 border border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700 transition-colors"
              >
                📈 Scan history
              </button>
              <a
                href="/admin/replies"
                title="Reply drafts written for the top comment of each scanned link."
                className="text-sm text-violet-200 bg-violet-600/15 hover:bg-violet-600/25 border border-violet-500/40 rounded-lg px-3 py-1.5 transition-colors"
              >
                ✍ Reply drafts
              </a>
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-zinc-500 mb-1.5">Titles &amp; blocking</div>
            <div className="flex flex-wrap items-center gap-2">
        <button
                type="button"
                onClick={processTitles}
                disabled={processing}
                title={
                  selectedOnPage > 0
                    ? `Refetch the title from source for the ${selectedOnPage} selected link(s) on this page, replacing what is stored`
                    : 'Fetch the title from source for every link on this page, replacing what is stored. Tick rows first to refetch just those.'
                }
                className="text-sm text-white bg-teal-600 hover:bg-teal-500 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
              >
                {processing
                  ? 'Processing…'
                  : selectedOnPage > 0
                    ? `⚙ Refetch titles (${selectedOnPage} selected)`
                    : '⚙ Process — fetch video titles'}
              </button>
              {Object.keys(titles).length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => markByTitle('related')}
                    disabled={Boolean(classifying)}
                    title="Use AI to select links whose titles ARE about AI humanizers / AI detectors"
                    className="text-sm text-white bg-violet-600 hover:bg-violet-500 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
                  >
                    {classifying ? `Analyzing ${classifying}…` : '🤖 Mark humanizer related'}
                  </button>
                  <button
                    type="button"
                    onClick={() => markByTitle('unrelated')}
                    disabled={Boolean(classifying)}
                    title="Use AI to select links whose titles are NOT about AI humanizers / AI detectors"
                    className="text-sm text-white bg-amber-600 hover:bg-amber-500 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
                  >
                    {classifying ? `Analyzing ${classifying}…` : '🤖 Mark humanizer unrelated'}
                  </button>
                  <button
                    type="button"
                    onClick={blockAndNext}
                    disabled={blockingNext || selected.size === 0}
                    title="Block the selected links forever, then load the next batch of links to process"
                    className="text-sm text-white bg-rose-600 hover:bg-rose-500 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
                  >
                    {blockingNext ? 'Blocking…' : `⛔ Block & Bring Next batch${selected.size ? ` (${selected.size})` : ''}`}
                  </button>
                </>
              )}
              <span className="text-xs text-zinc-600">
                Process reads each link&apos;s title (saved for reuse); Mark selects the related or unrelated links.
              </span>
              <button
                type="button"
                onClick={openBlocked}
                title="Browse the permanent block list — every blocked link, including the ones no longer in the pool — and unblock in bulk."
                className="text-sm text-rose-200 bg-rose-600/15 hover:bg-rose-600/25 border border-rose-500/40 rounded-lg px-3 py-1.5 transition-colors"
              >
                ⛔ Blocked list{blTotal !== null ? ` (${blTotal.toLocaleString()})` : ''}
              </button>
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-zinc-500 mb-1.5">Counts &amp; export</div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => { setBrokenOpen(true); void loadBroken() }}
                title="Find links the platform no longer serves — deleted, private or taken down — and hold them out of everyone's list until they come back"
                className="text-sm rounded-lg px-3 py-1.5 border transition-colors text-white bg-zinc-800 hover:bg-zinc-700 border-zinc-700"
              >
                🔗 Broken links
              </button>
              <button
                type="button"
                onClick={refreshStats}
                title="Read each TikTok video's embed page for its current like and view count. Runs in batches; stop and resume any time."
                className={`text-sm rounded-lg px-3 py-1.5 border transition-colors ${
                  refreshing
                    ? 'text-amber-200 bg-amber-600/20 border-amber-500/40 hover:bg-amber-600/30'
                    : 'text-white bg-zinc-800 hover:bg-zinc-700 border-zinc-700'
                }`}
              >
                {refreshing ? '■ Stop refreshing' : '♥ Refresh like & view counts'}
              </button>
              <label
                className="flex items-center gap-1.5 text-sm text-zinc-400"
                title="Only refresh posts younger than this. An older post's like count has already settled, so re-reading it is mostly wasted time. 0 = every post."
              >
                posted in last
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={refreshDaysText}
                  onChange={(e) => { setRefreshDaysText(e.target.value); setWindowTouched(true) }}
                  disabled={refreshing}
                  className="w-16 text-sm text-right text-zinc-100 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 tabular-nums disabled:opacity-40"
                />
                days
                <span className="text-xs text-zinc-600 tabular-nums">
                  {refreshDays === 0
                    ? '(every post)'
                    : windowCount === null
                      ? windowTouched
                        ? '…'
                        : ''
                      : `≈ ${windowCount.toLocaleString()} links, ~${Math.max(1, Math.round(windowCount / 600))} min`}
                </span>
              </label>
        <span className="text-xs text-zinc-500">
                Export {retiredOnly ? 'retired ' : ''}
                {platform ? labelFor(platform) : 'all'} links:
              </span>
              <a
                href={exportUrl('csv')}
                className="text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg px-3 py-1.5 transition-colors"
              >
                Export CSV
              </a>
              <a
                href={exportUrl('xls')}
                className="text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg px-3 py-1.5 transition-colors"
              >
                Export Excel
              </a>
              <span className="text-xs text-zinc-600">
                (exports the platform / keyword / retired filters — not the text search)
              </span>
            </div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-zinc-500 mb-1.5">
              How links are served{' '}
              {/* These two are serving rules for the whole app, read by every
                  genre's feed, so they say so rather than looking like this
                  genre's setting. */}
              <span className="normal-case tracking-normal text-zinc-600">· applies to all genres</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void toggleOnlyClean(!onlyClean)}
                disabled={onlyCleanBusy}
                title={
                  'Serve only links that carry NONE of our product comments, so a ' +
                  'session goes to videos nobody has commented on yet.\n\n' +
                  'Links nobody has extracted are still served: unextracted is not the ' +
                  'same as empty, and withholding those would leave only the fraction ' +
                  'that has actually been read.' +
                  (onlyCleanCost
                    ? `\n\n${onlyCleanCost.withheld.toLocaleString()} link(s) would be withheld, ` +
                      `${onlyCleanCost.remaining.toLocaleString()} left.`
                    : '')
                }
                className={`text-sm rounded-lg px-3 py-1.5 border transition-colors disabled:opacity-40 ${
                  onlyClean
                    ? 'text-emerald-200 bg-emerald-600/20 border-emerald-500/40 hover:bg-emerald-600/30'
                    : 'text-zinc-300 bg-zinc-800 hover:bg-zinc-700 border-zinc-700'
                }`}
              >
                {onlyClean ? '✓ Only links with none of ours' : 'Only links with none of ours'}
                {onlyClean && onlyCleanCost && (
                  <span className="text-emerald-300/70 ml-1.5 tabular-nums">
                    ({onlyCleanCost.remaining.toLocaleString()})
                  </span>
                )}
              </button>
        {/* How the two clusterings are mixed when links are served. */}
              <div
                title={
                  'Of every 100 links served, how many are drawn from the POSTED-DATE ' +
                  'clustering; the rest come from SEARCH RANK. Applies to the app and ' +
                  'the web dashboard. The draw is per link and seeded by the user, so ' +
                  'two people working at the same moment get different blends. ' +
                  'Clearing the box restores the default (75).'
                }
                className="flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1 border border-zinc-700 bg-zinc-900"
              >
                <span className="text-zinc-400">date</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={dateShare}
                  onChange={(e) => setDateShare(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void saveShare()
                  }}
                  className="w-12 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-center tabular-nums text-zinc-100 focus:outline-none focus:border-sky-500"
                />
                <span className="text-zinc-500 tabular-nums">
                  % · rank {100 - clampShare(dateShare.trim() === '' ? null : dateShare)}%
                </span>
                <button
                  type="button"
                  onClick={() => void saveShare()}
                  disabled={
                    savingShare ||
                    clampShare(dateShare.trim() === '' ? null : dateShare) === savedShare
                  }
                  className="text-[11px] font-medium rounded px-1.5 py-0.5 border border-sky-600/60 bg-sky-600/20 text-sky-200 hover:bg-sky-600/30 disabled:opacity-40 disabled:hover:bg-sky-600/20 transition-colors"
                >
                  {savingShare ? '…' : 'save'}
                </button>
              </div>
              {/* Photos rank later in the search-rank clusters. */}
              <div
                title={
                  'A photo post\'s SEARCH RANK is multiplied by this before the rank clusters are ' +
                  'cut, so with 3 a photo found at rank 5 is placed like a video at rank 15. ' +
                  '1 = no penalty. Applies to the app, the web dashboard and the cluster numbers ' +
                  'in this table (photos are told apart by their URL: TikTok /photo/, Instagram /p/). ' +
                  'Clearing the box restores 1.'
                }
                className="flex items-center gap-1.5 text-xs rounded-lg px-2.5 py-1 border border-zinc-700 bg-zinc-900"
              >
                <span className="text-zinc-400">photo rank ×</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  step={0.5}
                  value={photoPenalty}
                  onChange={(e) => setPhotoPenalty(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void savePenalty()
                  }}
                  className="w-14 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-center tabular-nums text-zinc-100 focus:outline-none focus:border-sky-500"
                />
                <button
                  type="button"
                  onClick={() => void savePenalty()}
                  disabled={
                    savingPenalty ||
                    (photoPenalty.trim() === '' ? 1 : Number(photoPenalty)) === savedPenalty
                  }
                  className="text-[11px] font-medium rounded px-1.5 py-0.5 border border-sky-600/60 bg-sky-600/20 text-sky-200 hover:bg-sky-600/30 disabled:opacity-40 disabled:hover:bg-sky-600/20 transition-colors"
                >
                  {savingPenalty ? '…' : 'save'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}


      {/* Selection actions — apply to the checked rows */}
      {selected.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-2 rounded-lg border border-teal-700/40 bg-teal-900/20 px-3 py-2 text-sm">
          <span className="text-teal-200 font-medium">{selected.size} selected</span>
          <button
            type="button"
            onClick={blockSelected}
            disabled={bulkBlocking}
            className="text-rose-200 bg-rose-600/80 hover:bg-rose-600 disabled:opacity-40 rounded-lg px-2.5 py-1 transition-colors"
          >
            {bulkBlocking ? '…' : '⛔ Block'}
          </button>
          <button
            type="button"
            onClick={deleteSelected}
            disabled={bulkDeleting}
            className="text-red-200 bg-red-600/80 hover:bg-red-600 disabled:opacity-40 rounded-lg px-2.5 py-1 transition-colors"
          >
            {bulkDeleting ? '…' : '🗑 Delete'}
          </button>
          <button
            type="button"
            onClick={clearUnrelatedSelected}
            disabled={bulkClearing}
            title="Remove the unrelated flag from the selected links"
            className="text-emerald-200 border border-emerald-600/40 hover:bg-emerald-600/20 disabled:opacity-40 rounded-lg px-2.5 py-1 transition-colors"
          >
            {bulkClearing ? '…' : '✕ Clear unrelated'}
          </button>
          <button
            type="button"
            onClick={clearSelection}
            className="ml-auto text-xs text-zinc-400 hover:text-zinc-200"
          >
            Clear selection
          </button>
        </div>
      )}

      {/* List */}
      <div className="flex justify-end mb-1">
        <button
          type="button"
          onClick={() => { setCw(DEFAULT_CW); try { localStorage.removeItem('adminlinks_cw') } catch {} }}
          title="Drag a column header's right edge to resize; this restores the defaults."
          className="text-[11px] text-zinc-600 hover:text-zinc-400"
        >
          ↔ Reset column widths
        </button>
      </div>

      {/* Pagination (top) */}
      <div className="mb-2">{paginationBar}</div>

      <div className="rounded-xl border border-zinc-800 overflow-hidden">
        {/* Horizontal scroller. The columns are fixed-width and shrink-0, so on a
            narrow screen they overflow rather than squash — without this they
            spilled out of the card and took the whole page sideways with them.
            Header and rows share ONE scroller so they cannot drift apart.

            The inner wrapper is what makes the scroll a property of the COLUMNS
            rather than of what happens to be listed. Without it the header and
            every row are laid out at the scroller's own width while their
            shrink-0 children hang off the right edge: measured, a row came out
            898px wide inside a 1182px scroll, so scrolling right left the last
            columns sitting on bare card background with no row stripe, border or
            selection highlight under them. */}
        <ScrollX>
        {/* The FIRST child of ScrollX: it measures this to set the table's
            width, so it must stay the header. */}
        <div className="flex items-center gap-2 px-3 py-2 text-[11px] uppercase tracking-wide text-zinc-500 border-b border-zinc-800 bg-zinc-900/60">
          <span className="w-6 shrink-0 flex items-center justify-center">
            <input
              type="checkbox"
              checked={allPageSelected}
              ref={(el) => { if (el) el.indeterminate = somePageSelected && !allPageSelected }}
              onChange={toggleSelectPage}
              title="Select all on this page"
              className="accent-teal-500 cursor-pointer"
            />
          </span>
          <div className="shrink-0 relative" style={{ width: cw.platform }}>
            <select
              value={platform}
              onChange={(e) => { setPlatform(e.target.value); reset() }}
              title="Filter by platform"
              className="w-full bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-[10px] normal-case tracking-normal text-zinc-300 focus:outline-none focus:border-emerald-500"
            >
              <option value="">All platforms</option>
              {PLATFORMS.map((p) => (
                <option key={p.key} value={p.key}>{p.label}</option>
              ))}
            </select>
            <span onMouseDown={(e) => startResize('platform', e)} title="Drag to resize" className="absolute top-0 -right-1 h-full w-2 cursor-col-resize hover:bg-teal-500/60 z-10" />
          </div>
          {!titleMode && (
            <div className="shrink-0 relative flex flex-col items-start gap-1" style={{ width: cw.cluster }}>
              <button
                onClick={() => cycleSort('cluster')}
                title={`Sort by ${clusterBy === 'rank' ? 'search-rank' : clusterBy === 'date' ? 'posted-date' : 'combined'} cluster`}
                className={`text-[11px] uppercase tracking-wide hover:text-zinc-200 transition-colors ${
                  sort?.col === 'cluster' ? 'text-teal-300' : ''
                }`}
              >
                Cluster{arrowFor('cluster')}
              </button>
              {/* Multi-select: pick any number of clusters (none = all). */}
              <button
                type="button"
                ref={clusterBtnRef}
                onClick={openClusterMenu}
                title="Filter by cluster — tick as many as you like"
                aria-expanded={clusterMenuOpen}
                className={`max-w-full w-full flex items-center justify-between gap-1 bg-zinc-900 border rounded px-1 py-0.5 text-[10px] normal-case tracking-normal focus:outline-none ${
                  clusters.size > 0
                    ? 'border-teal-500 text-teal-200'
                    : 'border-zinc-700 text-zinc-300 hover:border-zinc-600'
                }`}
              >
                <span className="truncate">{clusterLabel}</span>
                <span className="text-zinc-500 shrink-0">▾</span>
              </button>
              {clusterMenuOpen && clusterMenuPos && (
                <div
                  ref={clusterMenuRef}
                  style={{ top: clusterMenuPos.top, left: clusterMenuPos.left }}
                  className="fixed z-50 w-40 rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl p-1"
                >
                  <div className="flex items-center justify-between gap-1 px-1 pb-1 mb-1 border-b border-zinc-800">
                    <span className="text-[10px] text-zinc-500 normal-case tracking-normal">
                      {clusters.size || 'all'} selected
                    </span>
                    <button
                      type="button"
                      onClick={() => { setClusters(new Set()); reset() }}
                      disabled={clusters.size === 0}
                      className="text-[10px] text-zinc-400 hover:text-white disabled:opacity-40 normal-case tracking-normal"
                    >
                      Clear
                    </button>
                  </div>
                  <div className="max-h-64 overflow-y-auto">
                    {Array.from({ length: activeClusterCount }, (_, i) => i + 1).map((n) => (
                      <label
                        key={n}
                        className="flex items-center gap-2 px-1 py-0.5 rounded hover:bg-zinc-800 cursor-pointer normal-case tracking-normal"
                      >
                        <input
                          type="checkbox"
                          checked={clusters.has(n)}
                          onChange={() => { toggleCluster(n); reset() }}
                          className="accent-teal-500"
                        />
                        <span className="text-[11px] text-zinc-300 tabular-nums">#{n}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <span onMouseDown={(e) => startResize('cluster', e)} title="Drag to resize" className="absolute top-0 -right-1 h-full w-2 cursor-col-resize hover:bg-teal-500/60 z-10" />
            </div>
          )}
          {!titleMode && (
            <div className="shrink-0 relative text-right" style={{ width: cw.pos }}>
              <button
                onClick={() => cycleSort('pos')}
                title={
                  'Where the link sits inside its own cluster, in the order the feed ' +
                  'serves it — 1 is served first. Follows the Cluster-by dimension ' +
                  'above.\n\nClick to sort by it. Ascending puts the links served ' +
                  'first at the top.'
                }
                className={`text-[11px] uppercase tracking-wide hover:text-zinc-200 transition-colors ${
                  sort?.col === 'pos' ? 'text-teal-300' : ''
                }`}
              >
                # in cl.{arrowFor('pos')}
              </button>
              <span onMouseDown={(e) => startResize('pos', e)} title="Drag to resize" className="absolute top-0 -right-1 h-full w-2 cursor-col-resize hover:bg-teal-500/60 z-10" />
            </div>
          )}
          <span className="flex-1 min-w-[10rem] flex items-center gap-2">
            Link
            {/* Only while the unrelated filter is on. The count is a badge beside
                the URL rather than a column of its own, so there is nowhere else
                to hang the sort — and outside that filter almost every row reads
                0, which would make it a control that does nothing. */}
            {unrelatedOnly && (
              <button
                onClick={() => cycleSort('unrelated')}
                title="Sort by how many users reported this link as unrelated — most reported first."
                className={`text-[11px] uppercase tracking-wide tabular-nums hover:text-zinc-200 transition-colors ${
                  sort?.col === 'unrelated' ? 'text-red-300' : 'text-zinc-500'
                }`}
              >
                🚫 reports{arrowFor('unrelated')}
              </button>
            )}
          </span>
          {!titleMode && (
            <div className="shrink-0 relative" style={{ width: cw.keyword }}>
              <select
                value={category}
                onChange={(e) => { setCategory(e.target.value); reset() }}
                title="Filter by the audience the link was categorised into"
                className="w-full bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-[10px] normal-case tracking-normal text-zinc-300 focus:outline-none focus:border-emerald-500"
              >
                <option value="">All categories</option>
                {/* Only the audiences this genre has (every audience in All). */}
                {audiencesForGenre(genre || DEFAULT_GENRE).map((c) => (
                  <option key={c} value={c}>
                    {c === 'competitors' ? 'Competitors' : c === 'ai_detector' ? 'AI detector' : 'Generic'}
                  </option>
                ))}
              </select>
              <span onMouseDown={(e) => startResize('keyword', e)} title="Drag to resize" className="absolute top-0 -right-1 h-full w-2 cursor-col-resize hover:bg-teal-500/60 z-10" />
            </div>
          )}
          {titleMode && (
            <span className="shrink-0 relative" style={{ width: cw.title }}>
              Title
              <span onMouseDown={(e) => startResize('title', e)} title="Drag to resize" className="absolute top-0 -right-1 h-full w-2 cursor-col-resize hover:bg-teal-500/60 z-10" />
            </span>
          )}
          {partsColumn && (
            <div className="shrink-0 relative text-right" style={{ width: cw.parts }}>
              <span
                className="text-[11px] uppercase tracking-wide"
                title={
                  'The three parts of the posted-date score, each a percentile across the pool: ' +
                  'recency (how new), video (1 for video, 0 for a photo post) and hearts ' +
                  '(the channel average). Weighted by the Recluster settings to give the score ' +
                  'the date clusters are cut from.'
                }
              >
                rec · vid · ♥
              </span>
              <span
                onMouseDown={(e) => startResize('parts', e)}
                title="Drag to resize"
                className="absolute top-0 -right-1 h-full w-2 cursor-col-resize hover:bg-teal-500/60 z-10"
              />
            </div>
          )}
          {ratioColumn && (
            <div className="shrink-0 flex flex-col items-end gap-1" style={{ width: cw.ratio }}>
              <span
                className="text-[11px] uppercase tracking-wide"
                title="Share of this channel's links that are still active (not blocked)"
              >
                Active %
              </span>
              {/* Range filter: leave a box empty for "no bound". Links with no
                  channel are excluded whenever either bound is set — an unknown
                  ratio can't satisfy "below 50%". */}
              <div className="flex items-center gap-0.5">
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={minRatio}
                  onChange={(e) => { setMinRatio(e.target.value); reset() }}
                  placeholder="min"
                  title="Only links whose channel is at least this % active"
                  className="w-9 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-[10px] normal-case tracking-normal text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
                />
                <span className="text-zinc-600 text-[10px]">–</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={maxRatio}
                  onChange={(e) => { setMaxRatio(e.target.value); reset() }}
                  placeholder="max"
                  title="Only links whose channel is at most this % active"
                  className="w-9 bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-[10px] normal-case tracking-normal text-zinc-300 placeholder-zinc-600 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>
          )}
          {!titleMode && (
            <span className="shrink-0 relative text-right" style={{ width: cw.rank }}>
              <button
                onClick={() => cycleSort('rank')}
                title={RANK_SORT_HINT}
                className={`text-[11px] uppercase tracking-wide hover:text-zinc-200 transition-colors ${
                  sort?.col === 'rank' ? 'text-teal-300' : ''
                }`}
              >
                Rank / Likes{arrowFor('rank')}
              </button>
              <span onMouseDown={(e) => startResize('rank', e)} title="Drag to resize" className="absolute top-0 -right-1 h-full w-2 cursor-col-resize hover:bg-teal-500/60 z-10" />
            </span>
          )}
          {!titleMode && (
            <div className="shrink-0 relative flex flex-col items-end gap-1" style={{ width: cw.clicked }}>
              <button
                onClick={() => cycleSort('clicked_by')}
                title="Sort by clicked-by count"
                className={`text-[11px] uppercase tracking-wide tabular-nums hover:text-zinc-200 transition-colors ${
                  sort?.col === 'clicked_by' ? 'text-teal-300' : ''
                }`}
              >
                Clicked by{arrowFor('clicked_by')}
              </button>
              <select
                value={productSel}
                onChange={(e) => { setProductSel(e.target.value); reset() }}
                title="Count clicks (and retirement) for this product's users."
                className="max-w-full bg-zinc-900 border border-zinc-700 rounded px-1 py-0.5 text-[10px] normal-case tracking-normal text-zinc-300 focus:outline-none focus:border-emerald-500"
              >
                {products.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
              <span onMouseDown={(e) => startResize('clicked', e)} title="Drag to resize" className="absolute top-0 -right-1 h-full w-2 cursor-col-resize hover:bg-teal-500/60 z-10" />
            </div>
          )}
          {!titleMode && (
            <div className="shrink-0 relative text-right flex flex-col items-end gap-1" style={{ width: cw.ours }}>
              <button
                onClick={() => cycleSort('ours')}
                title={
                  'How many of OUR comments are on the video, per product, as found by ' +
                  '"Extract comments". A dash means the link has never been extracted — ' +
                  'that is not the same as none being found.\n\n' +
                  'Click to sort by the total. Never-extracted links sort last in ' +
                  'descending order rather than counting as zero.'
                }
                className={`text-[11px] uppercase tracking-wide hover:text-zinc-200 transition-colors ${
                  sort?.col === 'ours' ? 'text-teal-300' : ''
                }`}
              >
                Ours{arrowFor('ours')}
              </button>
              <select
                value={oursFilter}
                onChange={(e) => {
                  setOursFilter(e.target.value as '' | 'none' | 'some' | 'unscanned')
                  reset()
                }}
                title={[
                  'Filter by whether the video carries any of our product comments.',
                  'None found — the extraction read it and found none of ours. Proof.',
                  'Has ours — at least one of ours is on it.',
                  'Never checked — nobody has extracted it, so there is no evidence either way. Most of the pool is in this state.',
                ].join('\n')}
                className={`w-full bg-zinc-900 border rounded px-1 py-0.5 text-[10px] normal-case tracking-normal focus:outline-none focus:border-emerald-500 ${
                  oursFilter ? 'border-teal-500 text-teal-200' : 'border-zinc-700 text-zinc-300'
                }`}
              >
                <option value="">Any</option>
                <option value="none">None found</option>
                <option value="some">Has ours</option>
                <option value="unscanned">Never checked</option>
              </select>
              <select
                value={oursProduct}
                onChange={(e) => { setOursProduct(e.target.value); reset() }}
                title={
                  'Show only links that already carry THIS product’s comment.\n\n' +
                  'Different from the filter above, which asks whether any of ours is ' +
                  'there. A link nobody has extracted can never match: we do not know ' +
                  'what is on it.'
                }
                className={`w-full bg-zinc-900 border rounded px-1 py-0.5 text-[10px] normal-case tracking-normal focus:outline-none focus:border-emerald-500 ${
                  oursProduct ? 'border-teal-500 text-teal-200' : 'border-zinc-700 text-zinc-300'
                }`}
              >
                <option value="">Any product</option>
                {products.map((p) => (
                  <option key={p} value={p}>
                    has {p}
                  </option>
                ))}
              </select>
              <span onMouseDown={(e) => startResize('ours', e)} title="Drag to resize" className="absolute top-0 -right-1 h-full w-2 cursor-col-resize hover:bg-teal-500/60 z-10" />
            </div>
          )}
          <button
            type="button"
            onClick={blockAllFiltered}
            disabled={bulkBlocking}
            title="Block ALL filtered links (survives re-uploads)"
            className="w-16 shrink-0 text-center text-[10px] normal-case text-rose-300 hover:text-rose-200 disabled:opacity-40 transition-colors"
          >
            {bulkBlocking ? '…' : '⛔ Block all'}
          </button>
          <button
            type="button"
            onClick={deleteAllFiltered}
            disabled={bulkDeleting}
            title="Delete ALL filtered links from the pool"
            className="w-16 shrink-0 text-center text-[10px] normal-case text-red-300 hover:text-red-200 disabled:opacity-40 transition-colors"
          >
            {bulkDeleting ? '…' : '🗑 Delete all'}
          </button>
          {/* The same select-page box at the right end, above the rows' right
              checkboxes, so a wide table can be worked from either side. */}
          <span className="w-6 shrink-0 flex items-center justify-center">
            <input
              type="checkbox"
              checked={allPageSelected}
              ref={(el) => { if (el) el.indeterminate = somePageSelected && !allPageSelected }}
              onChange={toggleSelectPage}
              title="Select all on this page"
              className="accent-teal-500 cursor-pointer"
            />
          </span>
        </div>
        {shown.length === 0 ? (
          <p className="text-sm text-zinc-500 text-center py-12">
            {loading ? 'Loading…' : loadErr ? loadErr : 'No links match these filters.'}
          </p>
        ) : (
          shownDisplay.map((l, idx) => {
            const retired = isRetired(l)
            return (
              // content-visibility:auto lets the browser skip layout and paint
              // for rows scrolled out of view, which is most of them at 500 a
              // page — each row is a flex box of ~15 cells, so a page is ~7,500
              // elements. The intrinsic-size hint keeps the scrollbar honest;
              // `auto` means the browser remembers a row's real height once it
              // has been rendered, so a wrapped URL does not make the page jump.
              <div
                key={l.url}
                className={`flex items-center gap-2 px-3 py-2 border-b border-zinc-800/60 text-sm [content-visibility:auto] [contain-intrinsic-size:auto_none_auto_37px] ${selected.has(l.url) ? 'bg-teal-500/25 border-l-4 border-l-teal-400 pl-2' : ''}`}
              >
                <span className="w-6 shrink-0 flex items-center justify-center">
                  <input
                    type="checkbox"
                    checked={selected.has(l.url)}
                    onChange={(e) => handleRowCheck(idx, l.url, (e.nativeEvent as MouseEvent).shiftKey)}
                    className="accent-teal-500 cursor-pointer"
                  />
                </span>
                <span className="shrink-0 flex items-center gap-1.5 text-zinc-400 text-xs overflow-hidden" style={{ width: cw.platform }}>
                  <span className={`w-2 h-2 rounded-full shrink-0 ${dotFor(l.platform)}`} />
                  <span className="truncate">{labelFor(l.platform)}</span>
                </span>
                {!titleMode && (
                  <span className="shrink-0 text-xs text-zinc-400 tabular-nums" style={{ width: cw.cluster }}>
                    {clusterOf(l) > 0 ? `#${clusterOf(l)}` : '—'}
                  </span>
                )}
                {!titleMode && (
                  <span
                    className="shrink-0 text-xs text-zinc-500 tabular-nums text-right"
                    style={{ width: cw.pos }}
                    title={
                      posOf(l) > 0
                        ? `Served ${posOf(l)}${ordinalSuffix(posOf(l))} out of this cluster`
                        : 'Not in a cluster on this dimension'
                    }
                  >
                    {posOf(l) > 0 ? posOf(l).toLocaleString() : '—'}
                  </span>
                )}
                <span className="flex-1 min-w-[10rem]">
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => { if (unrelatedOnly) setReviewLink(l) }}
                    className="text-zinc-300 hover:text-emerald-400 break-all"
                  >
                    {l.url}
                  </a>
                  {l.unrelated > 0 && (
                    <span className="ml-2 inline-flex items-center gap-1 text-[11px] rounded px-1.5 py-0.5 border border-red-500/50 bg-red-500/15 text-red-300 whitespace-nowrap align-middle">
                      <span title={`${l.unrelated} user(s) marked this unrelated to humanizers`}>
                        🚫 {l.unrelated}
                      </span>
                      <button
                        onClick={() => clearUnrelated(l.url)}
                        disabled={clearingUrl === l.url}
                        title="Clear the unrelated flag — make this link available to users again"
                        aria-label="Clear unrelated flag"
                        className="ml-0.5 text-red-300 hover:text-white disabled:opacity-40 transition-colors"
                      >
                        {clearingUrl === l.url ? '…' : '✕'}
                      </button>
                    </span>
                  )}
                  {l.blocked && (
                    <span
                      title="Permanently blocked — hidden from all users, and stays blocked even if a new upload re-adds it"
                      className="ml-2 text-[11px] rounded px-1.5 py-0.5 border border-rose-500/50 bg-rose-500/15 text-rose-300 whitespace-nowrap align-middle"
                    >
                      ⛔ blocked
                    </span>
                  )}
                  {l.isPhoto === true && (
                    <span
                      title="Photo post — an image carousel, not a video. TikTok serves it under /video/ and rewrites the URL to /photo/ when the page opens."
                      className="ml-2 text-[11px] rounded px-1.5 py-0.5 border border-violet-500/50 bg-violet-500/15 text-violet-300 whitespace-nowrap align-middle"
                    >
                      🖼 photo
                    </span>
                  )}
                </span>
                {!titleMode && (
                  <button
                    type="button"
                    onClick={() => { setCategory(category === l.category ? '' : l.category); reset() }}
                    title={
                      (l.category
                        ? `Audience: ${CATEGORY_LABEL[l.category] ?? l.category}. Click to filter.`
                        : 'Not categorised yet — press Categorise links.') +
                      (l.search_query ? `\nScraped under “${l.search_query}”.` : '')
                    }
                    className="shrink-0 text-left truncate"
                    style={{ width: cw.keyword }}
                  >
                    {l.category ? (
                      <span
                        className={`text-[11px] font-medium rounded px-1.5 py-0.5 border ${
                          CATEGORY_TONE[l.category] ?? 'text-zinc-400 bg-zinc-800 border-zinc-700'
                        }`}
                      >
                        {CATEGORY_LABEL[l.category] ?? l.category}
                      </span>
                    ) : (
                      <span className="text-xs text-zinc-600">—</span>
                    )}
                  </button>
                )}
                {titleMode && (
                  <span
                    className="shrink-0 text-xs text-zinc-300 leading-tight break-words"
                    style={{
                      width: cw.title,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                    }}
                    title={titles[l.url] || undefined}
                  >
                    {titles[l.url] ? titles[l.url] : processing ? '…' : '—'}
                  </span>
                )}
                {partsColumn && (
                  <span
                    className="shrink-0 text-right text-xs tabular-nums"
                    style={{ width: cw.parts }}
                    title={
                      l.dsRecency === null
                        ? 'Not scored yet — press Recluster links to compute the parts.'
                        : `recency ${l.dsRecency} · ${l.dsVideo ? 'video' : 'photo'} · hearts ` +
                          `${l.dsHearts}` +
                          (l.date_score !== null ? ` → score ${l.date_score}` : '')
                    }
                  >
                    {l.dsRecency === null ? (
                      <span className="text-zinc-700">—</span>
                    ) : (
                      <>
                        <span className="text-sky-400">{l.dsRecency.toFixed(2)}</span>
                        <span className="text-zinc-700"> · </span>
                        <span className={l.dsVideo ? 'text-emerald-400' : 'text-zinc-600'}>
                          {l.dsVideo ?? 0}
                        </span>
                        <span className="text-zinc-700"> · </span>
                        <span className="text-rose-400">{(l.dsHearts ?? 0).toFixed(2)}</span>
                      </>
                    )}
                  </span>
                )}
                {ratioColumn && (() => {
                  const pct = l.activePct ?? null
                  return (
                    <span
                      className={`shrink-0 text-right text-xs tabular-nums ${
                        pct === null ? 'text-zinc-600'
                          : pct >= 80 ? 'text-emerald-400'
                          : pct >= 50 ? 'text-amber-400'
                          : 'text-rose-400'
                      }`}
                      style={{ width: cw.ratio }}
                      title={
                        pct === null
                          ? 'No channel in this URL (YouTube links carry only a video id)'
                          : `${l.channelActive.toLocaleString()} active, ` +
                            `${l.channelBlocked.toLocaleString()} blocked ` +
                            `(including links no longer in the pool) = ${pct}% active`
                      }
                    >
                      {pct === null ? (
                        '—'
                      ) : (
                        <>
                          {pct}%
                          <span className="text-zinc-600">
                            {' '}{l.channelActive.toLocaleString()}/{l.channelBlocked.toLocaleString()}
                          </span>
                        </>
                      )}
                    </span>
                  )
                })()}
                {!titleMode && (
                  <span
                    className="shrink-0 text-right text-xs text-zinc-500 tabular-nums truncate"
                    style={{ width: cw.rank }}
                    title={
                      `search rank ${l.search_rank > 0 ? l.search_rank : 'none'}` +
                      ` · ${l.like_count > 0 ? l.like_count.toLocaleString() : 'unknown'} likes` +
                      (l.views ? ` · ${l.views.toLocaleString()} views` : '') +
                      (l.statsAt ? ` · refreshed ${new Date(l.statsAt).toLocaleDateString()}` : ' · never refreshed')
                    }
                  >
                    {l.search_rank > 0 ? `#${l.search_rank}` : '—'} · {l.like_count > 0 ? fmt(l.like_count) : '?'}
                    {l.views ? <span className="text-zinc-600"> · {fmt(l.views)}▶</span> : null}
                  </span>
                )}
                {!titleMode && (() => {
                  const ours = l.ourComments
                  // Never extracted reads as a dash, not a zero: nobody has
                  // looked, so there is no count to report.
                  if (!ours) {
                    return (
                      <span
                        className="shrink-0 text-right text-xs text-zinc-700"
                        style={{ width: cw.ours }}
                        title="Not extracted yet — run 💬 Extract comments to find out"
                      >
                        —
                      </span>
                    )
                  }
                  const entries = Object.entries(ours).filter(([, n]) => n > 0)
                  const total = entries.reduce((a, [, n]) => a + n, 0)
                  return (
                    <span
                      className="shrink-0 text-right flex items-center justify-end gap-1 overflow-hidden"
                      style={{ width: cw.ours }}
                      title={
                        (total === 0
                          ? 'Extracted: none of our comments among the comments read'
                          : `${total} of our comment(s) on this video: ` +
                            entries
                              .sort((a, b) => b[1] - a[1])
                              .map(([p, n]) => `${p} ${n}`)
                              .join(', ')) +
                        // How far the read actually got. Without this, "none" on
                        // a video where 12 of 981 comments were read looks
                        // exactly like "none" on one with 3 comments total.
                        (l.scanRead == null
                          ? ''
                          : `\n\nRead ${l.scanRead.toLocaleString()} comment(s)` +
                            (l.scanTotal ? ` of the ${l.scanTotal.toLocaleString()} TikTok claims` : '') +
                            (l.scanComplete
                              ? ' — complete.'
                              : ' — PARTIAL, so anything deeper than that was not seen.') +
                            '\nReplies are never read: the list endpoint only returns top-level comments.')
                      }
                    >
                      {total === 0 ? (
                        // Amber rather than green when the read was partial: the
                        // claim is "none in what we saw", not "none".
                        <span
                          className={`text-xs ${
                            l.scanComplete ? 'text-emerald-500/70' : 'text-amber-500/70'
                          }`}
                        >
                          none{l.scanComplete ? '' : '?'}
                        </span>
                      ) : (
                        entries
                          .sort((a, b) => b[1] - a[1])
                          .slice(0, 3)
                          .map(([p, n]) => (
                            <span
                              key={p}
                              className="text-[10px] tabular-nums rounded px-1 py-0.5 border border-zinc-700 bg-zinc-800/70 text-zinc-300 shrink-0"
                            >
                              {tagFor(p)}
                              <span className="text-zinc-500"> {n}</span>
                            </span>
                          ))
                      )}
                      {entries.length > 3 && (
                        <span className="text-[10px] text-zinc-600 shrink-0">+{entries.length - 3}</span>
                      )}
                    </span>
                  )
                })()}
                {!titleMode && (
                  <span className="shrink-0 text-right" style={{ width: cw.clicked }}>
                    <span
                      className={`text-xs tabular-nums rounded px-1.5 py-0.5 border ${
                        retired
                          ? 'border-amber-500/50 bg-amber-500/15 text-amber-200 font-semibold'
                          : 'border-zinc-700 text-zinc-400'
                      }`}
                      title={
                        l.ratioRetired
                          ? 'Retired by our comment share — our comments are at least the 🎯 share of its comments (last scan)'
                          : retired ? 'Finished quota — retired' : `${clicksOf(l)}/${l.retireAt} users`
                      }
                    >
                      {l.ratioRetired ? `🎯 ${clicksOf(l)}` : retired ? `🔒 ${clicksOf(l)}` : `${clicksOf(l)}/${l.retireAt}`}
                    </span>
                  </span>
                )}
                <button
                  onClick={() => setBlocked(l.url, !l.blocked)}
                  disabled={blockingUrl === l.url}
                  title={
                    l.blocked
                      ? 'Unblock this link (it may reappear if it is in the pool)'
                      : 'Block this link forever — stays hidden even after a new upload re-adds it (not a delete)'
                  }
                  aria-label={l.blocked ? 'Unblock link' : 'Block link'}
                  className={`w-16 shrink-0 text-center disabled:opacity-40 transition-colors ${
                    l.blocked ? 'text-rose-400 hover:text-rose-300' : 'text-zinc-500 hover:text-rose-400'
                  }`}
                >
                  {blockingUrl === l.url ? '…' : l.blocked ? '↩' : '⛔'}
                </button>
                <button
                  onClick={() => deleteLink(l.url)}
                  disabled={deletingUrl === l.url}
                  title="Delete this link from the pool"
                  aria-label="Delete link"
                  className="w-16 shrink-0 text-center text-zinc-500 hover:text-red-400 disabled:opacity-40 transition-colors"
                >
                  {deletingUrl === l.url ? '…' : '🗑'}
                </button>
                {/* A second selection box at the right end of the row — the
                    same selection, the same shift-click range — so a row can be
                    picked without scrolling the wide table back to the left. */}
                <span className="w-6 shrink-0 flex items-center justify-center">
                  <input
                    type="checkbox"
                    checked={selected.has(l.url)}
                    onChange={(e) => handleRowCheck(idx, l.url, (e.nativeEvent as MouseEvent).shiftKey)}
                    aria-label="Select link"
                    className="accent-teal-500 cursor-pointer"
                  />
                </span>
              </div>
            )
          })
        )}
        </ScrollX>
      </div>

      {/* Long-job progress, pinned so it stays visible while the table scrolls.
          Stacked, because a scan and a refresh can legitimately overlap. */}
      {harvestNote && (
        <div className="mb-3 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400 flex items-center justify-between gap-3">
          <span>🌾 {harvestNote}</span>
          <button onClick={() => setHarvestNote('')} className="text-zinc-600 hover:text-zinc-300 shrink-0">
            dismiss
          </button>
        </div>
      )}

      {historyOpen && <ScanHistory onClose={() => setHistoryOpen(false)} />}
      {/* Scoped to the page's current filter, since "how often does this comment
          appear" means something different across one cluster than across the
          whole pool. A tick inside widens it to everything scanned. */}
      {freqOpen && (
        <CommentFrequency query={queryFor(0)} onClose={() => setFreqOpen(false)} />
      )}

      {(scanning || scanNote || catRunning || catNote || refreshing || refreshNote) && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[70] flex flex-col items-center gap-2 pointer-events-none">
          {(scanning || scanNote) && (
            <JobBar
              title={scanning ? 'Reading comments…' : 'Comment scan finished'}
              scope={`${matched.toLocaleString()} link${matched === 1 ? '' : 's'}`}
              done={scanDone}
              total={scanTotal}
              note={scanNote}
              colour="bg-sky-500"
              running={scanning}
              onDismiss={() => setScanNote('')}
              onStop={stopScanNow}
            >
              {scanWithOurs > 0 && (
                <div className="text-[11px] text-zinc-500 mt-1.5 tabular-nums">
                  {scanWithOurs.toLocaleString()} link(s) already carry one of our comments
                </div>
              )}
            </JobBar>
          )}
          {(catRunning || catNote) && (
            <JobBar
              title={catRunning ? 'Categorising links…' : 'Categorisation finished'}
              done={catDone}
              total={catTotal}
              note={catNote}
              colour="bg-violet-500"
              running={catRunning}
              onDismiss={() => setCatNote('')}
              onStop={stopCatNow}
            >
              <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px]">
                {[
                  ['competitors', 'Competitors', 'text-rose-300'],
                  ['ai_detector', 'AI detector', 'text-amber-300'],
                  ['generic', 'Generic', 'text-zinc-400'],
                ].map(([key, label, tone]) => (
                  <span key={key} className={tone}>
                    {label}:{' '}
                    <span className="tabular-nums">{(catCounts[key] ?? 0).toLocaleString()}</span>
                  </span>
                ))}
              </div>
            </JobBar>
          )}
          {(refreshing || refreshNote) && (
            <JobBar
              title={refreshing ? 'Refreshing like & view counts…' : 'Refresh finished'}
              scope={refreshDays > 0 ? `posted in the last ${refreshDays} days` : 'every post'}
              done={refreshDone}
              total={refreshTotal}
              note={
                refreshNote + (refreshFailed > 0 ? ` · ${refreshFailed.toLocaleString()} unavailable` : '')
              }
              colour="bg-teal-500"
              running={refreshing}
              onDismiss={() => setRefreshNote('')}
              onStop={stopRefreshNow}
            />
          )}
        </div>
      )}

      {/* Pagination */}
      <div className="mt-3">{paginationBar}</div>

      {/* Permanent block list */}
      {blOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 p-0 sm:p-4 overflow-y-auto"
          onClick={() => !blBusy && setBlOpen(false)}
        >
          <div
            className="bg-zinc-900 border border-zinc-700 rounded-none sm:rounded-xl w-full max-w-5xl my-0 sm:my-8 min-h-[100dvh] sm:min-h-0"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header: search and sort */}
            <div className="flex flex-wrap items-center gap-2 p-4 border-b border-zinc-800">
              <span className="text-sm font-semibold text-white">
                Blocked links
                <span className="text-zinc-500 font-normal">
                  {' · '}{blMatched.toLocaleString()}{' '}
                  {blByChannel ? 'channel' : 'link'}{blMatched === 1 ? '' : 's'}
                  {blByChannel && blLinkCount > 0 && ` · ${blLinkCount.toLocaleString()} links`}
                  {blQuery ? ' matching' : ''}
                </span>
              </span>
              <input
                value={blQuery}
                onChange={(e) => setBlQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') { setBlSel(new Set()); loadBlocked(0, blQuery, blSort, blByChannel) }
                }}
                placeholder="search url or title, then Enter…"
                className="flex-1 min-w-[200px] text-sm text-zinc-100 bg-zinc-950 border border-zinc-700 rounded-lg px-3 py-1.5 focus:outline-none focus:border-rose-500"
              />
              <label
                className="flex items-center gap-1.5 text-xs text-zinc-400 shrink-0 cursor-pointer"
                title="One row per channel instead of per link, with how many of its links are blocked."
              >
                <input
                  type="checkbox"
                  checked={blByChannel}
                  onChange={(e) => {
                    const on = e.target.checked
                    setBlByChannel(on)
                    setBlSel(new Set())
                    setBlSelChannels(new Set())
                    loadBlocked(0, blQuery, blSort, on)
                  }}
                  className="accent-rose-500"
                />
                unique channels
              </label>
              <select
                value={blSort}
                onChange={(e) => {
                  const v = e.target.value as 'recent' | 'oldest' | 'url'
                  setBlSort(v); setBlSel(new Set()); loadBlocked(0, blQuery, v, blByChannel)
                }}
                className="text-sm text-zinc-300 bg-zinc-950 border border-zinc-700 rounded-lg px-2 py-1.5"
              >
                <option value="recent">newest blocked</option>
                <option value="oldest">oldest blocked</option>
                <option value="url">by url</option>
              </select>
              <button
                onClick={() => setBlOpen(false)}
                disabled={blBusy}
                className="text-sm text-zinc-400 hover:text-zinc-200 px-2 py-1.5 disabled:opacity-40"
              >
                Close
              </button>
            </div>

            {/* Bulk actions on the selection */}
            <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-zinc-800 bg-zinc-900/60">
              <button
                onClick={() =>
                  blByChannel
                    ? blockAction('unblock', [], Array.from(blSelChannels))
                    : blockAction('unblock', Array.from(blSel))
                }
                disabled={blBusy || (blByChannel ? blSelChannels.size === 0 : blSel.size === 0)}
                className="text-sm text-emerald-200 bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
              >
                {blBusy
                  ? 'Working…'
                  : blByChannel
                    ? `✓ Unblock selected channel${blSelChannels.size === 1 ? '' : 's'}${blSelChannels.size ? ` (${blSelChannels.size})` : ''}`
                    : `✓ Unblock selected${blSel.size ? ` (${blSel.size.toLocaleString()})` : ''}`}
              </button>
              <button
                onClick={() =>
                  blByChannel
                    ? setBlSelChannels(new Set(blChannels.map((c) => c.handle)))
                    : setBlSel(new Set(blRows.map((r) => r.url)))
                }
                disabled={blBusy || (blByChannel ? blChannels.length === 0 : blRows.length === 0)}
                className="text-xs text-zinc-300 border border-zinc-700 hover:bg-zinc-800 rounded-lg px-2.5 py-1.5 disabled:opacity-40"
              >
                Select page ({blByChannel ? blChannels.length : blRows.length})
              </button>
              <button
                onClick={selectAllMatching}
                disabled={blBusy || blMatched === 0 || blByChannel}
                title="Select every link matching the current search, not just the rows on this page."
                className="text-xs text-zinc-300 border border-zinc-700 hover:bg-zinc-800 rounded-lg px-2.5 py-1.5 disabled:opacity-40"
              >
                Select all {blMatched.toLocaleString()} matching
              </button>
              <button
                onClick={() => { setBlSel(new Set()); setBlSelChannels(new Set()) }}
                disabled={blBusy || (blSel.size === 0 && blSelChannels.size === 0)}
                className="text-xs text-zinc-400 hover:text-zinc-200 px-2 py-1.5 disabled:opacity-40"
              >
                Clear selection
              </button>
              {blNote && <span className="text-xs text-zinc-400 ml-auto">{blNote}</span>}
            </div>

            {/* Rows.
                Scrolls both ways. The link column used to be flex-1 min-w-0,
                which squashes instead of overflowing — so on a narrow window
                the URLs were crushed to a few characters and there was nothing
                to scroll sideways to. A min width gives it a floor: it still
                stretches on a wide screen, and below that the row overflows and
                the container scrolls, exactly like the main table. */}
            <div className="max-h-[60vh] overflow-y-auto overflow-x-auto">
              <div className="min-w-max">
              <div className="flex items-center gap-3 px-4 py-1.5 text-[11px] text-zinc-500 border-b border-zinc-800 sticky top-0 bg-zinc-900">
                <span className="w-5 shrink-0" />
                <span className="w-24 shrink-0">blocked</span>
                {blByChannel ? (
                  <span className="w-16 shrink-0 text-right">links</span>
                ) : (
                  <span className="w-16 shrink-0 text-center">in pool</span>
                )}
                <span className="flex-1 min-w-[28rem]">{blByChannel ? 'channel' : 'link / title'}</span>
                <span className="w-10 shrink-0" />
              </div>
              {blLoading ? (
                <div className="p-6 text-center text-sm text-zinc-500">Loading…</div>
              ) : blByChannel ? (
                blChannels.length === 0 ? (
                  <div className="p-6 text-center text-sm text-zinc-500">
                    {blQuery ? 'No channel matches that search.' : 'No blocked links have a channel.'}
                  </div>
                ) : (
                  blChannels.map((c) => {
                    const on = blSelChannels.has(c.handle)
                    return (
                      <div
                        key={c.handle}
                        className={`flex items-center gap-3 px-4 py-1.5 text-xs border-b border-zinc-800/50 ${on ? 'bg-rose-600/10' : 'hover:bg-zinc-800/40'}`}
                      >
                        <input
                          type="checkbox"
                          checked={on}
                          onChange={() => {
                            const next = new Set(blSelChannels)
                            if (on) next.delete(c.handle)
                            else next.add(c.handle)
                            setBlSelChannels(next)
                          }}
                          className="w-5 shrink-0 accent-rose-500"
                        />
                        <span className="w-24 shrink-0 text-zinc-500 tabular-nums">
                          {new Date(c.lastBlocked).toLocaleDateString()}
                        </span>
                        <span
                          className="w-16 shrink-0 text-right text-rose-300 tabular-nums"
                          title={`${c.blocked.toLocaleString()} of this channel's links are blocked`}
                        >
                          {c.blocked.toLocaleString()}
                        </span>
                        <span className="flex-1 min-w-[28rem]">
                          <a
                            href={`https://www.tiktok.com/@${c.handle}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block truncate text-zinc-300 hover:text-rose-300"
                          >
                            @{c.handle}
                          </a>
                          <a
                            href={c.sampleUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="block truncate text-[11px] text-zinc-600 hover:text-zinc-400"
                          >
                            {c.sampleUrl}
                          </a>
                        </span>
                        <button
                          onClick={() => blockAction('unblock', [], [c.handle])}
                          disabled={blBusy}
                          title={`Unblock all ${c.blocked.toLocaleString()} blocked link(s) of this channel`}
                          className="w-10 shrink-0 text-emerald-400 hover:text-emerald-300 disabled:opacity-40"
                        >
                          ✓
                        </button>
                      </div>
                    )
                  })
                )
              ) : blRows.length === 0 ? (

                <div className="p-6 text-center text-sm text-zinc-500">
                  {blQuery ? 'Nothing matches that search.' : 'The block list is empty.'}
                </div>
              ) : (
                blRows.map((r) => {
                  const on = blSel.has(r.url)
                  return (
                    <div
                      key={r.url}
                      className={`flex items-center gap-3 px-4 py-1.5 text-xs border-b border-zinc-800/50 ${on ? 'bg-rose-600/10' : 'hover:bg-zinc-800/40'}`}
                    >
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          const next = new Set(blSel)
                          if (on) next.delete(r.url)
                          else next.add(r.url)
                          setBlSel(next)
                        }}
                        className="w-5 shrink-0 accent-rose-500"
                      />
                      <span className="w-24 shrink-0 text-zinc-500 tabular-nums">
                        {new Date(r.blockedAt).toLocaleDateString()}
                      </span>
                      <span
                        className="w-16 shrink-0 text-center"
                        title={
                          r.inPool
                            ? 'Still in the pool — unblocking puts it straight back into circulation.'
                            : 'No longer in the pool — unblocking only lifts the filter; it comes back only if an upload re-adds it.'
                        }
                      >
                        {r.inPool ? (
                          <span className="text-emerald-400">yes</span>
                        ) : (
                          <span className="text-zinc-600">no</span>
                        )}
                      </span>
                      <span className="flex-1 min-w-[28rem]">
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block truncate text-zinc-300 hover:text-rose-300"
                        >
                          {r.url}
                        </a>
                        {r.title && (
                          <span className="block truncate text-[11px] text-zinc-600">{r.title}</span>
                        )}
                        {r.reason && (
                          <span
                            className="block truncate text-[11px] text-amber-400/80"
                            title={r.reasonNote ?? r.reason}
                          >
                            {r.reason === 'priority_exhausted' ? '🥇 ' : ''}
                            {r.reasonNote ?? r.reason}
                          </span>
                        )}
                      </span>
                      <button
                        onClick={() => blockAction('unblock', [r.url])}
                        disabled={blBusy}
                        title="Unblock just this link"
                        className="w-10 shrink-0 text-emerald-400 hover:text-emerald-300 disabled:opacity-40"
                      >
                        ✓
                      </button>
                    </div>
                  )
                })
              )}
            </div>
            </div>

            {/* Pagination */}
            <div className="flex items-center justify-between gap-3 p-3 border-t border-zinc-800">
              <button
                onClick={() => loadBlocked(Math.max(0, blOffset - BLOCKED_PAGE), blQuery, blSort, blByChannel)}
                disabled={blLoading || blOffset === 0}
                className="text-xs text-zinc-300 border border-zinc-700 hover:bg-zinc-800 rounded-lg px-3 py-1.5 disabled:opacity-30"
              >
                ← Previous
              </button>
              <span className="text-xs text-zinc-500 tabular-nums">
                {blMatched === 0
                  ? '0'
                  : `${(blOffset + 1).toLocaleString()}–${Math.min(blOffset + blRows.length, blMatched).toLocaleString()}`}
                {' of '}{blMatched.toLocaleString()}
                {blSel.size > 0 && ` · ${blSel.size.toLocaleString()} selected`}
              </span>
              <button
                onClick={() => loadBlocked(blOffset + BLOCKED_PAGE, blQuery, blSort, blByChannel)}
                disabled={blLoading || blOffset + BLOCKED_PAGE >= blMatched}
                className="text-xs text-zinc-300 border border-zinc-700 hover:bg-zinc-800 rounded-lg px-3 py-1.5 disabled:opacity-30"
              >
                Next →
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Posted-date weight modal (opened by "🧮 Recluster links") */}
      {reclusterOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => !reclustering && setReclusterOpen(false)}
        >
          <div
            className="bg-zinc-900 border border-zinc-700 rounded-xl max-w-md w-full p-5 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold text-white mb-1">Posted-date cluster weights</div>
            <div className="text-xs text-zinc-500 mb-4 leading-relaxed">
              How the <span className="text-zinc-300">Posted date</span> clusters are ranked. Each
              signal is a percentile across the pool, so these are shares of one score — they don&apos;t
              have to add up to 100, only the ratio between them matters.
            </div>

            {weightsLoading ? (
              <div className="text-xs text-zinc-500 py-6 text-center">Loading current weights…</div>
            ) : (
              <div className="space-y-3 mb-4">
                {WEIGHT_FIELDS.map(({ key, label, hint }) => (
                  <div key={key}>
                    <div className="flex items-baseline justify-between gap-2 mb-1">
                      <label htmlFor={`w-${key}`} className="text-sm text-zinc-200">{label}</label>
                      <span className="text-xs text-zinc-500 tabular-nums">
                        {weightTotal > 0
                          ? `${((100 * weights[key]) / weightTotal).toFixed(1)}% of the score`
                          : '—'}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={weights[key]}
                        onChange={(e) => setWeights((w) => ({ ...w, [key]: Number(e.target.value) }))}
                        className="flex-1 accent-teal-500"
                        aria-label={label}
                      />
                      <input
                        id={`w-${key}`}
                        type="number"
                        min={0}
                        step={1}
                        value={weights[key]}
                        onChange={(e) => {
                          const n = Number(e.target.value)
                          setWeights((w) => ({ ...w, [key]: Number.isFinite(n) && n >= 0 ? n : 0 }))
                        }}
                        className="w-16 text-sm text-right text-zinc-100 bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 tabular-nums"
                      />
                    </div>
                    <div className="text-xs text-zinc-600 mt-0.5">{hint}</div>
                  </div>
                ))}
              </div>
            )}

            {/* A total other than 100 is fine — say so, rather than blocking on it. */}
            <div className="text-xs mb-4">
              {weightTotal <= 0 ? (
                <span className="text-amber-400">
                  All three are zero — set at least one above 0.
                </span>
              ) : Math.round(weightTotal) === 100 ? (
                <span className="text-zinc-500">Total 100.</span>
              ) : (
                <span className="text-zinc-500">
                  Total {weightTotal.toLocaleString()} — will be scaled to 100 (
                  {WEIGHT_FIELDS.map(({ key }) => ((100 * weights[key]) / weightTotal).toFixed(0)).join(' / ')}
                  ).
                </span>
              )}
            </div>

            <div className="text-xs text-zinc-500 mb-4 leading-relaxed">
              Rescores every link that isn&apos;t blocked and rewrites videos.json. Blocked links are
              left untouched. This changes the order links are served in, not the links themselves.
              New uploads will use these weights too.
            </div>

            {reProg && (
              <div className="mb-4" role="status" aria-live="polite">
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <span className="text-xs text-zinc-300">
                    {reProg.state === 'done' ? 'Reclustered' : 'Reclustering…'}
                  </span>
                  <span className="text-xs text-zinc-400 tabular-nums">{reProg.pct}%</span>
                </div>
                <div
                  className="h-2.5 rounded-full bg-zinc-800 overflow-hidden"
                  role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={reProg.pct}
                >
                  <div
                    className={`h-full transition-all duration-700 ${reProg.state === 'done' ? 'bg-emerald-500' : 'bg-teal-500'}`}
                    style={{ width: `${reProg.pct}%` }}
                  />
                </div>
                <div className="text-xs text-zinc-500 mt-1.5 leading-relaxed">{reProg.label}</div>
                {reProg.state === 'running' && (
                  <div className="text-[11px] text-zinc-600 mt-1">
                    It keeps going if you close this box — the bar moves next to the Recluster button.
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              <button
                onClick={recluster}
                disabled={reclustering || reProg?.state === 'running' || weightsLoading || weightTotal <= 0}
                className="flex-1 text-sm text-white bg-teal-600 hover:bg-teal-500 disabled:opacity-40 rounded-lg px-3 py-2 transition-colors"
              >
                {reclustering ? 'Reclustering…' : '🧮 Save & recluster'}
              </button>
              <button
                onClick={() => setWeights(DEFAULT_WEIGHTS)}
                disabled={reclustering}
                title="Back to 60 / 30 / 10"
                className="text-sm text-zinc-400 hover:text-zinc-200 border border-zinc-700 rounded-lg px-3 py-2 disabled:opacity-40"
              >
                Defaults
              </button>
              <button
                onClick={() => setReclusterOpen(false)}
                disabled={reclustering}
                className="text-sm text-zinc-400 hover:text-zinc-200 rounded-lg px-3 py-2 disabled:opacity-40"
              >
                {reProg ? 'Close' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Review decision modal (opened by clicking a link while "Marked unrelated only") */}
      {reviewLink && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setReviewLink(null)}
        >
          <div
            className="bg-zinc-900 border border-zinc-700 rounded-xl max-w-sm w-full p-5 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold text-white mb-1">Review flagged link</div>
            <div className="text-xs text-zinc-500 break-all mb-2">{reviewLink.url}</div>
            <div className="text-xs text-zinc-500 mb-4">
              {reviewLink.unrelated} user(s) marked this unrelated. It opened in a new tab — decide what to do:
            </div>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => { clearUnrelated(reviewLink.url); setReviewLink(null) }}
                className="w-full text-sm text-emerald-300 border border-emerald-600/40 bg-emerald-600/10 hover:bg-emerald-600/20 rounded-lg px-3 py-2 transition-colors"
              >
                ✓ It&apos;s fine — clear the unrelated flag
              </button>
              <button
                onClick={() => { setBlocked(reviewLink.url, true, true); setReviewLink(null) }}
                className="w-full text-sm text-rose-200 border border-rose-500/40 bg-rose-600/20 hover:bg-rose-600/30 rounded-lg px-3 py-2 transition-colors"
              >
                ⛔ It&apos;s unrelated — block the link forever
              </button>
              <button
                onClick={() => setReviewLink(null)}
                className="w-full text-sm text-zinc-400 hover:text-zinc-200 rounded-lg px-3 py-2"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Channels in the rank clusters but not the date ones */}
      {rankOnlyOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => setRankOnlyOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[92rem] mt-0 sm:mt-6 rounded-none sm:rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 px-4 py-3 border-b border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  In the search-rank clusters, not in the posted-date ones
                </h2>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  {clusters.size
                    ? `Narrowed to cluster${clusters.size === 1 ? '' : 's'} ${Array.from(clusters).sort((a, b) => a - b).join(', ')}`
                    : 'The whole pool'}
                  {platform ? ` · ${labelFor(platform)}` : ''}
                </p>
              </div>
              <button
                onClick={() => setRankOnlyOpen(false)}
                className="text-zinc-500 hover:text-white text-lg leading-none"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="p-4">
              {rankOnlyBusy && <p className="text-sm text-zinc-500 py-8 text-center">Comparing…</p>}

              {!rankOnlyBusy && rankOnly && (
                <>
                  {/* The whole comparison, not only its result: three numbers
                      that add up are far easier to trust than one that does
                      not say what it was taken from. */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
                    {([
                      ['on the rank side only', rankOnlyShown.length, 'text-amber-300'],
                      ['on both sides', rankOnly.both, 'text-zinc-300'],
                      ['on the date side only', rankOnly.dateOnlyChannels, 'text-zinc-400'],
                    ] as const).map(([label, n, tone]) => (
                      <div key={label} className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2">
                        <div className={`text-lg tabular-nums ${tone}`}>{n.toLocaleString()}</div>
                        <div className="text-[11px] text-zinc-500">{label}</div>
                      </div>
                    ))}
                  </div>
                  <p className="text-[11px] text-zinc-500 mb-2">
                    A channel is on the RANK side when any of its links has a search rank,
                    and on the DATE side when any of its links carries a posted-date score —
                    the number the date clusters are built from. Links with no score are
                    left out: they sit in the last date bucket only because everything has
                    to sit somewhere.{' '}
                    {rankOnly.rankLinks.toLocaleString()} ranked link(s) ·{' '}
                    {rankOnly.dateLinks.toLocaleString()} scored link(s).{' '}
                    {rankOnlyWithBlocked ? (
                      <span className="text-rose-300/80">
                        Blocked links are being counted, so channels whose links you have
                        already blocked appear here too.
                      </span>
                    ) : (
                      <span className="text-emerald-300/70">
                        Blocked links are left out of both sides, so every channel listed
                        is one you can still act on.
                      </span>
                    )}
                  </p>
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      <button
                        type="button"
                        onClick={classifyRankOnly}
                        disabled={!!rankOnlyClassifying || rankOnlyOpenRows.length === 0}
                        title="Read every title here with Groq and tick the ones that are not about AI humanizers or AI detectors"
                        className="text-sm text-white bg-amber-600 hover:bg-amber-500 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
                      >
                        {rankOnlyClassifying
                          ? `Analyzing ${rankOnlyClassifying}…`
                          : '🤖 Mark humanizer unrelated'}
                      </button>
                      <button
                        type="button"
                        onClick={blockRankOnlySelected}
                        disabled={rankOnlyBlocking || rankOnlySel.size === 0}
                        title="Permanently block the ticked links — they stay hidden from every user even if a future upload re-adds them"
                        className="text-sm text-white bg-rose-600 hover:bg-rose-500 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
                      >
                        {rankOnlyBlocking
                          ? 'Blocking…'
                          : `⛔ Block selected${rankOnlySel.size ? ` (${rankOnlySel.size})` : ''}`}
                      </button>
                      {rankOnlySel.size > 0 && (
                        <button
                          type="button"
                          onClick={() => { setRankOnlySel(new Set()); setRankOnlyPin(false) }}
                          className="text-sm text-zinc-400 hover:text-zinc-200 rounded-lg px-2 py-1.5"
                        >
                          clear selection
                        </button>
                      )}
                      <label
                        className="flex items-center gap-1.5 text-xs text-zinc-400 cursor-pointer"
                        title="Count blocked links too. They can only ever add channels to this list — a blocked link is never given a posted-date score."
                      >
                        <input
                          type="checkbox"
                          checked={rankOnlyWithBlocked}
                          onChange={(e) => void loadRankOnly(e.target.checked)}
                          className="accent-teal-500 cursor-pointer"
                        />
                        Include blocked links
                      </label>
                      <span className="text-xs text-zinc-500">
                        {rankOnlyRows.length.toLocaleString()} link(s) across{' '}
                        {rankOnlyShown.length.toLocaleString()} channel(s)
                        {rankOnlyBlockedCount > 0 && (
                          <span className="text-rose-400/80">
                            {' '}· {rankOnlyBlockedCount.toLocaleString()} already blocked
                          </span>
                        )}
                      </span>
                    </div>
                    {rankOnlyNote && (
                      <p className="text-xs text-amber-300/90 mb-2">{rankOnlyNote}</p>
                    )}
                    {rankOnlyOpenRows.length === 0 && rankOnlyBlockedCount > 0 && (
                      <p className="text-xs text-rose-300/90 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2 mb-2">
                        Every link here is already blocked, so there is nothing to select.
                        That is what puts these channels on the list: a blocked link is
                        never given a posted-date score, so its channel has nothing on the
                        date side. They have already been dealt with.
                      </p>
                    )}
                  {rankOnlyShown.length === 0 ? (
                    <p className="text-sm text-zinc-500 py-8 text-center">
                      {rankOnly.channels.length === 0
                        ? (rankOnlyWithBlocked
                            ? 'Every search-ranked channel also has a link carrying a posted-date score. Nothing to chase.'
                            : clusters.size
                              ? 'No channel in this selection ranks without a scored live link. Nothing to chase.'
                              : 'Across the whole pool every live ranked link also carries a posted-date score, so this is always empty. Select some clusters at the top of the page to compare within them — or tick “Include blocked links” to see the channels whose links you have already blocked.')
                        : `No channel on ${rankOnlyPlatform} is on the rank side only — clear the site filter to see the other ${rankOnly.channels.length.toLocaleString()}.`}
                    </p>
                  ) : (
                    <div className="overflow-x-auto max-h-[65vh] overflow-y-auto rounded-lg border border-zinc-800">
                      <div className="min-w-max">
                        <div className="flex items-center gap-3 px-3 py-1.5 text-[11px] uppercase tracking-wide text-zinc-500 border-b border-zinc-800 sticky top-0 bg-zinc-900">
                          <span className="w-5 shrink-0">
                            <input
                              type="checkbox"
                              checked={rankOnlyAllSel}
                              onChange={() =>
                                setRankOnlySel(
                                  rankOnlyAllSel ? new Set() : new Set(rankOnlyOpenRows.map((r) => r.url))
                                )
                              }
                              title="Select every link listed"
                              className="accent-teal-500 cursor-pointer"
                            />
                          </span>
                          <span className="w-24 shrink-0">
                            {/* The platform filters here rather than being glued
                                to the name: a channel is a name, and which site
                                it is on is a property of it. */}
                            <select
                              value={rankOnlyPlatform}
                              onChange={(e) => setRankOnlyPlatform(e.target.value)}
                              title="Show only channels on one site"
                              className={`w-full bg-zinc-900 border rounded px-1 py-0.5 text-[10px] normal-case tracking-normal focus:outline-none focus:border-emerald-500 ${
                                rankOnlyPlatform ? 'border-teal-500 text-teal-200' : 'border-zinc-700 text-zinc-300'
                              }`}
                            >
                              <option value="">All sites</option>
                              {rankOnlySites.map(([p, n]) => (
                                <option key={p} value={p}>
                                  {p} ({n})
                                </option>
                              ))}
                            </select>
                          </span>
                          <span className="w-56 shrink-0">channel</span>
                          <span className="w-[44rem] shrink-0">title</span>
                          <span className="w-16 shrink-0 text-right">rank</span>
                          <span className="w-16 shrink-0 text-right">cluster</span>
                          <span className="w-56 shrink-0">found by keyword</span>
                        </div>
                        {rankOnlyRows.map((r) => {
                          const ticked = rankOnlySel.has(r.url)
                          return (
                            <div
                              key={r.url}
                              onClick={() => { if (!r.blocked) toggleRankOnly(r.url) }}
                              className={`flex items-center gap-3 px-3 py-1.5 text-xs border-b border-zinc-800/60 ${
                                r.blocked
                                  ? 'opacity-50'
                                  : ticked
                                    ? 'bg-amber-500/15 border-l-4 border-l-amber-400 pl-2 cursor-pointer'
                                    : 'hover:bg-zinc-900/60 cursor-pointer'
                              }`}
                            >
                              <span className="w-5 shrink-0">
                                {r.blocked ? (
                                  <span
                                    title="Already blocked — nothing left to do to it"
                                    className="text-rose-400/70 text-[11px]"
                                  >
                                    ⛔
                                  </span>
                                ) : (
                                  <input
                                    type="checkbox"
                                    checked={ticked}
                                    onChange={() => toggleRankOnly(r.url)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="accent-teal-500 cursor-pointer"
                                  />
                                )}
                              </span>
                              <span className="w-24 shrink-0 text-[10px] text-zinc-500">
                                {r.platform}
                              </span>
                              {/* The name IS the link — one click, new tab. */}
                              <a
                                href={r.profileUrl || r.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={`Open @${r.handle} on ${r.platform || 'the site'} in a new tab`}
                                className="w-56 shrink-0 truncate text-zinc-200 hover:text-emerald-400 hover:underline"
                              >
                                @{r.handle}
                              </a>
                              {/* A fixed column, not flex-1: inside min-w-max a
                                  flexible item still contributes its full
                                  max-content width, and one long title would
                                  stretch the table away from its header. */}
                              <a
                                href={r.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                title={r.title || r.url}
                                className={`w-[44rem] shrink-0 truncate hover:text-emerald-400 ${
                                  r.blocked ? 'text-zinc-500 line-through' : 'text-zinc-300'
                                }`}
                              >
                                {r.title || <span className="text-zinc-600">{r.url}</span>}
                              </a>
                              <span className="w-16 shrink-0 text-right tabular-nums text-zinc-400">
                                {r.rank > 0 ? `#${r.rank}` : '—'}
                              </span>
                              <span className="w-16 shrink-0 text-right tabular-nums text-zinc-400">
                                #{r.cluster}
                              </span>
                              <span className="w-56 shrink-0 truncate text-zinc-400" title={r.keyword}>
                                {r.keyword ? (
                                  <span className="inline-block rounded bg-zinc-800 border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-300">
                                    {r.keyword}
                                  </span>
                                ) : (
                                  <span className="text-zinc-600">—</span>
                                )}
                              </span>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Channels that take clicks and give nothing back */}
      {yieldOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => setYieldOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[80rem] mt-0 sm:mt-6 rounded-none sm:rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 px-4 py-3 border-b border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Comment yield by channel — fewest of our comments per click
                </h2>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Our product comments found on a channel&apos;s videos, against the clicks
                  workers spent opening them. Worst first.
                </p>
              </div>
              <button
                onClick={() => setYieldOpen(false)}
                className="text-zinc-500 hover:text-white text-lg leading-none"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="p-4">
              {yieldBusy && <p className="text-sm text-zinc-500 py-8 text-center">Measuring…</p>}

              {!yieldBusy && yieldData && (
                <>
                  {/* What the ratio was taken FROM. A link with no scan and a
                      link scanned and found empty are different facts, and the
                      whole number is worthless if they are confused — so the
                      split is shown before the table, not buried under it. */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 mb-3">
                    {([
                      ['counted', yieldData.basis.counted, 'text-emerald-300',
                        'Clicked links whose comments were read AFTER the last click, and readably — the only ones a ratio can be built on'],
                      ['scan is older than the last click', yieldData.basis.stale, 'text-amber-300',
                        'Scanned, but before somebody last opened it, so the scan could not have seen the comment that click was meant to produce. Left out.'],
                      ['nothing readable on the page', yieldData.basis.unreadable, 'text-amber-300',
                        'The scan ran but could judge nothing: a deleted video, a private account, or a read that was throttled or cut short with none of ours found. Left out — a video we could not read is not a video with no comment on it.'],
                      ['never scanned', yieldData.basis.unscanned, 'text-zinc-400',
                        'Nobody has read these videos’ comments. Left out — "nobody looked" is not "nothing found".'],
                      ['clicked links in all', yieldData.basis.clickedLinks, 'text-zinc-300',
                        'Every link a worker has opened'],
                    ] as const).map(([label, n, tone, tip]) => (
                      <div
                        key={label}
                        title={tip}
                        className="rounded-lg border border-zinc-800 bg-zinc-900/50 px-3 py-2"
                      >
                        <div className={`text-lg tabular-nums ${tone}`}>{n.toLocaleString()}</div>
                        <div className="text-[11px] text-zinc-500">{label}</div>
                      </div>
                    ))}
                  </div>

                  {/* Comment extraction reads TikTok's comment endpoint and
                      nothing else, so an Instagram or YouTube channel has no
                      comment data at all and cannot appear here. Said plainly:
                      a table that quietly held one platform would be read as
                      "the other two are fine". */}
                  {(yieldData.basis.scansByPlatform.instagram ?? 0) === 0 &&
                    (yieldData.basis.scansByPlatform.youtube ?? 0) === 0 && (
                      <p className="text-[11px] text-amber-300/90 mb-3">
                        TikTok only. Comment extraction has read{' '}
                        {(yieldData.basis.scansByPlatform.tiktok ?? 0).toLocaleString()} TikTok
                        video(s) and no Instagram or YouTube ones, so channels on those two sites
                        have no comment data and are absent from this table — not scoring zero
                        on it.
                      </p>
                    )}

                  <div className="flex flex-wrap items-center gap-3 mb-3">
                    <label className="flex items-center gap-1.5 text-xs text-zinc-400">
                      At least
                      <input
                        value={yieldMin}
                        onChange={(e) => setYieldMin(e.target.value.replace(/[^\d]/g, ''))}
                        onKeyDown={(e) => { if (e.key === 'Enter') void loadYield() }}
                        inputMode="numeric"
                        title="A channel needs this many counted clicks before its ratio is worth reading. One click and no comment is a ratio of zero and means nothing."
                        className="w-16 bg-zinc-900 border border-zinc-700 rounded px-2 py-1 text-xs text-zinc-200 focus:outline-none focus:border-emerald-500"
                      />
                      clicks
                    </label>
                    <button
                      type="button"
                      onClick={() => void loadYield()}
                      className="text-xs rounded-lg px-2.5 py-1.5 border border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700 transition-colors"
                    >
                      ↻ Apply
                    </button>
                    {yieldSites.length > 1 && (
                      <select
                        value={yieldPlatform}
                        onChange={(e) => setYieldPlatform(e.target.value)}
                        className={`bg-zinc-900 border rounded px-2 py-1 text-xs focus:outline-none focus:border-emerald-500 ${
                          yieldPlatform ? 'border-teal-500 text-teal-200' : 'border-zinc-700 text-zinc-300'
                        }`}
                      >
                        <option value="">All sites</option>
                        {yieldSites.map(([p, n]) => (
                          <option key={p} value={p}>
                            {p} ({n})
                          </option>
                        ))}
                      </select>
                    )}
                    <span className="text-xs text-zinc-500">
                      {yieldShown.length.toLocaleString()} channel(s) shown ·{' '}
                      {yieldData.basis.channelsBelowFloor.toLocaleString()} below the floor
                      {Object.keys(yieldData.basis.unattributed).length > 0 && (
                        <>
                          {' '}·{' '}
                          {Object.entries(yieldData.basis.unattributed)
                            .map(([p, n]) => `${n.toLocaleString()} ${p} link(s) name no channel`)
                            .join(', ')}
                        </>
                      )}
                    </span>
                  </div>

                  {yieldShown.length === 0 ? (
                    <p className="text-sm text-zinc-500 py-8 text-center">
                      {yieldData.basis.channels === 0
                        ? 'No clicked link has been readably scanned since it was last opened, so there is nothing to build a ratio from. Run “Extract comments” over the links workers have been sent to.'
                        : `Every one of the ${yieldData.basis.channels.toLocaleString()} channel(s) with comment data is below ${yieldData.basis.minClicks} counted click(s). Lower the floor to see them.`}
                    </p>
                  ) : (
                    <div className="overflow-x-auto max-h-[60vh] overflow-y-auto rounded-lg border border-zinc-800">
                      <div className="min-w-max">
                        <div className="flex items-center gap-3 px-3 py-1.5 text-[11px] uppercase tracking-wide text-zinc-500 border-b border-zinc-800 sticky top-0 bg-zinc-900">
                          <span className="w-20 shrink-0">site</span>
                          <span className="w-56 shrink-0">channel</span>
                          {/* Every number in this table is sortable. Which end
                              of a column is the interesting one differs per
                              column, so each opens in its own direction — see
                              YIELD_DEFAULT_DIR — and clicking again reverses it. */}
                          {([
                            ['per100', 'per 100', 'w-28',
                              "Our product comments per 100 clicks spent. Lower is worse — the clicks went in and nothing came out."],
                            ['ours', 'ours', 'w-20',
                              "Our product comments found on this channel's counted links"],
                            ['clicks', 'clicks', 'w-20',
                              "Distinct users who opened this channel's counted links"],
                            ['links', 'links counted', 'w-40',
                              'Counted links / every clicked link of this channel'],
                            ['rankCluster', 'avg rank cluster', 'w-36',
                              'Where this channel’s links sit in the SEARCH-RANK clustering, averaged over every one of its links still in the pool. Cluster 1 is the best, so LOWER IS BETTER — the opposite direction from the yield.'],
                            ['dateCluster', 'avg date cluster', 'w-36',
                              'The same for the POSTED-DATE clustering. Cluster 1 is the best, so lower is better.'],
                          ] as const).map(([col, label, width, tip]) => (
                            <button
                              key={col}
                              type="button"
                              onClick={() => sortYield(col)}
                              title={`${tip}\n\nClick to sort by this column.`}
                              className={`${width} shrink-0 text-right uppercase tracking-wide transition-colors ${
                                yieldSort.col === col ? 'text-emerald-400' : 'hover:text-zinc-300'
                              }`}
                            >
                              {label}{' '}
                              <span className={yieldSort.col === col ? '' : 'text-zinc-700'}>
                                {yieldSort.col === col ? (yieldSort.dir === 'asc' ? '▲' : '▼') : '↕'}
                              </span>
                            </button>
                          ))}
                          <span className="w-64 shrink-0" title="Which of our products actually appear on this channel">
                            products found
                          </span>
                        </div>
                        {yieldShown.map((r) => {
                          const open = yieldExpanded === r.channel
                          return (
                            <div key={r.channel} className="border-b border-zinc-800/60">
                              <div
                                onClick={() => void openYieldChannel(r)}
                                className={`flex items-center gap-3 px-3 py-1.5 text-xs cursor-pointer ${
                                  open ? 'bg-zinc-900/80' : 'hover:bg-zinc-900/60'
                                }`}
                              >
                                <span className="w-20 shrink-0 text-[10px] text-zinc-500">
                                  {r.platform}
                                </span>
                                <a
                                  href={r.profileUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title={`Open @${r.handle} on ${r.platform} in a new tab`}
                                  className="w-56 shrink-0 truncate text-zinc-200 hover:text-emerald-400 hover:underline"
                                >
                                  @{r.handle}
                                </a>
                                <span
                                  className={`w-28 shrink-0 text-right tabular-nums ${
                                    r.ours === 0
                                      ? 'text-rose-400'
                                      : r.per100 < 20
                                        ? 'text-amber-300'
                                        : 'text-zinc-300'
                                  }`}
                                >
                                  {r.per100.toFixed(1)}
                                </span>
                                <span className="w-20 shrink-0 text-right tabular-nums text-zinc-400">
                                  {r.ours.toLocaleString()}
                                </span>
                                <span className="w-20 shrink-0 text-right tabular-nums text-zinc-400">
                                  {r.clicks.toLocaleString()}
                                </span>
                                <span
                                  className="w-40 shrink-0 text-right tabular-nums text-zinc-400"
                                  title={`${r.links} counted, ${r.unscanned} never scanned, ${r.stale} scanned before the last click, ${r.unreadable} unreadable`}
                                >
                                  {r.links.toLocaleString()} / {r.clickedLinks.toLocaleString()}
                                </span>
                                {/* An average over no links is not zero, and a
                                    dash says so. Printing 0.0 would put a
                                    channel with no place in the ladder at the
                                    very best end of a sort by it. */}
                                <span
                                  className="w-36 shrink-0 text-right tabular-nums text-zinc-400"
                                  title={
                                    r.avgRankCluster === null
                                      ? 'None of this channel’s pool links has a search rank, so it has no place in the rank clustering.'
                                      : `Averaged over ${r.rankClusterLinks} pool link(s) of this channel. Cluster 1 is the best.`
                                  }
                                >
                                  {r.avgRankCluster === null ? '—' : r.avgRankCluster.toFixed(1)}
                                </span>
                                <span
                                  className="w-36 shrink-0 text-right tabular-nums text-zinc-400"
                                  title={
                                    r.avgDateCluster === null
                                      ? 'None of this channel’s links is in the pool any more, so it has no posted-date cluster.'
                                      : `Averaged over ${r.dateClusterLinks} pool link(s) of this channel. Cluster 1 is the best.`
                                  }
                                >
                                  {r.avgDateCluster === null ? '—' : r.avgDateCluster.toFixed(1)}
                                </span>
                                <span className="w-64 shrink-0 truncate">
                                  {Object.keys(r.byProduct).length === 0 ? (
                                    <span className="text-rose-400/80">none</span>
                                  ) : (
                                    Object.entries(r.byProduct)
                                      .sort((a, b) => b[1] - a[1])
                                      .map(([p, n]) => (
                                        <span
                                          key={p}
                                          className="inline-block rounded bg-zinc-800 border border-zinc-700 px-1.5 py-0.5 text-[10px] text-zinc-300 mr-1"
                                        >
                                          {p} {n}
                                        </span>
                                      ))
                                  )}
                                </span>
                              </div>
                              {/* Both sides of the channel, with what is written
                                  under each link — so a ratio can be checked
                                  rather than believed. The links carrying our
                                  comments show what ours SAY (a real
                                  recommendation reads nothing like a bare
                                  product name dropped by a bot); the links
                                  carrying none show the video's own top comment,
                                  which is what is there instead. */}
                              {open && (
                                <div className="px-3 pb-3 pt-2 bg-zinc-900/40 space-y-3">
                                  {yieldCommentsBusy === r.channel && (
                                    <p className="text-[11px] text-zinc-500">Reading the comments…</p>
                                  )}
                                  {/* Everything above is what we WROTE DOWN.
                                      This reads the videos as they are now, in
                                      full — one request per page per link, so it
                                      is a button and never automatic. */}
                                  {(() => {
                                    const urls = [...r.withOurs, ...r.withoutOurs].map((l) => l.url)
                                    const done = urls.filter((u) => yieldComments[u]?.live).length
                                    const left = urls.length - done
                                    const busy = yieldFullBusy === r.channel
                                    return (
                                      <div className="flex flex-wrap items-center gap-2">
                                        <button
                                          type="button"
                                          onClick={(e) => { e.stopPropagation(); void readAllComments(r) }}
                                          disabled={busy || left === 0}
                                          title={
                                            'Read every comment on this channel’s counted links, straight from the platform. ' +
                                            'Roughly four requests per link, so it takes a moment and is never done on its own. ' +
                                            'Nothing is written back — the stored scan is left as it is.'
                                          }
                                          className="text-[11px] rounded-lg px-2 py-1 border border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700 disabled:opacity-40 transition-colors"
                                        >
                                          {busy
                                            ? '⏳ Reading…'
                                            : left === 0
                                              ? `✓ All ${urls.length} link(s) read`
                                              : done === 0
                                                ? `💬 Read every comment (${urls.length} link${urls.length === 1 ? '' : 's'})`
                                                : `↻ Continue — ${left} link${left === 1 ? '' : 's'} left`}
                                        </button>
                                        {done > 0 && left > 0 && !busy && (
                                          <span className="text-[11px] text-amber-300/90">
                                            {done} of {urls.length} read so far. The rest did not fit in one
                                            request; press again to carry on.
                                          </span>
                                        )}
                                        {yieldFullErr[r.channel] && (
                                          <span className="text-[11px] text-rose-400">
                                            {yieldFullErr[r.channel]}
                                          </span>
                                        )}
                                      </div>
                                    )
                                  })()}
                                  {([
                                    ['carrying our comments', r.withOurs, true],
                                    ['carrying none of ours', r.withoutOurs, false],
                                  ] as const).map(([label, list, has]) => (
                                    <div key={label}>
                                      <p className={`text-[11px] mb-1 ${has ? 'text-emerald-400/80' : 'text-rose-400/80'}`}>
                                        {list.length.toLocaleString()} counted link
                                        {list.length === 1 ? '' : 's'} {label}
                                        {list.length > 0 && ', most-clicked first'}
                                      </p>
                                      {list.length === 0 ? (
                                        <p className="text-[11px] text-zinc-600 pl-3">
                                          {has
                                            ? 'Not one of this channel’s scanned links carries a product comment.'
                                            : 'Every scanned link of this channel carries at least one.'}
                                        </p>
                                      ) : (
                                        list.map((l) => {
                                          const c = yieldComments[l.url]
                                          return (
                                            <div
                                              key={l.url}
                                              className="border-l-2 pl-2 py-1 mb-1"
                                              style={{ borderColor: has ? 'rgb(16 185 129 / 0.4)' : 'rgb(244 63 94 / 0.35)' }}
                                            >
                                              <div className="flex items-baseline gap-3 text-[11px]">
                                                <span className="w-16 shrink-0 text-right tabular-nums text-zinc-400">
                                                  {l.clicks} click{l.clicks === 1 ? '' : 's'}
                                                </span>
                                                <span
                                                  className="w-24 shrink-0 text-right tabular-nums text-zinc-600"
                                                  title="This link's search-rank cluster / posted-date cluster"
                                                >
                                                  r{l.rankCluster ?? '—'} · d{l.dateCluster ?? '—'}
                                                </span>
                                                <a
                                                  href={l.url}
                                                  target="_blank"
                                                  rel="noopener noreferrer"
                                                  onClick={(e) => e.stopPropagation()}
                                                  title={l.url}
                                                  className="truncate text-zinc-400 hover:text-emerald-400"
                                                >
                                                  {l.title || l.url}
                                                </a>
                                              </div>
                                              {/* Our comments, verbatim. */}
                                              {(c?.ours ?? []).map((o, i) => (
                                                <div
                                                  key={`${o.product}-${o.rank}-${i}`}
                                                  className="flex items-baseline gap-2 text-[11px] pl-[7.5rem] text-zinc-300"
                                                >
                                                  <span className="shrink-0 rounded bg-emerald-900/40 border border-emerald-700/50 px-1 text-[10px] text-emerald-300">
                                                    {o.product}
                                                  </span>
                                                  <span className="shrink-0 text-zinc-600 tabular-nums" title="Position in the comment list — 0 is the very top">
                                                    #{o.rank}
                                                  </span>
                                                  <span className="shrink-0 text-zinc-600 tabular-nums">
                                                    ♥{o.likes}
                                                  </span>
                                                  <span className="shrink-0 text-zinc-500">
                                                    @{o.username || '?'}
                                                  </span>
                                                  <span className="truncate">{o.text || <span className="text-zinc-600">(no text)</span>}</span>
                                                </div>
                                              ))}
                                              {/* On a link with none of ours, the
                                                  video's own top comment is what
                                                  IS there. */}
                                              {!has && c && (
                                                <div className="flex items-baseline gap-2 text-[11px] pl-[7.5rem] text-zinc-500">
                                                  {c.top ? (
                                                    <>
                                                      <span className="shrink-0 rounded bg-zinc-800 border border-zinc-700 px-1 text-[10px] text-zinc-400">
                                                        their top
                                                      </span>
                                                      <span className="shrink-0 text-zinc-600 tabular-nums">
                                                        ♥{c.top.likes ?? 0}
                                                      </span>
                                                      <span className="shrink-0 text-zinc-600">@{c.top.user || '?'}</span>
                                                      <span className="truncate">{c.top.text}</span>
                                                    </>
                                                  ) : (
                                                    <span className="text-zinc-600">
                                                      No comment was readable on this video.
                                                    </span>
                                                  )}
                                                </div>
                                              )}
                                              {/* How much of the video was read.
                                                  A read cut off halfway is not
                                                  evidence that our comment is
                                                  absent — it is evidence that we
                                                  stopped looking. */}
                                              {c && c.read !== null && (
                                                <div
                                                  className="text-[10px] pl-[7.5rem] text-zinc-600"
                                                  title={c.scannedAt ? `Scanned ${new Date(c.scannedAt).toLocaleString()}` : undefined}
                                                >
                                                  {c.read} of {c.total ?? '?'} comment(s) read
                                                  {c.complete ? '' : ' — the read was cut short, so an absence here is not proof'}
                                                </div>
                                              )}
                                              {/* Every comment on the video, as
                                                  it reads right now. Ours are
                                                  marked by the same rule the
                                                  scan counts them by, so what is
                                                  highlighted here is what the
                                                  `ours` column counted. */}
                                              {c?.live && (
                                                <div className="ml-[7.5rem] mt-1 rounded border border-zinc-800 bg-zinc-950/60">
                                                  <div className="px-2 py-1 text-[10px] text-zinc-500 border-b border-zinc-800">
                                                    {c.live.unresolved
                                                      ? 'This video could not be opened at all — deleted, private, or the link no longer resolves.'
                                                      : `${c.live.comments.length} comment(s) read of ${c.live.total ?? '?'} on the video` +
                                                        (c.live.complete ? ' — the whole list' : ' — the list goes deeper than this read')}
                                                  </div>
                                                  {c.live.comments.length > 0 && (
                                                    <div className="max-h-56 overflow-y-auto divide-y divide-zinc-800/60">
                                                      {c.live.comments.map((m) => (
                                                        <div
                                                          key={`${m.rank}-${m.username}`}
                                                          className={`flex items-baseline gap-2 px-2 py-0.5 text-[11px] ${
                                                            m.products.length
                                                              ? 'bg-emerald-950/40 text-emerald-100'
                                                              : 'text-zinc-400'
                                                          }`}
                                                        >
                                                          <span className="w-8 shrink-0 text-right tabular-nums text-zinc-600">
                                                            #{m.rank}
                                                          </span>
                                                          <span className="w-12 shrink-0 text-right tabular-nums text-zinc-600">
                                                            ♥{m.likes}
                                                          </span>
                                                          <span className="w-32 shrink-0 truncate text-zinc-500">
                                                            @{m.username}
                                                          </span>
                                                          {m.products.map((p) => (
                                                            <span
                                                              key={p}
                                                              className="shrink-0 rounded bg-emerald-900/50 border border-emerald-700/50 px-1 text-[10px] text-emerald-300"
                                                            >
                                                              {p}
                                                            </span>
                                                          ))}
                                                          <span className="whitespace-pre-wrap break-words">{m.text}</span>
                                                        </div>
                                                      ))}
                                                    </div>
                                                  )}
                                                </div>
                                              )}
                                            </div>
                                          )
                                        })
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* What the number does NOT say. A zero here is a place to
                      look, not a verdict: the channel may delete comments, its
                      videos may be too busy for ours to survive, or the workers
                      sent there may simply not have posted. */}
                  <p className="text-[11px] text-zinc-500 mt-2">
                    A low ratio says the clicks are not turning into visible comments. It does not
                    say why — the channel may delete them, the video may be too busy for ours to
                    survive, or the workers sent there may not have posted at all.
                  </p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Links the platform no longer serves */}
      {brokenOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center p-0 sm:p-4 overflow-y-auto"
          onClick={() => setBrokenOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-5xl mt-0 sm:mt-6 rounded-none sm:rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-4 px-4 py-3 border-b border-zinc-800">
              <div>
                <h2 className="text-sm font-semibold text-white">Broken links</h2>
                <p className="text-[11px] text-zinc-500 mt-0.5">
                  Deleted, private or taken down. Held out of every user&apos;s list — but not
                  blocked: re-check any of them and the ones that answer go straight back.
                </p>
              </div>
              <button
                onClick={() => setBrokenOpen(false)}
                className="text-zinc-500 hover:text-white text-lg leading-none"
                aria-label="Close"
              >
                ✕
              </button>
            </div>

            <div className="p-4">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <button
                  type="button"
                  onClick={sweepBroken}
                  className={`text-sm text-white rounded-lg px-3 py-1.5 transition-colors ${
                    sweeping ? 'bg-rose-700 hover:bg-rose-600' : 'bg-zinc-800 hover:bg-zinc-700 border border-zinc-700'
                  }`}
                >
                  {sweeping
                    ? `Stop (${sweepDone.toLocaleString()}/${sweepTotal.toLocaleString()})`
                    : '🔎 Check every link'}
                </button>
                <button
                  type="button"
                  onClick={() => void recheckBroken(
                    brokenSel.size > 0 ? Array.from(brokenSel) : brokenRows.slice(0, 200).map((r) => r.url)
                  )}
                  disabled={brokenLoading || sweeping || brokenRows.length === 0}
                  title="Read these again. Anything that answers is put back in the live list."
                  className="text-sm text-white bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 rounded-lg px-3 py-1.5 transition-colors"
                >
                  {brokenSel.size > 0 ? `↻ Re-check selected (${brokenSel.size})` : '↻ Re-check these'}
                </button>
                {brokenSel.size > 0 && (
                  <button
                    type="button"
                    onClick={() => void restoreBroken(Array.from(brokenSel))}
                    disabled={brokenLoading}
                    title="Put them back without checking"
                    className="text-sm text-zinc-300 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 disabled:opacity-40 rounded-lg px-3 py-1.5"
                  >
                    put back ({brokenSel.size})
                  </button>
                )}
                <span className="text-xs text-zinc-500">
                  {brokenTotal.toLocaleString()} listed · {brokenWithheld.toLocaleString()} withheld
                  {brokenTotal > brokenWithheld && (
                    <span className="text-zinc-600">
                      {' '}· {(brokenTotal - brokenWithheld).toLocaleString()} suspected, still served
                    </span>
                  )}
                </span>
              </div>
              {sweeping && sweepTotal > 0 && (
                <div className="mb-3">
                  <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                    <div
                      className="h-full bg-rose-500 transition-all"
                      style={{ width: `${Math.min(100, (sweepDone / sweepTotal) * 100)}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-zinc-500 mt-1 tabular-nums">
                    {sweepDone.toLocaleString()} of {sweepTotal.toLocaleString()} checked ·{' '}
                    {sweepFound.toLocaleString()} broken · {sweepBack.toLocaleString()} put back
                  </p>
                </div>
              )}
              {brokenNote && <p className="text-xs text-amber-300/90 mb-2">{brokenNote}</p>}

              {brokenRows.length === 0 ? (
                <p className="text-sm text-zinc-500 py-10 text-center">
                  {brokenLoading
                    ? 'Loading…'
                    : 'Nothing here — no link has been found broken yet. Run “Check every link”.'}
                </p>
              ) : (
                <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-zinc-800">
                  <div className="flex items-center gap-3 px-3 py-1.5 text-[11px] uppercase tracking-wide text-zinc-500 border-b border-zinc-800 sticky top-0 bg-zinc-900">
                    <span className="w-5 shrink-0">
                      <input
                        type="checkbox"
                        checked={brokenRows.length > 0 && brokenRows.every((r) => brokenSel.has(r.url))}
                        onChange={(e) =>
                          setBrokenSel(e.target.checked ? new Set(brokenRows.map((r) => r.url)) : new Set())
                        }
                        className="accent-teal-500 cursor-pointer"
                      />
                    </span>
                    <span className="flex-1">link</span>
                    <span className="w-56 shrink-0">why</span>
                    <span className="w-20 shrink-0 text-right">checks</span>
                    <span className="w-28 shrink-0 text-right">first seen</span>
                  </div>
                  {brokenRows.map((r) => {
                    const withheld = r.misses >= brokenThreshold
                    return (
                      <div
                        key={r.url}
                        className="flex items-center gap-3 px-3 py-1.5 text-xs border-b border-zinc-800/60 hover:bg-zinc-900/60"
                      >
                        <span className="w-5 shrink-0">
                          <input
                            type="checkbox"
                            checked={brokenSel.has(r.url)}
                            onChange={() =>
                              setBrokenSel((prev) => {
                                const n = new Set(prev)
                                if (n.has(r.url)) n.delete(r.url)
                                else n.add(r.url)
                                return n
                              })
                            }
                            className="accent-teal-500 cursor-pointer"
                          />
                        </span>
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-w-0 truncate text-zinc-300 hover:text-emerald-400"
                        >
                          {r.url}
                        </a>
                        <span className="w-56 shrink-0 truncate text-zinc-500" title={r.reason}>
                          {r.reason || '—'}
                        </span>
                        <span
                          className={`w-20 shrink-0 text-right tabular-nums ${
                            withheld ? 'text-rose-400' : 'text-amber-400'
                          }`}
                          title={
                            withheld
                              ? 'Found gone this many times running — withheld from users'
                              : `Found gone once. Still served until ${brokenThreshold} checks in a row agree.`
                          }
                        >
                          {r.misses}× {withheld ? '' : '(suspected)'}
                        </span>
                        <span className="w-28 shrink-0 text-right text-zinc-600 tabular-nums">
                          {r.firstSeen.slice(0, 10)}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>
  )
}
