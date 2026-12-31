import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@/lib/auth'
import { isAdminEmail } from '@/lib/config'
import { pool, ensureClickedTable, getAppState } from '@/lib/db'
import { cached } from '@/lib/poolCache'
import { SERVED_DONE_AT_KEY } from '@/lib/pipeline'
import { getServedCheck } from '@/lib/servedCheck'

export const dynamic = 'force-dynamic'
export const maxDuration = 120

// WHAT THE SERVED-LINK CHECK DID, per day (UTC), for TikTok clicks that were handed one of our
// comments:
//   clicks      every click that day          links    distinct links among them
//   withComment clicks handed a comment       checked  of those, read again >= 10 min after the click
//   found       checked clicks whose served comment is on the link now (text match)
//   tooNew      not read yet, click under 10 minutes old (not due)
//   queued      not read yet, 10-30 minutes old: normal, the next check window has not reached them
//   waiting     not read yet and over 30 minutes old: overdue, the check is behind
// lagMed/lagP90: minutes from click to the read, only for clicks of the last 24 h (an older link is
// re-read by later scans, which would make the lag look longer than it was).
//
// "Not found" is not only "never posted": the comment may be deleted, hidden by TikTok, below the
// comments we could read (read_count), or reworded. It is the share of served comments we can SEE.
//
// GET ?days=7 (1..30)
const SQL = `
WITH c AS (
  SELECT (c.clicked_at AT TIME ZONE 'UTC')::date AS d, c.url, c.clicked_at,
         (c.served_comment IS NOT NULL AND btrim(c.served_comment) <> '') AS has_comment,
         (s.scanned_at IS NOT NULL AND s.scanned_at >= c.clicked_at + ($2::int * interval '1 minute')) AS checked,
         (c.clicked_at > now() - ($2::int * interval '1 minute')) AS too_new,
         (c.clicked_at > now() - (($2::int + 20) * interval '1 minute')) AS recent,
         CASE WHEN c.clicked_at > now() - interval '24 hours'
                   AND s.scanned_at >= c.clicked_at + ($2::int * interval '1 minute')
              THEN EXTRACT(EPOCH FROM (s.scanned_at - c.clicked_at)) / 60 END AS lag_min,
         CASE WHEN c.served_comment IS NOT NULL AND btrim(c.served_comment) <> ''
                   AND s.scanned_at >= c.clicked_at + ($2::int * interval '1 minute')
              THEN EXISTS (
                SELECT 1 FROM link_product_comment p
                 WHERE p.url = c.url
                   AND length(regexp_replace(lower(c.served_comment), '[^a-z0-9]+', '', 'g')) > 0
                   AND regexp_replace(lower(p.text), '[^a-z0-9]+', '', 'g') =
                       regexp_replace(lower(c.served_comment), '[^a-z0-9]+', '', 'g'))
              END AS found
    FROM clicked_link c
    LEFT JOIN link_comment_scan s ON s.url = c.url
   WHERE c.clicked_at > date_trunc('day', now() AT TIME ZONE 'UTC') - ($1::int - 1) * interval '1 day'
     AND c.platform = 'tiktok'
)
SELECT d::text AS day,
       COUNT(*)::int AS clicks,
       COUNT(DISTINCT url)::int AS links,
       COUNT(*) FILTER (WHERE has_comment)::int AS "withComment",
       COUNT(*) FILTER (WHERE has_comment AND checked)::int AS checked,
       COUNT(*) FILTER (WHERE found)::int AS found,
       COUNT(*) FILTER (WHERE has_comment AND NOT checked AND too_new)::int AS "tooNew",
       COUNT(*) FILTER (WHERE has_comment AND NOT checked AND NOT too_new AND recent)::int AS queued,
       COUNT(*) FILTER (WHERE has_comment AND NOT checked AND NOT recent)::int AS waiting,
       percentile_cont(0.5) WITHIN GROUP (ORDER BY lag_min) FILTER (WHERE has_comment AND checked) AS "lagMed",
       percentile_cont(0.9) WITHIN GROUP (ORDER BY lag_min) FILTER (WHERE has_comment AND checked) AS "lagP90"
  FROM c GROUP BY d ORDER BY d DESC`

export async function GET(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() }).catch(() => null)
  if (!isAdminEmail(session?.user?.email)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const days = Math.min(30, Math.max(1, Math.floor(Number(req.nextUrl.searchParams.get('days'))) || 7))
  try {
    const timing = await getServedCheck()
    // ?fresh=1 (the Refresh button) skips the 5-minute cache.
    const key = req.nextUrl.searchParams.get('fresh') === '1' ? `servedReport:${days}:${timing.lagMin}:${Date.now()}` : `servedReport:${days}:${timing.lagMin}`
    const days_ = await cached(key, 5 * 60_000, async () => {
      await ensureClickedTable()
      const { rows } = await pool.query(SQL, [days, timing.lagMin])
      return rows
    })
    const [doneAt, running] = await Promise.all([
      getAppState(SERVED_DONE_AT_KEY).catch(() => null),
      getAppState('pipeline_served_running').catch(() => null),
    ])
    const done = Number(doneAt)
    return NextResponse.json({
      days: days_,
      check: {
        everyMinutes: timing.everyMin,
        lagMinutes: timing.lagMin,
        lastFinishedAt: Number.isFinite(done) && done > 0 ? new Date(done).toISOString() : null,
        running: running === '1',
      },
      at: new Date().toISOString(),
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'failed' }, { status: 500 })
  }
}
