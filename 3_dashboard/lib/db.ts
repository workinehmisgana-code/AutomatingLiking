import { Pool } from 'pg'
import { cached, invalidate, TTL, watched, setWriteProbe, type Changed } from './poolCache'
import { fold, flatFold, aliasMatchesProduct } from './lookalike'
// Loaded for its side effect: this bundle's copy of the genre tables joins the
// process-wide list of added genres (see lib/genreRegistry.ts).
import './genreRegistry'
import { del } from '@vercel/blob'
import { randomBytes } from 'crypto'
import {
  clampRule,
  clampGenreShare,
  DEFAULT_GENRE,
  isPersonal,
  isBrandCom,
  retireTokens as retireTokens_,
  defaultRetireParams,
  clampRetireParams,
  minRetireFloor,
  type RetireParams,
  type RetireTable,
  DEFAULT_GENRE_MIX,
  isGenre,
  isTestEmail,
  GENRES,
  PRODUCT_GENRE,
  productsInGenre,
  VERIFY_VIDEO_URL,
  VERIFY_MIN_AGE_DAYS,
  type GenreMix,
  isTiktokProfileMisformatted,
  type BlockRules,
  clampTopList,
  topServeChances,
  isTopListRank,
  DEFAULT_TOP_LIST,
  type TopListSetting,
  COMMENT_PAY_RATE,
  REFERRAL_PAY_RATE,
  REFERRAL_SHARE,
  commentPayRateSql,
  VIDEO_PAYMENT_BIRR,
  PROMO_PAY_BIRR,
  ACCOUNT_PAY_BIRR,
  ACCOUNT_TASK_DEFAULT_DOMAIN,
  ACCOUNT_TASK_DEFAULT_PASSWORD,
  ACCOUNT_TASK_DEFAULT_RECOVERY,
  PROMO_DOWNLOAD_DAILY_LIMIT,
  CLICK_EXCLUDED_EMAILS,
  CLICK_PLATFORMS,
  type ClickPlatform,
  DEFAULT_PLATFORM_LIMIT,
  type PlatformLimit,
  PRODUCTS,
  DEACTIVATED_PRODUCTS,
  isProduct,
  platformFromUrl,
  isLlmModel,
  DEFAULT_LLM_MODEL,
  type LlmModel,
  type DateWeights,
  DEFAULT_DATE_WEIGHTS,
  normalizeDateWeights,
  COMMENT_WORD_MIN,
  RETIRE_AFTER_USERS,
  INSTAGRAM_RETIRE_AFTER_USERS,
  RETIRE_MIN_TIKTOK_YT,
  COMMENT_WORD_MAX,
  type CommentStyle,
  isCommentVoice,
  type CommentVoice,
  COMMENT_VOICES,
  normaliseMix,
  DEFAULT_COMMENT_STYLE,
  OUR_RATIO_RETIRE_DEFAULT,
  genreOfProduct,
  genreOfRow,
  clampOurRatioPct,
  genreWeights,
  withoutGenres,
  balanceGenreWeights,
} from './config'
import { isGenericTitle } from './titleFilter'
import { verifiableUrlSql } from './platformComments'
import { normalizeReferralCode, referralCodeFrom, candidateCode } from './referrals'
import { clampShare, clampPhotoPenalty } from './clusterMix'
import { getPoolGenreIndex, loadVideosJson } from './videos'
import { instagramHandleFromUrl, isInstagramUrl, lookupInstagramOwners, normHandle } from './igOwner'

const rawUrl = process.env.DATABASE_URL || ''
// Neon / most hosted Postgres require SSL; local dev usually doesn't.
const needsSSL =
  rawUrl.includes('sslmode=') || /neon\.tech|supabase|amazonaws|render\.com/.test(rawUrl)

/**
 * The connection string with any `sslmode` parameter removed.
 *
 * pg-connection-string warns on every boot that 'prefer' / 'require' /
 * 'verify-ca' are currently treated as 'verify-full' and will change meaning in
 * pg v9 — noise in the Vercel logs, and a real trap: on that upgrade a
 * `sslmode=require` URL would start demanding a verifiable certificate chain,
 * which hosted Postgres behind a proxy does not always present, and every query
 * would fail at once.
 *
 * Stripping it makes the explicit `ssl` option below the single source of truth.
 * SSL is still ON — passing an ssl object enables it — so nothing about the
 * connection changes today, and the pg v9 semantics change cannot reach us.
 */
function stripSslMode(raw: string): string {
  const re = /([?&])sslmode=[^&]*(&|$)/gi
  let out = raw
  // Looped: one global pass consumes the separator between two adjacent
  // sslmode params, so a repeated parameter would survive a single replace.
  for (let prev = ''; prev !== out; ) {
    prev = out
    out = out.replace(re, (_m, pre: string, post: string) => (post === '&' ? pre : ''))
  }
  return out
}
const url = stripSslMode(rawUrl)

// Reuse a single Pool across hot-reloads / serverless invocations.
const globalForPool = globalThis as unknown as { _pgPool?: Pool }

export const pool =
  globalForPool._pgPool ??
  new Pool({
    connectionString: url,
    ssl: needsSSL ? { rejectUnauthorized: false } : undefined,
    max: 5,
  })

if (!globalForPool._pgPool) globalForPool._pgPool = pool

// ── What the watched reads (lib/poolCache) ask before reloading a table ──────
//
// Postgres's own write counters. One row per table, so asking costs nothing
// next to the 10–135 MB the answer saves when it is "nothing was written".
setWriteProbe(async (tables) => {
  const { rows } = await pool.query<{ relname: string; ins: string; upd: string; del: string; boot: string }>(
    `SELECT relname, n_tup_ins::text AS ins, n_tup_upd::text AS upd, n_tup_del::text AS del,
            pg_postmaster_start_time()::text AS boot
       FROM pg_stat_user_tables
      WHERE schemaname = current_schema() AND relname = ANY($1::text[])`,
    [tables]
  )
  const out: Record<string, { ins: number; upd: number; del: number }> = {}
  for (const r of rows) out[r.relname] = { ins: Number(r.ins), upd: Number(r.upd), del: Number(r.del) }
  return { boot: rows[0]?.boot ?? '', tables: out }
})

// Watermarks below come from dbNow() — the database's clock, since they are
// compared with ITS timestamps, not this instance's.

/**
 * How far behind its watermark a delta re-reads. A row is stamped when its
 * statement STARTS and seen when it commits, so a slow write can surface
 * behind the mark; three minutes is far beyond any statement here, and reading
 * a row twice costs nothing — every delta below is idempotent.
 */
const DELTA_MARGIN = `interval '3 minutes'`

/** Where each watched read got to: the database time its value is complete up to. */
const watchMarks: Record<string, string> = {}

/**
 * A watched read over a table whose rows are stamped when written (`stampCol`)
 * and never deleted in the normal run of things: a full load once, then only
 * the rows written since. A delete anywhere sends it back to the full load.
 */
function watchStamped<T>(
  key: string,
  table: string,
  checkMs: number,
  loadAll: () => Promise<T>,
  /** Fold the rows written since `mark` (a timestamptz) into `prev`. */
  foldSince: (prev: T, mark: string) => Promise<void>
): Promise<T> {
  return watched(key, {
    tables: [table],
    checkMs,
    load: async () => {
      const at = await dbNow()
      void ensureDeltaIndexes()
      const v = await loadAll()
      watchMarks[key] = at
      return v
    },
    delta: async (prev: T, ch: Changed) => {
      const mark = watchMarks[key]
      if (!mark || ch[table]?.del) return null
      const at = await dbNow()
      await foldSince(prev, mark)
      watchMarks[key] = at
      return prev
    },
  })
}

// The deltas filter on the stamp column, so each wants an index on it. Made
// once, apart from the tables' own DDL and best-effort: without one a delta is
// a filtered scan — slower, still correct, and still nothing like a download.
let deltaIndexes: Promise<void> | null = null
function ensureDeltaIndexes(): Promise<void> {
  if (!deltaIndexes) {
    deltaIndexes = (async () => {
      const want: Record<string, string> = {
        blocked_link_at_idx: 'blocked_link (blocked_at)',
        link_title_at_idx: 'link_title (fetched_at)',
        link_comment_scan_at_idx: 'link_comment_scan (scanned_at)',
        link_category_at_idx: 'link_category (decided_at)',
        channel_bio_at_idx: 'channel_bio (updated_at)',
        link_stat_at_idx: 'link_stat (fetched_at)',
      }
      await ensureClickedTable()
      // Asked first: CREATE INDEX IF NOT EXISTS still takes the table's lock to
      // find out, and that would stall writers on every cold start.
      const { rows } = await pool.query<{ indexname: string }>(
        'SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND indexname = ANY($1::text[])',
        [Object.keys(want)]
      )
      const have = new Set(rows.map((r) => r.indexname))
      for (const [name, on] of Object.entries(want)) {
        if (!have.has(name)) await pool.query(`CREATE INDEX IF NOT EXISTS ${name} ON ${on}`).catch(() => {})
      }
    })().catch(() => {
      deltaIndexes = null
    })
  }
  return deltaIndexes
}

// Lazily create the per-user click-tracking table (runs once per process).
let ensured: Promise<void> | null = null

export function ensureClickedTable(): Promise<void> {
  if (!ensured) {
    ensured = pool
      .query(`
        CREATE TABLE IF NOT EXISTS clicked_link (
          id           BIGSERIAL PRIMARY KEY,
          user_id      TEXT NOT NULL,
          url          TEXT NOT NULL,
          search_query TEXT,
          platform     TEXT,
          -- The product this click was made FOR, stamped at click time. Retirement
          -- is counted per product, so this must be frozen here: reading it from
          -- the user's CURRENT product instead would silently re-attribute every
          -- past click whenever a user is moved to a different product.
          product      TEXT,
          clicked_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (user_id, url)
        );
        ALTER TABLE clicked_link ADD COLUMN IF NOT EXISTS product TEXT;
        -- The comment the server handed out for this click. Stored because it
        -- is the only record of what the user was ASKED to post: for a link
        -- where the comment never appeared, the assigned text is the evidence,
        -- and it cannot be reconstructed later from a pool that rotates daily.
        ALTER TABLE clicked_link ADD COLUMN IF NOT EXISTS served_comment TEXT;
        CREATE INDEX IF NOT EXISTS clicked_link_user_idx ON clicked_link (user_id);
        CREATE INDEX IF NOT EXISTS clicked_link_url_idx ON clicked_link (url);
        -- Per-product counting is the hot path for retirement.
        CREATE INDEX IF NOT EXISTS clicked_link_product_url_idx ON clicked_link (product, url);
        -- Lets the one-time backfill probe below be O(1); empty once it has run.
        CREATE INDEX IF NOT EXISTS clicked_link_unstamped_idx ON clicked_link (id) WHERE product IS NULL;

        -- Links users flagged as unrelated to humanizers (does NOT count toward
        -- the click/retire quota). One flag per user per link.
        CREATE TABLE IF NOT EXISTS unrelated_link (
          id          BIGSERIAL PRIMARY KEY,
          user_id     TEXT NOT NULL,
          url         TEXT NOT NULL,
          platform    TEXT,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (user_id, url)
        );
        CREATE INDEX IF NOT EXISTS unrelated_link_url_idx ON unrelated_link (url);

        -- Links the admin permanently blocked (indeed unrelated). Kept separate
        -- from videos.json so a blocked link stays hidden even if a newly uploaded
        -- list re-introduces it — filtered out at serve time, never deleted.
        CREATE TABLE IF NOT EXISTS blocked_link (
          url        TEXT PRIMARY KEY,
          blocked_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- BLOCKS ARE PER GENRE. A video judged unrelated to humanizers can be
        -- exactly what the website-builder pool wants, so a block says which
        -- genre it was decided for and only that genre's pool honours it.
        -- Every block made before this column existed was a humanizer
        -- judgement, which is what the default records.
        ALTER TABLE blocked_link ADD COLUMN IF NOT EXISTS genre TEXT NOT NULL DEFAULT 'humanizer';
        DO $$ BEGIN
          IF EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conrelid = 'blocked_link'::regclass AND contype = 'p'
               AND array_length(conkey, 1) = 1
          ) THEN
            ALTER TABLE blocked_link DROP CONSTRAINT blocked_link_pkey;
            ALTER TABLE blocked_link ADD PRIMARY KEY (url, genre);
          END IF;
        END $$;
        CREATE INDEX IF NOT EXISTS blocked_link_genre_idx ON blocked_link (genre);
        -- WHO POSTED IT, for links whose URL does not say. An Instagram post is
        -- /p/<code>/ and names nobody, and blocking removes it from the pool, so
        -- without this a blocked Instagram link can never be charged to its
        -- channel and every Instagram Active % is unknowable. Filled at block
        -- time; older rows by scripts/backfill-blocked-instagram-owners.mjs.
        -- NULL for TikTok and YouTube, whose URL already carries the handle.
        ALTER TABLE blocked_link ADD COLUMN IF NOT EXISTS account TEXT;
        CREATE INDEX IF NOT EXISTS blocked_link_account_idx ON blocked_link (account) WHERE account IS NOT NULL;
        -- WHY IT WAS BLOCKED, when something other than an admin's click did it.
        -- NULL is a hand block. 'priority_exhausted' is priority serving giving
        -- up on a link (see PriorityServe); reason_note says what was tried.
        ALTER TABLE blocked_link ADD COLUMN IF NOT EXISTS reason TEXT;
        ALTER TABLE blocked_link ADD COLUMN IF NOT EXISTS reason_note TEXT;

        -- Links the platform no longer serves: deleted, made private, or taken
        -- down. Held apart from blocked_link because they are a different fact
        -- and have a different fate — a block is a judgement we made and keep,
        -- while a broken link is a state of the world that can reverse itself
        -- when a post is unhidden or a region block lifts.
        --
        -- misses counts CONSECUTIVE dead readings. One is never enough: the
        -- same empty response comes back from a rate limit or a bad minute on
        -- TikTok's side, and condemning a live link on one reading would quietly
        -- shrink the pool.
        -- Clicks made while "serve only links with none of ours" is ON.
        --
        -- Held apart from clicked_link because it answers a different question
        -- and has a different lifetime. clicked_link is the permanent record of
        -- what a user has ever opened, and while that setting is on it is
        -- deliberately IGNORED so a link with none of ours comes back round.
        -- Without a second record a user would then be handed the same link on
        -- every fetch of the session. This is that record, and it is wiped every
        -- time the setting is switched, so each ON session starts empty.
        CREATE TABLE IF NOT EXISTS clean_session_click (
          user_id    TEXT NOT NULL,
          url        TEXT NOT NULL,
          clicked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, url)
        );

        CREATE TABLE IF NOT EXISTS broken_link (
          url          TEXT PRIMARY KEY,
          reason       TEXT NOT NULL DEFAULT '',
          misses       INT  NOT NULL DEFAULT 1,
          first_seen   TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_checked TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS broken_link_seen_idx ON broken_link (first_seen DESC);

        -- Cached video titles (fetched once from the platform, reused forever).
        CREATE TABLE IF NOT EXISTS link_title (
          url        TEXT PRIMARY KEY,
          title      TEXT NOT NULL,
          fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- Live engagement counts refreshed from TikTok's embed endpoint, kept
        -- out of videos.json so a refresh pass is a cheap upsert per batch
        -- instead of a 24 MB blob rewrite. Overlaid onto the pool at read time.
        -- Audience category per link, decided from its caption + channel bio.
        -- Kept out of videos.json for the same reason as link_stat: categorising
        -- a batch is an upsert, not a 24 MB blob rewrite.
        -- One day's comment-presence score for one user: of the links they
        -- opened that day, how many actually carry a comment from their own
        -- account. Stored per DAY so the badge can be an average over time
        -- rather than a single snapshot that a bad afternoon would ruin.
        CREATE TABLE IF NOT EXISTS comment_presence (
          user_id    TEXT NOT NULL,
          day        DATE NOT NULL,
          checked    INT  NOT NULL,
          found      INT  NOT NULL,
          -- Links we could not judge (unresolvable, or more comments than
          -- TikTok will serve). Excluded from the percentage rather than
          -- counted as a miss.
          skipped    INT  NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, day)
        );
        -- One judged link. This is the RESUME LEDGER: a user can open 160 links
        -- in a day and reading them all takes minutes, far past a serverless
        -- request, so the work has to survive being cut off part-way. Recording
        -- each link also makes a re-run idempotent — already-judged links are
        -- skipped instead of counted twice.
        CREATE TABLE IF NOT EXISTS comment_presence_link (
          user_id   TEXT NOT NULL,
          day       DATE NOT NULL,
          url       TEXT NOT NULL,
          found     BOOLEAN NOT NULL,
          judgeable BOOLEAN NOT NULL,
          checked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, day, url)
        );
        -- What the user actually wrote, and how many comments the video has.
        -- Both come free from the read that judged the link; without them the
        -- admin has only a true/false and no way to check the machine's work.
        ALTER TABLE comment_presence_link ADD COLUMN IF NOT EXISTS comment_text TEXT;
        ALTER TABLE comment_presence_link ADD COLUMN IF NOT EXISTS comment_total INT;
        CREATE INDEX IF NOT EXISTS comment_presence_link_day
          ON comment_presence_link (user_id, day);
        -- The numeric TikTok id behind a user's @handle, learned from a comment
        -- of theirs that a presence check found. TikTok returns it in the
        -- comment list and nowhere else, and it is a snowflake — so it dates
        -- the account (see lib/tiktokId). One row per user, keyed to the handle
        -- it was learned from, so changing the profile link invalidates it
        -- rather than silently dating the wrong account.
        CREATE TABLE IF NOT EXISTS tiktok_account (
          user_id    TEXT PRIMARY KEY,
          handle     TEXT NOT NULL,
          uid        TEXT NOT NULL,
          seen_at    TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- The YouTube / Reddit account a worker actually comments from, learned
        -- when a check finds the exact comment they were handed (served_comment)
        -- on a post. Nobody registers a Reddit name, and the YouTube profile link
        -- is often blank or a different channel — see lib/platformComments.
        CREATE TABLE IF NOT EXISTS platform_account (
          user_id    TEXT NOT NULL,
          platform   TEXT NOT NULL,
          handle     TEXT NOT NULL,
          seen_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, platform)
        );
        CREATE INDEX IF NOT EXISTS platform_account_handle_idx ON platform_account (platform, handle);
        -- One turn of the automatic cycle: harvest -> extract -> categorise
        -- -> recluster. app_kv only ever holds the LATEST tick, which answers
        -- "what is it doing now" and nothing about what it has done — so every
        -- cycle gets a row here and each stage folds its totals in as it
        -- finishes.
        CREATE TABLE IF NOT EXISTS pipeline_cycle (
          id          BIGSERIAL PRIMARY KEY,
          started_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          finished_at TIMESTAMPTZ,
          -- {"harvest": {...}, "extract": {...}, ...} — whatever each stage
          -- reported, kept whole rather than flattened into columns that would
          -- need a migration every time a stage learns to report something new.
          stages      JSONB NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE INDEX IF NOT EXISTS pipeline_cycle_started
          ON pipeline_cycle (started_at DESC);
        -- What the extract stage found on each link, PER CYCLE.
        --
        -- pipeline_cycle keeps totals, which cannot answer the question that
        -- matters: of the links that had none of our comments last time, how
        -- many have one now? That is a per-link comparison between two cycles,
        -- so each cycle keeps its own row per link.
        --
        -- Clusters are stored as they were AT SCAN TIME. They are relative and
        -- move when the pool changes, so reading them back later would report a
        -- link under a cluster it was not in when it was read.
        CREATE TABLE IF NOT EXISTS pipeline_scan (
          cycle_id     BIGINT NOT NULL,
          url          TEXT   NOT NULL,
          our_count    INT    NOT NULL DEFAULT 0,
          read_count   INT    NOT NULL DEFAULT 0,
          rank_cluster INT,
          date_cluster INT,
          PRIMARY KEY (cycle_id, url)
        );
        CREATE INDEX IF NOT EXISTS pipeline_scan_cycle ON pipeline_scan (cycle_id);
        -- Small named values that do not deserve a column of their own: a
        -- cursor into a long job, the summary of its last run. app_state is a
        -- single row of named columns, which is the wrong shape for anything
        -- that comes and goes with a feature.
        CREATE TABLE IF NOT EXISTS app_kv (
          key        TEXT PRIMARY KEY,
          value      TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- One press of "Extract comments": what was scanned, when, and what it
        -- found. link_comment_scan only ever holds the LATEST answer per link,
        -- so without this every re-scan erased the number it replaced and there
        -- was no way to see whether our comments were spreading or not.
        --
        -- Runs are grouped by SCOPE — the cluster selection and filters that
        -- defined the set of links. Two scopes cover different links, so their
        -- numbers are not comparable and never share a line on the graph.
        CREATE TABLE IF NOT EXISTS link_scan_run (
          id            BIGSERIAL PRIMARY KEY,
          scope_key     TEXT NOT NULL,
          scope_label   TEXT NOT NULL,
          started_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          -- Running totals, added to as each batch finishes, so a run that is
          -- stopped half way still reports what it actually read.
          links         INT NOT NULL DEFAULT 0,
          comments_read INT NOT NULL DEFAULT 0,
          ours          INT NOT NULL DEFAULT 0,
          links_with_ours INT NOT NULL DEFAULT 0,
          -- {"purifytext": 12, "humlexic": 3} — how many of each product.
          per_product   JSONB NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE INDEX IF NOT EXISTS link_scan_run_scope
          ON link_scan_run (scope_key, started_at DESC);
        -- Which links a run has already read. A press re-reads everything, so
        -- the ledger is per RUN rather than per link: it makes one run resumable
        -- across requests without making the next press skip anything.
        CREATE TABLE IF NOT EXISTS link_scan_event (
          run_id     BIGINT NOT NULL,
          url        TEXT NOT NULL,
          scanned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (run_id, url)
        );
        -- What a comment scan found on one link. Drives BOTH the serving
        -- order inside a cluster and the reply generator.
        CREATE TABLE IF NOT EXISTS link_comment_scan (
          url            TEXT PRIMARY KEY,
          scanned_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
          -- Comments we could read, and what TikTok claims exist.
          read_count     INT NOT NULL DEFAULT 0,
          total_count    INT,
          complete       BOOLEAN NOT NULL DEFAULT false,
          -- How many of OUR product comments are on the video, and how far up
          -- the highest one sits (0 = very top). NULL rank = none found.
          our_count      INT NOT NULL DEFAULT 0,
          best_rank      INT,
          -- The video's own top comment, kept even when unrelated to us: it is
          -- what the reply generator writes against.
          top_text       TEXT,
          top_user       TEXT,
          top_likes      INT
        );
        -- One of OUR product comments found on a link. Position and likes are
        -- the two things worth knowing: how visible it is, and how it landed.
        CREATE TABLE IF NOT EXISTS link_product_comment (
          url        TEXT NOT NULL,
          product    TEXT NOT NULL,
          rank       INT  NOT NULL,
          likes      INT  NOT NULL DEFAULT 0,
          username   TEXT,
          text       TEXT,
          PRIMARY KEY (url, product, rank)
        );
        CREATE INDEX IF NOT EXISTS link_product_comment_url ON link_product_comment (url);
        -- WHEN THE COMMENT WAS POSTED, from TikTok's own create_time rather than
        -- from our clock. Every other date on this data is when a scan happened
        -- to run, so "comments from the last 30 days" could only ever mean "links
        -- we looked at in the last 30 days" — a different question, and the wrong
        -- one. Null on every row written before this existed; a re-extract fills
        -- it with the real date, because the date comes from TikTok and not from
        -- the moment we asked.
        ALTER TABLE link_product_comment ADD COLUMN IF NOT EXISTS posted_at TIMESTAMPTZ;
        CREATE INDEX IF NOT EXISTS link_product_comment_posted
          ON link_product_comment (posted_at);
        -- A reply we generated for a video's top comment, recommending one of
        -- our products in the context of what that comment actually says.
        CREATE TABLE IF NOT EXISTS comment_reply_draft (
          id           BIGSERIAL PRIMARY KEY,
          url          TEXT NOT NULL,
          top_text     TEXT NOT NULL,
          top_user     TEXT,
          product      TEXT NOT NULL,
          reply        TEXT NOT NULL,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
          used         BOOLEAN NOT NULL DEFAULT false
        );
        CREATE INDEX IF NOT EXISTS comment_reply_draft_url ON comment_reply_draft (url);
        -- Top comments judged NOT about humanizers or AI detection. Recorded so
        -- they are never re-sent to the model: without this every run would pay
        -- for the same verdict again on the same thousands of comments.
        CREATE TABLE IF NOT EXISTS comment_reply_skip (
          url        TEXT PRIMARY KEY,
          top_text   TEXT,
          reason     TEXT NOT NULL DEFAULT 'unrelated',
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS link_category (
          url        TEXT PRIMARY KEY,
          category   TEXT NOT NULL,
          decided_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- A channel's bio, keyed by handle. verify_link stores the bio per LINK,
        -- but merging into the pool drops it, so a merged link has no bio to be
        -- categorised from. A bio describes the CHANNEL, so one row per handle
        -- serves every link that channel ever posts.
        CREATE TABLE IF NOT EXISTS channel_bio (
          handle     TEXT PRIMARY KEY,
          bio        TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE TABLE IF NOT EXISTS link_stat (
          url         TEXT PRIMARY KEY,
          heart_count BIGINT,
          view_count  BIGINT,
          fetched_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- TikTok photo-mode posts (image carousels) are served under /video/<id>
        -- in search results and only become /photo/<id> in the browser, so the
        -- URL cannot identify them. The counts refresh reads it for free.
        ALTER TABLE link_stat ADD COLUMN IF NOT EXISTS is_photo BOOLEAN;
        -- The video's length in seconds, read from the same TikTok page as the
        -- counts. NULL = not read yet, and for photo posts (they have none).
        ALTER TABLE link_stat ADD COLUMN IF NOT EXISTS duration_sec INT;
      `)
      .then(() => undefined)
      .catch((e) => {
        // Reset so a transient failure can be retried on the next call.
        ensured = null
        throw e
      })
  }
  return ensured
}

export async function getClickedUrls(userId: string): Promise<string[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    'SELECT url FROM clicked_link WHERE user_id = $1',
    [userId]
  )
  return rows.map((r) => r.url)
}

export interface UserClick {
  url: string
  platform: string | null
  search_query: string | null
  clicked_at: string
}

// ── TikTok comment verification (weekly validity) ────────────────────────────
// A local Playwright checker opens each user's submitted TikTok sample link,
// reads the comments, and if the user's own @username is present marks them
// valid for 7 days. Validity is stored here; the dashboard shows the badge.
let ensuredValidity: Promise<void> | null = null

export function ensureValidityTable(): Promise<void> {
  if (!ensuredValidity) {
    ensuredValidity = pool
      .query(`
        CREATE TABLE IF NOT EXISTS user_validity (
          user_id     TEXT PRIMARY KEY,
          valid_until TIMESTAMPTZ,
          checked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredValidity = null
        throw e
      })
  }
  return ensuredValidity
}

// Mark a user valid for `days` from now (the check day). Used when the checker
// finds the user's username among a sample video's comments.
export async function setUserValid(userId: string, days: number): Promise<void> {
  await ensureValidityTable()
  await pool.query(
    `INSERT INTO user_validity (user_id, valid_until, checked_at)
     VALUES ($1, now() + ($2::text || ' days')::interval, now())
     ON CONFLICT (user_id) DO UPDATE SET
       valid_until = now() + ($2::text || ' days')::interval,
       checked_at  = now()`,
    [userId, String(Math.max(1, Math.floor(days)))]
  )
}

// Mark a user UNVERIFIED after a check that did NOT find their account. We KEEP a
// row (valid_until = NULL, checked_at = now) rather than deleting it, so the
// dashboard can tell "checked but account not found" (→ ⚠ warning) apart from
// "never checked yet".
export async function clearUserValidity(userId: string): Promise<void> {
  await ensureValidityTable()
  await pool.query(
    `INSERT INTO user_validity (user_id, valid_until, checked_at)
     VALUES ($1, NULL, now())
     ON CONFLICT (user_id) DO UPDATE SET valid_until = NULL, checked_at = now()`,
    [userId]
  )
}

// Fully remove a user's validity row (back to the "never checked" state).
export async function deleteUserValidity(userId: string): Promise<void> {
  await ensureValidityTable()
  await pool.query('DELETE FROM user_validity WHERE user_id = $1', [userId])
}

/**
 * Can this user work yet?
 *
 * True once a check has found their TikTok username among the verification
 * video's commenters and that result has not expired. Everyone else is held at
 * the gate — this is the single source of truth for it, used by the web
 * dashboard, the app's link feed and both click endpoints.
 */
export async function isUserVerified(userId: string): Promise<boolean> {
  await ensureValidityTable()
  const { rows } = await pool.query<{ ok: boolean }>(
    `SELECT (valid_until IS NOT NULL AND valid_until > now()) AS ok
       FROM user_validity WHERE user_id = $1`,
    [userId]
  )
  return rows[0]?.ok === true
}

/** validUntil + checkedAt for one user, for the "we checked and…" message. */
export async function getUserValidity(
  userId: string
): Promise<{ validUntil: string | null; checkedAt: string | null }> {
  await ensureValidityTable()
  const { rows } = await pool.query<{ valid_until: string | null; checked_at: string | null }>(
    'SELECT valid_until, checked_at FROM user_validity WHERE user_id = $1',
    [userId]
  )
  const r = rows[0]
  return {
    validUntil: r?.valid_until ? new Date(r.valid_until).toISOString() : null,
    checkedAt: r?.checked_at ? new Date(r.checked_at).toISOString() : null,
  }
}

// user_id → { validUntil (ISO or null), checkedAt (ISO) } for everyone who has a
// validity row. A row with validUntil === null means "checked, account not found".
export async function getAllUserValidity(): Promise<
  Record<string, { validUntil: string | null; checkedAt: string | null }>
> {
  await ensureValidityTable()
  const { rows } = await pool.query<{ user_id: string; valid_until: Date | null; checked_at: Date | null }>(
    'SELECT user_id, valid_until, checked_at FROM user_validity'
  )
  const out: Record<string, { validUntil: string | null; checkedAt: string | null }> = {}
  for (const r of rows)
    out[r.user_id] = {
      validUntil: r.valid_until ? new Date(r.valid_until).toISOString() : null,
      checkedAt: r.checked_at ? new Date(r.checked_at).toISOString() : null,
    }
  return out
}

// The list the local checker pulls: each user's TikTok profile URL plus the
// TikTok sample links they submitted while reporting (last 14 days). The API
// route derives the @username from tiktok_url.
export async function getTiktokVerifyList(): Promise<
  { userId: string; name: string; tiktokUrl: string; sampleUrls: string[] }[]
> {
  await Promise.all([ensureUserProfileTable(), ensureClickedTable()])
  const { rows } = await pool.query<{
    user_id: string; tiktok_url: string; sample_urls: string[] | null
    profile_name: string | null; auth_name: string | null; email: string | null
  }>(
    `SELECT p.user_id, p.tiktok_url, p.name AS profile_name, u.name AS auth_name, u.email,
            array_agg(DISTINCT cs.sample_url)
              FILTER (WHERE cs.sample_url IS NOT NULL AND cs.sample_url <> ''
                        AND cs.sample_url ILIKE '%tiktok.com%') AS sample_urls
       FROM user_profile p
       LEFT JOIN "user" u ON u.id = p.user_id
       LEFT JOIN commented_submission cs
              ON cs.user_id = p.user_id
             AND cs.platform = 'tiktok'
             AND cs.submitted_at >= now() - interval '14 days'
      WHERE p.tiktok_url IS NOT NULL AND p.tiktok_url <> ''
      GROUP BY p.user_id, p.tiktok_url, p.name, u.name, u.email`
  )
  return rows
    .map((r) => ({
      userId: r.user_id,
      name: r.profile_name || r.auth_name || r.email || '',
      tiktokUrl: r.tiktok_url,
      sampleUrls: r.sample_urls ?? [],
    }))
    .filter((r) => r.sampleUrls.length > 0)
}

// ── How fast each user moves to the next link ────────────────────────────────
//
// The gap between two consecutive links SERVED to one user — how long they spend
// on a link before tapping Next. Kept as a running sum per user per day
// (Addis Ababa days, like pay), so the daily average is total_ms / gaps and no
// query ever has to walk clicked_link to work it out.
//
// THE GAP. The app measures it on the phone (tap to tap) and sends gap_ms with
// the click; an older app sends nothing, and the server's own time since this
// user's last served link is used instead.
//
// A BREAK IS NOT A GAP. A user who stops for lunch would otherwise drag the
// average up by an hour; anything over LINK_PACE_BREAK_MS is counted as a break
// and left out of the average.

export const LINK_PACE_BREAK_MS = 20 * 60_000
const LINK_PACE_TZ = 'Africa/Addis_Ababa'

let paceEnsured: Promise<void> | null = null
function ensureLinkPaceTables(): Promise<void> {
  if (!paceEnsured) {
    paceEnsured = pool
      .query(`
        CREATE TABLE IF NOT EXISTS link_pace_last (
          user_id   TEXT PRIMARY KEY,
          served_at TIMESTAMPTZ NOT NULL
        );
        CREATE TABLE IF NOT EXISTS link_pace_daily (
          user_id    TEXT NOT NULL,
          day        DATE NOT NULL,
          -- Gaps that went into the average, and their total.
          gaps       INTEGER NOT NULL DEFAULT 0,
          total_ms   BIGINT NOT NULL DEFAULT 0,
          min_ms     BIGINT,
          max_ms     BIGINT,
          -- Gaps longer than LINK_PACE_BREAK_MS, kept out of the average.
          breaks     INTEGER NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, day)
        );
      `)
      .then(() => undefined)
      .catch((e) => {
        paceEnsured = null
        throw e
      })
  }
  return paceEnsured
}

/**
 * Note one link served to this user. `clientGapMs` is the phone's own tap-to-tap
 * time, when the app sent one. Returns the gap that was counted (null for the
 * user's first link ever, or a break).
 */
export async function recordLinkPace(userId: string, clientGapMs: number | null): Promise<number | null> {
  await ensureLinkPaceTables()
  // The previous served time, read and replaced in one statement: the subquery
  // in RETURNING sees the row as it was before this statement.
  const { rows } = await pool.query<{ prev_ms: string | null }>(
    `INSERT INTO link_pace_last AS l (user_id, served_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET served_at = now()
     RETURNING (SELECT (extract(epoch FROM now() - p.served_at) * 1000)::bigint
                  FROM link_pace_last p WHERE p.user_id = $1) AS prev_ms`,
    [userId]
  )
  const serverGap = rows[0]?.prev_ms == null ? null : Number(rows[0].prev_ms)
  const valid = (g: number | null): g is number => g !== null && Number.isFinite(g) && g > 0
  const gap = valid(clientGapMs) ? Math.round(clientGapMs) : valid(serverGap) ? serverGap : null
  if (gap === null) return null
  const isBreak = gap > LINK_PACE_BREAK_MS
  await pool.query(
    `INSERT INTO link_pace_daily (user_id, day, gaps, total_ms, min_ms, max_ms, breaks)
     VALUES ($1, (now() AT TIME ZONE $2)::date, $3, $4, $5, $5, $6)
     ON CONFLICT (user_id, day) DO UPDATE SET
       gaps     = link_pace_daily.gaps + EXCLUDED.gaps,
       total_ms = link_pace_daily.total_ms + EXCLUDED.total_ms,
       min_ms   = LEAST(link_pace_daily.min_ms, EXCLUDED.min_ms),
       max_ms   = GREATEST(link_pace_daily.max_ms, EXCLUDED.max_ms),
       breaks   = link_pace_daily.breaks + EXCLUDED.breaks,
       updated_at = now()`,
    [userId, LINK_PACE_TZ, isBreak ? 0 : 1, isBreak ? 0 : gap, isBreak ? null : gap, isBreak ? 1 : 0]
  )
  return isBreak ? null : gap
}

export interface LinkPaceDay {
  day: string
  /** Average seconds between consecutive links that day (breaks left out). */
  avgSec: number | null
  gaps: number
  minSec: number | null
  maxSec: number | null
  breaks: number
}

/** One user's daily averages, newest day first. */
export async function getUserLinkPace(userId: string, days = 30): Promise<LinkPaceDay[]> {
  await ensureLinkPaceTables()
  const { rows } = await pool.query<{
    day: string; gaps: number; total_ms: string; min_ms: string | null; max_ms: string | null; breaks: number
  }>(
    `SELECT day::text AS day, gaps, total_ms, min_ms, max_ms, breaks
       FROM link_pace_daily WHERE user_id = $1 ORDER BY day DESC LIMIT $2`,
    [userId, days]
  )
  const sec = (ms: string | number | null) => (ms == null ? null : Math.round(Number(ms) / 100) / 10)
  return rows.map((r) => ({
    day: r.day,
    avgSec: r.gaps > 0 ? sec(Number(r.total_ms) / r.gaps) : null,
    gaps: r.gaps,
    minSec: sec(r.min_ms),
    maxSec: sec(r.max_ms),
    breaks: r.breaks,
  }))
}

// Every link a user has clicked (opened), newest first — for the admin viewer.
export async function getUserClicks(
  userId: string,
  /** One genre's products (the admin's switch); every click when omitted. */
  products?: string[]
): Promise<UserClick[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{
    url: string
    platform: string | null
    search_query: string | null
    clicked_at: Date
  }>(
    `SELECT url, platform, search_query, clicked_at
       FROM clicked_link
      WHERE user_id = $1 AND ($2::text[] IS NULL OR product = ANY($2::text[]))
      ORDER BY clicked_at DESC`,
    [userId, products?.length ? products : null]
  )
  return rows.map((r) => ({
    url: r.url,
    platform: r.platform,
    search_query: r.search_query,
    clicked_at: r.clicked_at ? new Date(r.clicked_at).toISOString() : '',
  }))
}

// Remove EVERY click this user made — each link they clicked regains one click of
// quota (its distinct-user count drops by one). Used to undo an unverified user's
// clicks so their (unverified) engagement doesn't retire links. Returns rows removed.
export async function removeAllUserClicks(userId: string): Promise<number> {
  await ensureClickedTable()
  const { rowCount } = await pool.query('DELETE FROM clicked_link WHERE user_id = $1', [userId])
  return rowCount ?? 0
}

// ── Verify-links staging list ────────────────────────────────────────────────
// Channel-scraped links (from scrape_channels.py) that must be verified before
// they join the main pool. Independent of videos.json. Has no search rank — when
// merged they cluster by posted date only (date_only flag on the merged rows).
let ensuredVerifyLinks: Promise<void> | null = null

export function ensureVerifyLinkTable(): Promise<void> {
  if (!ensuredVerifyLinks) {
    ensuredVerifyLinks = pool
      .query(`
        CREATE TABLE IF NOT EXISTS verify_link (
          url           TEXT PRIMARY KEY,
          account       TEXT,
          platform      TEXT NOT NULL DEFAULT 'tiktok',
          view_count    BIGINT DEFAULT 0,
          heart_count   BIGINT DEFAULT 0,
          comment_count BIGINT DEFAULT 0,
          share_count   BIGINT DEFAULT 0,
          posted_date   TEXT,
          title         TEXT,
          -- The CHANNEL's bio, stamped on each of its links by the scraper. Shown
          -- in the verify table so a link can be judged without opening it.
          bio           TEXT,
          added_at      TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE verify_link ADD COLUMN IF NOT EXISTS bio TEXT;
        -- WHICH GENRE'S POOL A STAGED LINK IS FOR.
        --
        -- Staging used to be humanizer-only by assumption, and the merge stamped
        -- DEFAULT_GENRE on everything it wrote. That is wrong the moment a
        -- channel is added for cocodly: its videos would be verified, merged,
        -- and then filed in the humanizer pool where only humanizer comments are
        -- ever served on them.
        --
        -- NULL reads as DEFAULT_GENRE, the same convention the pool uses, so
        -- every row staged before this stays correct without being rewritten.
        ALTER TABLE verify_link ADD COLUMN IF NOT EXISTS genre TEXT;
        -- A link from a KEYWORD SEARCH (the Control Center upload) that the
        -- title check judged unrelated: staged here instead of going straight
        -- into the pool. It keeps its keyword and rank, so verifying it by hand
        -- puts it in the SEARCH clusters, not the posted-date ones. 0/NULL is a
        -- channel-harvested link, which merges date-only as before.
        ALTER TABLE verify_link ADD COLUMN IF NOT EXISTS search_query TEXT;
        ALTER TABLE verify_link ADD COLUMN IF NOT EXISTS search_rank INT;
        -- A hand-added channel belongs to a genre, and its videos inherit it.
        -- This is where the genre of a staged link actually comes from: nobody
        -- types it per link, they type it once per channel.
        ALTER TABLE extra_channel ADD COLUMN IF NOT EXISTS genre TEXT;

        -- Channels somebody asked for by hand, which no link in the pool names.
        --
        -- Every other channel we know about is INFERRED from links we already
        -- hold, so a channel we have never scraped cannot be reached: it is not
        -- in the ranking, so the extract pass never visits it, so it never gets
        -- links, so it is never in the ranking. This table is the way in.
        --
        -- Keyed by SITE AND HANDLE, the same key the ranking uses: 98 of our
        -- handles exist on more than one site, and adding @x on Instagram must
        -- not silently mean @x on TikTok.
        CREATE TABLE IF NOT EXISTS extra_channel (
          site     TEXT NOT NULL,
          handle   TEXT NOT NULL,
          -- Why it was added. Free text, shown in the table; a channel nobody
          -- remembers adding is a channel nobody dares remove.
          note     TEXT,
          added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (site, handle)
        );
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredVerifyLinks = null
        throw e
      })
  }
  return ensuredVerifyLinks
}

// ── Channels added by hand ───────────────────────────────────────────────────
//
// See the extra_channel comment in the schema above for why this exists. In
// short: every other channel is inferred from links we already hold, so there
// was no way to start scraping one we had never seen.

export interface ExtraChannel {
  site: string
  handle: string
  note: string | null
  /** Which genre its videos join when merged. Never '' - see the column. */
  genre: string
  addedAt: string
}

/**
 * Add a channel by hand.
 *
 * Adding one twice keeps the first note and UPDATES the genre: re-adding is how
 * somebody corrects a channel filed under the wrong one, and the old DO NOTHING
 * made that impossible from the page.
 */
export async function addExtraChannel(
  site: string,
  handle: string,
  note: string,
  genre: string = DEFAULT_GENRE
): Promise<boolean> {
  await ensureVerifyLinkTable()
  const g = isGenre(genre) ? genre : DEFAULT_GENRE
  const { rowCount } = await pool.query(
    `INSERT INTO extra_channel (site, handle, note, genre) VALUES ($1, $2, $3, $4)
     -- DO UPDATE on the genre, not DO NOTHING. Re-adding a channel is how
     -- somebody corrects a mistake, and refusing silently would leave it filed
     -- under the wrong genre with no way to say so from the page.
     ON CONFLICT (site, handle) DO UPDATE SET genre = EXCLUDED.genre`,
    [site, handle.replace(/^@/, '').trim().toLowerCase(), note.trim() || null, g]
  )
  return (rowCount ?? 0) > 0
}

/**
 * Forget a hand-added channel.
 *
 * Only removes the ROW. Links already scraped from it stay in the pool and keep
 * being served, and the channel keeps appearing in the ranking on their
 * strength — which is right: removing it here says "stop treating this as one
 * I asked for", not "throw away the work".
 */
export async function removeExtraChannel(site: string, handle: string): Promise<boolean> {
  await ensureVerifyLinkTable()
  const { rowCount } = await pool.query(
    'DELETE FROM extra_channel WHERE site = $1 AND handle = $2',
    [site, handle.replace(/^@/, '').trim().toLowerCase()]
  )
  return (rowCount ?? 0) > 0
}

/** Every hand-added channel, newest first. */
export async function getExtraChannels(): Promise<ExtraChannel[]> {
  await ensureVerifyLinkTable()
  const { rows } = await pool.query<{
    site: string
    handle: string
    note: string | null
    genre: string | null
    added_at: Date
  }>('SELECT site, handle, note, genre, added_at FROM extra_channel ORDER BY added_at DESC')
  return rows.map((r) => ({
    site: r.site,
    handle: r.handle,
    note: r.note,
    genre: isGenre(r.genre) ? r.genre : DEFAULT_GENRE,
    addedAt: new Date(r.added_at).toISOString(),
  }))
}

export interface VerifyLinkRow {
  url: string
  account: string | null
  platform: string
  /** Which genre's pool this will join when merged. Never ''. */
  genre: string
  view_count: number
  heart_count: number
  comment_count: number
  share_count: number
  posted_date: string | null
  title: string | null
  bio: string | null
  /** The keyword it was found under, for a link staged from a search upload. */
  search_query: string | null
  /** Its place in that search; 0 for a channel-harvested link. */
  search_rank: number
}

type RawVerifyRow = {
  url?: unknown; account?: unknown; view_count?: unknown; heart_count?: unknown
  comment_count?: unknown; share_count?: unknown; posted_date?: unknown; title?: unknown
  bio?: unknown; genre?: unknown; search_query?: unknown; search_rank?: unknown
}

// Bulk upsert uploaded rows (the client sends chunks). Returns rows written.
// Upsert channel-scraped links into the verify staging list. A URL that is
// already staged is UPDATED rather than inserted twice: its view/heart/comment/
// share counts are refreshed from the new upload, but only with a valid positive
// value — a scrape that momentarily returned 0 (or a blank title/date) never
// wipes a real value already stored.
export async function saveVerifyLinks(rows: RawVerifyRow[]): Promise<number> {
  const clean = rows
    .map((r) => ({
      url: String(r?.url ?? '').trim(),
      account: r?.account != null ? String(r.account).slice(0, 120) : null,
      view_count: Number(r?.view_count) || 0,
      heart_count: Number(r?.heart_count) || 0,
      comment_count: Number(r?.comment_count) || 0,
      share_count: Number(r?.share_count) || 0,
      posted_date: r?.posted_date != null ? String(r.posted_date).slice(0, 60) : null,
      title: r?.title != null ? String(r.title).slice(0, 500) : null,
      bio: r?.bio != null ? String(r.bio).slice(0, 500) : null,
      genre: isGenre(r?.genre) ? r.genre : DEFAULT_GENRE,
      search_query: r?.search_query != null ? String(r.search_query).slice(0, 200) : null,
      search_rank: Math.max(0, Math.trunc(Number(r?.search_rank) || 0)),
    }))
    .filter((r) => r.url.startsWith('http'))
  if (clean.length === 0) return 0
  await ensureVerifyLinkTable()
  const { rowCount } = await pool.query(
    `INSERT INTO verify_link (url, account, platform, view_count, heart_count, comment_count, share_count, posted_date, title, bio, genre, search_query, search_rank)
     SELECT * FROM unnest($1::text[], $2::text[], $10::text[], $3::bigint[], $4::bigint[], $5::bigint[], $6::bigint[], $7::text[], $8::text[], $9::text[], $11::text[], $12::text[], $13::int[])
     ON CONFLICT (url) DO UPDATE SET
       account       = COALESCE(NULLIF(EXCLUDED.account, ''), verify_link.account),
       platform      = EXCLUDED.platform,
       view_count    = CASE WHEN EXCLUDED.view_count    > 0 THEN EXCLUDED.view_count    ELSE verify_link.view_count    END,
       heart_count   = CASE WHEN EXCLUDED.heart_count   > 0 THEN EXCLUDED.heart_count   ELSE verify_link.heart_count   END,
       comment_count = CASE WHEN EXCLUDED.comment_count > 0 THEN EXCLUDED.comment_count ELSE verify_link.comment_count END,
       share_count   = CASE WHEN EXCLUDED.share_count   > 0 THEN EXCLUDED.share_count   ELSE verify_link.share_count   END,
       posted_date   = COALESCE(NULLIF(EXCLUDED.posted_date, ''), verify_link.posted_date),
       title         = COALESCE(NULLIF(EXCLUDED.title, ''), verify_link.title),
       bio           = COALESCE(NULLIF(EXCLUDED.bio, ''), verify_link.bio),
       -- Set, never cleared: a re-stage that did not say which genre must not
       -- blank one that is already right.
       genre         = COALESCE(NULLIF(EXCLUDED.genre, ''), verify_link.genre),
       -- A search upload's keyword and rank; a channel re-stage (no rank) keeps them.
       search_query  = CASE WHEN EXCLUDED.search_rank > 0 THEN EXCLUDED.search_query ELSE verify_link.search_query END,
       search_rank   = CASE WHEN EXCLUDED.search_rank > 0 THEN EXCLUDED.search_rank ELSE verify_link.search_rank END`,
    [
      clean.map((r) => r.url), clean.map((r) => r.account),
      clean.map((r) => r.view_count), clean.map((r) => r.heart_count),
      clean.map((r) => r.comment_count), clean.map((r) => r.share_count),
      clean.map((r) => r.posted_date), clean.map((r) => r.title),
      clean.map((r) => r.bio),
      clean.map((r) => platformFromUrl(r.url)),
      clean.map((r) => r.genre),
      clean.map((r) => r.search_query),
      clean.map((r) => r.search_rank),
    ]
  )
  return rowCount ?? 0
}

function mapVerifyRow(r: Record<string, unknown>): VerifyLinkRow {
  return {
    url: String(r.url),
    account: r.account != null ? String(r.account) : null,
    platform: String(r.platform ?? 'tiktok'),
    genre: isGenre(r.genre) ? r.genre : DEFAULT_GENRE,
    view_count: Number(r.view_count) || 0,
    heart_count: Number(r.heart_count) || 0,
    comment_count: Number(r.comment_count) || 0,
    share_count: Number(r.share_count) || 0,
    posted_date: r.posted_date != null ? String(r.posted_date) : null,
    title: r.title != null ? String(r.title) : null,
    bio: r.bio != null ? String(r.bio) : null,
    search_query: r.search_query != null ? String(r.search_query) : null,
    search_rank: Number(r.search_rank) || 0,
  }
}

// Whether a page of verify links is restricted by title presence.
//   'all'  — every link
//   'has'  — only links that have a title (filters OUT the untitled ones)
//   'none' — only links with no title yet
export type TitleFilter = 'all' | 'has' | 'none'

// Build the WHERE predicate for a page of verify links, plus its parameters.
//
// A "title" counts as present only when it is non-null AND not blank, so CSV rows
// with an empty title column read as untitled rather than titled-with-''. The
// channel filter is matched case-insensitively and de-duplicated, mirroring the
// channel picker that produces it.
//
// Returned as a bare predicate (not "WHERE …") because the count query embeds it
// inside COUNT(*) FILTER (WHERE …).
/**
 * The platform of a verify row, IN SQL, read from its URL.
 *
 * Deliberately not the stored `platform` column. That column is whatever the
 * uploader or scraper put there, and it has been wrong before — 504 pool rows
 * were Instagram links labelled tiktok, which is how Instagram links ended up
 * in the rank clusters. The URL is the only thing that cannot be mislabelled.
 *
 * Mirrors platformFromUrl() in lib/config.ts, rule for rule, including
 * "anything unrecognised is tiktok" — so the filter buckets a row exactly where
 * the rest of the app does.
 */
const VERIFY_PLATFORM_SQL = `
  CASE
    WHEN lower(url) LIKE '%instagram.com%' THEN 'instagram'
    WHEN lower(url) LIKE '%youtube.com%' OR lower(url) LIKE '%youtu.be%'
      THEN CASE WHEN lower(url) LIKE '%/shorts/%' THEN 'youtube_shorts'
                ELSE 'youtube_videos' END
    WHEN lower(url) LIKE '%reddit.com%' THEN 'reddit'
    ELSE 'tiktok'
  END`

function verifyWhere(
  filter: TitleFilter,
  accounts: string[],
  platform = '',
  genre = ''
): { predicate: string; params: unknown[] } {
  const conds: string[] = []
  const params: unknown[] = []
  if (filter === 'has') conds.push("title IS NOT NULL AND btrim(title) <> ''")
  else if (filter === 'none') conds.push("(title IS NULL OR btrim(title) = '')")

  const plat = String(platform ?? '').trim()
  if (plat) {
    params.push(plat)
    conds.push(`${VERIFY_PLATFORM_SQL} = $${params.length}`)
  }

  // COALESCED, not compared raw. Links staged before the column existed hold
  // NULL and belong to the default genre — the same reading mapVerifyRow
  // gives them — so filtering on 'humanizer' has to find them or the filter
  // hides most of the list.
  const gen = String(genre ?? '').trim()
  if (gen) {
    params.push(gen)
    conds.push(`COALESCE(NULLIF(genre, ''), '${DEFAULT_GENRE}') = $${params.length}`)
  }

  const accs = Array.from(
    new Set(accounts.map((a) => String(a ?? '').trim().toLowerCase()).filter(Boolean))
  )
  if (accs.length > 0) {
    params.push(accs)
    conds.push(`lower(account) = ANY($${params.length}::text[])`)
  }
  return { predicate: conds.length ? conds.join(' AND ') : 'TRUE', params }
}

export async function getVerifyLinks(
  limit: number,
  offset: number,
  filter: TitleFilter = 'all',
  accounts: string[] = [],
  platform = '',
  genre = ''
): Promise<{ rows: VerifyLinkRow[]; total: number; totalAll: number }> {
  await ensureVerifyLinkTable()
  const { predicate, params } = verifyWhere(filter, accounts, platform, genre)
  const [pageRes, cntRes] = await Promise.all([
    pool.query(
      // GROUPED BY CHANNEL. A channel is judged as a whole — from its bio and
      // what it posts — so its links have to arrive together instead of being
      // interleaved with everyone else's by upload time.
      //
      // Channels are ordered by when their FIRST link was staged, not
      // alphabetically: that keeps the list in the order the uploads arrived,
      // which is the order the admin is working through, while still putting
      // each channel's links in one run. A channel wider than a page continues
      // onto the next one under the same heading.
      `SELECT url, account, platform, genre, view_count, heart_count, comment_count, share_count, posted_date, title, bio, search_query, search_rank
         FROM (
           SELECT *, min(added_at) OVER (PARTITION BY lower(coalesce(account, ''))) AS chan_first
             FROM verify_link WHERE ${predicate}
         ) t
        ORDER BY chan_first, lower(coalesce(account, '')), added_at, url
        LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset]
    ),
    // One row per filter state: the filtered count drives the pager, the
    // unfiltered one keeps "Clean the WHOLE list" honest while a filter is on.
    pool.query<{ n: number; total_all: number }>(
      `SELECT (COUNT(*) FILTER (WHERE ${predicate}))::int AS n,
              COUNT(*)::int AS total_all
         FROM verify_link`,
      params
    ),
  ])
  const c = cntRes.rows[0]
  return { rows: pageRes.rows.map(mapVerifyRow), total: c?.n ?? 0, totalAll: c?.total_all ?? 0 }
}

export async function getVerifyLinksByUrls(urls: string[]): Promise<VerifyLinkRow[]> {
  if (urls.length === 0) return []
  await ensureVerifyLinkTable()
  const { rows } = await pool.query(
    `SELECT url, account, platform, genre, view_count, heart_count, comment_count, share_count, posted_date, title, bio, search_query, search_rank
       FROM verify_link WHERE url = ANY($1::text[])`,
    [urls]
  )
  return rows.map(mapVerifyRow)
}

/**
 * How many verify links each platform holds, by URL.
 *
 * Counted rather than assumed so the filter can show the numbers: a dropdown
 * offering Instagram when there are no Instagram links is a filter that
 * silently empties the page.
 */
export async function getVerifyPlatformCounts(genre = ''): Promise<Record<string, number>> {
  await ensureVerifyLinkTable()
  // COUNTED IN THE GENRE THE TABLE SHOWS. Counted across every genre, the
  // dropdown offered TikTok (286,484) on a Humanizer page with no rows at all —
  // the links were real, just staged under other genres.
  const { rows } = genre
    ? await pool.query<{ p: string; n: number }>(
        `SELECT ${VERIFY_PLATFORM_SQL} AS p, COUNT(*)::int AS n FROM verify_link
          WHERE COALESCE(NULLIF(genre, ''), '${DEFAULT_GENRE}') = $1 GROUP BY 1`,
        [genre]
      )
    : await pool.query<{ p: string; n: number }>(
        `SELECT ${VERIFY_PLATFORM_SQL} AS p, COUNT(*)::int AS n FROM verify_link GROUP BY 1`
      )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.p] = r.n
  return out
}

/**
 * How many verify links each genre holds.
 *
 * Same reason as the platform counts: the dropdown shows the numbers, so an
 * option that would empty the page says so before it is picked. NULL counts as
 * the default genre, matching both mapVerifyRow and the filter predicate — a
 * link staged before the column existed is a humanizer link, not a link with no
 * genre.
 */
export async function getVerifyGenreCounts(): Promise<Record<string, number>> {
  await ensureVerifyLinkTable()
  const { rows } = await pool.query<{ g: string; n: number }>(
    `SELECT COALESCE(NULLIF(genre, ''), '${DEFAULT_GENRE}') AS g, COUNT(*)::int AS n
       FROM verify_link GROUP BY 1`
  )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.g] = r.n
  return out
}

/** Distinct channels in the verify list, with how many links each still has. */
export async function getVerifyAccounts(
  /** Only links staged in this genre; every genre when omitted. */
  genre?: string
): Promise<{ account: string; platform: string; n: number }[]> {
  await ensureVerifyLinkTable()
  const g = genre && isGenre(genre) ? genre : null
  const { rows } = await pool.query<{ account: string; platform: string; n: number }>(
    `SELECT account, MIN(platform) AS platform, COUNT(*)::int AS n
       FROM verify_link
      WHERE account IS NOT NULL AND btrim(account) <> ''
        AND ($1::text IS NULL OR COALESCE(NULLIF(genre, ''), '${DEFAULT_GENRE}') = $1::text)
      GROUP BY account
      ORDER BY n DESC, account`,
    [g]
  )
  return rows.map((r) => ({ account: r.account, platform: r.platform || 'tiktok', n: r.n }))
}

/** Every verify link belonging to one channel — the whole channel, not one page. */
export async function getVerifyLinksByAccount(account: string): Promise<VerifyLinkRow[]> {
  return getVerifyLinksByAccounts([account])
}

/**
 * Every verify link belonging to ANY of these channels, across all pages.
 *
 * One query for the whole selection rather than one per channel: merging a
 * search's worth of channels is the point of multi-select, and N round trips
 * would make a 40-channel merge crawl.
 */
export async function getVerifyLinksByAccounts(accounts: string[]): Promise<VerifyLinkRow[]> {
  const clean = Array.from(
    new Set(accounts.map((a) => String(a ?? '').trim().toLowerCase()).filter(Boolean))
  )
  if (clean.length === 0) return []
  await ensureVerifyLinkTable()
  const { rows } = await pool.query(
    `SELECT url, account, platform, genre, view_count, heart_count, comment_count, share_count, posted_date, title, bio, search_query, search_rank
       FROM verify_link WHERE lower(account) = ANY($1::text[])`,
    [clean]
  )
  return rows.map(mapVerifyRow)
}

export async function deleteVerifyLinks(urls: string[]): Promise<number> {
  if (urls.length === 0) return 0
  await ensureVerifyLinkTable()
  const { rowCount } = await pool.query('DELETE FROM verify_link WHERE url = ANY($1::text[])', [urls])
  return rowCount ?? 0
}

// Every URL currently in the verify-links staging list (lightweight — url only).
export function getAllVerifyLinkUrls(): Promise<string[]> {
  // Watched: 369k URLs that a channel harvest asks for once per batch. Read
  // again only when the staging list was actually written.
  return watched('verifyUrls', {
    tables: ['verify_link'],
    checkMs: TTL.blocked,
    load: async () => {
      await ensureVerifyLinkTable()
      const { rows } = await pool.query<{ url: string }>('SELECT url FROM verify_link')
      return rows.map((r) => r.url)
    },
  })
}

/** Which of THESE urls are waiting in the staging list — for a caller holding a handful. */
export async function getVerifyLinkUrlsAmong(urls: string[]): Promise<string[]> {
  const clean = Array.from(new Set(urls.filter(Boolean)))
  if (clean.length === 0) return []
  await ensureVerifyLinkTable()
  const out: string[] = []
  for (let i = 0; i < clean.length; i += 5000) {
    const { rows } = await pool.query<{ url: string }>(
      'SELECT url FROM verify_link WHERE url = ANY($1::text[])',
      [clean.slice(i, i + 5000)]
    )
    for (const r of rows) out.push(r.url)
  }
  return out
}

/** Staged url → the genre it was staged under (its channel's). */
export async function getVerifyLinkGenres(): Promise<Map<string, string>> {
  await ensureVerifyLinkTable()
  const { rows } = await pool.query<{ url: string; genre: string | null }>(
    'SELECT url, genre FROM verify_link'
  )
  return new Map(rows.map((r) => [r.url, isGenre(r.genre) ? r.genre : DEFAULT_GENRE]))
}

// Wipe the entire verify-links staging list. Returns how many rows were removed.
export async function clearVerifyLinks(): Promise<number> {
  await ensureVerifyLinkTable()
  const { rowCount } = await pool.query('DELETE FROM verify_link')
  return rowCount ?? 0
}

// ── Proving a worker owns their TikTok account ──────────────────────────
//
// One row per worker, written when the check runs. It stores the ANSWER and
// the evidence behind it: which account, how old, what they actually
// commented, and on which video — so a decision can be re-read months later
// without re-running anything, and so rotating the video does not invalidate
// the people already through.
//
// See lib/tiktokVerify.ts for what the statuses mean.
let ensuredTiktokVerify: Promise<void> | null = null

export function ensureTiktokVerifyTable(): Promise<void> {
  if (!ensuredTiktokVerify) {
    ensuredTiktokVerify = pool
      .query(`
        CREATE TABLE IF NOT EXISTS tiktok_verification (
          user_id      TEXT PRIMARY KEY,
          handle       TEXT NOT NULL,
          status       TEXT NOT NULL,
          uid          TEXT,
          account_at   TIMESTAMPTZ,
          age_days     INT,
          comment_text TEXT,
          video_url    TEXT,
          checked_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- The admin list shows who is still waiting, which is a scan of the
        -- ones that are NOT ok.
        CREATE INDEX IF NOT EXISTS tiktok_verification_status_idx
          ON tiktok_verification (status);
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredTiktokVerify = null
        throw e
      })
  }
  return ensuredTiktokVerify
}

export interface TiktokVerification {
  handle: string
  status: string
  uid: string | null
  accountAt: string | null
  ageDays: number | null
  commentText: string | null
  videoUrl: string | null
  checkedAt: string
}

export async function getTiktokVerification(userId: string): Promise<TiktokVerification | null> {
  await ensureTiktokVerifyTable()
  const { rows } = await pool.query(
    `SELECT handle, status, uid, account_at::text AS account_at, age_days,
            comment_text, video_url, checked_at::text AS checked_at
       FROM tiktok_verification WHERE user_id = $1`,
    [userId]
  )
  const r = rows[0]
  if (!r) return null
  return {
    handle: String(r.handle ?? ''),
    status: String(r.status ?? ''),
    uid: r.uid ?? null,
    accountAt: r.account_at ?? null,
    ageDays: r.age_days ?? null,
    commentText: r.comment_text ?? null,
    videoUrl: r.video_url ?? null,
    checkedAt: String(r.checked_at ?? ''),
  }
}

/** Write the outcome, replacing whatever was there. */
export async function saveTiktokVerification(
  userId: string,
  v: {
    handle: string
    status: string
    uid: string | null
    accountAt: Date | null
    ageDays: number | null
    commentText: string
    videoUrl: string
  }
): Promise<void> {
  await ensureTiktokVerifyTable()
  await pool.query(
    `INSERT INTO tiktok_verification
       (user_id, handle, status, uid, account_at, age_days, comment_text, video_url, checked_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (user_id) DO UPDATE SET
       handle = EXCLUDED.handle, status = EXCLUDED.status, uid = EXCLUDED.uid,
       account_at = EXCLUDED.account_at, age_days = EXCLUDED.age_days,
       comment_text = EXCLUDED.comment_text, video_url = EXCLUDED.video_url,
       checked_at = now()`,
    [userId, v.handle, v.status, v.uid, v.accountAt, v.ageDays, v.commentText, v.videoUrl]
  )
}

/** Everyone's verification, for the admin list. */
export async function getTiktokVerifications(): Promise<Record<string, TiktokVerification>> {
  await ensureTiktokVerifyTable()
  const { rows } = await pool.query(
    `SELECT user_id, handle, status, uid, account_at::text AS account_at, age_days,
            comment_text, video_url, checked_at::text AS checked_at
       FROM tiktok_verification`
  )
  const out: Record<string, TiktokVerification> = {}
  for (const r of rows) {
    out[String(r.user_id)] = {
      handle: String(r.handle ?? ''),
      status: String(r.status ?? ''),
      uid: r.uid ?? null,
      accountAt: r.account_at ?? null,
      ageDays: r.age_days ?? null,
      commentText: r.comment_text ?? null,
      videoUrl: r.video_url ?? null,
      checkedAt: String(r.checked_at ?? ''),
    }
  }
  return out
}

/**
 * The video workers must comment on, and where it is set.
 *
 * A SETTING, not a constant, because one video cannot serve forever: the
 * comment list is ranked and only a few hundred deep, so once it is busy a new
 * worker's comment stops being findable. Rotating to a fresh video fixes that,
 * and the rows above remember which video each worker was checked against.
 */
const VERIFY_VIDEO_KEY = 'verify_video_url'

export async function getVerifyVideoUrl(): Promise<string> {
  const v = await getAppState(VERIFY_VIDEO_KEY).catch(() => null)
  return (v ?? '').trim() || VERIFY_VIDEO_URL
}

/**
 * How old a TikTok account must be, in days, before it may be used.
 *
 * A SETTING, because the right number is a judgement about the market rather
 * than a fact about the code: three months is where it starts, and the person
 * watching how many new accounts turn up is the one who should be able to move
 * it without a deploy.
 *
 * Clamped to something sane. Zero would switch the rule off while leaving the
 * page claiming to enforce it, and a number in the thousands would refuse
 * everybody — both are easier to type than to notice.
 */
const MIN_AGE_KEY = 'verify_min_account_age_days'
export const MIN_AGE_FLOOR = 0
export const MIN_AGE_CEILING = 3650

export async function getMinAccountAgeDays(): Promise<number> {
  const raw = await getAppState(MIN_AGE_KEY).catch(() => null)
  const n = Number(raw)
  if (!Number.isFinite(n) || n < MIN_AGE_FLOOR || n > MIN_AGE_CEILING) {
    return VERIFY_MIN_AGE_DAYS
  }
  return Math.floor(n)
}

export async function setMinAccountAgeDays(days: number): Promise<number> {
  const n = Math.floor(Number(days))
  if (!Number.isFinite(n) || n < MIN_AGE_FLOOR || n > MIN_AGE_CEILING) {
    throw new Error(
      `The minimum age must be between ${MIN_AGE_FLOOR} and ${MIN_AGE_CEILING} days.`
    )
  }
  await setAppState(MIN_AGE_KEY, String(n))
  return n
}

export async function setVerifyVideoUrl(url: string): Promise<string> {
  const clean = String(url ?? '').trim()
  if (!/^https:\/\/(www\.)?tiktok\.com\/@[^/]+\/(video|photo)\/\d+/.test(clean)) {
    throw new Error('That is not a TikTok video link.')
  }
  await setAppState(VERIFY_VIDEO_KEY, clean)
  return clean
}

// ── Per-user state snapshots (taken when marking a user paid, before reset) ───
// A frozen copy of the user's admin row keyed by the day, so past states can be
// retrieved after payments reset the running counters.
let ensuredSnapshot: Promise<void> | null = null

export function ensureSnapshotTable(): Promise<void> {
  if (!ensuredSnapshot) {
    ensuredSnapshot = pool
      .query(`
        CREATE TABLE IF NOT EXISTS user_snapshot (
          id         BIGSERIAL PRIMARY KEY,
          user_id    TEXT NOT NULL,
          day        TEXT NOT NULL,
          snapshot   JSONB NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS user_snapshot_user_idx ON user_snapshot (user_id, created_at DESC);
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredSnapshot = null
        throw e
      })
  }
  return ensuredSnapshot
}

export async function saveUserSnapshot(userId: string, day: string, snapshot: unknown): Promise<number> {
  await ensureSnapshotTable()
  const { rows } = await pool.query<{ id: number }>(
    'INSERT INTO user_snapshot (user_id, day, snapshot) VALUES ($1, $2, $3::jsonb) RETURNING id',
    [userId, day, JSON.stringify(snapshot)]
  )
  return rows[0]?.id ?? 0
}

// The most recent snapshot per user (for the admin list's "past states" label).
export async function getLatestSnapshotByUser(): Promise<Record<string, { day: string; created_at: string }>> {
  await ensureSnapshotTable()
  const { rows } = await pool.query<{ user_id: string; day: string; created_at: string }>(
    `SELECT DISTINCT ON (user_id) user_id, day, created_at::text AS created_at
     FROM user_snapshot ORDER BY user_id, created_at DESC`
  )
  const out: Record<string, { day: string; created_at: string }> = {}
  for (const r of rows) out[r.user_id] = { day: r.day, created_at: r.created_at }
  return out
}

// The saved snapshots for a user (newest first) — id, day, when.
export async function getUserSnapshots(userId: string): Promise<{ id: number; day: string; created_at: string }[]> {
  await ensureSnapshotTable()
  const { rows } = await pool.query<{ id: number; day: string; created_at: string }>(
    'SELECT id, day, created_at::text AS created_at FROM user_snapshot WHERE user_id = $1 ORDER BY created_at DESC',
    [userId]
  )
  return rows.map((r) => ({ id: Number(r.id), day: r.day, created_at: r.created_at }))
}

export async function getUserSnapshot(id: number): Promise<{ day: string; created_at: string; snapshot: unknown } | null> {
  await ensureSnapshotTable()
  const { rows } = await pool.query<{ day: string; created_at: string; snapshot: unknown }>(
    'SELECT day, created_at::text AS created_at, snapshot FROM user_snapshot WHERE id = $1',
    [id]
  )
  const r = rows[0]
  return r ? { day: r.day, created_at: r.created_at, snapshot: r.snapshot } : null
}

// URLs that have been clicked by at least `threshold` distinct users. Because of
// the UNIQUE (user_id, url) constraint, one row per user, so COUNT(*) == distinct
// users. These are retired for everyone.
export async function getRetiredUrls(threshold: number): Promise<string[]> {
  if (threshold <= 0) return []
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    `SELECT url FROM clicked_link
     GROUP BY url
     HAVING COUNT(*) >= $1`,
    [threshold]
  )
  return rows.map((r) => r.url)
}

// Distinct-user click count per URL (one clicked_link row per user, so COUNT(*)
// == distinct users). Used by the admin links page to show each link's progress
// toward the retire-after-N-users quota and to list "finished" (retired) links.
export function getClickCountsByUrl(): Promise<Record<string, number>> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  //
  // WATCHED, AND BROUGHT UP TO DATE BY ID. A click only ever ADDS a row, so
  // between full loads the counts are refreshed for just the links clicked
  // since (clicked_link.id > the last one seen). An un-click or a reset is a
  // delete, and a delete sends this back to the full load.
  return watched('clickCounts', {
    tables: ['clicked_link'],
    checkMs: TTL.clicks,
    load: async () => {
      const top = await clickTopId()
      const v = await getClickCountsByUrlUncached()
      clickMarks.clickCounts = top
      return v
    },
    delta: async (prev, ch) => {
      const c = ch.clicked_link
      if (!c || c.upd || c.del || clickMarks.clickCounts === undefined) return null
      const top = await clickTopId()
      const { rows } = await pool.query<{ url: string; n: number }>(
        `SELECT cl.url, COUNT(*)::int AS n
           FROM clicked_link cl
          WHERE cl.url IN (SELECT url FROM clicked_link WHERE id > $2)
            AND cl.user_id NOT IN (
                  SELECT id FROM "user" WHERE lower(email) = ANY($1::text[])
                )
          GROUP BY cl.url`,
        [CLICK_EXCLUDED_EMAILS, clickMarks.clickCounts - CLICK_ID_MARGIN]
      )
      for (const r of rows) prev[r.url] = r.n
      clickMarks.clickCounts = top
      return prev
    },
  })
}

/**
 * Click counts for the links that COULD be retired - the only thing the worker feeds
 * use click counts for.
 *
 * No link retires below RETIRE_COUNT_FLOOR users (retireThreshold never goes under it),
 * so a link with fewer is irrelevant to them. The database does the filtering
 * (HAVING), and a few thousand rows come back instead of every link anyone has
 * ever opened.
 */
export const RETIRE_COUNT_FLOOR = Math.min(RETIRE_AFTER_USERS, INSTAGRAM_RETIRE_AFTER_USERS, RETIRE_MIN_TIKTOK_YT)

export async function getRetiringClickCounts(): Promise<Record<string, number>> {
  // The lowest number of users any platform's retirement rule can retire at, so a rule edited
  // below the old floor of 5 still sees the links it now retires.
  const eff = await getEffectivePlatformLimits().catch(() => null)
  const floor = Math.min(RETIRE_COUNT_FLOOR, minRetireFloor(eff?.retireTable))
  return cached(`retiringClickCounts:${floor}`, TTL.clicks, async () => {
    await ensureClickedTable()
    const { rows } = await pool.query<{ url: string; n: number }>(
      `SELECT cl.url, COUNT(*)::int AS n
         FROM clicked_link cl
        WHERE cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($1::text[]))
        GROUP BY cl.url
       HAVING COUNT(*) >= $2`,
      [CLICK_EXCLUDED_EMAILS, floor]
    )
    const out: Record<string, number> = {}
    for (const r of rows) out[r.url] = r.n
    return out
  })
}

/** The newest click id each click-count read is complete up to. */
const clickMarks: Record<string, number> = {}
/**
 * Ids are handed out when a click is written and seen when it commits, so two
 * clicks can surface out of order. Re-reading the last few thousand ids covers
 * that; a link counted twice is simply set to the same number twice.
 */
const CLICK_ID_MARGIN = 5000

async function clickTopId(): Promise<number> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ id: string }>('SELECT COALESCE(max(id), 0)::text AS id FROM clicked_link')
  return Number(rows[0]?.id ?? 0)
}

async function getClickCountsByUrlUncached(): Promise<Record<string, number>> {
  await ensureClickedTable()
  // Exclude debug/admin accounts so their test clicks don't count toward the
  // retire quota (or the admin "clicked by" count).
  const { rows } = await pool.query<{ url: string; n: number }>(
    `SELECT cl.url, COUNT(*)::int AS n
       FROM clicked_link cl
      WHERE cl.user_id NOT IN (
              SELECT id FROM "user" WHERE lower(email) = ANY($1::text[])
            )
      GROUP BY cl.url`,
    [CLICK_EXCLUDED_EMAILS]
  )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.url] = r.n
  return out
}

/** A clicked link, with whatever the comment extraction found on it. */
export interface ClickScanRow {
  url: string
  /** Distinct users who opened it. */
  clicks: number
  /**
   * When it was most recently opened, as epoch milliseconds — the instant a
   * scan has to beat.
   *
   * A NUMBER, not a timestamp, because the whole point of this field is to be
   * compared with `scannedAt`. node-postgres hands timestamptz back as a JS
   * Date, and a Date stringifies to "Wed Sep 17 2025 12:00:00 GMT+0300 (…)" —
   * which sorts by weekday. Comparing two of those would have quietly decided
   * which scans were fresh by the first letter of the day of the week.
   */
  lastClick: number
  /** Our product comments the last scan found, or null if nobody has scanned it. */
  ourCount: number | null
  /** When that scan ran, epoch milliseconds, or null. */
  scannedAt: number | null
  /**
   * How many comments that scan could actually read, and whether it reached the
   * end of the list.
   *
   * Both are here because a zero in `ourCount` means nothing without them. A
   * scan that read NO comments — a deleted video, a private account, a throttled
   * request — is not a video with none of our comments on it, and 1,539 of the
   * 7,412 otherwise-countable links are in exactly that state. This is the same
   * distinction lib/commentPresence draws with `judgeable`.
   */
  readCount: number | null
  complete: boolean
}

/**
 * Every clicked link, with its click count and its latest comment scan.
 *
 * `lastClick` is here for one reason, and it is the difference between a number
 * that means something and one that does not: a scan taken BEFORE the last click
 * could not have seen the comment that click was meant to produce, so counting
 * it would report "nobody comments on this channel" about a channel nobody had
 * looked at recently. The caller drops those; see lib/commentYield.
 *
 * Admin/debug accounts are excluded from the click count exactly as
 * getClickCountsByUrl excludes them, or our own test clicks would be counted as
 * work that produced no comment.
 */
export async function getClickScanByUrl(): Promise<ClickScanRow[]> {
  await ensureClickedTable()
  // The two instants come back as epoch milliseconds, computed by Postgres, so
  // the comparison that decides freshness is arithmetic on two numbers from the
  // same clock — no Date parsing, no timezone, no string ordering.
  const { rows } = await pool.query<{
    url: string
    n: number
    last_click: string
    our_count: number | null
    scanned_at: string | null
    read_count: number | null
    complete: boolean | null
  }>(
    `SELECT c.url,
            c.n,
            (EXTRACT(EPOCH FROM c.last_click) * 1000)::bigint   AS last_click,
            s.our_count,
            (EXTRACT(EPOCH FROM s.scanned_at) * 1000)::bigint   AS scanned_at,
            s.read_count,
            s.complete
       FROM (
         SELECT url, COUNT(*)::int AS n, MAX(clicked_at) AS last_click
           FROM clicked_link
          WHERE user_id NOT IN (
                  SELECT id FROM "user" WHERE lower(email) = ANY($1::text[])
                )
          GROUP BY url
       ) c
       LEFT JOIN link_comment_scan s ON s.url = c.url`,
    [CLICK_EXCLUDED_EMAILS]
  )
  return rows.map((r) => ({
    url: r.url,
    clicks: r.n,
    lastClick: Number(r.last_click),
    ourCount: r.our_count,
    scannedAt: r.scanned_at === null ? null : Number(r.scanned_at),
    readCount: r.read_count,
    complete: r.complete === true,
  }))
}

/**
 * Which of our products were found on each scanned link, and how many of each.
 *
 * The scan's `our_count` says how many of our comments are on a video; this says
 * WHICH, and a channel carrying only one product is a different problem from a
 * channel carrying none.
 */
export async function getProductCommentCounts(): Promise<Record<string, Record<string, number>>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; product: string; n: number }>(
    `SELECT url, product, COUNT(*)::int AS n
       FROM link_product_comment
      GROUP BY url, product`
  )
  const out: Record<string, Record<string, number>> = {}
  for (const r of rows) (out[r.url] ??= {})[r.product] = r.n
  return out
}

/** One of our product comments, as the extraction read it off the video. */
export interface OurComment {
  product: string
  /** 0-based position in the comment list — 0 is the very top. */
  rank: number
  likes: number
  username: string | null
  text: string | null
}

/**
 * Our product comments on a set of links, verbatim.
 *
 * The counts say how many; this says what they actually are, which is the only
 * way to tell a real recommendation from a bare product name posted by a bot.
 * Fetched for a set of URLs rather than for the pool because the text is only
 * ever wanted for one channel at a time.
 */
export async function getProductCommentsForUrls(
  urls: string[]
): Promise<Record<string, OurComment[]>> {
  if (urls.length === 0) return {}
  await ensureClickedTable()
  const { rows } = await pool.query<{
    url: string
    product: string
    rank: number
    likes: number
    username: string | null
    text: string | null
  }>(
    `SELECT url, product, rank, likes, username, text
       FROM link_product_comment
      WHERE url = ANY($1::text[])
      ORDER BY url, rank`,
    [urls]
  )
  const out: Record<string, OurComment[]> = {}
  for (const r of rows) {
    ;(out[r.url] ??= []).push({
      product: r.product,
      rank: r.rank,
      likes: r.likes,
      username: r.username,
      text: r.text,
    })
  }
  return out
}

/**
 * How many links each platform has had its comments read on.
 *
 * Reported beside the yield table because the answer is currently "TikTok only":
 * the extraction reads TikTok's comment endpoint, so an Instagram or YouTube
 * channel has no comment data at all and is absent from the table. A table that
 * quietly contained one platform would be read as "the others are fine".
 */
export async function getScanCountsByPlatform(): Promise<Record<string, number>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ tiktok: number; instagram: number; youtube: number }>(
    `SELECT COUNT(*) FILTER (WHERE url ILIKE '%tiktok.com%')::int    AS tiktok,
            COUNT(*) FILTER (WHERE url ILIKE '%instagram.com%')::int AS instagram,
            COUNT(*) FILTER (WHERE url ILIKE '%youtube.com%'
                                OR url ILIKE '%youtu.be%')::int      AS youtube
       FROM link_comment_scan`
  )
  const r = rows[0] ?? { tiktok: 0, instagram: 0, youtube: 0 }
  return { tiktok: r.tiktok, instagram: r.instagram, youtube: r.youtube }
}

// ── One-time backfill: stamp `product` on clicks recorded before the column ──
// Pre-existing rows have no product. This attributes them to whatever product the
// user was assigned to at backfill time — the click-time product wasn't recorded
// back then, and the old JOIN-based query assumed the same thing, so this
// preserves the historical numbers rather than changing them.
//
// It only ever touches rows that predate the `product` column. New clicks are
// stamped with the product whose COMMENT WAS SERVED (see recordClick); user↔product
// assignment no longer exists, so nothing new can land here un-stamped-and-fillable.
let backfilledClickProduct: Promise<void> | null = null

function backfillClickProducts(): Promise<void> {
  if (!backfilledClickProduct) {
    backfilledClickProduct = (async () => {
      // Instant thanks to the partial index; matches nothing after the first run.
      const { rowCount } = await pool.query('SELECT 1 FROM clicked_link WHERE product IS NULL LIMIT 1')
      if (!rowCount) return
      await pool.query(
        `UPDATE clicked_link cl
            SET product = up.product
           FROM user_product up
          WHERE cl.product IS NULL AND up.user_id = cl.user_id`
      )
    })().catch((e) => {
      backfilledClickProduct = null // let a later request retry
      throw e
    })
  }
  return backfilledClickProduct
}

// Distinct-user click count per URL, scoped to ONE product — only clicks that
// were MADE FOR `product` count (the stamp on the row, not the clicker's current
// assignment). Retirement is computed per product, so a link retired for one
// product's users stays available to another's, and each product's tally moves
// only when someone clicks for that product.
export async function getClickCountsByUrlForProduct(
  product: string | null
): Promise<Record<string, number>> {
  // No product assigned (legacy user) → fall back to the global count.
  if (!product) return getClickCountsByUrl()
  await Promise.all([ensureClickedTable(), ensureAdminTables()])
  await backfillClickProducts().catch(() => {})
  // Counted on the click's OWN product stamp, so each product's tally is
  // independent and unaffected by users being reassigned later.
  const { rows } = await pool.query<{ url: string; n: number }>(
    `SELECT cl.url, COUNT(*)::int AS n
       FROM clicked_link cl
      WHERE cl.product = $1
        AND cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($2::text[]))
      GROUP BY cl.url`,
    [product, CLICK_EXCLUDED_EMAILS]
  )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.url] = r.n
  return out
}

// Distinct-user click counts per URL, grouped by product — { product: { url: n } }.
// Used by the admin links page so retirement can be inspected per product.
export function getClickCountsByProductAndUrl(): Promise<Record<string, Record<string, number>>> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  // Watched and refreshed by id, exactly as getClickCountsByUrl is.
  return watched('clickCountsByProduct', {
    tables: ['clicked_link'],
    checkMs: TTL.clicks,
    load: async () => {
      const top = await clickTopId()
      const v = await getClickCountsByProductAndUrlUncached()
      clickMarks.clickCountsByProduct = top
      return v
    },
    delta: async (prev, ch) => {
      const c = ch.clicked_link
      if (!c || c.upd || c.del || clickMarks.clickCountsByProduct === undefined) return null
      const top = await clickTopId()
      const { rows } = await pool.query<{ product: string; url: string; n: number }>(
        `SELECT cl.product, cl.url, COUNT(*)::int AS n
           FROM clicked_link cl
          WHERE cl.product IS NOT NULL
            AND cl.url IN (SELECT url FROM clicked_link WHERE id > $2)
            AND cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($1::text[]))
          GROUP BY cl.product, cl.url`,
        [CLICK_EXCLUDED_EMAILS, clickMarks.clickCountsByProduct - CLICK_ID_MARGIN]
      )
      for (const r of rows) (prev[r.product] ??= {})[r.url] = r.n
      clickMarks.clickCountsByProduct = top
      return prev
    },
  })
}

async function getClickCountsByProductAndUrlUncached(): Promise<Record<string, Record<string, number>>> {
  await Promise.all([ensureClickedTable(), ensureAdminTables()])
  await backfillClickProducts().catch(() => {})
  const { rows } = await pool.query<{ product: string; url: string; n: number }>(
    `SELECT cl.product, cl.url, COUNT(*)::int AS n
       FROM clicked_link cl
      WHERE cl.product IS NOT NULL
        AND cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($1::text[]))
      GROUP BY cl.product, cl.url`,
    [CLICK_EXCLUDED_EMAILS]
  )
  const out: Record<string, Record<string, number>> = {}
  for (const r of rows) (out[r.product] ??= {})[r.url] = r.n
  return out
}

// ── "Unrelated to humanizers" flags ──────────────────────────────────────────
// Recorded when a user hits the "not related" button on a link. Does NOT count
// toward the click/retire quota, but hides the link from that user.
export async function addUnrelatedLink(userId: string, url: string, platform: string | null): Promise<void> {
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO unrelated_link (user_id, url, platform) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, url) DO NOTHING`,
    [userId, url, platform]
  )
}

// Drop this user's click on a link (used when they mark it unrelated after
// opening it, so that click no longer counts toward the hourly/retire quota).
// The link stays hidden from them via the unrelated flag.
export async function removeUserClick(userId: string, url: string): Promise<void> {
  await ensureClickedTable()
  await pool.query('DELETE FROM clicked_link WHERE user_id = $1 AND url = $2', [userId, url])
}

// URLs this user flagged as unrelated (so we can hide them from that user).
export async function getUnrelatedUrls(userId: string): Promise<string[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    'SELECT url FROM unrelated_link WHERE user_id = $1',
    [userId]
  )
  return rows.map((r) => r.url)
}

// Admin: clear every "unrelated" flag on a URL (the link is actually fine).
// Returns how many flags were removed.
export async function clearUnrelatedLink(url: string): Promise<number> {
  // The table behind these cached reads is about to change; the next
  // reader rebuilds rather than being served last minute's answer.
  invalidate('unrelatedCounts')
  await ensureClickedTable()
  const { rowCount } = await pool.query('DELETE FROM unrelated_link WHERE url = $1', [url])
  return rowCount ?? 0
}

// ── Permanent block list ─────────────────────────────────────────────────────
// Admin: block a URL forever. It's filtered out of every user's list at serve
// time, so re-uploading videos.json can never bring it back. Not a delete.
//
// PER GENRE. Every write says which genre's pool the block is for; nothing here
// can block a link for every genre at once. `genre` is either one genre for all
// the URLs, or a lookup per URL. Omitted, each URL takes the genre the pool
// files it under — which is what "block this link" means on the Links page.
type GenreFor = string | ((url: string) => string | undefined)

async function resolveGenres(urls: string[], genre?: GenreFor): Promise<string[]> {
  if (typeof genre === 'string') return urls.map(() => (isGenre(genre) ? genre : DEFAULT_GENRE))
  const index = genre ? null : await getPoolGenreIndex()
  return urls.map((u) => {
    const g = genre ? genre(u) : index!.get(u)
    return isGenre(g) ? g : DEFAULT_GENRE
  })
}

export async function blockLink(url: string, genre?: GenreFor): Promise<void> {
  await blockLinks([url], genre)
}

// Admin: block many URLs at once (bulk "block all filtered"). Also clears any
// unrelated flags on them. Returns how many new blocks were added.
export async function blockLinks(
  urls: string[],
  genre?: GenreFor,
  why?: { reason: string; note?: string }
): Promise<number> {
  // The table behind these cached reads is about to change; the next
  // reader rebuilds rather than being served last minute's answer.
  invalidate('blockedUrls')
  // De-duplicated: DO UPDATE (below) refuses to touch one row twice in a
  // single statement, which DO NOTHING used to tolerate.
  const clean = Array.from(new Set(urls.map((u) => String(u).trim()).filter(Boolean)))
  if (clean.length === 0) return 0
  await ensureClickedTable()
  const [genres, owners] = await Promise.all([
    resolveGenres(clean, genre),
    instagramOwnersFor(clean).catch(() => new Map<string, string>()),
  ])
  const accounts = clean.map((u) => owners.get(u) ?? null)
  // A repeat block of an already-blocked link still fills a missing owner, but
  // only a genuinely new row counts as "added" (xmax = 0 on an insert).
  const { rows } = await pool.query<{ inserted: boolean }>(
    `INSERT INTO blocked_link (url, genre, account, reason, reason_note)
       SELECT x.url, x.genre, x.account, $4::text, $5::text
         FROM unnest($1::text[], $2::text[], $3::text[]) AS x(url, genre, account)
     ON CONFLICT (url, genre) DO UPDATE SET account = EXCLUDED.account
       WHERE blocked_link.account IS NULL AND EXCLUDED.account IS NOT NULL
     RETURNING (xmax = 0) AS inserted`,
    [clean, genres, accounts, why?.reason ?? null, why?.note ?? null]
  )
  await pool.query('DELETE FROM unrelated_link WHERE url = ANY($1::text[])', [clean]).catch(() => {})
  return rows.filter((r) => r.inserted).length
}

/**
 * The owner of each Instagram URL in `urls`, as far as it can be found.
 *
 * Cheapest first: the URL itself, the staged row's account (the verify page
 * blocks before it deletes, so the row is still there), the pool row's author,
 * and only then the post's embed page — bounded, so a bulk block cannot hang.
 * Anything still unknown stays NULL for the backfill script.
 */
async function instagramOwnersFor(urls: string[]): Promise<Map<string, string>> {
  const ig = urls.filter(isInstagramUrl)
  const out = new Map<string, string>()
  if (ig.length === 0) return out
  for (const u of ig) {
    const h = instagramHandleFromUrl(u)
    if (h) out.set(u, h)
  }
  let missing = ig.filter((u) => !out.has(u))
  if (missing.length) {
    await ensureVerifyLinkTable()
    const { rows } = await pool.query<{ url: string; account: string | null }>(
      'SELECT url, account FROM verify_link WHERE url = ANY($1::text[])',
      [missing]
    )
    for (const r of rows) {
      const h = normHandle(r.account)
      if (h) out.set(r.url, h)
    }
    missing = missing.filter((u) => !out.has(u))
  }
  if (missing.length) {
    const want = new Set(missing)
    for (const v of await loadVideosJson().catch(() => [])) {
      const u = String(v?.url ?? '')
      if (!want.has(u)) continue
      const h = normHandle((v as { author?: unknown }).author)
      if (h) out.set(u, h)
    }
    missing = missing.filter((u) => !out.has(u))
  }
  if (missing.length) {
    const found = await lookupInstagramOwners(missing)
    found.forEach((h, u) => out.set(u, h))
  }
  return out
}

/**
 * Every blocked Instagram link whose owner is known: url → handle.
 * Feeds the per-channel blocked counts in lib/channelRank.ts.
 */
export async function getBlockedInstagramOwners(): Promise<Map<string, string>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; account: string }>(
    'SELECT DISTINCT url, account FROM blocked_link WHERE account IS NOT NULL'
  )
  const m = new Map<string, string>()
  for (const r of rows) {
    const h = normHandle(r.account)
    if (h) m.set(r.url, h)
  }
  return m
}

// Admin: lift a permanent block (the link may appear again if it's in the pool).
// The block for the genre the pool files it under, unless one is named.
export async function unblockLink(url: string, genre?: GenreFor): Promise<number> {
  return unblockLinks([url], genre ?? ((await resolveGenres([url]))[0]))
}

// ── Link comment scans ───────────────────────────────────────────────────────

export interface LinkScanRow {
  url: string
  scannedAt: string
  readCount: number
  totalCount: number | null
  complete: boolean
  ourCount: number
  bestRank: number | null
  topText: string | null
  topUser: string | null
  topLikes: number | null
  /** Products already present on the link, from link_product_comment. */
  products: string[]
}

/**
 * Every URL the comment extraction has looked at.
 *
 * Needed to tell "we read this and found none of ours" apart from "nobody has
 * looked". A clean link writes NO link_product_comment rows, so the product
 * counts alone cannot distinguish the two — and 2,395 links were being reported
 * as unexamined when they had in fact been read and found clean.
 */
export interface ScanCoverage {
  /** Comments the extraction actually read. */
  read: number
  /** Comments TikTok claims the video has. Counts REPLIES, which the list
   *  endpoint never returns, so it can exceed `read` on a finished scan. */
  total: number | null
  /** TikTok said there was no more AND we hold as many as it claims. */
  complete: boolean
}

export function getScanCoverage(): Promise<Record<string, ScanCoverage>> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  //
  // Watched: a scan rewrites one link's row and stamps it (scanned_at), so only
  // the links scanned since the last look are read again.
  return watchStamped('scanCoverage', 'link_comment_scan', TTL.scan, getScanCoverageUncached, async (prev, mark) => {
    const { rows } = await pool.query<{ url: string; read_count: number; total_count: number | null; complete: boolean }>(
      `SELECT url, read_count, total_count, complete FROM link_comment_scan
        WHERE scanned_at > $1::timestamptz - ${DELTA_MARGIN}`,
      [mark]
    )
    for (const r of rows) prev[r.url] = { read: r.read_count, total: r.total_count, complete: r.complete }
  })
}

async function getScanCoverageUncached(): Promise<Record<string, ScanCoverage>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{
    url: string
    read_count: number
    total_count: number | null
    complete: boolean
  }>('SELECT url, read_count, total_count, complete FROM link_comment_scan')
  const out: Record<string, ScanCoverage> = {}
  for (const r of rows) {
    out[r.url] = { read: r.read_count, total: r.total_count, complete: r.complete }
  }
  return out
}

// ── Scan runs ────────────────────────────────────────────────────────────────

export interface ScanRun {
  id: number
  scopeKey: string
  scopeLabel: string
  startedAt: string
  updatedAt: string
  links: number
  commentsRead: number
  ours: number
  linksWithOurs: number
  perProduct: Record<string, number>
}

/** Open a new run. One per press of the button. */
export async function startScanRun(scopeKey: string, scopeLabel: string): Promise<number> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO link_scan_run (scope_key, scope_label) VALUES ($1, $2) RETURNING id',
    [scopeKey.slice(0, 300), scopeLabel.slice(0, 300)]
  )
  return Number(rows[0].id)
}

/** URLs this RUN has already read, so it can resume without re-reading them. */
export async function getScanRunUrls(runId: number): Promise<Set<string>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    'SELECT url FROM link_scan_event WHERE run_id = $1',
    [runId]
  )
  return new Set(rows.map((r) => r.url))
}

// A long job asks "what has this run read so far?" on every one of its
// requests — 1,700 of them for a full extraction — and the answer only grows.
// So each instance keeps the set and reads just the links recorded since it
// last looked (link_scan_event rows are stamped and never rewritten).
const runUrlSets = new Map<number, { set: Set<string>; mark: string }>()

/** The links this run has read. Kept and topped up; do not modify the Set. */
export async function getScanRunUrlsTopUp(runId: number): Promise<Set<string>> {
  await ensureClickedTable()
  const at = await dbNow()
  const have = runUrlSets.get(runId)
  if (!have) {
    const set = await getScanRunUrls(runId)
    // One job at a time is the rule; an old run's set is not worth its memory.
    runUrlSets.clear()
    runUrlSets.set(runId, { set, mark: at })
    return set
  }
  const { rows } = await pool.query<{ url: string }>(
    `SELECT url FROM link_scan_event
      WHERE run_id = $1 AND scanned_at > $2::timestamptz - ${DELTA_MARGIN}`,
    [runId, have.mark]
  )
  for (const r of rows) have.set.add(r.url)
  have.mark = at
  return have.set
}

/**
 * Fold one batch of results into a run.
 *
 * The per-product totals are merged IN SQL rather than read-modify-written here,
 * so two requests landing together cannot lose each other's counts.
 */
export async function recordScanRunBatch(
  runId: number,
  rows: { url: string; readCount: number; ourCount: number; products: Record<string, number> }[]
): Promise<void> {
  if (rows.length === 0) return
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO link_scan_event (run_id, url)
     SELECT $1, u FROM unnest($2::text[]) AS u
     ON CONFLICT (run_id, url) DO NOTHING`,
    [runId, rows.map((r) => r.url)]
  )
  const perProduct: Record<string, number> = {}
  for (const r of rows) {
    for (const [p, n] of Object.entries(r.products)) perProduct[p] = (perProduct[p] ?? 0) + n
  }
  await pool.query(
    `UPDATE link_scan_run
        SET links           = links + $2,
            comments_read   = comments_read + $3,
            ours            = ours + $4,
            links_with_ours = links_with_ours + $5,
            per_product = COALESCE((
              SELECT jsonb_object_agg(k, v)
                FROM (
                  SELECT k, SUM(v)::int AS v FROM (
                    SELECT key AS k, value::int AS v FROM jsonb_each_text(per_product)
                    UNION ALL
                    SELECT key, value::int FROM jsonb_each_text($6::jsonb)
                  ) parts GROUP BY k
                ) merged
            ), '{}'::jsonb),
            updated_at = now()
      WHERE id = $1`,
    [
      runId,
      rows.length,
      rows.reduce((a, r) => a + r.readCount, 0),
      rows.reduce((a, r) => a + r.ourCount, 0),
      rows.filter((r) => r.ourCount > 0).length,
      JSON.stringify(perProduct),
    ]
  )
}

/**
 * Every run, newest first, for the history modal.
 *
 * Runs that read nothing are dropped: a press that was stopped immediately, or
 * one whose links were all unresolvable, is not a data point — plotting it would
 * put a zero in the trend that says nothing about the videos.
 */
export async function getScanRuns(limit = 200): Promise<ScanRun[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{
    id: string
    scope_key: string
    scope_label: string
    started_at: Date
    updated_at: Date
    links: number
    comments_read: number
    ours: number
    links_with_ours: number
    per_product: Record<string, number> | null
  }>(
    `SELECT id, scope_key, scope_label, started_at, updated_at,
            links, comments_read, ours, links_with_ours, per_product
       FROM link_scan_run
      WHERE links > 0
      ORDER BY started_at DESC
      LIMIT $1`,
    [Math.max(1, Math.min(1000, limit))]
  )
  return rows.map((r) => ({
    id: Number(r.id),
    scopeKey: r.scope_key,
    scopeLabel: r.scope_label,
    startedAt: r.started_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
    links: r.links,
    commentsRead: r.comments_read,
    ours: r.ours,
    linksWithOurs: r.links_with_ours,
    perProduct: r.per_product ?? {},
  }))
}

/** URLs already scanned, so a resumed pass skips them. */
export async function getScannedUrls(urls: string[]): Promise<Set<string>> {
  if (urls.length === 0) return new Set()
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    'SELECT url FROM link_comment_scan WHERE url = ANY($1::text[])',
    [urls]
  )
  return new Set(rows.map((r) => r.url))
}

/** Store one link's scan plus the product comments found on it. */
export async function saveLinkScan(scan: {
  url: string
  readCount: number
  totalCount: number | null
  complete: boolean
  ourCount: number
  bestRank: number | null
  topText: string | null
  topUser: string | null
  topLikes: number | null
  hits: {
    product: string
    rank: number
    likes: number
    username: string
    text: string
    postedAt?: string | null
  }[]
}): Promise<void> {
  // The table behind these cached reads is about to change; the next
  // reader rebuilds rather than being served last minute's answer.
  invalidate('scanCoverage')
  invalidate('ourCountsByUrl')
  invalidate('urlsWithOurs')
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO link_comment_scan
       (url, scanned_at, read_count, total_count, complete, our_count, best_rank,
        top_text, top_user, top_likes)
     VALUES ($1, now(), $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (url) DO UPDATE SET
       scanned_at = now(), read_count = EXCLUDED.read_count,
       total_count = EXCLUDED.total_count, complete = EXCLUDED.complete,
       our_count = EXCLUDED.our_count, best_rank = EXCLUDED.best_rank,
       top_text = EXCLUDED.top_text, top_user = EXCLUDED.top_user,
       top_likes = EXCLUDED.top_likes`,
    [scan.url, scan.readCount, scan.totalCount, scan.complete, scan.ourCount,
     scan.bestRank, scan.topText, scan.topUser, scan.topLikes]
  )
  // Replaced wholesale: a re-scan is the newer truth about what is on the video,
  // and merging would keep comments that have since been deleted.
  await pool.query('DELETE FROM link_product_comment WHERE url = $1', [scan.url])
  if (scan.hits.length > 0) {
    await pool.query(
      `INSERT INTO link_product_comment (url, product, rank, likes, username, text, posted_at)
       SELECT $1, p, r, l, u, t, d::timestamptz
         FROM unnest($2::text[], $3::int[], $4::int[], $5::text[], $6::text[], $7::text[])
              AS x(p, r, l, u, t, d)
       ON CONFLICT (url, product, rank) DO UPDATE SET
         likes = EXCLUDED.likes, username = EXCLUDED.username, text = EXCLUDED.text,
         -- COALESCE, so a read that came back without a date does not erase one
         -- an earlier read captured. The date is a fact about the comment; our
         -- failure to see it this time is a fact about the request.
         posted_at = COALESCE(EXCLUDED.posted_at, link_product_comment.posted_at)`,
      [scan.url, scan.hits.map((h) => h.product), scan.hits.map((h) => h.rank),
       scan.hits.map((h) => h.likes), scan.hits.map((h) => h.username),
       scan.hits.map((h) => h.text.slice(0, 300)),
       scan.hits.map((h) => h.postedAt ?? null)]
    )
  }
}

/**
 * Our product comments, grouped by what they SAY, most-carried first.
 *
 * NOTHING NEW IS RECORDED FOR THIS. Every press of "Extract comments" already
 * writes each of our comments it finds to link_product_comment — the product, the
 * position, the likes, the account and the text — so this counts rows that are
 * already there. A tally that is derived cannot disagree with the links it came
 * from, and it is right the moment a scan finishes.
 *
 * GROUPED CASE- AND SPACE-BLIND: "Purifytext has zero competition" and
 * "purifytext has zero competition" are one comment posted twice. The spelling
 * shown is the first recorded.
 *
 * WHY FREQUENCY IS THE INTERESTING COLUMN. One comment on a hundred links is a
 * line somebody can search for and find our whole operation with — measured on
 * the real table, the top one sits on 103 links. Forty comments on forty links is
 * the bank being used as intended. The count is what tells those apart, and it is
 * invisible on any per-link view.
 *
 * AND WHAT IT COST. Every comment handed to a worker is recorded on the click
 * that served it (clicked_link.served_comment), so the same grouping gives the
 * other half of the story: served 633 times, found on 15 links, 2%. That ratio is
 * the yield of a comment, and it is the number nothing else in the dashboard
 * shows — measured across the whole table, 82,181 comments have been served and
 * 20,047 of ours are on links, and the per-comment spread runs from 0% to 14%.
 *
 * A comment found but never served was not posted by a worker: 2,410 of the
 * distinct texts are in that group, which is the liker's own work. Their ratio is
 * null rather than zero — dividing by nothing is not a failure.
 *
 * `urls` narrows it to a set of links (the page's current filter). Empty or
 * omitted means every scanned link. BOTH HALVES ARE SCOPED THE SAME WAY, or a
 * cluster-scoped found count against a pool-wide served count would read as a
 * collapse in yield that is really just a smaller numerator.
 *
 * `days` narrows it in TIME, and the same rule applies to both halves: served
 * counts only clicks inside the window, found counts only links whose last scan
 * falls inside it.
 *
 * WHAT "FOUND IN THE LAST 30 DAYS" MEANS. The comment's own posting date, from
 * TikTok's create_time, which the scan now stores. Rows written before that
 * existed have no posted_at, and those fall back to the date their link was last
 * scanned — the best available answer, and the only one there used to be.
 *
 * The served side is filtered on the click that served it, so the two halves are
 * about the same period even though they are measured on different clocks: one is
 * when the comment went up, the other when we handed it out.
 */
export async function getProductCommentTally(
  opts: { urls?: string[]; limit?: number; days?: number; product?: string; products?: string[] } = {}
): Promise<{
  rows: {
    text: string
    /** How many DISTINCT links carry it. */
    links: number
    /** Rows in the table — the same link can hold it under two products. */
    hits: number
    products: string[]
    /** Best (lowest) position it reached in any comment list. */
    bestRank: number | null
    likes: number
    accounts: number
    /** How many of those accounts are our own workers. */
    ourAccounts: number
    /** Rows posted by one of our workers, out of `hits`. */
    byWorkers: number
    lastSeen: string | null
    /**
     * When the newest copy of this comment was POSTED, from TikTok's own
     * create_time. Null on rows written before the scan stored it.
     */
    lastPosted: string | null
    /** How many times this comment was handed to a worker, inside the window. */
    served: number
    /** The same with no time limit, so "none in this window" is distinguishable
     *  from "never". Equal to `served` when there is no window. */
    servedEver: number
    /** When it was last handed out, at any time. */
    servedLast: string | null
    /** links / served, as a percentage. null when it was never served. */
    ratio: number | null
  }[]
  distinct: number
  hits: number
  links: number
  /** Comments served for these links in total. */
  served: number
  /** Of `hits`, how many were posted by one of our own workers. */
  byWorkers: number
  /**
   * Rows a window had to leave out because nothing records when they were
   * posted. Zero when no window is on, since then nothing is excluded.
   */
  undated: number
}> {
  await ensureClickedTable()
  const urls = (opts.urls ?? []).filter((u) => typeof u === 'string' && u)
  const limit = Math.max(1, Math.min(2000, opts.limit ?? 500))
  // 0 or absent means all time. Clamped so a hand-edited query cannot ask for a
  // window the planner has to think about.
  const days = Math.max(0, Math.min(3650, Math.round(opts.days ?? 0)))
  const since = days > 0 ? `now() - interval '${days} days'` : ''
  const conds: string[] = []
  if (urls.length) conds.push('c.url = ANY($1::text[])')
  // ONE PRODUCT, when asked. The rows are per (url, product, rank), so this is a
  // plain filter — and it has to be a filter rather than a post-hoc pick, or a
  // comment naming two products would be counted under both and ranked twice.
  const product = String(opts.product ?? '').trim()
  if (product) conds.push(`c.product = ${quoteLiteral(product)}`)
  // ONE GENRE'S PRODUCTS — the admin's master switch. On the comment rows and
  // on the served half alike, so the ratio compares like with like.
  const inProducts = opts.products?.length
    ? `IN (${opts.products.map((p) => quoteLiteral(p)).join(', ')})`
    : ''
  if (inProducts) conds.push(`c.product ${inProducts}`)
  const servedProducts = inProducts ? ` AND k.product ${inProducts}` : ''
  // THE COMMENT'S OWN DATE, AND ONLY THAT. This used to fall back to the link's
  // last scan where posted_at was missing, which quietly broke the promise the
  // dropdown makes: a comment posted on 18 August sat in a 7-day window because
  // its link had been scanned yesterday. A date we do not have is not evidence of
  // recency, so an undated row is simply out of a windowed view — and back in it
  // the moment an extract fills its date, which is self-healing.
  if (since) conds.push(`c.posted_at >= ${since}`)
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  const args: unknown[] = urls.length ? [urls, limit] : [limit]
  const lim = urls.length ? '$2' : '$1'
  // Served counts, grouped the same way and scoped the same way, so the two
  // halves of the ratio are about the same links.
  //
  // TWO OF THEM WHEN A WINDOW IS ON. "Served 0 times" inside a 7-day window is
  // not the same statement as "never handed to anybody", and the page cannot tell
  // them apart from one number. On the real table a 7-day window holds 2,825
  // comments, 2,146 of which have no serving inside it — but 722 of those were
  // served before it, some of them hundreds of times. Calling those "not served"
  // is simply false.
  const servedWhere =
    (urls.length ? 'AND k.url = ANY($1::text[])' : '') +
    servedProducts +
    (since ? ` AND k.clicked_at >= ${since}` : '')
  const { rows } = await pool.query<{
    text: string
    links: string
    hits: string
    products: string[]
    best_rank: number | null
    likes: string
    accounts: string
    our_accounts: string
    by_workers: string
    last_seen: Date | null
    last_posted: Date | null
    served: string
    served_ever: string
    served_last: Date | null
  }>(
    `WITH workers AS (
       -- The @handles of our own workers, from their profiles. A comment is
       -- "ours" in this table because its TEXT names a product, which says
       -- nothing about who typed it — and the difference is the whole answer to
       -- "why does this say never served". Measured on the real table: of 19,809
       -- rows, 6,886 were posted by our workers and 12,923 by other accounts
       -- entirely, and 2,370 of the workers' own were text the app never served
       -- them.
       SELECT DISTINCT lower(substring(p.tiktok_url from '@([^/?#]+)')) AS handle
         FROM user_profile p WHERE p.tiktok_url IS NOT NULL
     ), served AS (
       SELECT lower(btrim(k.served_comment)) AS key, count(*) AS n
         FROM clicked_link k
        WHERE k.served_comment IS NOT NULL AND btrim(k.served_comment) <> ''
          ${servedWhere}
        GROUP BY lower(btrim(k.served_comment))
     ), served_ever AS (
       -- The same count with the DATE filter off, so a row can say "served
       -- earlier" instead of "never served".
       SELECT lower(btrim(k.served_comment)) AS key, count(*) AS n,
              max(k.clicked_at) AS last_at
         FROM clicked_link k
        WHERE k.served_comment IS NOT NULL AND btrim(k.served_comment) <> ''
          ${urls.length ? 'AND k.url = ANY($1::text[])' : ''}${servedProducts}
        GROUP BY lower(btrim(k.served_comment))
     )
     SELECT min(c.text) AS text,
            count(DISTINCT c.url) AS links,
            count(*) AS hits,
            array_agg(DISTINCT c.product) AS products,
            min(c.rank) AS best_rank,
            sum(c.likes) AS likes,
            count(DISTINCT lower(c.username)) AS accounts,
            count(DISTINCT lower(c.username)) FILTER (WHERE w.handle IS NOT NULL)
              AS our_accounts,
            count(*) FILTER (WHERE w.handle IS NOT NULL) AS by_workers,
            max(s.scanned_at) AS last_seen,
            max(c.posted_at) AS last_posted,
            coalesce(max(v.n), 0) AS served,
            coalesce(max(e.n), 0) AS served_ever,
            max(e.last_at) AS served_last
       FROM link_product_comment c
       LEFT JOIN link_comment_scan s ON s.url = c.url
       LEFT JOIN served v ON v.key = lower(btrim(c.text))
       LEFT JOIN served_ever e ON e.key = lower(btrim(c.text))
       LEFT JOIN workers w ON w.handle = lower(c.username)
       ${where}
      GROUP BY lower(btrim(c.text))
      ORDER BY count(DISTINCT c.url) DESC, count(*) DESC, min(c.text)
      LIMIT ${lim}`,
    args
  )
  // The totals are over the whole set, not the page of rows returned, or a
  // truncated list would report a truncated total.
  const { rows: tot } = await pool.query<{
    distinct: string
    hits: string
    links: string
    by_workers: string
  }>(
    `WITH workers AS (
       SELECT DISTINCT lower(substring(p.tiktok_url from '@([^/?#]+)')) AS handle
         FROM user_profile p WHERE p.tiktok_url IS NOT NULL
     )
     SELECT count(DISTINCT lower(btrim(c.text))) AS distinct,
            count(*) AS hits,
            count(DISTINCT c.url) AS links,
            count(*) FILTER (WHERE w.handle IS NOT NULL) AS by_workers
       FROM link_product_comment c
       ${since ? 'LEFT JOIN link_comment_scan s ON s.url = c.url' : ''}
       LEFT JOIN workers w ON w.handle = lower(c.username)
       ${where}`,
    urls.length ? [urls] : []
  )
  // How many rows the window had to hold back for want of a date. Reported, not
  // hidden: a count that silently shrinks is a count nobody can trust.
  const { rows: und } = since
    ? await pool.query<{ n: string }>(
        `SELECT count(*) AS n FROM link_product_comment c
          WHERE c.posted_at IS NULL
            ${urls.length ? 'AND c.url = ANY($1::text[])' : ''}
            ${inProducts ? `AND c.product ${inProducts}` : ''}`,
        urls.length ? [urls] : []
      )
    : { rows: [{ n: '0' }] }
  const { rows: srv } = await pool.query<{ served: string }>(
    `SELECT count(*) AS served FROM clicked_link k
      WHERE k.served_comment IS NOT NULL AND btrim(k.served_comment) <> ''
        ${urls.length ? 'AND k.url = ANY($1::text[])' : ''}${servedProducts}
        ${since ? `AND k.clicked_at >= ${since}` : ''}`,
    urls.length ? [urls] : []
  )
  return {
    rows: rows.map((r) => {
      const links = Number(r.links)
      const served = Number(r.served ?? 0)
      const servedEver = Number(r.served_ever ?? 0)
      return {
        text: r.text,
        links,
        hits: Number(r.hits),
        products: r.products ?? [],
        bestRank: r.best_rank,
        likes: Number(r.likes ?? 0),
        accounts: Number(r.accounts ?? 0),
        ourAccounts: Number(r.our_accounts ?? 0),
        byWorkers: Number(r.by_workers ?? 0),
        lastSeen: r.last_seen ? r.last_seen.toISOString() : null,
        lastPosted: r.last_posted ? r.last_posted.toISOString() : null,
        served,
        servedEver,
        servedLast: r.served_last ? r.served_last.toISOString() : null,
        // NULL, NOT ZERO, when it was never handed out: the liker posts comments
        // of its own, and "no yield" is a different statement from "never tried".
        ratio: served > 0 ? Math.round((100 * links) / served) : null,
      }
    }),
    distinct: Number(tot[0]?.distinct ?? 0),
    hits: Number(tot[0]?.hits ?? 0),
    links: Number(tot[0]?.links ?? 0),
    served: Number(srv[0]?.served ?? 0),
    byWorkers: Number(tot[0]?.by_workers ?? 0),
    undated: Number(und[0]?.n ?? 0),
  }
}

// ── SOLVING A CAPTCHA FROM A PHONE, ANYWHERE ────────────────────────────────
//
// The liker runs headless on one machine at home. When TikTok puts a rotation
// puzzle in front of an account the run stops dead: the comment list renders as
// grey placeholders, the account stays signed in, and every symptom points at
// the DOM while none of them is the cause. Somebody has to drag a slider, and
// the wait gives up after a few minutes whether anyone noticed or not.
//
// Until now the only answer was to be at that machine. This table is the relay
// that removes that: the worker posts the puzzle here and polls for a verdict,
// and /admin/captcha — this app, already on the internet, already behind the
// admin login — shows it on a phone and sends the answer back.
//
// WHY THROUGH HERE rather than opening the liker's own control panel to the
// internet. That panel can start browsers signed in to real accounts and post
// public comments, and it binds to localhost for exactly that reason. This app
// is already deployed, already HTTPS, and already refuses anyone who is not the
// admin, so the phone needs no tunnel, no port forwarding and no new door into
// the house.
//
// THE PAYLOADS ARE SMALL AND SHORT-LIVED. Two base64 images of a hundred-odd
// pixels square, or one screenshot of the widget; tens of kilobytes, deleted as
// soon as the worker has read the answer, and pruned after an hour regardless.
// Nothing here is history worth keeping — an unanswered puzzle is stale within
// minutes, because the run it was blocking has long since moved on.
let captchaReady: Promise<void> | null = null

export function ensureCaptchaTable(): Promise<void> {
  if (!captchaReady) {
    captchaReady = pool
      .query(`
        CREATE TABLE IF NOT EXISTS captcha_request (
          id          TEXT PRIMARY KEY,
          -- Which account is stuck. Nine can be running at once and the answer
          -- has to go back to the right browser.
          profile     TEXT NOT NULL,
          -- 'rotate' is the disc-and-annulus puzzle, which one number solves.
          -- Anything else needs taps on a picture, so the payload differs.
          kind        TEXT NOT NULL,
          instruction TEXT NOT NULL DEFAULT '',
          -- rotate: the two images TikTok sent, base64, as the widget got them.
          outer_b64   TEXT,
          inner_b64   TEXT,
          -- other kinds: a screenshot of the widget, and its size in CSS pixels
          -- so a tap at a fraction of the picture maps back to a real click.
          shot_b64    TEXT,
          box_w       DOUBLE PRECISION,
          box_h       DOUBLE PRECISION,
          -- {"angle":n} | {"points":[[x,y]…]} | {"refresh":true} | {"give_up":true}
          answer      JSONB,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          answered_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS captcha_request_open
          ON captcha_request (created_at DESC);
      `)
      .then(() => undefined)
  }
  return captchaReady
}

export interface CaptchaRequest {
  id: string
  profile: string
  kind: string
  instruction: string
  outer: string | null
  inner: string | null
  shot: string | null
  boxW: number | null
  boxH: number | null
  answer: unknown | null
  createdAt: string
  answeredAt: string | null
}

function captchaRow(r: {
  id: string
  profile: string
  kind: string
  instruction: string
  outer_b64: string | null
  inner_b64: string | null
  shot_b64: string | null
  box_w: string | number | null
  box_h: string | number | null
  answer: unknown
  created_at: Date
  answered_at: Date | null
}): CaptchaRequest {
  return {
    id: r.id,
    profile: r.profile,
    kind: r.kind,
    instruction: r.instruction ?? '',
    outer: r.outer_b64,
    inner: r.inner_b64,
    shot: r.shot_b64,
    boxW: r.box_w === null ? null : Number(r.box_w),
    boxH: r.box_h === null ? null : Number(r.box_h),
    answer: r.answer ?? null,
    createdAt: r.created_at.toISOString(),
    answeredAt: r.answered_at ? r.answered_at.toISOString() : null,
  }
}

/**
 * An hour is generous and still finite.
 *
 * Called from the write paths rather than on a schedule: there is no cron here
 * that runs often enough to matter, and the table is only ever touched while a
 * run is actually blocked.
 */
export async function pruneCaptchaRequests(): Promise<number> {
  await ensureCaptchaTable()
  const { rowCount } = await pool.query(
    `DELETE FROM captcha_request WHERE created_at < now() - interval '1 hour'`
  )
  return rowCount ?? 0
}

/** Put one puzzle up for a person to look at. Returns its id. */
export async function createCaptchaRequest(v: {
  profile: string
  kind: string
  instruction?: string
  outer?: string | null
  inner?: string | null
  shot?: string | null
  boxW?: number | null
  boxH?: number | null
}): Promise<string> {
  await ensureCaptchaTable()
  await pruneCaptchaRequests().catch(() => 0)
  // The id carries the profile and the minute, which makes a stuck row readable
  // in the table without a join, and the random tail keeps two puzzles on one
  // account in one minute apart.
  const id =
    `${v.profile}-${Date.now().toString(36)}-` +
    Math.random().toString(36).slice(2, 8)
  // ONE OPEN PUZZLE PER ACCOUNT. A profile that met a captcha, timed out and met
  // another would otherwise leave the first on the page, and answering the wrong
  // one sends a drag to a browser that has moved on.
  await pool.query(`DELETE FROM captcha_request WHERE profile = $1 AND answer IS NULL`, [
    v.profile,
  ])
  await pool.query(
    `INSERT INTO captcha_request
       (id, profile, kind, instruction, outer_b64, inner_b64, shot_b64, box_w, box_h)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      id,
      v.profile,
      v.kind,
      v.instruction ?? '',
      v.outer ?? null,
      v.inner ?? null,
      v.shot ?? null,
      v.boxW ?? null,
      v.boxH ?? null,
    ]
  )
  return id
}

/** One puzzle, for the worker polling its own or the page rendering it. */
export async function getCaptchaRequest(id: string): Promise<CaptchaRequest | null> {
  await ensureCaptchaTable()
  const { rows } = await pool.query(
    `SELECT * FROM captcha_request WHERE id = $1`,
    [id]
  )
  return rows[0] ? captchaRow(rows[0]) : null
}

/**
 * Everything waiting on a person, newest first.
 *
 * Answered rows come too, briefly: the page has to be able to say "sent" rather
 * than have the card vanish the instant Submit is pressed, which reads as the
 * answer having been lost.
 */
export async function listCaptchaRequests(): Promise<CaptchaRequest[]> {
  await ensureCaptchaTable()
  await pruneCaptchaRequests().catch(() => 0)
  const { rows } = await pool.query(
    `SELECT * FROM captcha_request
      WHERE created_at > now() - interval '15 minutes'
      ORDER BY created_at DESC LIMIT 12`
  )
  return rows.map(captchaRow)
}

/** Save what the person decided. False when that puzzle is already gone. */
export async function answerCaptchaRequest(id: string, answer: unknown): Promise<boolean> {
  await ensureCaptchaTable()
  const { rowCount } = await pool.query(
    `UPDATE captcha_request
        SET answer = $2::jsonb, answered_at = now()
      WHERE id = $1 AND answer IS NULL`,
    [id, JSON.stringify(answer)]
  )
  return (rowCount ?? 0) > 0
}

/**
 * The worker has read the answer and acted on it, so the row is finished.
 *
 * Deleted rather than flagged: the only reader is gone, the images are the
 * biggest thing in the table, and a "done" row on the page is one more thing to
 * scroll past while another account is stuck.
 */
export async function closeCaptchaRequest(id: string): Promise<void> {
  await ensureCaptchaTable()
  await pool.query(`DELETE FROM captcha_request WHERE id = $1`, [id])
}

/** Which links carry one exact comment, newest scan first. */
/**
 * Links carrying a comment of ours with no posting date, oldest scan first.
 *
 * A row has no date only because it was written before the scan learned to keep
 * one; re-reading the link fills it, since the date comes from TikTok rather than
 * from our clock. So this is not a repair of bad data — it is the same extract,
 * aimed at exactly the links that would benefit.
 *
 * OLDEST SCAN FIRST, because those are also the links whose comment list is most
 * out of date: the pass that fills the dates re-reads the comments as it goes,
 * so the least-recently-checked link gets the most out of it.
 *
 * `urls` scopes it to the page's current filter; empty means everywhere.
 */
/**
 * The best comments this product has, by whichever measure the admin chose.
 *
 * SAME NUMBERS AS THE FREQUENCY MODAL, deliberately: this is that list, filtered
 * to one product and cut to the top N. If serving is going to be driven by a
 * ranking, the ranking has to be the one the admin can see and argue with.
 *
 *   links     how many videos carry it — reach
 *   ratio     how often a serving ends up on the link — yield
 *   balanced  half of each, normalised against the best in the list, because a
 *             count that runs to 200 and a percentage under 30 do not add
 *
 * Cached, because it is two grouped scans and a click cannot wait for them.
 */
export async function getTopCommentsForProduct(
  product: string,
  opt: TopListSetting
): Promise<{ text: string; links: number; ratio: number | null; served: number; chance: number }[]> {
  const key = `topComments:${product}:${opt.rank}:${opt.days}:${opt.count}`
  return cached(key, TTL.scan, async () => {
    const t = await getProductCommentTally({
      product,
      days: opt.days,
      limit: 1000,
    }).catch(() => null)
    // ONE COMMENT, HOWEVER ITS NAME WAS SPELLED. Served under an alias, a
    // comment comes back from the scan as different text (ρυrіfуtеxt, not
    // purifytext) and the tally counts it as a separate comment - so its
    // servings and landings would split between two rows and neither would rank.
    // Merged on the folded text, shown under the plainest spelling.
    const merged = new Map<string, { text: string; plain: boolean; links: number; served: number }>()
    for (const r of t?.rows ?? []) {
      const key = flatFold(r.text)
      const plain = fold(r.text) === r.text.toLowerCase()
      const m = merged.get(key)
      if (!m) merged.set(key, { text: r.text, plain, links: r.links, served: r.served })
      else {
        if (plain && !m.plain) { m.text = r.text; m.plain = true }
        m.links += r.links
        m.served += r.served
      }
    }
    const rows = Array.from(merged.values()).map((m) => ({
      text: m.text,
      links: m.links,
      served: m.served,
      ratio: m.served > 0 ? Math.round((100 * m.links) / m.served) : null,
    }))
    // A ratio needs enough servings to mean anything; below that a comment is
    // ranked on reach alone rather than on a coin toss.
    const RATED = 20
    const rated = rows.filter((r) => r.served >= RATED && r.ratio !== null)
    const maxLinks = Math.max(1, ...rated.map((r) => r.links))
    const maxPct = Math.max(1, ...rated.map((r) => r.ratio ?? 0))
    const pool =
      opt.rank === 'links'
        ? rows.slice().sort((a, b) => b.links - a.links)
        : rated
            .slice()
            .sort((a, b) =>
              opt.rank === 'ratio'
                ? (b.ratio ?? 0) - (a.ratio ?? 0) || b.links - a.links
                : 0.5 * (b.links / maxLinks) +
                  0.5 * ((b.ratio ?? 0) / maxPct) -
                  (0.5 * (a.links / maxLinks) + 0.5 * ((a.ratio ?? 0) / maxPct))
            )
    // A ranking with nothing in it must not silently serve nothing: the caller
    // falls back to the written bank, which is what an empty list means.
    const top = pool.slice(0, opt.count)
    const chances = topServeChances(top)
    return top.map((r, i) => ({
      text: r.text,
      links: r.links,
      ratio: r.ratio,
      served: r.served,
      // This comment's share of the servings, in percent (see topServeChances).
      chance: Math.round(chances[i] * 10) / 10,
    }))
  })
}

export async function getUrlsMissingCommentDates(
  opts: { urls?: string[]; limit?: number } = {}
): Promise<string[]> {
  await ensureClickedTable()
  const urls = (opts.urls ?? []).filter((u) => typeof u === 'string' && u)
  const limit = Math.max(1, Math.min(500, opts.limit ?? 60))
  const { rows } = await pool.query<{ url: string }>(
    `SELECT c.url
       FROM link_product_comment c
       LEFT JOIN link_comment_scan s ON s.url = c.url
      WHERE c.posted_at IS NULL
        ${urls.length ? 'AND c.url = ANY($1::text[])' : ''}
      GROUP BY c.url, s.scanned_at
      ORDER BY s.scanned_at NULLS FIRST
      LIMIT ${urls.length ? '$2' : '$1'}`,
    urls.length ? [urls, limit] : [limit]
  )
  return rows.map((r) => r.url)
}

/** How many comment rows still have no posting date, and on how many links. */
export async function countMissingCommentDates(
  urls: string[] = []
): Promise<{ rows: number; links: number }> {
  await ensureClickedTable()
  const scoped = urls.filter((u) => typeof u === 'string' && u)
  const { rows } = await pool.query<{ n: string; links: string }>(
    `SELECT count(*) AS n, count(DISTINCT url) AS links
       FROM link_product_comment
      WHERE posted_at IS NULL
        ${scoped.length ? 'AND url = ANY($1::text[])' : ''}`,
    scoped.length ? [scoped] : []
  )
  return { rows: Number(rows[0]?.n ?? 0), links: Number(rows[0]?.links ?? 0) }
}

export async function getLinksForComment(
  text: string,
  limit = 200,
  days = 0,
  /** Only rows of these products (the admin's genre); all when omitted. */
  products?: string[]
): Promise<
  {
    url: string
    product: string
    rank: number
    likes: number
    username: string
    postedAt: string | null
  }[]
> {
  await ensureClickedTable()
  // THE SAME WINDOW AS THE LIST IT OPENS FROM. It used to ignore the window
  // entirely, so a row that qualified on one recent link expanded into every link
  // that ever carried the text — which is how a comment dated 18 August appeared
  // under "last 7 days". The rows are the evidence for the count above them; they
  // have to be the same rows.
  const n = Math.max(0, Math.min(3650, Math.round(days)))
  const since = n > 0 ? `AND c.posted_at >= now() - interval '${n} days'` : ''
  const { rows } = await pool.query<{
    url: string
    product: string
    rank: number
    likes: number
    username: string
    posted_at: Date | null
  }>(
    `SELECT c.url, c.product, c.rank, c.likes, c.username, c.posted_at
       FROM link_product_comment c
      WHERE lower(btrim(c.text)) = lower(btrim($1))
        ${since}
        ${products?.length ? `AND c.product IN (${products.map((p) => quoteLiteral(p)).join(', ')})` : ''}
      ORDER BY c.posted_at DESC NULLS LAST, c.rank, c.url
      LIMIT $2`,
    [text, Math.max(1, Math.min(500, limit))]
  )
  return rows.map((r) => ({
    url: r.url,
    product: r.product,
    rank: r.rank,
    likes: r.likes,
    username: r.username,
    postedAt: r.posted_at ? r.posted_at.toISOString() : null,
  }))
}

/** Scan rows for a set of URLs, with the products present on each. */
export async function getLinkScans(urls: string[]): Promise<Record<string, LinkScanRow>> {
  if (urls.length === 0) return {}
  await ensureClickedTable()
  const { rows } = await pool.query<{
    url: string; scanned_at: Date; read_count: number; total_count: number | null
    complete: boolean; our_count: number; best_rank: number | null
    top_text: string | null; top_user: string | null; top_likes: number | null
    products: string[] | null
  }>(
    `SELECT s.url, s.scanned_at, s.read_count, s.total_count, s.complete,
            s.our_count, s.best_rank, s.top_text, s.top_user, s.top_likes,
            array_agg(DISTINCT c.product) FILTER (WHERE c.product IS NOT NULL) AS products
       FROM link_comment_scan s
       LEFT JOIN link_product_comment c ON c.url = s.url
      WHERE s.url = ANY($1::text[])
      GROUP BY s.url, s.scanned_at, s.read_count, s.total_count, s.complete,
               s.our_count, s.best_rank, s.top_text, s.top_user, s.top_likes`,
    [urls]
  )
  const out: Record<string, LinkScanRow> = {}
  for (const r of rows) {
    out[r.url] = {
      url: r.url,
      scannedAt: r.scanned_at.toISOString(),
      readCount: r.read_count,
      totalCount: r.total_count,
      complete: r.complete,
      ourCount: r.our_count,
      bestRank: r.best_rank,
      topText: r.top_text,
      topUser: r.top_user,
      topLikes: r.top_likes,
      products: r.products ?? [],
    }
  }
  return out
}

/**
 * Scanned links whose top comment has neither a reply draft nor a skip verdict.
 *
 * Both exclusions matter: a link with a draft is done, and a link already judged
 * unrelated must not be re-judged — that is the difference between one pass over
 * the backlog and paying for the same verdicts on every run.
 */
export async function getLinksNeedingReplies(
  limit: number
): Promise<{ url: string; topText: string; topUser: string | null }[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; top_text: string; top_user: string | null }>(
    `SELECT s.url, s.top_text, s.top_user
       FROM link_comment_scan s
      WHERE COALESCE(s.top_text, '') <> ''
        AND NOT EXISTS (SELECT 1 FROM comment_reply_draft d WHERE d.url = s.url)
        AND NOT EXISTS (SELECT 1 FROM comment_reply_skip k WHERE k.url = s.url)
      ORDER BY s.top_likes DESC NULLS LAST
      LIMIT $1`,
    [Math.max(1, Math.min(500, limit))]
  )
  return rows.map((r) => ({ url: r.url, topText: r.top_text, topUser: r.top_user }))
}

/** Record top comments that are not about humanizers or AI detection. */
export async function saveReplySkips(
  rows: { url: string; topText: string }[]
): Promise<number> {
  if (rows.length === 0) return 0
  await ensureClickedTable()
  const { rowCount } = await pool.query(
    `INSERT INTO comment_reply_skip (url, top_text)
     SELECT u, t FROM unnest($1::text[], $2::text[]) AS x(u, t)
     ON CONFLICT (url) DO NOTHING`,
    [rows.map((r) => r.url), rows.map((r) => r.topText.slice(0, 500))]
  )
  return rowCount ?? 0
}

export async function countReplySkips(): Promise<number> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ n: string }>('SELECT count(*)::text AS n FROM comment_reply_skip')
  return Number(rows[0]?.n ?? 0)
}

/** Forget every skip verdict, so unrelated comments are judged again. */
export async function clearReplySkips(): Promise<number> {
  await ensureClickedTable()
  const { rowCount } = await pool.query('DELETE FROM comment_reply_skip')
  return rowCount ?? 0
}

export async function saveReplyDrafts(
  drafts: { url: string; topText: string; topUser: string | null; product: string; reply: string }[]
): Promise<number> {
  if (drafts.length === 0) return 0
  await ensureClickedTable()
  const { rowCount } = await pool.query(
    `INSERT INTO comment_reply_draft (url, top_text, top_user, product, reply)
     SELECT u, t, tu, p, r
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[])
            AS x(u, t, tu, p, r)`,
    [drafts.map((d) => d.url), drafts.map((d) => d.topText.slice(0, 500)),
     drafts.map((d) => d.topUser ?? ''), drafts.map((d) => d.product),
     drafts.map((d) => d.reply.slice(0, 500))]
  )
  return rowCount ?? 0
}

export interface ReplyDraftRow {
  id: number
  url: string
  topText: string
  topUser: string | null
  product: string
  reply: string
  createdAt: string
  used: boolean
  /** Comments TikTok reports on the link, and how many the scan could read. */
  commentTotal: number | null
  commentRead: number | null
}

export async function getReplyDrafts(opts: {
  offset: number
  limit: number
  q?: string
  /** Only drafts for these products (the admin's genre); all when omitted. */
  products?: string[]
}): Promise<{ rows: ReplyDraftRow[]; matched: number }> {
  await ensureClickedTable()
  const q = (opts.q ?? '').trim()
  const params: unknown[] = q ? [`%${q}%`] : []
  const conds: string[] = q ? [`(d.top_text ILIKE $1 OR d.reply ILIKE $1 OR d.url ILIKE $1)`] : []
  if (opts.products?.length) {
    params.push(opts.products)
    conds.push(`d.product = ANY($${params.length}::text[])`)
  }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
  const { rows: cnt } = await pool.query<{ n: string }>(
    `SELECT count(*)::text AS n FROM comment_reply_draft d ${where}`,
    params
  )
  const { rows } = await pool.query<{
    id: string; url: string; top_text: string; top_user: string | null
    product: string; reply: string; created_at: Date; used: boolean
    total_count: number | null; read_count: number | null
  }>(
    `SELECT d.id, d.url, d.top_text, d.top_user, d.product, d.reply, d.created_at, d.used,
            s.total_count, s.read_count
       FROM comment_reply_draft d
       LEFT JOIN link_comment_scan s ON s.url = d.url
       ${where}
      ORDER BY d.created_at DESC, d.id DESC
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, Math.max(1, Math.min(200, opts.limit)), Math.max(0, opts.offset)]
  )
  return {
    matched: Number(cnt[0]?.n ?? 0),
    rows: rows.map((r) => ({
      id: Number(r.id),
      url: r.url,
      topText: r.top_text,
      topUser: r.top_user,
      product: r.product,
      reply: r.reply,
      createdAt: r.created_at.toISOString(),
      used: r.used,
      commentTotal: r.total_count,
      commentRead: r.read_count,
    })),
  }
}

export async function setReplyUsed(id: number, used: boolean): Promise<void> {
  await ensureClickedTable()
  await pool.query('UPDATE comment_reply_draft SET used = $2 WHERE id = $1', [id, used])
}

// ── Comment presence ─────────────────────────────────────────────────────────

export interface PresenceDay {
  day: string
  checked: number
  found: number
  skipped: number
  pct: number | null
}

/**
 * SQL predicate excluding blocked users from a presence scan.
 *
 * blocked_user is keyed by EMAIL (and by bank / TikTok fingerprints), not by
 * user_id — a block has to survive someone signing up again — so the join goes
 * through the auth user's email. Scoring a blocked account would burn minutes of
 * TikTok reads on someone who cannot work anyway, and put a badge on a row the
 * admin has already dealt with.
 *
 * user_id is checked too: a block recorded before the email was known still
 * counts.
 */
const NOT_BLOCKED = `
  NOT EXISTS (
    SELECT 1 FROM blocked_user b
     WHERE (b.email IS NOT NULL AND b.email = lower(au.email))
        OR (b.user_id IS NOT NULL AND b.user_id = c.user_id)
  )`

/**
 * Links a user opened on one day (UTC) whose comments can be read — TikTok, plus
 * YouTube and Reddit when their keys are set (lib/platformComments) — newest first.
 */
/**
 * NOT A LINK THE ADMIN TOLD THEM TO DELETE THEIR COMMENT FROM (lib/commentRemoval).
 * Those comments are gone because we asked, so the comment check must not count
 * them as missing — no pause, no block, and the worker is told their pay is not
 * reduced. `userParam` is the SQL placeholder holding the user id ($1).
 * (comment_removal is created by lib/commentRemoval; it exists in the database.)
 */
function notRemovalSql(col: string, userParam = '$1'): string {
  return `NOT EXISTS (SELECT 1 FROM comment_removal x
            WHERE x.user_id = ${userParam} AND x.url = ${col})`
}

export async function getClickedOnDay(userId: string, day: string): Promise<string[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    `SELECT url FROM clicked_link
      WHERE user_id = $1 AND clicked_at::date = $2::date AND ${verifiableUrlSql('url')}
        AND ${notRemovalSql('url')}
      -- url breaks ties so the order is identical on every call. The day cap
      -- picks links by position, and a wobbling order would pick a different
      -- hundred each pass and defeat the resume ledger.
      ORDER BY clicked_at DESC, url`,
    [userId, day]
  )
  return rows.map((r) => r.url)
}

/** Users who opened at least one TikTok link on `day`, with their profile handle. */
export async function getClickersOnDay(
  day: string
): Promise<{ userId: string; tiktokUrl: string; clicks: number }[]> {
  await Promise.all([ensureClickedTable(), ensureUserProfileTable(), ensureBlockedUserTable()])
  const { rows } = await pool.query<{ user_id: string; tiktok_url: string; n: string }>(
    `SELECT c.user_id, p.tiktok_url, count(*)::text AS n
       FROM clicked_link c
       JOIN user_profile p ON p.user_id = c.user_id
       JOIN "user" au ON au.id = c.user_id
      WHERE c.clicked_at::date = $1::date
        AND ${verifiableUrlSql('c.url')}
        AND p.tiktok_url IS NOT NULL AND p.tiktok_url <> ''
        AND ${NOT_BLOCKED}
      GROUP BY c.user_id, p.tiktok_url
      ORDER BY count(*) DESC`,
    [day]
  )
  return rows.map((r) => ({ userId: r.user_id, tiktokUrl: r.tiktok_url, clicks: Number(r.n) }))
}

/**
 * Users active in the last `days` days, with the most recent day they clicked.
 *
 * The admin sweep scores each user against their LAST active day rather than
 * today: someone who worked on Monday and not since should still be scored on
 * Monday's links, not on an empty today.
 */
export async function getRecentClickers(
  days: number
): Promise<{ userId: string; tiktokUrl: string; lastDay: string; clicks: number }[]> {
  await Promise.all([ensureClickedTable(), ensureUserProfileTable(), ensureBlockedUserTable()])
  const { rows } = await pool.query<{
    user_id: string; tiktok_url: string; last_day: Date; n: string
  }>(
    `SELECT c.user_id, p.tiktok_url, max(c.clicked_at)::date AS last_day, count(*)::text AS n
       FROM clicked_link c
       JOIN user_profile p ON p.user_id = c.user_id
       JOIN "user" au ON au.id = c.user_id
      WHERE c.clicked_at >= now() - ($1::int || ' days')::interval
        AND ${verifiableUrlSql('c.url')}
        AND p.tiktok_url IS NOT NULL AND p.tiktok_url <> ''
        AND ${NOT_BLOCKED}
      GROUP BY c.user_id, p.tiktok_url
      ORDER BY max(c.clicked_at) DESC`,
    [days]
  )
  return rows.map((r) => ({
    userId: r.user_id,
    tiktokUrl: r.tiktok_url,
    lastDay: r.last_day.toISOString().slice(0, 10),
    clicks: Number(r.n),
  }))
}

// ── Pipeline cycles ──────────────────────────────────────────────────────────

export interface PipelineCycle {
  id: number
  startedAt: string
  finishedAt: string | null
  stages: Record<string, Record<string, unknown>>
}

/** Open a cycle. Returns its id, which the stages fold their totals into. */
export async function startPipelineCycle(): Promise<number> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO pipeline_cycle DEFAULT VALUES RETURNING id'
  )
  return Number(rows[0].id)
}

/**
 * Record what one stage did.
 *
 * Merged rather than replaced: a stage can take many ticks, and the last tick's
 * numbers alone would report a slice as though it were the whole stage. Counts
 * accumulate; everything else takes the newest value.
 */
export async function recordPipelineStage(
  cycleId: number,
  stage: string,
  summary: Record<string, unknown>,
  addCounts: string[] = []
): Promise<void> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ stages: Record<string, Record<string, unknown>> }>(
    'SELECT stages FROM pipeline_cycle WHERE id = $1',
    [cycleId]
  )
  const stages = rows[0]?.stages ?? {}
  const prev = stages[stage] ?? {}
  const next: Record<string, unknown> = { ...prev, ...summary }
  for (const k of addCounts) {
    const a = Number(prev[k])
    const b = Number(summary[k])
    if (Number.isFinite(b)) next[k] = (Number.isFinite(a) ? a : 0) + b
  }
  next.ticks = (Number(prev.ticks) || 0) + 1
  stages[stage] = next
  await pool.query('UPDATE pipeline_cycle SET stages = $2::jsonb WHERE id = $1', [
    cycleId,
    JSON.stringify(stages),
  ])
}

/** Close a cycle. */
export async function finishPipelineCycle(cycleId: number): Promise<void> {
  await ensureClickedTable()
  await pool.query('UPDATE pipeline_cycle SET finished_at = now() WHERE id = $1', [cycleId])
}

/** Record what the extract stage saw on these links this cycle. */
export async function savePipelineScans(
  cycleId: number,
  rows: { url: string; ourCount: number; readCount: number; rankCluster: number | null; dateCluster: number | null }[]
): Promise<void> {
  if (rows.length === 0) return
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO pipeline_scan (cycle_id, url, our_count, read_count, rank_cluster, date_cluster)
     SELECT $1, u, o, r, rc, dc
       FROM unnest($2::text[], $3::int[], $4::int[], $5::int[], $6::int[]) AS x(u, o, r, rc, dc)
     ON CONFLICT (cycle_id, url) DO UPDATE SET
       our_count = EXCLUDED.our_count, read_count = EXCLUDED.read_count,
       rank_cluster = EXCLUDED.rank_cluster, date_cluster = EXCLUDED.date_cluster`,
    [
      cycleId,
      rows.map((r) => r.url),
      rows.map((r) => r.ourCount),
      rows.map((r) => r.readCount),
      rows.map((r) => r.rankCluster),
      rows.map((r) => r.dateCluster),
    ]
  )
}

export interface CoverageRow {
  /** '' for the overall figure, else 'rank 4' / 'date 2'. */
  cluster: string
  /** Links read in the LATER cycle that were also read in the earlier one. */
  compared: number
  /** Of those, how many had none of ours in the earlier cycle. */
  lacked: number
  /** Of those lacking, how many have at least one of ours now. */
  gained: number
  /** Links read in the later cycle, whatever the earlier one saw. */
  read: number
  /** Of those, carrying at least one of ours now. */
  withOurs: number
}

/**
 * Compare two cycles link by link.
 *
 * Only links BOTH cycles read can be compared: a link the later cycle did not
 * reach says nothing about whether it gained a comment, and counting it as "not
 * gained" would report the scan's own coverage as a failure to place comments.
 *
 * The two dimensions are reported differently on purpose. There are thirty
 * search-rank clusters and they are ONE population as far as this question goes,
 * so they come back as a single row. The posted-date side covers only the top
 * three and those are worth seeing apart, so they come back one row each.
 *
 * A link can sit in a rank cluster and a date cluster at once, so the two
 * results overlap rather than summing.
 */
export async function getCycleCoverage(
  earlierId: number,
  laterId: number,
  by: 'rank' | 'date'
): Promise<CoverageRow[]> {
  await ensureClickedTable()
  const col = by === 'rank' ? 'rank_cluster' : 'date_cluster'
  const perCluster = by === 'date'
  const { rows } = await pool.query<{
    cluster: number | null
    compared: number
    lacked: number
    gained: number
    read: number
    with_ours: number
  }>(
    `SELECT ${perCluster ? `cur.${col}` : 'NULL::int'} AS cluster,
            COUNT(*) FILTER (WHERE prev.url IS NOT NULL)::int                        AS compared,
            COUNT(*) FILTER (WHERE prev.our_count = 0)::int                          AS lacked,
            COUNT(*) FILTER (WHERE prev.our_count = 0 AND cur.our_count > 0)::int    AS gained,
            COUNT(*)::int                                                            AS read,
            COUNT(*) FILTER (WHERE cur.our_count > 0)::int                           AS with_ours
       FROM pipeline_scan cur
       LEFT JOIN pipeline_scan prev ON prev.url = cur.url AND prev.cycle_id = $1
      WHERE cur.cycle_id = $2 AND cur.${col} IS NOT NULL
      ${perCluster ? `GROUP BY cur.${col} ORDER BY cur.${col}` : ''}`,
    [earlierId, laterId]
  )
  return rows
    // The ungrouped form still returns a row when nothing matched; drop it, or
    // the report shows a table of zeroes rather than saying there is nothing.
    .filter((r) => r.read > 0)
    .map((r) => ({
      cluster: perCluster ? `date cluster ${r.cluster}` : 'all search-rank clusters',
      compared: r.compared,
      lacked: r.lacked,
      gained: r.gained,
      read: r.read,
      withOurs: r.with_ours,
    }))
}

/** Keep the table from growing without bound: drop scans for old cycles. */
export async function prunePipelineScans(keepCycles = 8): Promise<number> {
  await ensureClickedTable()
  const { rowCount } = await pool.query(
    `DELETE FROM pipeline_scan
      WHERE cycle_id NOT IN (
        SELECT id FROM pipeline_cycle ORDER BY started_at DESC LIMIT $1
      )`,
    [Math.max(2, keepCycles)]
  )
  return rowCount ?? 0
}

/** Cycles newest first, for the report. */
export async function getPipelineCycles(limit = 60): Promise<PipelineCycle[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{
    id: string
    started_at: Date
    finished_at: Date | null
    stages: Record<string, Record<string, unknown>> | null
  }>(
    `SELECT id, started_at, finished_at, stages
       FROM pipeline_cycle ORDER BY started_at DESC LIMIT $1`,
    [Math.max(1, Math.min(500, limit))]
  )
  return rows.map((r) => ({
    id: Number(r.id),
    startedAt: r.started_at.toISOString(),
    finishedAt: r.finished_at ? r.finished_at.toISOString() : null,
    stages: r.stages ?? {},
  }))
}

/** One named value, or null when it has never been set. */
export async function getAppState(key: string): Promise<string | null> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ value: string }>(
    'SELECT value FROM app_kv WHERE key = $1',
    [key]
  )
  return rows[0]?.value ?? null
}

// ── Which LLM every generation uses ──────────────────────────────────────────
// One setting for the whole app: comments, replies, title classification and
// audience analysis all run through llmChat, so choosing here changes all of
// them. Stored rather than compiled in so it can be switched without a deploy —
// which is the point when one model starts refusing or drifting.

/** The chosen model, or the default when nothing has been chosen. */
export async function getLlmModel(): Promise<LlmModel> {
  const v = await getAppState('llm_model').catch(() => null)
  return isLlmModel(v) ? v : DEFAULT_LLM_MODEL
}

/** Choose the model. Anything not on the list is refused rather than stored. */
export async function setLlmModel(model: string): Promise<LlmModel> {
  if (!isLlmModel(model)) throw new Error(`Unknown model: ${model}`)
  await setAppState('llm_model', model)
  return model
}

/** Set one named value. */
export async function setAppState(key: string, value: string): Promise<void> {
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO app_kv (key, value) VALUES ($1, $2)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [key, value]
  )
}

// ── How the two clusterings are mixed ────────────────────────────────────────
// A percentage, set on the admin Links page: how often a served link is drawn
// from the posted-date ordering rather than the search-rank one. Replaces the
// old five-minute rank/date schedule, which made the ratio depend on the clock.

const CLUSTER_DATE_SHARE_KEY = 'cluster_date_share'

export async function getClusterDateShare(): Promise<number> {
  const raw = await getAppState(CLUSTER_DATE_SHARE_KEY).catch(() => null)
  return clampShare(raw)
}

const CLUSTER_PHOTO_PENALTY_KEY = 'cluster_photo_rank_penalty'

/** The factor photos' search ranks are multiplied by (1 = none). See lib/clusterMix. */
export async function getPhotoRankPenalty(): Promise<number> {
  const raw = await getAppState(CLUSTER_PHOTO_PENALTY_KEY).catch(() => null)
  return clampPhotoPenalty(raw)
}

export async function setPhotoRankPenalty(v: unknown): Promise<number> {
  const n = clampPhotoPenalty(v)
  await setAppState(CLUSTER_PHOTO_PENALTY_KEY, String(n))
  invalidate('adminLinks:')
  return n
}

export async function setClusterDateShare(pct: number): Promise<number> {
  const v = clampShare(pct)
  await setAppState(CLUSTER_DATE_SHARE_KEY, String(v))
  return v
}

// ── How much of a worker's list each product genre gets ────────────────
//
// Three numbers, one per genre, stored as three keys rather than one JSON blob
// so a half-written save cannot lose the others.
//
// Read by BOTH feeds — the web dashboard and the app — so a change here changes
// what every worker is shown next, which is the whole point of it being a
// setting and not a constant.
const GENRE_MIX_KEY = (genre: string) => `genre_mix_${genre}`

export async function getGenreMix(): Promise<GenreMix> {
  const entries = await Promise.all(
    GENRES.map(async (g) => [g, clampGenreShare(await getAppState(GENRE_MIX_KEY(g)).catch(() => null))] as const)
  )
  const stored = Object.fromEntries(entries) as GenreMix
  // Nothing set at all is the default, not three zeros: genreWeights would fall
  // back anyway, and returning the default here means the admin form shows what
  // is actually in force.
  const total = GENRES.reduce((a, g) => a + stored[g], 0)
  return total > 0 ? stored : { ...DEFAULT_GENRE_MIX }
}

/** Save the shares, clamped, and return what was stored. */
export async function saveGenreMix(v: Partial<GenreMix>): Promise<GenreMix> {
  const current = await getGenreMix()
  const next = { ...current } as GenreMix
  for (const g of GENRES) {
    if (v[g] !== undefined) next[g] = clampGenreShare(v[g])
  }
  await Promise.all(GENRES.map((g) => setAppState(GENRE_MIX_KEY(g), String(next[g]))))
  return next
}

// ── Serve only links that carry none of our comments ────────────────────────
// Off by default. On, the app and the web dashboard withhold every link already
// known to carry one of our product comments, so a session is spent on videos
// nobody has commented on yet.
//
// "Known to carry one" is the only thing that can be excluded. A link nobody has
// extracted might have ten of ours on it or none — that is what UNEXTRACTED
// means — and withholding those too would cut the pool from ~148k to the 13k
// that have actually been read, which is not what "no product comments" is
// asking for.

const SERVE_ONLY_CLEAN_KEY = "serve_only_clean"

export async function getServeOnlyClean(): Promise<boolean> {
  const raw = await getAppState(SERVE_ONLY_CLEAN_KEY).catch(() => null)
  return raw === "1"
}

export async function setServeOnlyClean(on: boolean): Promise<boolean> {
  await setAppState(SERVE_ONLY_CLEAN_KEY, on ? "1" : "0")
  return on
}

/**
 * Every URL an extraction has found one of our comments on.
 *
 * Just the URLs — the serving paths only need to know WHETHER, and the full
 * per-product counts are a much larger read for a set membership test.
 */
/**
 * The genre of each of this worker's recent clicks, per platform, newest first:
 * where they are in the genre blocks (see interleaveByWeight). A click with no
 * product has no genre and reads as '' — it ends a run rather than extending
 * one.
 */
export async function getRecentClickGenres(
  userId: string,
  limit = 100
): Promise<Record<string, string[]>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ platform: string | null; product: string | null }>(
    `SELECT platform, product FROM clicked_link
      WHERE user_id = $1 AND clicked_at > now() - interval '2 days'
      ORDER BY clicked_at DESC LIMIT $2`,
    [userId, Math.max(1, Math.min(500, limit))]
  )
  const out: Record<string, string[]> = {}
  for (const r of rows) {
    const p = r.platform ?? ''
    ;(out[p] ??= []).push(r.product ? genreOfProduct(r.product) : '')
  }
  return out
}

/** The ratio retirement setting (see OUR_RATIO_RETIRE_DEFAULT); 0 = off. */
export async function getOurRatioRetirePct(): Promise<number> {
  const raw = await getAppState('our_ratio_retire_pct').catch(() => null)
  return raw === null || raw === undefined ? OUR_RATIO_RETIRE_DEFAULT : clampOurRatioPct(raw)
}

export async function setOurRatioRetirePct(v: unknown, genre?: string): Promise<number> {
  const pct = clampOurRatioPct(v)
  await setAppState(genre ? `our_ratio_retire_pct:${genre}` : 'our_ratio_retire_pct', String(pct))
  invalidate('ourRatioRetired:')
  return pct
}

export interface RatioRule {
  pct: number
  min: number
  /**
   * SIZE TIERS. When present they replace the single pct/min: the share needed
   * to retire a link depends on how many comments it has, so a bigger section
   * retires at a smaller share of ours. `pct` / `min` above then only say
   * whether the rule is on (pct = the largest tier's share) and the first
   * tier's minimum, for the places that read just those.
   */
  steps?: RatioStep[]
}

/** One tier: links with up to `upTo` comments (null = any number above the last) retire at `pct` % AND `min` of ours. */
export interface RatioStep {
  upTo: number | null
  pct: number
  min: number
}

/** A clean, ordered tier list from anything stored or sent; [] when there is none. */
export function normaliseRatioSteps(v: unknown): RatioStep[] {
  if (!Array.isArray(v)) return []
  const rows: RatioStep[] = []
  for (const r of v) {
    if (!r || typeof r !== 'object') continue
    const o = r as Record<string, unknown>
    const up = o.upTo === null || o.upTo === '' || o.upTo === undefined ? null : Math.round(Number(o.upTo))
    if (up !== null && !(Number.isFinite(up) && up >= 1)) continue
    const mn = Math.round(Number(o.min))
    rows.push({
      upTo: up === null ? null : Math.min(10_000_000, up),
      pct: clampOurRatioPct(o.pct),
      min: Number.isFinite(mn) && mn > 0 ? Math.min(1_000_000, mn) : 0,
    })
  }
  const bounded = rows.filter((r) => r.upTo !== null).sort((a, b) => (a.upTo as number) - (b.upTo as number))
  const seen = new Set<number>()
  const out = bounded.filter((r) => (seen.has(r.upTo as number) ? false : (seen.add(r.upTo as number), true)))
  const open = rows.filter((r) => r.upTo === null).pop()
  if (open) out.push(open)
  return out
}

function rulePctOf(steps: RatioStep[]): number {
  return steps.reduce((m, s) => Math.max(m, s.pct), 0)
}

async function readRatioSteps(genre?: string): Promise<RatioStep[] | null> {
  const raw = await getAppState(genre ? `our_ratio_retire_steps:${genre}` : 'our_ratio_retire_steps').catch(() => null)
  if (!raw) return null
  try {
    const s = normaliseRatioSteps(JSON.parse(raw))
    return s.length ? s : null
  } catch {
    return null
  }
}

/** Save the tiers (an empty list removes them, so the single percentage applies again). */
export async function setOurRatioSteps(v: unknown, genre?: string): Promise<RatioStep[]> {
  const steps = normaliseRatioSteps(v)
  const key = genre ? `our_ratio_retire_steps:${genre}` : 'our_ratio_retire_steps'
  if (steps.length === 0) await pool.query('DELETE FROM app_kv WHERE key = $1', [key])
  else await setAppState(key, JSON.stringify(steps))
  invalidate('ourRatioRetired:')
  return steps
}

/** The SQL condition (on link_comment_scan `s` and the pending-served join `p`) for one rule. Numbers only are inlined. */
function ratioSql(pct: number, min: number, steps?: RatioStep[]): string {
  const ours = '(s.our_count + COALESCE(p.n, 0))'
  const cnt = '(GREATEST(COALESCE(s.total_count, 0), s.read_count, s.our_count, 1) + COALESCE(p.n, 0))'
  const cond = (pc: number, mn: number) =>
    pc > 0 ? `(${ours} * 100.0 >= ${Number(pc)} * ${cnt} AND ${ours} >= ${Math.round(Number(mn)) || 0})` : 'FALSE'
  if (!steps || steps.length === 0) return `${ours} > 0 AND ${cond(pct, min)}`
  const whens = steps
    .filter((x) => x.upTo !== null)
    .map((x) => `WHEN ${cnt} <= ${Math.round(Number(x.upTo))} THEN ${cond(x.pct, x.min)}`)
  const last = steps[steps.length - 1]
  if (whens.length === 0) return `${ours} > 0 AND ${cond(last.pct, last.min)}`
  return `${ours} > 0 AND CASE ${whens.join(' ')} ELSE ${cond(last.pct, last.min)} END`
}

const ruleKey = (r: { pct: number; min: number; steps?: RatioStep[] }) =>
  r.steps?.length ? `S${JSON.stringify(r.steps)}` : `${r.pct}:${r.min}`

/**
 * The ratio rule as each genre sees it. A genre that has saved its own percentage and/or
 * minimum uses them (the one it has not saved follows the shared value); every other genre
 * uses the shared rule. `own` says which of the two a genre has saved.
 */
export function getOurRatioRules(): Promise<{
  shared: RatioRule
  byGenre: Record<string, RatioRule>
  own: Record<string, { pct: boolean; min: boolean; steps?: boolean }>
}> {
  return cached('ourRatioRetired:rules', TTL.scan, async () => {
    const shared: RatioRule = { pct: await getOurRatioRetirePct().catch(() => 0), min: await getOurRatioMinComments().catch(() => 0) }
    const sharedSteps = await readRatioSteps()
    if (sharedSteps) {
      shared.steps = sharedSteps
      shared.pct = rulePctOf(sharedSteps)
      shared.min = sharedSteps[0].min
    }
    const byGenre: Record<string, RatioRule> = {}
    const own: Record<string, { pct: boolean; min: boolean; steps?: boolean }> = {}
    for (const g of GENRES) {
      const [p, m] = await Promise.all([
        getAppState(`our_ratio_retire_pct:${g}`).catch(() => null),
        getAppState(`our_ratio_retire_min_comments:${g}`).catch(() => null),
      ])
      const gs = await readRatioSteps(g)
      if (gs) {
        byGenre[g] = { pct: rulePctOf(gs), min: gs[0].min, steps: gs }
        own[g] = { pct: p != null, min: m != null, steps: true }
        continue
      }
      if (p == null && m == null) continue
      const mn = Math.round(Number(m))
      byGenre[g] = {
        pct: p == null ? shared.pct : clampOurRatioPct(p),
        min: m == null ? shared.min : Number.isFinite(mn) && mn > 0 ? mn : 0,
      }
      own[g] = { pct: p != null, min: m != null }
    }
    return { shared, byGenre, own }
  })
}

/** The rule one genre is held to, and which parts are its own. */
export async function getOurRatioRuleFor(genre: string): Promise<RatioRule & { own: { pct: boolean; min: boolean; steps?: boolean } }> {
  const { shared, byGenre, own } = await getOurRatioRules()
  return { ...(byGenre[genre] ?? shared), own: own[genre] ?? { pct: false, min: false } }
}

/** Drop a genre's own ratio rule so it follows the shared one again. */
export async function resetOurRatioRule(genre: string): Promise<void> {
  await pool.query('DELETE FROM app_kv WHERE key = ANY($1::text[])', [
    [`our_ratio_retire_pct:${genre}`, `our_ratio_retire_min_comments:${genre}`, `our_ratio_retire_steps:${genre}`],
  ])
  invalidate('ourRatioRetired:')
}

/**
 * The second half of the ratio rule, joined by AND: at least this many of OUR
 * products' comments must have been found on the video before the share can
 * retire it. 0 = no minimum. Without one, a video with 3 comments, 2 of them
 * ours, retires at 67% — two comments of ours retire a small section.
 */
export async function getOurRatioMinComments(): Promise<number> {
  const n = Math.round(Number(await getAppState('our_ratio_retire_min_comments').catch(() => null)))
  return Number.isFinite(n) && n > 0 ? n : 0
}

export async function setOurRatioMinComments(v: unknown, genre?: string): Promise<number> {
  const raw = Math.round(Number(v))
  const n = Number.isFinite(raw) ? Math.min(1_000_000, Math.max(0, raw)) : 0
  await setAppState(genre ? `our_ratio_retire_min_comments:${genre}` : 'our_ratio_retire_min_comments', String(n))
  invalidate('ourRatioRetired:')
  return n
}

/**
 * Links whose scanned comments are at least `pct`% ours AND that carry at least
 * the minimum of our comments (getOurRatioMinComments). The share's denominator
 * is the count TikTok reports, or the comments read when that is larger (it
 * reported none, or a stale number).
 */
/**
 * COMMENTS SERVED BUT NOT YET READ BACK. A scan only sees a comment after the
 * served-link check reads the link again (>= SERVED_LAG minutes after the click),
 * so for a while a link looks emptier than it is. Each click that was handed one
 * of our comments since the link's last scan (counting the scan as covering only
 * clicks older than 10 minutes) is assumed to be up: +1 ours, +1 total. Capped at
 * 2 hours; the next read replaces the estimate with the real numbers.
 */
const PENDING_SERVED_SQL = `(
  SELECT c.url, COUNT(*)::int AS n
    FROM clicked_link c
    JOIN link_comment_scan x ON x.url = c.url
   WHERE c.served_comment IS NOT NULL
     AND c.clicked_at > now() - interval '2 hours'
     AND c.clicked_at > x.scanned_at - interval '10 minutes'
   GROUP BY c.url
) p`

export async function getOurRatioRetiredUrls(pct: number, minComments?: number, steps?: RatioStep[]): Promise<string[]> {
  if (!(pct > 0)) return []
  const min = minComments ?? (await getOurRatioMinComments().catch(() => 0))
  return cached(`ourRatioRetired:${ruleKey({ pct, min, steps })}`, TTL.scan, async () => {
    await ensureClickedTable()
    const { rows } = await pool.query<{ url: string }>(
      `SELECT s.url FROM link_comment_scan s
         LEFT JOIN ${PENDING_SERVED_SQL} ON p.url = s.url
        WHERE ${ratioSql(pct, min, steps)}`
    )
    return rows.map((r) => r.url)
  })
}

/**
 * The pool's TikTok links retired by the ratio rule, for the feeds to add to
 * the click-quota retirements. Only TikTok: the scan reads TikTok comments.
 */
/** The URLs the ratio rule retires (any platform; null = the rule is off). */
export async function ratioRetiredHits(): Promise<{ has(url: string, genre: string): boolean } | null> {
  const { shared, byGenre } = await getOurRatioRules()
  // One set per distinct (percentage, minimum): a genre on the shared rule shares its set.
  const sets = new Map<string, Set<string>>()
  const keyOf = (r: RatioRule) => ruleKey(r)
  for (const r of [shared, ...Object.values(byGenre)]) {
    if (r.pct > 0 && !sets.has(keyOf(r))) {
      sets.set(keyOf(r), new Set(await getOurRatioRetiredUrls(r.pct, r.min, r.steps).catch(() => [] as string[])))
    }
  }
  if (sets.size === 0) return null
  return {
    has(url: string, genre: string) {
      const r = byGenre[genre] ?? shared
      return r.pct > 0 && (sets.get(keyOf(r))?.has(url) ?? false)
    },
  }
}

export async function ourRatioRetiredSet(
  videos: { url?: unknown; platform?: unknown; genre?: unknown }[]
): Promise<Set<string>> {
  const hits = await ratioRetiredHits()
  if (!hits) return new Set()
  const out = new Set<string>()
  for (const v of videos) {
    const url = String(v.url ?? '')
    if (url && String(v.platform ?? '') === 'tiktok' && hits.has(url, genreOfRow(v))) out.add(url)
  }
  return out
}

// ── A PRODUCT KEPT FOR THE LINKS NOBODY'S COMMENT STUCK ON ──────────────────
//
// Plenty of links have been opened by many workers and still carry none of our
// comments when scanned: whatever was posted there did not stay. Those links
// are usually RETIRED already (the click quota is 5+ users on TikTok), so they
// would never be served again.
//
// This rule hands them to one product (cohumanizer, as first set up):
//   • a link opened by MORE THAN `minUsers` workers (not counting this
//     product's own clicks), with NONE of our other products' comments found on
//     it — and, with `requireScanned`, only links the comment scan has actually
//     read, since an unscanned link might carry ten of ours,
//   • comes BACK into the feeds despite CLICK retirement, and is served this
//     product only, whatever product leads it,
//   • until our comments crowd it (the ratio rule, getOurRatioRetirePct) — the
//     only thing that retires a TikTok link. How often it has been served does
//     not end it.
// With `reserved`, the product is served on these links ONLY.

export interface ReviveRule {
  enabled: boolean
  product: string
  /** More than this many workers must have opened the link. */
  minUsers: number
  /** Only links the comment scan has read (and found none of ours on). */
  requireScanned: boolean
  /** Serve the product on these links only. */
  reserved: boolean
}

export const DEFAULT_REVIVE_RULE: ReviveRule = {
  enabled: false,
  product: 'cohumanizer',
  minUsers: 5,
  requireScanned: true,
  reserved: true,
}

const REVIVE_KEY = 'revive_product_rule'

export function clampReviveRule(v: unknown): ReviveRule {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof ReviveRule, unknown>>
  const int = (x: unknown, d: number, lo: number, hi: number) => {
    const n = Math.round(Number(x))
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d
  }
  const d = DEFAULT_REVIVE_RULE
  return {
    enabled: o.enabled === undefined ? d.enabled : o.enabled === true,
    product: typeof o.product === 'string' && o.product.trim() ? o.product.trim().toLowerCase() : d.product,
    minUsers: int(o.minUsers, d.minUsers, 0, 1000),
    requireScanned: o.requireScanned === undefined ? d.requireScanned : o.requireScanned === true,
    reserved: o.reserved === undefined ? d.reserved : o.reserved === true,
  }
}

export function getReviveRule(): Promise<ReviveRule> {
  return cached('revive:rule', TTL.blocked, async () => {
    const raw = await getAppState(REVIVE_KEY).catch(() => null)
    if (!raw) return { ...DEFAULT_REVIVE_RULE }
    try {
      return clampReviveRule(JSON.parse(raw))
    } catch {
      return { ...DEFAULT_REVIVE_RULE }
    }
  })
}

export async function setReviveRule(v: unknown, genre?: string): Promise<ReviveRule> {
  const rule = clampReviveRule(v)
  if (rule.enabled && !isProduct(rule.product)) throw new Error(`"${rule.product}" is not a product.`)
  // A genre's rule brings back links of THAT genre, so its product has to be one of its own.
  if (genre && rule.enabled && genreOfProduct(rule.product) !== genre) {
    throw new Error(`"${rule.product}" is not a product of this genre.`)
  }
  await setAppState(genre ? `${REVIVE_KEY}:${genre}` : REVIVE_KEY, JSON.stringify(rule))
  invalidate('revive:')
  return rule
}

/**
 * The revive rule ONE genre is under. Its own where it saved one; else the shared rule when
 * that rule's product belongs to this genre (that is how it worked before genres had their
 * own); else off, with a product of this genre picked so the form is ready to switch on.
 */
export async function getReviveRuleFor(genre: string): Promise<{ rule: ReviveRule; own: boolean }> {
  const raw = await getAppState(`${REVIVE_KEY}:${genre}`).catch(() => null)
  if (raw) {
    try {
      return { rule: clampReviveRule(JSON.parse(raw)), own: true }
    } catch {
      /* fall through to the shared rule */
    }
  }
  const shared = await getReviveRule()
  if (genreOfProduct(shared.product) === genre) return { rule: shared, own: false }
  return { rule: { ...DEFAULT_REVIVE_RULE, product: productsInGenre(genre)[0] ?? shared.product }, own: false }
}

/** Drop a genre's own revive rule so it follows the shared one again. */
export async function resetReviveRule(genre: string): Promise<void> {
  await pool.query('DELETE FROM app_kv WHERE key = $1', [`${REVIVE_KEY}:${genre}`])
  invalidate('revive:')
}

/** Every revive rule in force: one per genre, each applying to its own product's links. */
export function getReviveRules(): Promise<ReviveRule[]> {
  return cached('revive:rules', TTL.blocked, async () => {
    const out: ReviveRule[] = []
    for (const g of GENRES) {
      const { rule } = await getReviveRuleFor(g)
      // A genre's rule is only meaningful when its product belongs to it.
      if (rule.enabled && isProduct(rule.product) && genreOfProduct(rule.product) === g) out.push(rule)
    }
    return out
  })
}

/**
 * Every link the rule covers right now, whatever its platform or genre (those
 * are checked against the pool in reviveSet). About two seconds over the whole
 * click table, so it is cached for twice the pool's TTL.
 */
export function getReviveUrls(rule: ReviveRule): Promise<Set<string>> {
  const key = `revive:urls:${rule.product}:${rule.minUsers}:${rule.requireScanned}`
  return cached(key, TTL.pool * 2, async () => {
    await ensureClickedTable()
    // UNIQUE (user_id, url) on clicked_link: a row is a distinct worker.
    const { rows } = await pool.query<{ url: string }>(
      `SELECT url FROM (
         SELECT url,
                count(*) FILTER (WHERE product IS DISTINCT FROM $1) AS others
           FROM clicked_link GROUP BY url) c
        WHERE c.others > $2
          AND NOT EXISTS (SELECT 1 FROM link_product_comment p WHERE p.url = c.url AND p.product <> $1)
          AND ($3::boolean = false OR EXISTS (SELECT 1 FROM link_comment_scan s WHERE s.url = c.url))`,
      [rule.product, rule.minUsers, rule.requireScanned]
    )
    return new Set(rows.map((r) => r.url))
  })
}

/**
 * The pool's links the rule brings back, for the feeds to take OUT of their
 * retired set. Only links the product can actually be served on: its genre,
 * and a platform where it is active — otherwise a worker would be handed a
 * revived link with no comment for it.
 */
export async function reviveSet(
  videos: { url?: unknown; platform?: unknown; genre?: unknown }[]
): Promise<Set<string>> {
  const out = new Set<string>()
  for (const rule of await getReviveRules()) {
    ;(await reviveSetFor(rule, videos)).forEach((u) => out.add(u))
  }
  return out
}

/** The links ONE rule brings back (see reviveSet). */
export async function reviveSetFor(
  rule: ReviveRule,
  videos: { url?: unknown; platform?: unknown; genre?: unknown }[]
): Promise<Set<string>> {
  const out = new Set<string>()
  if (!rule.enabled || !isProduct(rule.product)) return out
  const hit = await getReviveUrls(rule)
  if (hit.size === 0) return out
  const genre = genreOfProduct(rule.product)
  // OUR COMMENTS STILL RETIRE IT: a revived link that the product's own
  // comments now crowd stays retired, so this never undoes the ratio rule.
  const ratio = await getOurRatioRuleFor(genre).catch(() => ({ pct: 0, min: 0 }))
  const crowded = new Set(ratio.pct > 0 ? await getOurRatioRetiredUrls(ratio.pct, ratio.min, (ratio as RatioRule).steps).catch(() => [] as string[]) : [])
  const okPlatform = new Map<string, boolean>()
  for (const v of videos) {
    const url = String(v.url ?? '')
    if (!url || !hit.has(url) || crowded.has(url) || genreOfRow(v) !== genre) continue
    const p = String(v.platform ?? '')
    if (!okPlatform.has(p)) {
      okPlatform.set(p, (await activeProductsForPlatform(p).catch(() => [] as string[])).includes(rule.product))
    }
    if (okPlatform.get(p)) out.add(url)
  }
  return out
}

/**
 * Narrow the products that may be served on `url` by the rule: only the rule's
 * product on a covered link, and (when reserved) everything but it elsewhere.
 * Idempotent, so it is safe to apply twice on one request.
 */
export async function applyReviveRule(url: string, products: readonly string[]): Promise<string[]> {
  const list = [...products]
  const rules = (await getReviveRules().catch(() => [] as ReviveRule[])).filter((r) => list.includes(r.product))
  if (rules.length === 0) return list
  const reserved = new Set<string>()
  for (const rule of rules) {
    const hit = await getReviveUrls(rule).catch(() => new Set<string>())
    if (hit.has(url)) return [rule.product]
    if (rule.reserved) reserved.add(rule.product)
  }
  return reserved.size ? list.filter((p) => !reserved.has(p)) : list
}

/**
 * The distinct TikTok links clicked (served to a worker and opened) in
 * [from, to), for the automatic cycle's extract stage. Sorted, so the stage's
 * cursor walks the same list on every tick.
 */
export async function getServedTiktokUrls(from: Date, to: Date): Promise<string[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    // NEWEST CLICK FIRST: the served-link check works through this list in order, so when it
    // is behind, the links a worker has just posted on are read before the older ones. The
    // order is fixed for a given window, so the check's cursor stays valid between ticks.
    `SELECT url FROM clicked_link
      WHERE platform = 'tiktok' AND clicked_at >= $1 AND clicked_at < $2
      GROUP BY url
      ORDER BY MAX(clicked_at) DESC, url`,
    [from, to]
  )
  return rows.map((r) => r.url)
}

export function getUrlsWithProductComments(): Promise<string[]> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  //
  // Watched. link_product_comment is rewritten for one link at a time, and only
  // by saveLinkScan, which stamps that link's link_comment_scan row in the same
  // breath — so "the links scanned since" is exactly "the links whose comments
  // may have changed", and only those are asked about again.
  return watched('urlsWithOurs', {
    tables: ['link_comment_scan', 'link_product_comment'],
    checkMs: TTL.scan,
    load: async () => {
      const at = await dbNow()
      const v = await getUrlsWithProductCommentsUncached()
      oursSet = new Set(v)
      watchMarks.urlsWithOurs = at
      return v
    },
    delta: async (_prev, ch) => {
      const mark = watchMarks.urlsWithOurs
      if (!mark || !oursSet || ch.link_comment_scan?.del) return null
      const at = await dbNow()
      const scanned = await urlsScannedSince(mark)
      if (scanned.length > 0) {
        const { rows } = await pool.query<{ url: string }>(
          `SELECT DISTINCT url FROM link_product_comment
            WHERE product IS NOT NULL AND url = ANY($1::text[])`,
          [scanned]
        )
        for (const u of scanned) oursSet.delete(u)
        for (const r of rows) oursSet.add(r.url)
      }
      watchMarks.urlsWithOurs = at
      return Array.from(oursSet)
    },
  })
}

let oursSet: Set<string> | null = null

/** Every link whose scan was saved since `mark` (with the delta margin). */
async function urlsScannedSince(mark: string): Promise<string[]> {
  const { rows } = await pool.query<{ url: string }>(
    `SELECT url FROM link_comment_scan WHERE scanned_at > $1::timestamptz - ${DELTA_MARGIN}`,
    [mark]
  )
  return rows.map((r) => r.url)
}

async function getUrlsWithProductCommentsUncached(): Promise<string[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    "SELECT DISTINCT url FROM link_product_comment WHERE product IS NOT NULL"
  )
  return rows.map((r) => r.url)
}

/** The database's own clock, as an ISO string.
 *
 * Freshness is compared against checked_at, which is written by now() on the
 * server. Taking the cutoff from the browser or a serverless instance instead
 * would drift, and a cutoff a few seconds in the future silently marks a whole
 * pass as stale. */
export async function dbNow(): Promise<string> {
  const { rows } = await pool.query<{ now: Date }>('SELECT now() AS now')
  return rows[0].now.toISOString()
}

/**
 * URLs already judged for this user/day, so a resumed pass skips them.
 *
 * `freshSince` is what stops a pass from reusing a verdict it did not make. A
 * link judged before that instant counts as UNJUDGED and gets read again, so
 * "check comment presence" means checking the links now rather than reprinting
 * what an earlier run concluded. Omit it to accept the ledger at any age, which
 * is what the per-link resume inside a single pass relies on.
 */
export async function getJudgedLinks(
  userId: string,
  day: string,
  freshSince?: string | null
): Promise<Set<string>> {
  await ensureClickedTable()
  const { rows } = freshSince
    ? await pool.query<{ url: string }>(
        `SELECT url FROM comment_presence_link
          WHERE user_id = $1 AND day = $2::date AND checked_at >= $3::timestamptz`,
        [userId, day, freshSince]
      )
    : await pool.query<{ url: string }>(
        'SELECT url FROM comment_presence_link WHERE user_id = $1 AND day = $2::date',
        [userId, day]
      )
  return new Set(rows.map((r) => r.url))
}

/** Record judged links, then refresh the day's totals from the ledger. */
export interface PresenceLinkRow {
  url: string
  day: string
  found: boolean
  judgeable: boolean
  /** What the user wrote, when the judging pass captured it. */
  text: string | null
  /** Comments on the video, as TikTok reported them at judging time. */
  comments: number | null
  hearts: number | null
  views: number | null
  isPhoto: boolean | null
  checkedAt: string
  /** When the user opened this link. Null if the click row is gone (a reset). */
  clickedAt: string | null
  /** The comment the server told them to post. Null for clicks recorded before
   *  it was stored, which is every click up to this change. */
  assigned: string | null
  /** The video's title, when the title fetch has cached one. */
  title: string | null
  /** Which product's comment pool this click drew from. Recorded since long
   *  before the text was, so it is the one clue old clicks still carry. */
  product: string | null
}

/**
 * Every link judged for one user, newest day first, with the video's own
 * numbers alongside.
 *
 * The counts come from link_stat (the hearts refresh) and are simply null for
 * links it has not reached — a missing number is shown as unknown rather than
 * as zero, because zero views is a claim and we do not have the evidence.
 */
export async function getPresenceLinks(
  userId: string,
  days = 7,
  limit = 400,
  /** One genre's products (the admin's switch); every genre when omitted. */
  products?: string[]
): Promise<PresenceLinkRow[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{
    url: string
    day: Date
    found: boolean
    judgeable: boolean
    comment_text: string | null
    comment_total: number | null
    heart_count: string | null
    view_count: string | null
    is_photo: boolean | null
    checked_at: Date
    clicked_at: Date | null
    served_comment: string | null
    product: string | null
    title: string | null
  }>(
    `SELECT l.url, l.day, l.found, l.judgeable, l.comment_text, l.comment_total,
            s.heart_count, s.view_count, s.is_photo, l.checked_at,
            c.clicked_at, c.served_comment, c.product, t.title
       FROM comment_presence_link l
       LEFT JOIN link_stat s ON s.url = l.url
       LEFT JOIN link_title t ON t.url = l.url
       -- LATERAL with ORDER BY/LIMIT rather than min(): a user can have more
       -- than one click row for the same link, and this takes the whole
       -- earliest row so the comment matches the time it reports.
       LEFT JOIN LATERAL (
         SELECT ck.clicked_at, ck.served_comment, ck.product
           FROM clicked_link ck
          WHERE ck.user_id = l.user_id AND ck.url = l.url
            AND ck.clicked_at::date = l.day
          ORDER BY ck.clicked_at
          LIMIT 1
       ) c ON true
      WHERE l.user_id = $1 AND l.day >= (now() - ($2::int || ' days')::interval)::date
        AND ($4::text[] IS NULL OR EXISTS (
              SELECT 1 FROM clicked_link k
               WHERE k.user_id = l.user_id AND k.url = l.url AND k.product = ANY($4::text[])))
      ORDER BY l.day DESC, l.found DESC, l.url
      LIMIT $3`,
    [userId, days, Math.max(1, Math.min(1000, limit)), products?.length ? products : null]
  )
  return rows.map((r) => ({
    url: r.url,
    day: r.day.toISOString().slice(0, 10),
    found: r.found,
    judgeable: r.judgeable,
    text: r.comment_text,
    comments: r.comment_total,
    hearts: r.heart_count === null ? null : Number(r.heart_count),
    views: r.view_count === null ? null : Number(r.view_count),
    isPhoto: r.is_photo,
    checkedAt: r.checked_at.toISOString(),
    clickedAt: r.clicked_at ? r.clicked_at.toISOString() : null,
    assigned: r.served_comment,
    title: r.title,
    product: r.product,
  }))
}

/** Fill in a comment captured after the fact (older rows predate the column). */
export async function setPresenceCommentText(
  userId: string,
  day: string,
  url: string,
  text: string | null,
  total: number | null
): Promise<void> {
  await pool.query(
    `UPDATE comment_presence_link
        SET comment_text = COALESCE($4, comment_text),
            comment_total = COALESCE($5, comment_total)
      WHERE user_id = $1 AND day = $2::date AND url = $3`,
    [userId, day, url, text, total]
  )
}
// ── The TikTok account behind a handle ───────────────────────────────────────

/**
 * Remember the numeric TikTok id a presence check saw on this user's comment.
 *
 * Stored against the handle it came from: if the user later changes their
 * profile link, the row no longer matches and is ignored, so the dashboard says
 * "unknown" rather than dating the account they used to have.
 */
export async function recordTiktokAccount(
  userId: string,
  handle: string,
  uid: string
): Promise<void> {
  if (!userId || !handle || !/^\d+$/.test(uid)) return
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO tiktok_account (user_id, handle, uid)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET
       handle = EXCLUDED.handle, uid = EXCLUDED.uid, seen_at = now()`,
    [userId, handle.toLowerCase(), uid]
  )
}

/** The YouTube / Reddit accounts a check has seen this user comment from. */
export async function getPlatformAccounts(userId: string): Promise<Record<string, string>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ platform: string; handle: string }>(
    'SELECT platform, handle FROM platform_account WHERE user_id = $1',
    [userId]
  )
  return Object.fromEntries(rows.map((r) => [r.platform, r.handle]))
}

export async function recordPlatformAccount(
  userId: string,
  platform: string,
  handle: string
): Promise<void> {
  const h = String(handle ?? '').trim().toLowerCase()
  if (!userId || !platform || !h || h === '[deleted]') return
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO platform_account (user_id, platform, handle) VALUES ($1, $2, $3)
     ON CONFLICT (user_id, platform) DO UPDATE SET handle = EXCLUDED.handle, seen_at = now()`,
    [userId, platform, h]
  )
}

/**
 * Which of these handles belong to SOMEONE ELSE on this platform — learned by a
 * check, or (YouTube) registered on their profile. A comment by one of them is
 * not this user's, however closely its words match what this user was given:
 * two workers can be handed the same comment for the same post.
 */
export async function handlesOwnedByOthers(
  userId: string,
  platform: string,
  handles: string[]
): Promise<Set<string>> {
  const hs = Array.from(new Set(handles.map((h) => h.toLowerCase()).filter(Boolean)))
  if (hs.length === 0) return new Set()
  await Promise.all([ensureClickedTable(), ensureUserProfileTable()])
  const { rows } = await pool.query<{ h: string }>(
    `SELECT handle AS h FROM platform_account
      WHERE platform = $2 AND user_id <> $1 AND handle = ANY($3::text[])
     UNION
     SELECT lower(substring(youtube_url from '@([A-Za-z0-9._-]+)')) AS h FROM user_profile
      WHERE $2 = 'youtube' AND user_id <> $1
        AND lower(substring(youtube_url from '@([A-Za-z0-9._-]+)')) = ANY($3::text[])`,
    [userId, platform, hs]
  )
  return new Set(rows.map((r) => r.h))
}

/**
 * When each of these links was opened and which comment it was handed. Used to
 * recognise a YouTube / Reddit comment by its words and its timing.
 */
export async function getClickHints(
  userId: string,
  urls: string[]
): Promise<Map<string, { servedComment: string | null; clickedAt: string }>> {
  const out = new Map<string, { servedComment: string | null; clickedAt: string }>()
  if (urls.length === 0) return out
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; served_comment: string | null; clicked_at: Date }>(
    `SELECT url, served_comment, clicked_at FROM clicked_link
      WHERE user_id = $1 AND url = ANY($2::text[])`,
    [userId, urls]
  )
  for (const r of rows) {
    out.set(r.url, { servedComment: r.served_comment, clickedAt: r.clicked_at.toISOString() })
  }
  return out
}

export interface TiktokAccountRow {
  handle: string
  uid: string
  /**
   * Where the id came from, because the two are not equally trustworthy.
   *
   *   'verified'  the account commented on the verification video at
   *               registration. We watched it happen, against a handle the
   *               worker had already registered.
   *   'seen'      the id turned up beside a comment during a presence scan.
   *               Good enough to date an account, but opportunistic: it is
   *               whatever was captured while judging something else.
   */
  source: 'verified' | 'seen'
}

/**
 * Every known TikTok id, by user id.
 *
 * VERIFICATION WINS. Both tables hold a (handle, uid) pair, and when they
 * disagree the registration one is the one that was watched: the worker
 * commented from the account they had registered, and the id came off that
 * comment. The scan-captured one is a by-product of judging something else and
 * can be stale — a worker who changed accounts has an old row in
 * tiktok_account until the next scan happens to notice.
 *
 * Callers still compare the handle against the profile before trusting either,
 * so a row describing an account the worker no longer uses is discarded there
 * rather than quietly dating the wrong account.
 */
export async function getTiktokAccounts(): Promise<Record<string, TiktokAccountRow>> {
  await Promise.all([ensureClickedTable(), ensureTiktokVerifyTable()])
  const [seen, verified] = await Promise.all([
    pool.query<{ user_id: string; handle: string; uid: string }>(
      'SELECT user_id, handle, uid FROM tiktok_account'
    ),
    pool.query<{ user_id: string; handle: string; uid: string }>(
      // Only rows that actually carry an id: a 'too_new' verdict has one, but a
      // row written before the id could be read does not, and an empty uid
      // would overwrite a perfectly good scanned one with nothing.
      `SELECT user_id, handle, uid FROM tiktok_verification
        WHERE uid IS NOT NULL AND uid <> ''`
    ),
  ])
  // THE ACCOUNT THEY USE NOW. The row only shows an age for the handle on their
  // profile, so when someone switches accounts (the paused screen, a profile
  // edit) the id that matches the NEW handle has to win — a verified id for the
  // old account would otherwise hide a scanned one for the new account, and the
  // row would read "—" for an account we do know the age of.
  const current = new Map(
    (
      await pool
        .query<{ user_id: string; tiktok_url: string | null }>(
          'SELECT user_id, tiktok_url FROM user_profile WHERE tiktok_url IS NOT NULL'
        )
        .catch(() => ({ rows: [] as { user_id: string; tiktok_url: string | null }[] }))
    ).rows.map((r) => [
      r.user_id,
      (String(r.tiktok_url ?? '').match(/@([^/?#\s]+)/)?.[1] ?? '').toLowerCase(),
    ])
  )
  const out: Record<string, TiktokAccountRow> = {}
  const put = (userId: string, row: TiktokAccountRow) => {
    const now = current.get(userId)
    const have = out[userId]
    // Replace what is there unless it matches the current handle and this does not.
    if (have && now && have.handle === now && row.handle !== now) return
    out[userId] = row
  }
  for (const r of seen.rows) put(r.user_id, { handle: String(r.handle).toLowerCase(), uid: r.uid, source: 'seen' })
  for (const r of verified.rows) {
    put(r.user_id, { handle: String(r.handle).toLowerCase(), uid: r.uid, source: 'verified' })
  }
  return out
}

/**
 * A link where this user's comment was found, newest first.
 *
 * Used to learn the id for a user scored before it was being captured: one
 * re-read of a link already known to carry their comment is enough.
 */
export async function getFoundPresenceLinks(userId: string, limit = 5): Promise<string[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    // DISTINCT ON, because one link judged on several days is several rows —
    // and a caller with four tries would spend them all re-reading it.
    `SELECT url FROM (
       SELECT DISTINCT ON (url) url, day, checked_at
         FROM comment_presence_link
        WHERE user_id = $1 AND found
        ORDER BY url, day DESC, checked_at DESC
     ) t
      ORDER BY t.day DESC, t.checked_at DESC
      LIMIT $2`,
    [userId, Math.max(1, Math.min(20, limit))]
  )
  return rows.map((r) => r.url)
}

export async function saveJudgedLinks(
  userId: string,
  day: string,
  links: { url: string; found: boolean; judgeable: boolean; text?: string | null; total?: number | null }[],
  /** When the current pass began. Given, the day's totals count only verdicts
   *  from this pass — see the comment on the recompute below. */
  freshSince?: string | null,
  /**
   * Whether to recompute the day's score row from these verdicts.
   *
   * FALSE FOR A SAMPLE THAT IS NOT THE DAY. The per-user check reads a user's
   * last 100 links, which spans days and takes a slice of each: recomputing a
   * 400-link day from the nine of its links that fell inside that slice would
   * replace a day's score with a fragment of itself. The verdicts are still
   * written — they are real readings and the next sweep reuses them — but the
   * day row stays the sweep's business.
   */
  refreshDay = true
): Promise<void> {
  if (links.length === 0) return
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO comment_presence_link (user_id, day, url, found, judgeable, comment_text, comment_total)
     SELECT $1, $2::date, u, f, j, t, n
       FROM unnest($3::text[], $4::bool[], $5::bool[], $6::text[], $7::int[]) AS x(u, f, j, t, n)
     ON CONFLICT (user_id, day, url) DO UPDATE SET
       found = EXCLUDED.found, judgeable = EXCLUDED.judgeable,
       -- COALESCE, so re-judging a link that came back unreadable this time
       -- does not erase the comment a previous pass captured.
       comment_text  = COALESCE(EXCLUDED.comment_text,  comment_presence_link.comment_text),
       comment_total = COALESCE(EXCLUDED.comment_total, comment_presence_link.comment_total),
       checked_at = now()`,
    [
      userId,
      day,
      links.map((l) => l.url),
      links.map((l) => l.found),
      links.map((l) => l.judgeable),
      links.map((l) => l.text ?? null),
      links.map((l) => l.total ?? null),
    ]
  )
  // The day row is a derived total, always recomputed from the ledger — so it
  // stays correct however many times a pass is interrupted and resumed.
  //
  // `freshSince` narrows that to the verdicts THIS pass made. It matters more
  // than it looks: the ledger accumulates a row for every link any pass ever
  // judged, and a day keeps growing while it is being swept, so an early pass
  // and a later one judge overlapping but different sets. One real user has 431
  // rows for a single day. Totalling all of them would mix a hundred readings
  // taken just now with three hundred taken hours ago and report the average as
  // today's score — precisely what a fresh check is supposed to stop.
  //
  // (This used to say the day was capped at 100 links. It no longer is: every
  // link opened that day is read — see lib/commentPresence.)
  if (!refreshDay) return
  await pool.query(
    freshSince
      ? `INSERT INTO comment_presence (user_id, day, checked, found, skipped)
         SELECT $1, $2::date,
                count(*) FILTER (WHERE judgeable)::int,
                count(*) FILTER (WHERE found)::int,
                count(*) FILTER (WHERE NOT judgeable)::int
           FROM comment_presence_link
          WHERE user_id = $1 AND day = $2::date AND checked_at >= $3::timestamptz
         ON CONFLICT (user_id, day) DO UPDATE SET
           checked = EXCLUDED.checked, found = EXCLUDED.found,
           skipped = EXCLUDED.skipped, updated_at = now()`
      : `INSERT INTO comment_presence (user_id, day, checked, found, skipped)
         SELECT $1, $2::date,
                count(*) FILTER (WHERE judgeable)::int,
                count(*) FILTER (WHERE found)::int,
                count(*) FILTER (WHERE NOT judgeable)::int
           FROM comment_presence_link WHERE user_id = $1 AND day = $2::date
         ON CONFLICT (user_id, day) DO UPDATE SET
           checked = EXCLUDED.checked, found = EXCLUDED.found,
           skipped = EXCLUDED.skipped, updated_at = now()`,
    freshSince ? [userId, day, freshSince] : [userId, day]
  )
}

/** One user's last day with a TikTok click, or null if they never clicked. */
export async function getLastActiveDay(userId: string): Promise<string | null> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ d: Date | null }>(
    `SELECT max(clicked_at)::date AS d FROM clicked_link
      WHERE user_id = $1 AND url ILIKE '%tiktok.com%'`,
    [userId]
  )
  const d = rows[0]?.d
  return d ? d.toISOString().slice(0, 10) : null
}

/** Every judged link for one user/day, for the per-link report. */
export async function getJudgedLinkRows(
  userId: string,
  day: string
): Promise<{ url: string; found: boolean; judgeable: boolean }[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; found: boolean; judgeable: boolean }>(
    `SELECT url, found, judgeable FROM comment_presence_link
      WHERE user_id = $1 AND day = $2::date
      ORDER BY found DESC, url`,
    [userId, day]
  )
  return rows
}

/**
 * A user's most recent TikTok links with the day each was opened, newest first.
 *
 * Spans days on purpose. The auto-block rule needs a sample of a fixed size, and
 * a light day would otherwise be judged on a handful of links — so a short day
 * is topped up from the days before it.
 */
export async function getRecentClickedLinks(
  userId: string,
  limit: number,
  /**
   * Only links opened BEFORE this instant, which pins the window still.
   *
   * WITHOUT IT THE WINDOW RUNS AWAY FROM THE CHECK. "Their newest 300" is
   * measured from whenever you ask, and these users open 150-400 TikTok links a
   * day: a night's work judging 150 of them is undone by the next day's
   * clicking, which pushes every judged link out of the newest 300. Measured on
   * the real ledger, three users had judged exactly 150 links and had opened
   * exactly 150 since, so their windows were back to 300 unjudged. The nightly
   * check could therefore never finish anybody who was still working, and it
   * only ever blocks on a finished window.
   *
   * Pinned to the moment a check began, every run of that check reads the same
   * 300 links and the work accumulates until it is done.
   */
  before?: string | null
): Promise<{ url: string; day: string }[]> {
  await Promise.all([ensureClickedTable(), ensureUserProfileTable()])
  // ONLY LINKS OPENED WITH THE ACCOUNT ON THEIR PROFILE NOW. Somebody who
  // switched TikTok accounts left every earlier link's comment under the old
  // one, so judging those against the new @username finds nothing and blocks
  // them for links they did comment on. Every comment check — Verify, Verify
  // all, the nightly sweep and the block verdict — reads its window from here.
  //
  // YouTube and Reddit links join the window once their keys are set (see
  // lib/platformComments). The account-change date is TikTok's alone: those two
  // are recognised by the comment they were handed, not by a profile handle.
  const { rows } = await pool.query<{ url: string; day: Date }>(
    `SELECT url, clicked_at::date AS day
       FROM clicked_link
      WHERE user_id = $1 AND ${verifiableUrlSql('url')}
        AND ${notRemovalSql('url')}
        AND (url NOT ILIKE '%tiktok.com%' OR clicked_at >= COALESCE(
              (SELECT tiktok_changed_at FROM user_profile WHERE user_id = $1),
              '-infinity'::timestamptz))
        ${before ? 'AND clicked_at < $3::timestamptz' : ''}
      ORDER BY clicked_at DESC, url
      LIMIT $2`,
    before
      ? [userId, Math.max(1, Math.min(500, limit)), before]
      : [userId, Math.max(1, Math.min(500, limit))]
  )
  return rows.map((r) => ({ url: r.url, day: r.day.toISOString().slice(0, 10) }))
}

/**
 * How often the user's comment was found, over their newest N JUDGED links.
 *
 * FROM THE LEDGER ONLY. It reads verdicts already recorded and reads nothing from
 * TikTok, which is what makes it affordable: the rate rule needs a denominator of
 * 200, and judging 200 links on demand is ten minutes of requests per user. The
 * sweeps have already judged these links; this counts what they found.
 *
 * The consequence is that the rule applies only once 200 of somebody's recent
 * links have actually been judged, which on the real data is 31 users of 80. That
 * is the right way round: no verdict until there is evidence.
 *
 * NEWEST N JUDGED, not "judged among the newest N". A user opens links faster than
 * a sweep can read them, so the two differ by hundreds — and "their last 200
 * comments" means the last 200 that were actually looked at.
 *
 * Unjudgeable links are excluded from both halves of the fraction, exactly as they
 * are in the day scores: a video that would not load is not a missing comment.
 */
export async function getRecentJudgedRate(
  userId: string,
  sample: number,
  pool_ = 500
): Promise<{ judged: number; found: number; pct: number }> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ judged: string; found: string }>(
    `WITH r AS (
       SELECT c.url, c.clicked_at::date AS day, c.clicked_at,
              row_number() OVER (ORDER BY c.clicked_at DESC) AS rn
         FROM clicked_link c
        WHERE c.user_id = $1 AND ${verifiableUrlSql('c.url')} AND ${notRemovalSql('c.url')}
     ),
     j AS (
       SELECT l.found, row_number() OVER (ORDER BY r.clicked_at DESC) AS jn
         FROM r
         JOIN comment_presence_link l
           ON l.user_id = $1 AND l.url = r.url AND l.day = r.day
        WHERE r.rn <= $3 AND l.judgeable
     )
     SELECT count(*) AS judged, count(*) FILTER (WHERE found) AS found
       FROM j WHERE jn <= $2`,
    [userId, Math.max(1, sample), Math.max(1, Math.min(2000, pool_))]
  )
  const judged = Number(rows[0]?.judged ?? 0)
  const found = Number(rows[0]?.found ?? 0)
  return { judged, found, pct: judged > 0 ? Math.round((100 * found) / judged) : 0 }
}

/**
 * Judged links and comments found over the user's newest `pool_` TikTok clicks,
 * BY PRODUCT — the genre rule folds these into genres (genreOfProduct).
 *
 * The same window and the same ledger as getRecentJudgedRate, so the per-genre
 * numbers add up to the same kind of figure. A click with no product (one made
 * before products were recorded) has no genre and is left out.
 */
export async function getRecentJudgedByProduct(
  userId: string,
  pool_ = 500
): Promise<{ product: string; judged: number; found: number }[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ product: string; judged: string; found: string }>(
    `WITH r AS (
       SELECT c.url, c.clicked_at::date AS day, c.product,
              row_number() OVER (ORDER BY c.clicked_at DESC) AS rn
         FROM clicked_link c
        WHERE c.user_id = $1 AND ${verifiableUrlSql('c.url')} AND ${notRemovalSql('c.url')}
     )
     SELECT r.product, count(*) AS judged, count(*) FILTER (WHERE l.found) AS found
       FROM r
       JOIN comment_presence_link l
         ON l.user_id = $1 AND l.url = r.url AND l.day = r.day
      WHERE r.rn <= $2 AND l.judgeable AND r.product IS NOT NULL AND r.product <> ''
      GROUP BY r.product`,
    [userId, Math.max(1, Math.min(2000, pool_))]
  )
  return rows.map((r) => ({ product: r.product, judged: Number(r.judged), found: Number(r.found) }))
}

// ── Genres paused for one worker ──────────────────────────────────────────
//
// The genre rule's milder outcome: a worker whose comments are missing on one
// genre's links but present on another's keeps working, on the genres they do
// comment on. One row per (user, genre) paused, with the numbers that paused it
// so the admin can see why. Lifted by the check when the genre recovers, or by
// the admin from the user's row.
let ensuredGenrePause: Promise<void> | null = null

export function ensureGenrePauseTable(): Promise<void> {
  if (!ensuredGenrePause) {
    ensuredGenrePause = pool
      .query(`
        CREATE TABLE IF NOT EXISTS user_genre_pause (
          user_id   TEXT NOT NULL,
          genre     TEXT NOT NULL,
          pct       INTEGER NOT NULL DEFAULT 0,
          judged    INTEGER NOT NULL DEFAULT 0,
          found     INTEGER NOT NULL DEFAULT 0,
          paused_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, genre)
        );
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredGenrePause = null
        throw e
      })
  }
  return ensuredGenrePause
}

export interface GenrePause {
  genre: string
  pct: number
  judged: number
  found: number
  pausedAt: string
}

/**
 * The genres this worker is not served. A test account is never paused,
 * whatever the table says — the same guarantee autoBlockStatus gives it.
 */
export async function getUserPausedGenres(userId: string): Promise<string[]> {
  if (await isTestUser(userId).catch(() => false)) return []
  await ensureGenrePauseTable()
  const { rows } = await pool.query<{ genre: string }>(
    'SELECT genre FROM user_genre_pause WHERE user_id = $1',
    [userId]
  )
  return rows.map((r) => r.genre)
}

/**
 * Last week's clicks grouped by the workers' CURRENT paused genres — the input
 * to balanceGenreWeights. Cached for ten minutes: it is read on every feed
 * request and changes only as pauses come and go.
 */
let balanceCache: { at: number; groups: { paused: string[]; clicks: number }[] } | null = null
export async function getGenreBalanceGroups(): Promise<{ paused: string[]; clicks: number }[]> {
  if (balanceCache && Date.now() - balanceCache.at < 10 * 60 * 1000) return balanceCache.groups
  await ensureGenrePauseTable()
  const { rows } = await pool.query<{ paused: string; clicks: string }>(
    `SELECT COALESCE(p.paused, '') AS paused, sum(c.n)::text AS clicks
       FROM (SELECT user_id, count(*) AS n FROM clicked_link
              WHERE clicked_at > now() - interval '7 days' GROUP BY user_id) c
       LEFT JOIN (SELECT user_id, string_agg(genre, ',' ORDER BY genre) AS paused
                    FROM user_genre_pause GROUP BY user_id) p ON p.user_id = c.user_id
      GROUP BY 1`
  )
  const groups = rows.map((r) => ({
    paused: r.paused ? r.paused.split(',') : [],
    clicks: Number(r.clicks) || 0,
  }))
  balanceCache = { at: Date.now(), groups }
  return groups
}

/**
 * The genre weights ONE WORKER's list is built with: the admin's mix, tilted
 * so the team as a whole lands on it (balanceGenreWeights), minus this
 * worker's paused genres. Every feed — app, web, status counts — reads this.
 */
export async function getServingGenreWeights(userId: string): Promise<Record<string, number>> {
  const [mix, groups, paused] = await Promise.all([
    getGenreMix().catch(() => null),
    getGenreBalanceGroups().catch(() => [] as { paused: string[]; clicks: number }[]),
    getUserPausedGenres(userId).catch(() => [] as string[]),
  ])
  return withoutGenres(balanceGenreWeights(genreWeights(mix), groups), paused)
}

/** Every worker's paused genres, for the admin list. */
export async function getAllGenrePauses(): Promise<Record<string, GenrePause[]>> {
  await ensureGenrePauseTable()
  const { rows } = await pool.query<{
    user_id: string; genre: string; pct: number; judged: number; found: number; paused_at: Date
  }>('SELECT user_id, genre, pct, judged, found, paused_at FROM user_genre_pause ORDER BY genre')
  const out: Record<string, GenrePause[]> = {}
  for (const r of rows) {
    ;(out[r.user_id] ??= []).push({
      genre: r.genre, pct: r.pct, judged: r.judged, found: r.found,
      pausedAt: r.paused_at.toISOString(),
    })
  }
  return out
}

/** Pause these genres (numbers refreshed if already paused) and lift those. */
export async function setGenrePauses(
  userId: string,
  pause: { genre: string; pct: number; judged: number; found: number }[],
  lift: string[]
): Promise<void> {
  await ensureGenrePauseTable()
  if (pause.length > 0) {
    await pool.query(
      `INSERT INTO user_genre_pause (user_id, genre, pct, judged, found)
       SELECT $1, g, p, j, f FROM unnest($2::text[], $3::int[], $4::int[], $5::int[]) AS x(g, p, j, f)
       ON CONFLICT (user_id, genre) DO UPDATE
         SET pct = EXCLUDED.pct, judged = EXCLUDED.judged, found = EXCLUDED.found`,
      [userId, pause.map((x) => x.genre), pause.map((x) => x.pct),
       pause.map((x) => x.judged), pause.map((x) => x.found)]
    )
  }
  if (lift.length > 0) {
    await pool.query(
      'DELETE FROM user_genre_pause WHERE user_id = $1 AND genre = ANY($2::text[])',
      [userId, lift]
    )
  }
}

/** The admin's lift: one genre, or every genre when `genre` is omitted. */
export async function liftGenrePause(userId: string, genre?: string): Promise<void> {
  await ensureGenrePauseTable()
  if (genre) {
    await pool.query('DELETE FROM user_genre_pause WHERE user_id = $1 AND genre = $2', [userId, genre])
  } else {
    await pool.query('DELETE FROM user_genre_pause WHERE user_id = $1', [userId])
  }
}

/**
 * Verdicts already in the ledger for these exact (day, url) pairs.
 *
 * `freshSince` drops anything judged before that instant, so a caller can treat
 * an older verdict as unjudged and read the video again. A comment can be
 * deleted, hidden or posted late, and none of that shows in a stored boolean —
 * so a check that says "as of now" has to ignore what an earlier pass concluded.
 */
/**
 * A single-quoted SQL literal for an identifier-ish value.
 *
 * Used only for the product name, which is matched against PRODUCTS before it
 * ever reaches here — but a literal built by hand still gets escaped, because the
 * next caller may not check.
 */
function quoteLiteral(v: string): string {
  return `'${v.replace(/'/g, "''")}'`
}

/**
 * The auto-block rules as the admin has set them, clamped into range.
 *
 * Stored in app_kv, one key each, because they are four small values that come
 * and go with a feature — which is what that table is for. Anything missing or
 * unreadable falls back to the default, so a half-written setting cannot leave
 * the check running on a nonsense threshold.
 */
export async function getBlockRules(): Promise<BlockRules> {
  await ensureClickedTable()
  const { rows } = await pool
    .query<{ key: string; value: string }>(
      `SELECT key, value FROM app_kv
        WHERE key IN ('block_on', 'block_sample', 'block_ratio_sample', 'block_ratio_pct',
                      'block_genre_pct', 'block_genre_sample')`
    )
    .catch(() => ({ rows: [] as { key: string; value: string }[] }))
  const kv = new Map(rows.map((r) => [r.key, r.value]))
  return {
    // Explicit '0' is off; anything else, including no row at all, is on. A
    // switch that defaulted to OFF would quietly stop blocking after a wipe.
    on: (kv.get('block_on') ?? '1') !== '0',
    sample: clampRule(kv.get('block_sample'), 'sample'),
    ratioSample: clampRule(kv.get('block_ratio_sample'), 'ratioSample'),
    ratioMinPct: clampRule(kv.get('block_ratio_pct'), 'ratioMinPct'),
    genreMinPct: clampRule(kv.get('block_genre_pct'), 'genreMinPct'),
    genreSample: clampRule(kv.get('block_genre_sample'), 'genreSample'),
  }
}

/**
 * The part of the rules a GENRE can have its own value for: whether its links are judged at
 * all, and the genre rule's two numbers (rules 1 and 2 are about the whole account, so they
 * stay shared). Stored as `<key>:<genre>` next to the shared key; no row = follows the shared.
 */
export const GENRE_RULE_KEYS = ['on', 'genreMinPct', 'genreSample'] as const
export type GenreRuleKey = (typeof GENRE_RULE_KEYS)[number]
const GENRE_RULE_COLUMN: Record<GenreRuleKey, string> = {
  on: 'block_on',
  genreMinPct: 'block_genre_pct',
  genreSample: 'block_genre_sample',
}

/** Every genre's OWN rule values (only the keys it has set), genre -> partial rules. */
export async function getGenreBlockOverrides(): Promise<Record<string, Partial<Pick<BlockRules, GenreRuleKey>>>> {
  await ensureClickedTable()
  const { rows } = await pool
    .query<{ key: string; value: string }>(
      `SELECT key, value FROM app_kv WHERE key LIKE 'block\\_%:%'`
    )
    .catch(() => ({ rows: [] as { key: string; value: string }[] }))
  const out: Record<string, Partial<Pick<BlockRules, GenreRuleKey>>> = {}
  for (const r of rows) {
    const [col, genre] = r.key.split(':')
    const k = GENRE_RULE_KEYS.find((x) => GENRE_RULE_COLUMN[x] === col)
    if (!k || !genre) continue
    const o = (out[genre] ??= {})
    if (k === 'on') o.on = r.value !== '0'
    else o[k] = clampRule(r.value, k)
  }
  return out
}

/** The rules as ONE genre sees them: its own values where it has them, the shared ones elsewhere. */
export async function getBlockRulesForGenre(genre: string): Promise<{ rules: BlockRules; own: GenreRuleKey[] }> {
  const [shared, over] = await Promise.all([getBlockRules(), getGenreBlockOverrides()])
  const mine = over[genre] ?? {}
  return {
    rules: { ...shared, ...mine },
    own: GENRE_RULE_KEYS.filter((k) => mine[k] !== undefined),
  }
}

/** Drop a genre's own rule values so it follows the shared ones again. */
export async function resetGenreBlockRules(genre: string): Promise<void> {
  await ensureClickedTable()
  await pool.query('DELETE FROM app_kv WHERE key = ANY($1::text[])', [
    GENRE_RULE_KEYS.map((k) => `${GENRE_RULE_COLUMN[k]}:${genre}`),
  ])
}

/** Save a GENRE's own rule values (only the keys given), clamped; returns that genre's rules. */
export async function saveGenreBlockRules(genre: string, v: Partial<BlockRules>): Promise<{ rules: BlockRules; own: GenreRuleKey[] }> {
  await ensureClickedTable()
  const pairs: [string, string][] = []
  if (typeof v.on === 'boolean') pairs.push([`block_on:${genre}`, v.on ? '1' : '0'])
  if (v.genreMinPct !== undefined) pairs.push([`block_genre_pct:${genre}`, String(clampRule(v.genreMinPct, 'genreMinPct'))])
  if (v.genreSample !== undefined) pairs.push([`block_genre_sample:${genre}`, String(clampRule(v.genreSample, 'genreSample'))])
  if (pairs.length) {
    await pool.query(
      `INSERT INTO app_kv (key, value, updated_at)
       SELECT k, v, now() FROM unnest($1::text[], $2::text[]) AS x(k, v)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [pairs.map((x) => x[0]), pairs.map((x) => x[1])]
    )
  }
  return getBlockRulesForGenre(genre)
}

/** Save the rules, clamped, and return what was actually stored. */
export async function saveBlockRules(v: Partial<BlockRules>): Promise<BlockRules> {
  await ensureClickedTable()
  const current = await getBlockRules()
  const next: BlockRules = {
    on: typeof v.on === 'boolean' ? v.on : current.on,
    sample: v.sample === undefined ? current.sample : clampRule(v.sample, 'sample'),
    ratioSample:
      v.ratioSample === undefined
        ? current.ratioSample
        : clampRule(v.ratioSample, 'ratioSample'),
    ratioMinPct:
      v.ratioMinPct === undefined
        ? current.ratioMinPct
        : clampRule(v.ratioMinPct, 'ratioMinPct'),
    genreMinPct:
      v.genreMinPct === undefined
        ? current.genreMinPct
        : clampRule(v.genreMinPct, 'genreMinPct'),
    genreSample:
      v.genreSample === undefined
        ? current.genreSample
        : clampRule(v.genreSample, 'genreSample'),
  }
  const pairs: [string, string][] = [
    ['block_on', next.on ? '1' : '0'],
    ['block_sample', String(next.sample)],
    ['block_ratio_sample', String(next.ratioSample)],
    ['block_ratio_pct', String(next.ratioMinPct)],
    ['block_genre_pct', String(next.genreMinPct)],
    ['block_genre_sample', String(next.genreSample)],
  ]
  await pool.query(
    `INSERT INTO app_kv (key, value, updated_at)
     SELECT k, v, now() FROM unnest($1::text[], $2::text[]) AS x(k, v)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [pairs.map((x) => x[0]), pairs.map((x) => x[1])]
  )
  return next
}

export async function getJudgedVerdicts(
  userId: string,
  pairs: { url: string; day: string }[],
  freshSince?: string | null
): Promise<Map<string, { found: boolean; judgeable: boolean; text?: string | null }>> {
  const out = new Map<string, { found: boolean; judgeable: boolean; text?: string | null }>()
  if (pairs.length === 0) return out
  await ensureClickedTable()
  // THE TEXT COMES BACK TOO. It was captured when the link was judged, and a
  // report that can only say "commented" is a boolean the admin has to take on
  // trust — with the words, they can see what was actually posted, and the same
  // rows give the tally of which comments are being used and how often.
  const { rows } = await pool.query<{
    url: string
    day: Date
    found: boolean
    judgeable: boolean
    comment_text: string | null
  }>(
    `SELECT url, day, found, judgeable, comment_text
       FROM comment_presence_link
      WHERE user_id = $1
        AND (url, day) IN (
          SELECT u, d::date FROM unnest($2::text[], $3::text[]) AS x(u, d)
        )
        ${freshSince ? 'AND checked_at >= $4::timestamptz' : ''}`,
    freshSince
      ? [userId, pairs.map((p) => p.url), pairs.map((p) => p.day), freshSince]
      : [userId, pairs.map((p) => p.url), pairs.map((p) => p.day)]
  )
  for (const r of rows) {
    out.set(`${r.day.toISOString().slice(0, 10)}|${r.url}`, {
      found: r.found,
      judgeable: r.judgeable,
      text: r.comment_text,
    })
  }
  return out
}

/**
 * Which comments were found on these links, and on how many of them each one was.
 *
 * NOTHING NEW IS STORED. Every found comment's text has been written to
 * comment_presence_link since the day the check started capturing it, so this
 * counts what is already there — which means the tally cannot drift from the
 * links it came from, and it is right the moment a check finishes.
 *
 * GROUPED CASE- AND SPACE-BLIND, because the same comment posted twice is the
 * same comment: "Purify text passed mine" and "purify text passed mine  " are one
 * row with a count of two. The spelling shown is the first one recorded.
 *
 * The frequency is the point. One comment on forty links is a person pasting the
 * same line all day, which reads as automation to anybody looking; forty comments
 * on forty links is somebody working through the bank as intended.
 */
export async function getFoundComments(
  userId: string,
  pairs: { url: string; day: string }[]
): Promise<{ text: string; count: number; days: number; firstDay: string; lastDay: string }[]> {
  if (pairs.length === 0) return []
  await ensureClickedTable()
  const { rows } = await pool.query<{
    text: string
    count: string
    days: string
    first_day: Date
    last_day: Date
  }>(
    `SELECT min(comment_text) AS text, count(*) AS count,
            count(DISTINCT day) AS days, min(day) AS first_day, max(day) AS last_day
       FROM comment_presence_link
      WHERE user_id = $1
        AND found
        AND comment_text IS NOT NULL
        AND btrim(comment_text) <> ''
        AND (url, day) IN (
          SELECT u, d::date FROM unnest($2::text[], $3::text[]) AS x(u, d)
        )
      GROUP BY lower(btrim(comment_text))
      ORDER BY count(*) DESC, min(comment_text)`,
    [userId, pairs.map((p) => p.url), pairs.map((p) => p.day)]
  )
  return rows.map((r) => ({
    text: r.text,
    count: Number(r.count),
    days: Number(r.days),
    firstDay: r.first_day.toISOString().slice(0, 10),
    lastDay: r.last_day.toISOString().slice(0, 10),
  }))
}

export async function saveCommentPresence(
  userId: string,
  day: string,
  v: { checked: number; found: number; skipped: number }
): Promise<void> {
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO comment_presence (user_id, day, checked, found, skipped)
     VALUES ($1, $2::date, $3, $4, $5)
     ON CONFLICT (user_id, day) DO UPDATE SET
       checked = EXCLUDED.checked, found = EXCLUDED.found,
       skipped = EXCLUDED.skipped, updated_at = now()`,
    [userId, day, v.checked, v.found, v.skipped]
  )
}

/** The last `days` days of scores for every user, newest day first. */
/** One user's day rows, oldest first — the shape a trend line wants. */

/**
 * Presence per (user, day) for ONE GENRE, rebuilt from the per-link rows.
 *
 * comment_presence holds one total per user-day across every genre, so it
 * cannot be cut. comment_presence_link can: each row is one clicked link, and
 * the click it came from is stamped with the product it was for. Counted
 * exactly as the totals are (judgeable / found / not judgeable).
 */
async function presenceDaysForProducts(
  products: string[],
  opts: { userId?: string; days?: number }
): Promise<{ user_id: string; day: Date; checked: number; found: number; skipped: number }[]> {
  await ensureClickedTable()
  const params: unknown[] = [products]
  const conds = [
    `EXISTS (SELECT 1 FROM clicked_link ck
              WHERE ck.user_id = l.user_id AND ck.url = l.url AND ck.product = ANY($1::text[]))`,
  ]
  if (opts.userId) {
    params.push(opts.userId)
    conds.push(`l.user_id = $${params.length}`)
  }
  if (opts.days) {
    params.push(opts.days)
    conds.push(`l.day >= (now() - ($${params.length}::int || ' days')::interval)::date`)
  }
  const { rows } = await pool.query<{
    user_id: string; day: Date; checked: number; found: number; skipped: number
  }>(
    `SELECT l.user_id, l.day,
            count(*) FILTER (WHERE l.judgeable)::int AS checked,
            count(*) FILTER (WHERE l.found)::int AS found,
            count(*) FILTER (WHERE NOT l.judgeable)::int AS skipped
       FROM comment_presence_link l
      WHERE ${conds.join(' AND ')}
      GROUP BY l.user_id, l.day
      ORDER BY l.day DESC`,
    params
  )
  return rows
}

export async function getPresenceHistoryForUser(
  userId: string,
  days: number,
  /** One genre's products (the admin's switch); every genre when omitted. */
  products?: string[]
): Promise<PresenceDay[]> {
  await ensureClickedTable()
  const rows = products?.length
    ? (await presenceDaysForProducts(products, { userId, days })).reverse()
    : (
        await pool.query<{
          day: Date; checked: number; found: number; skipped: number
        }>(
          `SELECT day, checked, found, skipped FROM comment_presence
            WHERE user_id = $1 AND day >= (now() - ($2::int || ' days')::interval)::date
            ORDER BY day`,
          [userId, days]
        )
      ).rows
  return rows.map((r) => ({
    day: r.day.toISOString().slice(0, 10),
    checked: r.checked,
    found: r.found,
    skipped: r.skipped,
    // Null, not 0: a day nothing could be judged on is a gap in the line, and
    // drawing it at zero would invent a collapse that never happened.
    pct: r.checked > 0 ? Math.round((100 * r.found) / r.checked) : null,
  }))
}

export async function getPresenceHistory(
  days: number,
  /** One genre's products (the admin's switch); every genre when omitted. */
  products?: string[]
): Promise<Record<string, PresenceDay[]>> {
  await ensureClickedTable()
  const rows = products?.length
    ? await presenceDaysForProducts(products, { days })
    : (
        await pool.query<{
          user_id: string; day: Date; checked: number; found: number; skipped: number
        }>(
          `SELECT user_id, day, checked, found, skipped FROM comment_presence
            WHERE day >= (now() - ($1::int || ' days')::interval)::date
            ORDER BY day DESC`,
          [days]
        )
      ).rows
  const out: Record<string, PresenceDay[]> = {}
  for (const r of rows) {
    ;(out[r.user_id] = out[r.user_id] ?? []).push({
      day: r.day.toISOString().slice(0, 10),
      checked: r.checked,
      found: r.found,
      skipped: r.skipped,
      // A day where nothing could be judged has no percentage — it must not
      // read as 0%, which would drag the average down for a scraping failure.
      pct: r.checked > 0 ? Math.round((100 * r.found) / r.checked) : null,
    })
  }
  return out
}

/**
 * The badge number: the MEAN OF THE DAILY percentages, not found/checked overall.
 *
 * Averaging the days weights every working day equally, so one heavy day cannot
 * drown out a week of light ones. Days with nothing judgeable are left out.
 */
export async function getPresenceAverages(
  /** One genre's products (the admin's switch); every genre when omitted. */
  products?: string[]
): Promise<Record<string, { pct: number; days: number }>> {
  await ensureClickedTable()
  if (products?.length) {
    // The same average of per-day percentages, over this genre's days.
    const acc: Record<string, { sum: number; n: number }> = {}
    for (const r of await presenceDaysForProducts(products, {})) {
      if (r.checked <= 0) continue
      const a = (acc[r.user_id] ??= { sum: 0, n: 0 })
      a.sum += (100 * r.found) / r.checked
      a.n++
    }
    const out: Record<string, { pct: number; days: number }> = {}
    for (const [u, a] of Object.entries(acc)) out[u] = { pct: Math.round(a.sum / a.n), days: a.n }
    return out
  }
  const { rows } = await pool.query<{ user_id: string; pct: string; days: string }>(
    `SELECT user_id,
            avg(100.0 * found / NULLIF(checked, 0))::text AS pct,
            count(*) FILTER (WHERE checked > 0)::text AS days
       FROM comment_presence
      GROUP BY user_id`
  )
  const out: Record<string, { pct: number; days: number }> = {}
  for (const r of rows) {
    const days = Number(r.days)
    if (days > 0 && r.pct !== null) out[r.user_id] = { pct: Math.round(Number(r.pct)), days }
  }
  return out
}

// ── Link audience categories ─────────────────────────────────────────────────

/**
 * The category of ONE link, or null when it has never been categorised.
 *
 * Serving a comment needs this one row, not the 150k-row map getLinkCategories
 * returns — that is a page-load's worth of data to answer a question about a
 * single URL, on the hottest path there is (every click).
 */
export async function getLinkCategory(url: string): Promise<string | null> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ category: string }>(
    'SELECT category FROM link_category WHERE url = $1',
    [url]
  )
  return rows[0]?.category ?? null
}

/** The categories of a specific set of links, as { url: category }. */
export async function getLinkCategoriesFor(urls: string[]): Promise<Record<string, string>> {
  if (urls.length === 0) return {}
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; category: string }>(
    'SELECT url, category FROM link_category WHERE url = ANY($1::text[])',
    [urls]
  )
  const out: Record<string, string> = {}
  for (const r of rows) out[r.url] = r.category
  return out
}

/** Every categorised URL -> its category. */
export function getLinkCategories(): Promise<Record<string, string>> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  //
  // Watched: 56 MB that changes when the categoriser runs. Each decision is
  // stamped (decided_at), so only the ones made since are read again.
  return watchStamped('linkCategories', 'link_category', TTL.pool, getLinkCategoriesUncached, async (prev, mark) => {
    const { rows } = await pool.query<{ url: string; category: string }>(
      `SELECT url, category FROM link_category WHERE decided_at > $1::timestamptz - ${DELTA_MARGIN}`,
      [mark]
    )
    for (const r of rows) prev[r.url] = r.category
  })
}

async function getLinkCategoriesUncached(): Promise<Record<string, string>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; category: string }>(
    'SELECT url, category FROM link_category'
  )
  const out: Record<string, string> = {}
  for (const r of rows) out[r.url] = r.category
  return out
}

export async function countLinkCategories(): Promise<Record<string, number>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ category: string; n: string }>(
    'SELECT category, count(*)::text AS n FROM link_category GROUP BY category'
  )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.category] = Number(r.n)
  return out
}

export async function saveLinkCategories(
  rows: { url: string; category: string }[]
): Promise<number> {
  // The table behind these cached reads is about to change; the next
  // reader rebuilds rather than being served last minute's answer.
  invalidate('linkCategories')
  const clean = rows.filter((r) => r.url && r.category)
  if (clean.length === 0) return 0
  await ensureClickedTable()
  const { rowCount } = await pool.query(
    `INSERT INTO link_category (url, category)
     SELECT u, c FROM unnest($1::text[], $2::text[]) AS x(u, c)
     ON CONFLICT (url) DO UPDATE SET category = EXCLUDED.category, decided_at = now()`,
    [clean.map((r) => r.url), clean.map((r) => r.category)]
  )
  return rowCount ?? 0
}

/** Wipe every decision, so the next pass re-reads the whole pool. */
export async function clearLinkCategories(): Promise<number> {
  await ensureClickedTable()
  const { rowCount } = await pool.query('DELETE FROM link_category')
  return rowCount ?? 0
}

// ── Channel bios ─────────────────────────────────────────────────────────────

export function getChannelBios(): Promise<Record<string, string>> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  // Watched: only the bios written since (updated_at) are read again.
  return watchStamped('channelBios', 'channel_bio', TTL.pool, getChannelBiosUncached, async (prev, mark) => {
    const { rows } = await pool.query<{ handle: string; bio: string }>(
      `SELECT handle, bio FROM channel_bio WHERE updated_at > $1::timestamptz - ${DELTA_MARGIN}`,
      [mark]
    )
    for (const r of rows) prev[r.handle] = r.bio
  })
}

async function getChannelBiosUncached(): Promise<Record<string, string>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ handle: string; bio: string }>(
    'SELECT handle, bio FROM channel_bio'
  )
  const out: Record<string, string> = {}
  for (const r of rows) out[r.handle] = r.bio
  return out
}

export async function saveChannelBios(rows: { handle: string; bio: string }[]): Promise<number> {
  // The table behind these cached reads is about to change; the next
  // reader rebuilds rather than being served last minute's answer.
  invalidate('channelBios')
  const clean = rows.filter((r) => r.handle && r.bio)
  if (clean.length === 0) return 0
  await ensureClickedTable()
  const { rowCount } = await pool.query(
    `INSERT INTO channel_bio (handle, bio)
     SELECT h, b FROM unnest($1::text[], $2::text[]) AS x(h, b)
     ON CONFLICT (handle) DO UPDATE SET bio = EXCLUDED.bio, updated_at = now()`,
    [clean.map((r) => r.handle.toLowerCase()), clean.map((r) => r.bio.slice(0, 500))]
  )
  return rowCount ?? 0
}

/**
 * Harvest channel bios out of the verify staging list into channel_bio.
 *
 * verify_link holds the bio per LINK; this collapses it to one row per channel so
 * the bio survives the merge that drops it. Runs before a categorise pass.
 */
export async function harvestChannelBios(): Promise<number> {
  await ensureClickedTable()
  const { rowCount } = await pool.query(
    `INSERT INTO channel_bio (handle, bio)
     SELECT lower(account), (array_agg(bio ORDER BY length(bio) DESC))[1]
     FROM verify_link
     WHERE COALESCE(account, '') <> '' AND COALESCE(bio, '') <> ''
     GROUP BY lower(account)
     ON CONFLICT (handle) DO UPDATE SET bio = EXCLUDED.bio, updated_at = now()`
  )
  return rowCount ?? 0
}

// ── Browsing the block list ──────────────────────────────────────────────────
// The Links page can only show blocked links that are still in videos.json, and
// almost none are — 97k of 99k blocked URLs have no pool row left. So the block
// list is browsed straight from this table, with titles joined in from
// link_title so a row can be judged without opening it.

export interface BlockedLinkRow {
  url: string
  blockedAt: string
  title: string
  /** Which genre's pool this block applies to. */
  genre: string
  /** Why, when it was not a hand block (e.g. 'priority_exhausted'). */
  reason: string | null
  /** The reason in words: what was tried. */
  reasonNote: string | null
}

/** `AND b.genre = $n` when a genre is given, else nothing. */
function genreClause(genre: string | undefined, params: unknown[], lead: 'WHERE' | 'AND'): string {
  if (!genre || !isGenre(genre)) return ''
  params.push(genre)
  return ` ${lead} b.genre = $${params.length}`
}

export type BlockedSort = 'recent' | 'oldest' | 'url'

/** One window of the block list, plus how many rows match the search. */
export async function getBlockedLinksPage(opts: {
  offset: number
  limit: number
  q?: string
  sort?: BlockedSort
  genre?: string
}): Promise<{ rows: BlockedLinkRow[]; matched: number }> {
  await ensureClickedTable()
  const q = (opts.q ?? '').trim()
  // ILIKE on url OR title; the pattern is parameterised, so a % or _ typed into
  // the search box is a literal wildcard rather than an injection risk.
  const params: unknown[] = q ? [`%${q}%`] : []
  const where =
    (q ? `WHERE (b.url ILIKE $1 OR COALESCE(t.title, '') ILIKE $1)` : '') +
    genreClause(opts.genre, params, q ? 'AND' : 'WHERE')
  const order =
    opts.sort === 'oldest' ? 'b.blocked_at ASC' : opts.sort === 'url' ? 'b.url ASC' : 'b.blocked_at DESC'

  const countSql = `SELECT count(*)::text AS n FROM blocked_link b
                    LEFT JOIN link_title t ON t.url = b.url ${where}`
  const { rows: cnt } = await pool.query<{ n: string }>(countSql, params)

  const sql = `SELECT b.url, b.blocked_at, COALESCE(t.title, '') AS title, b.genre,
                      b.reason, b.reason_note
               FROM blocked_link b
               LEFT JOIN link_title t ON t.url = b.url
               ${where}
               ORDER BY ${order}
               LIMIT $${params.length + 1} OFFSET $${params.length + 2}`
  const { rows } = await pool.query<{
    url: string
    blocked_at: Date
    title: string
    genre: string
    reason: string | null
    reason_note: string | null
  }>(
    sql,
    [...params, Math.max(1, Math.min(500, opts.limit)), Math.max(0, opts.offset)]
  )
  return {
    matched: Number(cnt[0]?.n ?? 0),
    rows: rows.map((r) => ({
      url: r.url,
      blockedAt: r.blocked_at.toISOString(),
      title: r.title ?? '',
      genre: r.genre,
      reason: r.reason ?? null,
      reasonNote: r.reason_note ?? null,
    })),
  }
}

/** One channel's share of the block list. */
export interface BlockedChannelRow {
  handle: string
  blocked: number
  lastBlocked: string
  sampleUrl: string
}

/**
 * The block list collapsed to one row per channel.
 *
 * 100k blocked links is unreadable link by link, but "which channels have I been
 * rejecting, and how heavily" is a question the list can actually answer — and
 * it is the view you want before unblocking, since a block is almost always a
 * judgement about a channel rather than one video.
 *
 * Links with no channel in the URL (YouTube video ids) are excluded: they cannot
 * be grouped, and showing them as one giant "unknown" row would be noise.
 */
export async function getBlockedChannels(opts: {
  offset: number
  limit: number
  q?: string
  sort?: BlockedSort
  genre?: string
}): Promise<{ rows: BlockedChannelRow[]; matched: number; links: number }> {
  await ensureClickedTable()
  const q = (opts.q ?? '').trim()
  // The handle, pulled straight out of the URL. Kept in one expression so the
  // count, the ordering and the rows can never disagree about what a channel is.
  const HANDLE = `substring(b.url from 'tiktok\\.com/@([A-Za-z0-9._]+)/')`
  const params: unknown[] = q ? [`%${q}%`] : []
  const where =
    (q
      ? `WHERE ${HANDLE} IS NOT NULL AND (b.url ILIKE $1 OR ${HANDLE} ILIKE $1)`
      : `WHERE ${HANDLE} IS NOT NULL`) + genreClause(opts.genre, params, 'AND')

  const { rows: cnt } = await pool.query<{ n: string; links: string }>(
    `SELECT count(*)::text AS n, COALESCE(sum(c), 0)::text AS links
       FROM (SELECT count(*) AS c FROM blocked_link b ${where} GROUP BY ${HANDLE}) g`,
    params
  )

  // 'url' sorts alphabetically by handle; the date sorts use the channel's most
  // recent block, which is what "newest blocked" means for a group.
  const order =
    opts.sort === 'oldest'
      ? 'max(b.blocked_at) ASC'
      : opts.sort === 'url'
        ? `${HANDLE} ASC`
        : 'max(b.blocked_at) DESC'

  const { rows } = await pool.query<{
    handle: string
    n: string
    last_blocked: Date
    sample_url: string
  }>(
    `SELECT ${HANDLE} AS handle,
            count(*)::text AS n,
            max(b.blocked_at) AS last_blocked,
            (array_agg(b.url ORDER BY b.blocked_at DESC))[1] AS sample_url
       FROM blocked_link b
       ${where}
      GROUP BY ${HANDLE}
      ORDER BY ${order}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, Math.max(1, Math.min(500, opts.limit)), Math.max(0, opts.offset)]
  )

  return {
    matched: Number(cnt[0]?.n ?? 0),
    links: Number(cnt[0]?.links ?? 0),
    rows: rows.map((r) => ({
      handle: r.handle,
      blocked: Number(r.n),
      lastBlocked: r.last_blocked.toISOString(),
      sampleUrl: r.sample_url,
    })),
  }
}

/** Every blocked URL belonging to these channels — backs a whole-channel unblock. */
export async function getBlockedUrlsForChannels(handles: string[], genre?: string): Promise<string[]> {
  const clean = handles.map((h) => h.replace(/^@/, '').trim()).filter(Boolean)
  if (clean.length === 0) return []
  await ensureClickedTable()
  const params: unknown[] = [clean.map((h) => h.toLowerCase())]
  const { rows } = await pool.query<{ url: string }>(
    `SELECT DISTINCT b.url FROM blocked_link b
      WHERE lower(substring(b.url from 'tiktok\\.com/@([A-Za-z0-9._]+)/')) = ANY($1::text[])` +
      genreClause(genre, params, 'AND'),
    params
  )
  return rows.map((r) => r.url)
}

/** Every URL matching the search — backs "select all matching". */
export async function getBlockedLinkUrls(q?: string, genre?: string): Promise<string[]> {
  await ensureClickedTable()
  const term = (q ?? '').trim()
  const params: unknown[] = term ? [`%${term}%`] : []
  const sql =
    (term
      ? `SELECT DISTINCT b.url FROM blocked_link b LEFT JOIN link_title t ON t.url = b.url
         WHERE (b.url ILIKE $1 OR COALESCE(t.title, '') ILIKE $1)`
      : 'SELECT DISTINCT b.url FROM blocked_link b') +
    genreClause(genre, params, term ? 'AND' : 'WHERE')
  const { rows } = await pool.query<{ url: string }>(sql, params)
  return rows.map((r) => r.url)
}

/**
 * Lift the block on many URLs at once. Returns how many blocks were removed.
 *
 * Only the named genre's blocks (one genre, or a lookup per URL); a block the
 * same link carries for another genre stays. With no genre at all, every
 * genre's block on these URLs goes — kept for callers that mean exactly that.
 */
export async function unblockLinks(urls: string[], genre?: GenreFor): Promise<number> {
  // The table behind these cached reads is about to change; the next
  // reader rebuilds rather than being served last minute's answer.
  invalidate('blockedUrls')
  const clean = urls.map((u) => String(u).trim()).filter(Boolean)
  if (clean.length === 0) return 0
  await ensureClickedTable()
  if (genre === undefined) {
    const { rowCount } = await pool.query('DELETE FROM blocked_link WHERE url = ANY($1::text[])', [clean])
    return rowCount ?? 0
  }
  const genres = await resolveGenres(clean, genre)
  const { rowCount } = await pool.query(
    `DELETE FROM blocked_link b USING unnest($1::text[], $2::text[]) AS x(url, genre)
      WHERE b.url = x.url AND b.genre = x.genre`,
    [clean, genres]
  )
  return rowCount ?? 0
}

/** Every block, as (url, genre). Cached: a whole-table read on every pool request. */
export function getBlockedPairs(): Promise<{ url: string; genre: string }[]> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  //
  // WATCHED, AND APPENDED TO. This was the most-repeated download of all — 32 MB
  // a minute per instance — and a block is only ever ADDED in the normal run of
  // things, so between full loads just the blocks made since (blocked_at) are
  // read. An unblock is a delete, and a delete reloads the lot.
  return watched('blockedUrls', {
    tables: ['blocked_link'],
    checkMs: TTL.blocked,
    load: async () => {
      await ensureClickedTable()
      const at = await dbNow()
      void ensureDeltaIndexes()
      const { rows } = await pool.query<{ url: string; genre: string; recent: boolean }>(
        `SELECT url, genre, blocked_at > now() - ${BLOCK_RECENT} AS recent FROM blocked_link`
      )
      // Only the newest blocks can come back in a delta's margin, so only they
      // need remembering to keep a pair from being listed twice.
      recentBlocks = new Set()
      const pairs: { url: string; genre: string }[] = new Array(rows.length)
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i]
        if (r.recent) recentBlocks.add(`${r.genre}\n${r.url}`)
        pairs[i] = { url: r.url, genre: r.genre }
      }
      watchMarks.blockedUrls = at
      return pairs
    },
    delta: async (prev, ch) => {
      const mark = watchMarks.blockedUrls
      // An update only ever fills in a block's account, which is not read here.
      if (!mark || !recentBlocks || ch.blocked_link?.del) return null
      const at = await dbNow()
      const { rows } = await pool.query<{ url: string; genre: string }>(
        `SELECT url, genre FROM blocked_link WHERE blocked_at > $1::timestamptz - ${DELTA_MARGIN}`,
        [mark]
      )
      for (const r of rows) {
        const k = `${r.genre}\n${r.url}`
        if (recentBlocks.has(k)) continue
        recentBlocks.add(k)
        prev.push({ url: r.url, genre: r.genre })
      }
      watchMarks.blockedUrls = at
      return prev
    },
  })
}

/** Wider than the delta margin, so the first delta after a load cannot miss its overlap. */
const BLOCK_RECENT = `interval '15 minutes'`
let recentBlocks: Set<string> | null = null

/**
 * Every URL blocked in ANY genre.
 *
 * For the questions that are about having SEEN a video rather than serving it:
 * the extractor's "already past this one" mark, the per-channel blocked counts.
 * NOT for filtering what is served — use getBlockedPoolUrls for that, or a
 * link blocked as unrelated to humanizers disappears from the website pool too.
 */
export async function getBlockedUrls(): Promise<string[]> {
  return Array.from(new Set((await getBlockedPairs()).map((p) => p.url)))
}

/**
 * The URLs blocked FOR THE GENRE THE POOL FILES THEM UNDER — what every serve
 * path withholds.
 *
 * A link is in exactly one genre's pool, so it is blocked for serving when its
 * block is that genre's. A URL the pool does not hold is checked against the
 * default genre, which is harmless either way: there is nothing to serve.
 */
export async function getBlockedPoolUrls(): Promise<string[]> {
  // THE POOL IS A TABLE (pool_link), so the join is the database's job: the blocks that
  // belong to a link actually in the pool, under that link's own genre - a few
  // thousand URLs - instead of every block there is (372k rows) sent here to be
  // matched against the pool in JavaScript. Falls back to that if the table is not
  // there or is empty.
  const viaTable = await blockedPoolUrlsFromTable().catch(() => null)
  if (viaTable) return viaTable
  const [pairs, index] = await Promise.all([getBlockedPairs(), getPoolGenreIndex()])
  // Worked out once per change, not once per request: it walks every block
  // there is, and both inputs are the same objects until one of them changes.
  const m = blockedPoolMemo
  if (m && m.pairs === pairs && m.n === pairs.length && m.index === index) return m.out.slice()
  const out = new Set<string>()
  for (const p of pairs) {
    if ((index.get(p.url) ?? DEFAULT_GENRE) === p.genre) out.add(p.url)
  }
  blockedPoolMemo = { pairs, n: pairs.length, index, out: Array.from(out) }
  return blockedPoolMemo.out.slice()
}

function blockedPoolUrlsFromTable(): Promise<string[] | null> {
  return cached('blockedPoolFromTable', TTL.blocked, async () => {
    const { rows: probe } = await pool.query<{ n: string }>('SELECT count(*)::text AS n FROM (SELECT 1 FROM pool_link LIMIT 1) t')
    if (Number(probe[0]?.n ?? 0) === 0) return null
    await ensureClickedTable()
    const { rows } = await pool.query<{ url: string }>(
      `SELECT DISTINCT p.url
         FROM blocked_link b
         JOIN pool_link p ON p.url = b.url
        WHERE b.genre = CASE WHEN p.data->>'genre' = ANY($1::text[]) THEN p.data->>'genre' ELSE $2 END`,
      [GENRES, DEFAULT_GENRE]
    )
    return rows.map((r) => r.url)
  })
}

/**
 * How many blocked links each channel has (any genre, in the pool or not), keyed the way
 * the Links page keys a channel ('tiktok:handle'). The page wanted every blocked
 * URL just to count them by channel; the database counts them instead.
 */
export function getBlockedChannelCounts(): Promise<Record<string, number>> {
  return cached('blockedChannelCounts', TTL.blocked, async () => {
    await ensureClickedTable()
    const { rows } = await pool.query<{ ch: string; n: number }>(
      `SELECT ch, COUNT(*)::int AS n FROM (
         SELECT DISTINCT url,
                CASE
                  WHEN url ~* 'tiktok\.com/@[A-Za-z0-9._]+' THEN 'tiktok:' || lower(substring(url from '(?i)tiktok\.com/@([A-Za-z0-9._]+)'))
                  WHEN url ~* 'youtube\.com/@[A-Za-z0-9._-]+' THEN 'youtube:' || lower(substring(url from '(?i)youtube\.com/@([A-Za-z0-9._-]+)'))
                  WHEN url ~* 'instagram\.com/[A-Za-z0-9._]+/(p|reel)/' THEN 'instagram:' || lower(substring(url from '(?i)instagram\.com/([A-Za-z0-9._]+)/(?:p|reel)/'))
                END AS ch
           FROM blocked_link) t
        WHERE ch IS NOT NULL
        GROUP BY ch`
    )
    const out: Record<string, number> = {}
    for (const r of rows) out[r.ch] = r.n
    return out
  })
}

let blockedPoolMemo: { pairs: unknown; n: number; index: unknown; out: string[] } | null = null

/** url → the genres it is blocked in. For rows that carry their own genre. */
export async function getBlockedIndex(): Promise<Map<string, Set<string>>> {
  const m = new Map<string, Set<string>>()
  for (const p of await getBlockedPairs()) {
    const s = m.get(p.url) ?? new Set<string>()
    s.add(p.genre)
    m.set(p.url, s)
  }
  return m
}

// ── Broken links ─────────────────────────────────────────────────────────────
// Links the platform no longer serves. Kept out of every user's list the same
// way blocked links are, but reversible on its own: a post that comes back is
// restored by the next check rather than needing an admin to notice.

export interface BrokenLinkRow {
  url: string
  reason: string
  misses: number
  firstSeen: string
  lastChecked: string
}

/** Every broken URL, for filtering. */
export async function getBrokenUrls(): Promise<string[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>('SELECT url FROM broken_link')
  return rows.map((r) => r.url)
}

/** A page of broken links, newest first, for the modal. */
export async function getBrokenLinks(
  limit = 200,
  offset = 0
): Promise<{ rows: BrokenLinkRow[]; total: number }> {
  await ensureClickedTable()
  const [page, count] = await Promise.all([
    pool.query<{
      url: string
      reason: string
      misses: number
      first_seen: string
      last_checked: string
    }>(
      `SELECT url, reason, misses, first_seen, last_checked
         FROM broken_link ORDER BY first_seen DESC, url LIMIT $1 OFFSET $2`,
      [limit, offset]
    ),
    pool.query<{ n: number }>('SELECT COUNT(*)::int AS n FROM broken_link'),
  ])
  return {
    rows: page.rows.map((r) => ({
      url: r.url,
      reason: r.reason,
      misses: r.misses,
      firstSeen: String(r.first_seen),
      lastChecked: String(r.last_checked),
    })),
    total: count.rows[0]?.n ?? 0,
  }
}

/**
 * Record a dead reading.
 *
 * A link only BECOMES broken once it has read dead `threshold` times running —
 * the same empty response comes back from a rate limit, so one reading is a
 * suspicion, not a verdict. Returns how many links crossed the threshold on
 * this call.
 */
export async function recordBrokenReadings(
  urls: string[],
  reason: string,
  threshold: number
): Promise<number> {
  if (urls.length === 0) return 0
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; misses: number }>(
    `INSERT INTO broken_link (url, reason, misses)
     SELECT u, $2, 1 FROM unnest($1::text[]) AS u
     ON CONFLICT (url) DO UPDATE
       SET misses = broken_link.misses + 1, reason = $2, last_checked = now()
     RETURNING url, misses`,
    [urls, reason.slice(0, 120)]
  )
  return rows.filter((r) => r.misses >= threshold).length
}

/**
 * Clear a link's dead readings — it answered.
 *
 * Called for every link that reads ALIVE, not only for ones already listed:
 * that is what makes a run of near-misses reset instead of accumulating across
 * unrelated passes until an intermittent link is condemned.
 */
export async function clearBrokenReadings(urls: string[]): Promise<number> {
  if (urls.length === 0) return 0
  await ensureClickedTable()
  const { rowCount } = await pool.query(
    'DELETE FROM broken_link WHERE url = ANY($1::text[])',
    [urls]
  )
  return rowCount ?? 0
}

/** URLs whose dead readings have reached the threshold — the ones withheld. */
export async function getConfirmedBrokenUrls(threshold: number): Promise<string[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    'SELECT url FROM broken_link WHERE misses >= $1',
    [threshold]
  )
  return rows.map((r) => r.url)
}

// ── Cached video titles ──────────────────────────────────────────────────────
// All saved titles, keyed by URL (seeds the admin Links page so titles never
// need re-fetching once extracted).
// ── Refreshed engagement counts ──────────────────────────────────────────────

export interface LinkStat {
  hearts: number | null
  views: number | null
  isPhoto: boolean | null
  /** Video length in seconds; null until read, and for photo posts. */
  durationSec: number | null
  fetchedAt: string
}

/** Upsert refreshed counts. Null fields leave the stored value alone. */
export async function saveLinkStats(
  stats: {
    url: string
    hearts: number | null
    views: number | null
    isPhoto?: boolean | null
    duration?: number | null
  }[]
): Promise<number> {
  // The table behind these cached reads is about to change; the next
  // reader rebuilds rather than being served last minute's answer.
  invalidate('linkStats')
  const clean = stats.filter(
    (s) =>
      s.url &&
      (s.hearts !== null || s.views !== null || (s.isPhoto ?? null) !== null || (s.duration ?? null) !== null)
  )
  if (clean.length === 0) return 0
  await ensureClickedTable()
  const { rowCount } = await pool.query(
    `INSERT INTO link_stat (url, heart_count, view_count, is_photo, duration_sec)
     SELECT u, h, v, p, d FROM unnest($1::text[], $2::bigint[], $3::bigint[], $4::boolean[], $5::int[]) AS x(u, h, v, p, d)
     ON CONFLICT (url) DO UPDATE SET
       heart_count = COALESCE(EXCLUDED.heart_count, link_stat.heart_count),
       view_count  = COALESCE(EXCLUDED.view_count,  link_stat.view_count),
       is_photo    = COALESCE(EXCLUDED.is_photo,    link_stat.is_photo),
       duration_sec = COALESCE(EXCLUDED.duration_sec, link_stat.duration_sec),
       fetched_at  = now()`,
    [
      clean.map((s) => s.url),
      clean.map((s) => s.hearts),
      clean.map((s) => s.views),
      clean.map((s) => s.isPhoto ?? null),
      clean.map((s) => (s.duration == null ? null : Math.round(s.duration))),
    ]
  )
  return rowCount ?? 0
}

export function getLinkStats(): Promise<Record<string, LinkStat>> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  // Watched: only the counts refreshed since (fetched_at) are read again.
  return watchStamped('linkStats', 'link_stat', TTL.pool, getLinkStatsUncached, async (prev, mark) => {
    const { rows } = await pool.query<LinkStatRow>(
      `SELECT url, heart_count, view_count, is_photo, duration_sec, fetched_at FROM link_stat
        WHERE fetched_at > $1::timestamptz - ${DELTA_MARGIN}`,
      [mark]
    )
    for (const r of rows) prev[r.url] = linkStatOf(r)
  })
}

interface LinkStatRow {
  url: string
  heart_count: string | null
  view_count: string | null
  is_photo: boolean | null
  duration_sec: number | null
  fetched_at: Date
}

function linkStatOf(r: LinkStatRow): LinkStat {
  return {
    // bigint comes back as a string from pg; Number is safe at these magnitudes.
    hearts: r.heart_count === null ? null : Number(r.heart_count),
    views: r.view_count === null ? null : Number(r.view_count),
    isPhoto: r.is_photo,
    durationSec: r.duration_sec,
    fetchedAt: r.fetched_at.toISOString(),
  }
}

async function getLinkStatsUncached(): Promise<Record<string, LinkStat>> {
  await ensureClickedTable()
  const { rows } = await pool.query<LinkStatRow>(
    'SELECT url, heart_count, view_count, is_photo, duration_sec, fetched_at FROM link_stat'
  )
  const out: Record<string, LinkStat> = {}
  for (const r of rows) out[r.url] = linkStatOf(r)
  return out
}

/** How many links already have refreshed counts — drives the progress bar. */
export async function countLinkStats(): Promise<number> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ n: string }>('SELECT count(*)::text AS n FROM link_stat')
  return Number(rows[0]?.n ?? 0)
}

export function getLinkTitles(): Promise<Record<string, string>> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  //
  // Watched: the biggest download there is (135 MB), and an upload only ever
  // adds or re-stamps a few thousand of its rows (fetched_at) — so those are
  // all that is read again.
  return watchStamped('linkTitles', 'link_title', TTL.pool, getLinkTitlesUncached, async (prev, mark) => {
    const { rows } = await pool.query<{ url: string; title: string }>(
      `SELECT url, title FROM link_title WHERE fetched_at > $1::timestamptz - ${DELTA_MARGIN}`,
      [mark]
    )
    for (const r of rows) {
      if (r.title && !isGenericTitle(r.title)) prev[r.url] = r.title
      else delete prev[r.url]
    }
  })
}

async function getLinkTitlesUncached(): Promise<Record<string, string>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; title: string }>('SELECT url, title FROM link_title')
  const out: Record<string, string> = {}
  // Skip previously-cached login-wall placeholders ("Login • Instagram", …) so
  // they never display and the link becomes eligible for re-fetching.
  for (const r of rows) if (r.title && !isGenericTitle(r.title)) out[r.url] = r.title
  return out
}

// Bulk-save fetched titles (upsert). Returns how many rows were written.
export async function saveLinkTitles(titles: Record<string, string>): Promise<number> {
  // The table behind these cached reads is about to change; the next
  // reader rebuilds rather than being served last minute's answer.
  invalidate('linkTitles')
  const entries = Object.entries(titles).filter(([u, t]) => u && t && !isGenericTitle(t))
  if (entries.length === 0) return 0
  await ensureClickedTable()
  const urls = entries.map((e) => e[0])
  const vals = entries.map((e) => String(e[1]).slice(0, 500))
  const { rowCount } = await pool.query(
    `INSERT INTO link_title (url, title)
     SELECT u, t FROM unnest($1::text[], $2::text[]) AS x(u, t)
     ON CONFLICT (url) DO UPDATE SET title = EXCLUDED.title, fetched_at = now()`,
    [urls, vals]
  )
  return rowCount ?? 0
}

// Distinct-user "unrelated" flag count per URL (for the admin links page).
export function getUnrelatedCountsByUrl(): Promise<Record<string, number>> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  return watched('unrelatedCounts', {
    tables: ['unrelated_link'],
    checkMs: TTL.clicks,
    load: getUnrelatedCountsByUrlUncached,
  })
}

async function getUnrelatedCountsByUrlUncached(): Promise<Record<string, number>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; n: number }>(
    `SELECT url, COUNT(*)::int AS n FROM unrelated_link GROUP BY url`
  )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.url] = r.n
  return out
}

// Count of links THIS user clicked today (server day, UTC), grouped by platform.
export async function getTodayClickCountsByPlatform(
  userId: string
): Promise<Record<string, number>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ platform: string | null; count: string }>(
    `SELECT platform, COUNT(*) AS count
     FROM clicked_link
     WHERE user_id = $1 AND clicked_at >= date_trunc('day', now())
     GROUP BY platform`,
    [userId]
  )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.platform ?? 'unknown'] = Number(r.count)
  return out
}

// Click timestamps (epoch ms) per platform within the last hour — used to seed
// the client's rolling hourly-quota tracking.
// Click timestamps (ms) per platform within the given lookback window. The
// window defaults to 1 hour but can be widened to cover the largest configured
// per-platform wait window, so the client can apply each platform's own window.
export async function getHourlyClickTimes(
  userId: string,
  lookbackMs = 60 * 60 * 1000
): Promise<Record<string, number[]>> {
  await ensureClickedTable()
  const secs = Math.max(1, Math.round(lookbackMs / 1000))
  const { rows } = await pool.query<{ platform: string; ts: string }>(
    `SELECT platform, (extract(epoch from clicked_at) * 1000)::bigint::text AS ts
     FROM clicked_link
     WHERE user_id = $1 AND clicked_at >= now() - ($2::int * interval '1 second')
     ORDER BY clicked_at`,
    [userId, secs]
  )
  const out: Record<string, number[]> = {}
  for (const r of rows) (out[r.platform] ??= []).push(Number(r.ts))
  return out
}

// How many links this user opened on a platform within `windowMs` (server-side
// cap). Defaults to the last hour.
export async function countRecentClicks(
  userId: string,
  platform: string,
  windowMs = 60 * 60 * 1000,
  /** Only this genre's clicks, for a genre that has a quota of its own. */
  genre?: string
): Promise<number> {
  await ensureClickedTable()
  const secs = Math.max(1, Math.round(windowMs / 1000))
  // A click is a genre's by the product served on it; one with no product is a
  // default-genre click, as everywhere else.
  const products = genre ? productsInGenre(genre) : null
  const { rows } = await pool.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM clicked_link
     WHERE user_id = $1 AND platform = $2 AND clicked_at >= now() - ($3::int * interval '1 second')` +
      (products ? ` AND (product = ANY($4::text[])${genre === DEFAULT_GENRE ? ' OR product IS NULL' : ''})` : ''),
    products ? [userId, platform, secs, products] : [userId, platform, secs]
  )
  return rows[0]?.n ?? 0
}

/**
 * Record that a user opened a link.
 *
 * `product` is the product whose COMMENT WAS SERVED for this link — the one copied
 * to the user's clipboard when they tapped Next. That is the only thing a click is
 * attributed to: users are not assigned to products, they work for all of them, so
 * there is no assignment to fall back on. A click with no served comment is stored
 * with a NULL product and counts toward no product.
 */
export async function recordClick(
  userId: string,
  url: string,
  searchQuery: string | null,
  platform: string | null,
  product?: string | null,
  servedComment?: string | null
): Promise<void> {
  await ensureClickedTable()
  // NOT INVALIDATING THE CLICK COUNTS HERE, and it is a decision rather than an
  // oversight. A click is the one write that happens thousands of times a day;
  // dropping the cached counts on each would defeat the cache entirely and put
  // the full-table aggregate back on the request path, which is the thing that
  // cost 58% of the database bill. The counts ride their 60-second TTL instead:
  // they feed retirement thresholds and ordering, where a minute behind moves
  // nothing anybody can see.
  const forProduct = product ?? null
  await pool.query(
    `INSERT INTO clicked_link (user_id, url, search_query, platform, product, served_comment)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, url) DO NOTHING`,
    [userId, url, searchQuery, platform, forProduct, servedComment ?? null]
  )
}

// ── Clicks inside an "only links with none of ours" session ─────────────────
// See the clean_session_click table. Only written while that setting is on, and
// wiped whenever it is switched, so it never outlives the session it belongs to.

/** Note that this user opened this link during the current ON session. */
export async function recordCleanSessionClick(userId: string, url: string): Promise<void> {
  await ensureClickedTable()
  await pool.query(
    `INSERT INTO clean_session_click (user_id, url) VALUES ($1, $2)
     ON CONFLICT (user_id, url) DO NOTHING`,
    [userId, url]
  )
}

/** What this user has opened during the current ON session. */
export async function getCleanSessionClicks(userId: string): Promise<string[]> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string }>(
    "SELECT url FROM clean_session_click WHERE user_id = $1",
    [userId]
  )
  return rows.map((r) => r.url)
}

/**
 * Start a new session: forget everything the last one recorded.
 *
 * Called on BOTH transitions. Off is the one the ask names, but clearing on the
 * way in is what actually guarantees "after the last time the button was turned
 * on" — if the setting were ever switched on twice without an off in between,
 * the old session's clicks would otherwise still be suppressing links.
 */
export async function clearCleanSessionClicks(): Promise<number> {
  await ensureClickedTable()
  const { rowCount } = await pool.query("DELETE FROM clean_session_click")
  return rowCount ?? 0
}

// ── Per-platform link limits (admin-configurable quota + wait window) ─────────

let ensuredPlatformLimit: Promise<void> | null = null

function ensurePlatformLimitTable(): Promise<void> {
  if (!ensuredPlatformLimit) {
    ensuredPlatformLimit = pool
      .query(`
        CREATE TABLE IF NOT EXISTS platform_limit (
          platform     TEXT PRIMARY KEY,
          hourly_limit INT    NOT NULL,   -- links per window; <= 0 means unlimited
          window_ms    BIGINT NOT NULL,   -- rolling window / wait time
          enabled        BOOLEAN NOT NULL DEFAULT true, -- hourly quota switch
          retire_enabled BOOLEAN NOT NULL DEFAULT true, -- link-retirement switch
          harvest_enabled BOOLEAN NOT NULL DEFAULT true, -- automatic channel extraction
          updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- Existing installs: all default to true so nothing changes until the
        -- admin switches a platform off explicitly.
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS enabled BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS retire_enabled BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS harvest_enabled BOOLEAN NOT NULL DEFAULT true;
        -- A genre's OWN rule for a platform. No row = the genre follows platform_limit,
        -- so nothing changes for a genre until the admin edits it with the genre switch on.
        CREATE TABLE IF NOT EXISTS platform_limit_genre (
          genre           TEXT    NOT NULL,
          platform        TEXT    NOT NULL,
          hourly_limit    INT     NOT NULL,
          window_ms       BIGINT  NOT NULL,
          enabled         BOOLEAN NOT NULL,
          retire_enabled  BOOLEAN NOT NULL,
          harvest_enabled BOOLEAN NOT NULL,
          updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (genre, platform)
        );
        -- Retirement numbers (NULL = the built-in default for that platform): likes / divisor = users
        -- needed (divisor 0 = a flat number), never fewer than retire_min.
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS retire_divisor INT;
        ALTER TABLE platform_limit ADD COLUMN IF NOT EXISTS retire_min INT;
        ALTER TABLE platform_limit_genre ADD COLUMN IF NOT EXISTS retire_divisor INT;
        ALTER TABLE platform_limit_genre ADD COLUMN IF NOT EXISTS retire_min INT;
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredPlatformLimit = null
        throw e
      })
  }
  return ensuredPlatformLimit
}

// Every platform's quota rule, filling defaults for platforms with no saved row.
export async function getPlatformLimits(genre?: string): Promise<Record<string, PlatformLimit>> {
  await ensurePlatformLimitTable()
  const { rows } = await pool.query<{
    platform: string
    hourly_limit: number
    window_ms: string
    enabled: boolean
    retire_enabled: boolean
    harvest_enabled: boolean
    retire_divisor: number | null
    retire_min: number | null
  }>(
    `SELECT platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, retire_divisor, retire_min
       FROM platform_limit`
  )
  const saved = new Map(
    rows.map((r) => [
      r.platform,
      {
        limit: r.hourly_limit,
        windowMs: Number(r.window_ms),
        enabled: r.enabled !== false,
        retireEnabled: r.retire_enabled !== false,
        harvestEnabled: r.harvest_enabled !== false,
        retireDivisor: r.retire_divisor ?? defaultRetireParams(r.platform).divisor,
        retireMin: r.retire_min ?? defaultRetireParams(r.platform).floor,
      },
    ])
  )
  const out: Record<string, PlatformLimit> = {}
  for (const p of CLICK_PLATFORMS) {
    const d = defaultRetireParams(p)
    out[p] = saved.get(p) ?? { ...DEFAULT_PLATFORM_LIMIT, retireDivisor: d.divisor, retireMin: d.floor }
  }
  // FOR A GENRE: its own row where it has one, the shared rule where it does not.
  if (genre) {
    const own = (await getGenreLimitOverrides())[genre] ?? {}
    for (const p of CLICK_PLATFORMS) out[p] = own[p] ? { ...own[p], custom: true } : { ...out[p], custom: false }
  }
  return out
}

/** Every genre's own platform rules: genre -> platform -> rule. Only rows the admin saved. */
export async function getGenreLimitOverrides(): Promise<Record<string, Record<string, PlatformLimit>>> {
  await ensurePlatformLimitTable()
  const { rows } = await pool.query<{
    genre: string
    platform: string
    hourly_limit: number
    window_ms: string
    enabled: boolean
    retire_enabled: boolean
    harvest_enabled: boolean
    retire_divisor: number | null
    retire_min: number | null
  }>(
    `SELECT genre, platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, retire_divisor, retire_min
       FROM platform_limit_genre`
  )
  const out: Record<string, Record<string, PlatformLimit>> = {}
  for (const r of rows) {
    ;(out[r.genre] ??= {})[r.platform] = {
      limit: r.hourly_limit,
      windowMs: Number(r.window_ms),
      enabled: r.enabled !== false,
      retireEnabled: r.retire_enabled !== false,
      harvestEnabled: r.harvest_enabled !== false,
      retireDivisor: r.retire_divisor ?? defaultRetireParams(r.platform).divisor,
      retireMin: r.retire_min ?? defaultRetireParams(r.platform).floor,
    }
  }
  return out
}

/** Drop a genre's own rules (one platform, or all of them) so it follows the shared ones again. */
export async function resetGenreLimits(genre: string, platform?: string): Promise<void> {
  await ensurePlatformLimitTable()
  invalidate('platformLimits')
  if (platform) {
    await pool.query('DELETE FROM platform_limit_genre WHERE genre = $1 AND platform = $2', [genre, platform])
  } else {
    await pool.query('DELETE FROM platform_limit_genre WHERE genre = $1', [genre])
  }
}

// One platform's rule (server-side click cap), for a genre when one is given.
export async function getPlatformLimit(platform: string, genre?: string): Promise<PlatformLimit> {
  const all = await getPlatformLimits(genre)
  return all[platform] ?? { ...DEFAULT_PLATFORM_LIMIT }
}

// ── Which product a link advertises next ────────────────────────────
//
// ONE PRODUCT PER VIDEO. Whichever of our products already leads a video's
// comment section gets every further comment on that video, so a reader sees one
// product recommended repeatedly rather than four arguing.
//
// A video with none of ours yet is assigned a product FROM THE URL, not at
// random: the same video hands every user the same product from the very first
// click, before any count exists to read. A random draw would give the first few
// concurrent clicks different products and start the video off split — exactly
// what this is meant to prevent. Across the pool the hash spreads products
// evenly, so each product ends up owning its share of videos.
//
// This REPLACES two earlier rules. It replaces the purifytext-first rule
// (config.FIRST_ON_EMPTY_PRODUCT): serving purifytext to every empty link would
// make purifytext the leader on every video and no other product would ever hold
// one. And it replaces the random draw that followed, which was chosen so that
// concurrent users got different products on the same video — the opposite of
// what is wanted now.

/**
 * Does this link already carry a given product's comment?
 *
 * TWO sources, because either alone gets it wrong:
 *
 *   • link_product_comment — what the extraction actually FOUND on the video.
 *     Proof, but only for links that have been scanned, which most have not.
 *   • clicked_link.product — what we have SERVED for the video. Not proof that
 *     anyone posted it, but it is the only signal that exists between serving a
 *     comment and the next scan finding it, which can be days.
 *
 * Without the served half, every user opening the same fresh link would be
 * handed the same product until a scan caught up: five people, five identical
 * comments on one video.
 *
 * One round trip: both EXISTS run in a single statement, and each stops at its
 * first matching row.
 */
export async function linkHasProduct(url: string, product: string): Promise<boolean> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ has: boolean }>(
    `SELECT (
       EXISTS (SELECT 1 FROM link_product_comment WHERE url = $1 AND product = $2)
       OR
       EXISTS (SELECT 1 FROM clicked_link WHERE url = $1 AND product = $2)
     ) AS has`,
    [url, product]
  )
  return rows[0]?.has === true
}

/**
 * How many of OUR comments the extraction found on each link, per product.
 *
 * One row per (url, product, rank) is stored, so counting the rows counts the
 * comments — a video carrying three purifytext comments reports 3, not 1.
 *
 * Only links that have been extracted appear at all. A missing url means "never
 * looked at", which is a different thing from "none found" and is shown that way.
 */
export function getProductCommentCountsByUrl(): Promise<Record<string, Record<string, number>>> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  // Watched, by the links scanned since — see getUrlsWithProductComments.
  return watched('ourCountsByUrl', {
    tables: ['link_comment_scan', 'link_product_comment'],
    checkMs: TTL.scan,
    load: async () => {
      const at = await dbNow()
      const v = await getProductCommentCountsByUrlUncached()
      watchMarks.ourCountsByUrl = at
      return v
    },
    delta: async (prev, ch) => {
      const mark = watchMarks.ourCountsByUrl
      if (!mark || ch.link_comment_scan?.del) return null
      const at = await dbNow()
      const scanned = await urlsScannedSince(mark)
      if (scanned.length > 0) {
        const { rows } = await pool.query<{ url: string; product: string; n: number }>(
          `SELECT url, product, COUNT(*)::int AS n
             FROM link_product_comment
            WHERE url = ANY($1::text[])
            GROUP BY url, product`,
          [scanned]
        )
        // A re-scan replaces a link's comments wholesale, so its entry is too.
        for (const u of scanned) delete prev[u]
        for (const r of rows) (prev[r.url] ??= {})[r.product] = r.n
      }
      watchMarks.ourCountsByUrl = at
      return prev
    },
  })
}

async function getProductCommentCountsByUrlUncached(): Promise<Record<string, Record<string, number>>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; product: string; n: number }>(
    `SELECT url, product, COUNT(*)::int AS n
       FROM link_product_comment
      GROUP BY url, product`
  )
  const out: Record<string, Record<string, number>> = {}
  for (const r of rows) {
    ;(out[r.url] ??= {})[r.product] = r.n
  }
  return out
}

/**
 * How many comments each of our products has on one link.
 *
 * TWO sources added together, for the same reason linkHasProduct reads both:
 *
 *   • link_product_comment — what a scan actually FOUND on the video. Proof,
 *     but only for links that have been scanned, and 94% never have been.
 *   • clicked_link.product — what we have SERVED for the video. Not proof that
 *     anyone posted it, but between serving a comment and the next scan finding
 *     it there is nothing else, and that gap runs to days.
 *
 * Found-only would leave almost every link at all-zero, so no product could ever
 * lead and the rule would never fire. Summing does double-count a served comment
 * that a later scan then finds — which inflates the leader, and the leader is
 * what we are trying to identify, so it pushes the right way.
 */
/**
 * One product's comments ON ONE LINK, for spreading styles there
 * (lib/commentStyleSig pickForLink): `found` are the ones the comment scan
 * verified on the video, `served` the ones handed out for it. One round trip.
 */
export async function getLinkCommentTexts(
  url: string,
  product: string
): Promise<{ found: string[]; served: string[] }> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ src: string; text: string }>(
    `SELECT 'found' AS src, text FROM link_product_comment
      WHERE url = $1 AND product = $2 AND text IS NOT NULL AND btrim(text) <> ''
     UNION ALL
     SELECT 'served' AS src, served_comment AS text FROM clicked_link
      WHERE url = $1 AND product = $2 AND served_comment IS NOT NULL AND btrim(served_comment) <> ''`,
    [url, product]
  )
  return {
    found: rows.filter((r) => r.src === 'found').map((r) => r.text),
    served: rows.filter((r) => r.src === 'served').map((r) => r.text),
  }
}

export async function getProductCountsForUrl(url: string): Promise<Record<string, number>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ product: string; n: number }>(
    `SELECT product, COUNT(*)::int AS n FROM (
       SELECT product FROM link_product_comment WHERE url = $1 AND product IS NOT NULL
       UNION ALL
       SELECT product FROM clicked_link WHERE url = $1 AND product IS NOT NULL
     ) t
     GROUP BY product`,
    [url]
  )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.product] = r.n
  return out
}

// ── PRIORITY SERVING: a second way to choose a link's product ───────────────
//
// The usual way (pickFairProductForUrl below) gives a link to whichever of our
// products already leads it, or to a product chosen by the URL's hash. With
// PRIORITY SERVING on, the admin ranks the products instead:
//
//   • A link starts on the FIRST product of the list (of those that may be
//     served on it: its genre, its platform, the revive rule).
//   • Once that product has been served `tries` times on the link and the
//     comment scan has found none of ours on it, the link moves on to the NEXT
//     product of the list, and so on down. Past the end of the list it starts
//     again from the top for another round of `tries` each.
//   • The moment the scan finds one of OUR comments on the link, the link is
//     LOCKED to that product: it is served nothing else, for good. Found for
//     several products, the one with the most found comments wins, a tie going
//     to the one higher in the list.
//
// "Served" is a worker handed the link with that product's comment
// (clicked_link.product); "found" is the comment scan (link_product_comment),
// which reads served links every SERVED_CHECK_MINUTES.

export interface PriorityServe {
  enabled: boolean
  /** Products, most wanted first. A product not listed comes after these, by name. */
  order: string[]
  /** Serves per product on one link before it moves on to the next product. */
  tries: number
  /**
   * PER GENRE: block a link once every product has had its tries and none of
   * ours was found (true), or start again from the top product (false/absent).
   */
  blockExhausted: Record<string, boolean>
}

export const DEFAULT_PRIORITY_SERVE: PriorityServe = {
  enabled: false,
  order: [],
  tries: 3,
  blockExhausted: { humanizer: true },
}
const PRIORITY_KEY = 'priority_serve'

export function clampPriorityServe(v: unknown): PriorityServe {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof PriorityServe, unknown>>
  const order: string[] = []
  for (const p of Array.isArray(o.order) ? o.order : []) {
    const id = String(p ?? '').trim().toLowerCase()
    if (id && !order.includes(id)) order.push(id)
  }
  const t = Math.round(Number(o.tries))
  // A setting saved before the switch existed reads as the default.
  let blockExhausted: Record<string, boolean> = { ...DEFAULT_PRIORITY_SERVE.blockExhausted }
  if (o.blockExhausted && typeof o.blockExhausted === 'object') {
    blockExhausted = {}
    for (const [g, on] of Object.entries(o.blockExhausted as Record<string, unknown>)) {
      const key = String(g).trim().toLowerCase()
      if (key) blockExhausted[key] = on === true
    }
  }
  return {
    enabled: o.enabled === true,
    order,
    tries: Number.isFinite(t) ? Math.min(1000, Math.max(1, t)) : DEFAULT_PRIORITY_SERVE.tries,
    blockExhausted,
  }
}

export function getPriorityServe(): Promise<PriorityServe> {
  return cached('priorityServe', TTL.blocked, async () => {
    const raw = await getAppState(PRIORITY_KEY).catch(() => null)
    if (!raw) return { ...DEFAULT_PRIORITY_SERVE }
    try {
      return clampPriorityServe(JSON.parse(raw))
    } catch {
      return { ...DEFAULT_PRIORITY_SERVE }
    }
  })
}

export async function setPriorityServe(v: unknown): Promise<PriorityServe> {
  const s = clampPriorityServe(v)
  await setAppState(PRIORITY_KEY, JSON.stringify(s))
  invalidate('priorityServe')
  return s
}

/** The candidates in the admin's order; any not listed after them, by name. */
export function priorityOrder(candidates: readonly string[], order: readonly string[]): string[] {
  const listed = order.filter((p) => candidates.includes(p))
  const rest = candidates.filter((p) => !order.includes(p)).sort()
  return [...listed, ...rest]
}

/**
 * The priority rule's choice for one link, given the per-product counts of
 * comments FOUND on it and of times SERVED on it. Pure, so the rule can be
 * checked without a database. null only for no candidates.
 */
export function choosePriorityProduct(
  candidates: readonly string[],
  s: Pick<PriorityServe, 'order' | 'tries'>,
  found: Record<string, number>,
  served: Record<string, number>,
  /** Block when every product is used up (the genre's switch); else go round again. */
  blockExhausted = true
): PriorityPick | null {
  const ranked = priorityOrder(candidates, s.order)
  if (ranked.length === 0) return null
  // LOCKED: one of ours was found on the video.
  let best: string | null = null
  let bestN = 0
  for (const p of ranked) {
    const n = found[p] ?? 0
    if (n > bestN) {
      best = p
      bestN = n
    }
  }
  if (best) return { product: best, locked: true, exhausted: false }
  // EXHAUSTED: every product has had its tries and none of OURS is on the
  // video — of any product, active or not, so a link that does carry one of
  // our comments is never given up on. The link is not served again (see
  // retirePriorityExhausted).
  const tries = Math.max(1, s.tries)
  const anyFound = Object.values(found).some((n) => n > 0)
  if (blockExhausted && !anyFound && ranked.every((p) => (served[p] ?? 0) >= tries)) {
    return { product: ranked[ranked.length - 1], locked: false, exhausted: true }
  }
  // TRYING: the first product that has not had its turn in the current round
  // (with blocking off, past the last product it starts again from the top).
  const round = Math.min(...ranked.map((p) => Math.floor((served[p] ?? 0) / tries)))
  const product = ranked.find((p) => (served[p] ?? 0) < tries * (round + 1)) ?? ranked[0]
  return { product, locked: false, exhausted: false }
}

/** Is blocking used-up links on for the genre these products belong to? */
export function priorityBlocksFor(s: Pick<PriorityServe, 'blockExhausted'>, candidates: readonly string[]): boolean {
  const genre = candidates.length ? genreOfProduct(candidates[0]) : DEFAULT_GENRE
  return s.blockExhausted?.[genre] === true
}

export interface PriorityPick {
  product: string
  /** One of ours was found on the link: this product and no other. */
  locked: boolean
  /** Every product had its tries and nothing of ours was found: serve nothing. */
  exhausted: boolean
}

/** Why a link was blocked by priority serving (blocked_link.reason). */
export const PRIORITY_EXHAUSTED_REASON = 'priority_exhausted'

/**
 * A link that priority serving gave up on, and was blocked for it, turned out
 * to carry one of our comments after all — the last try's comment, read by the
 * served-link check after the block. The block is lifted, and the link is
 * locked to that product on its next serve. Hand blocks are never touched.
 */
export async function unblockPriorityExhausted(url: string): Promise<number> {
  await ensureClickedTable()
  const { rowCount } = await pool.query(
    'DELETE FROM blocked_link WHERE url = $1 AND reason = $2',
    [url, PRIORITY_EXHAUSTED_REASON]
  )
  if (rowCount) invalidate('blockedUrls')
  return rowCount ?? 0
}

/** How many links priority serving has blocked, per genre. */
export async function getPriorityBlockedCounts(): Promise<Record<string, number>> {
  await ensureClickedTable()
  const { rows } = await pool.query<{ genre: string; n: number }>(
    'SELECT genre, COUNT(*)::int AS n FROM blocked_link WHERE reason = $1 GROUP BY genre',
    [PRIORITY_EXHAUSTED_REASON]
  )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.genre] = r.n
  return out
}

export interface PriorityBlockedLink {
  url: string
  genre: string
  blockedAt: string
  title: string
  note: string | null
}

/** The links priority serving blocked, newest first. One genre, or all. */
export async function getPriorityBlockedLinks(
  genre = '',
  limit = 2000
): Promise<PriorityBlockedLink[]> {
  await ensureClickedTable()
  const params: unknown[] = [PRIORITY_EXHAUSTED_REASON, Math.max(1, Math.min(5000, limit))]
  let where = 'b.reason = $1'
  if (genre && isGenre(genre)) {
    params.push(genre)
    where += ` AND b.genre = $${params.length}`
  }
  const { rows } = await pool.query<{
    url: string
    genre: string
    blocked_at: Date
    title: string
    reason_note: string | null
  }>(
    `SELECT b.url, b.genre, b.blocked_at, COALESCE(t.title, '') AS title, b.reason_note
       FROM blocked_link b LEFT JOIN link_title t ON t.url = b.url
      WHERE ${where}
      ORDER BY b.blocked_at DESC
      LIMIT $2`,
    params
  )
  return rows.map((r) => ({
    url: r.url,
    genre: r.genre,
    blockedAt: r.blocked_at.toISOString(),
    title: r.title ?? '',
    note: r.reason_note ?? null,
  }))
}

/** The priority rule for one link, read from the database. */
export async function pickPriorityProductForUrl(
  url: string,
  candidates: readonly string[],
  s?: PriorityServe
): Promise<PriorityPick | null> {
  const setting = s ?? (await getPriorityServe())
  await ensureClickedTable()
  const [f, c] = await Promise.all([
    pool.query<{ product: string; n: number }>(
      `SELECT product, COUNT(*)::int AS n FROM link_product_comment
        WHERE url = $1 AND product IS NOT NULL GROUP BY product`,
      [url]
    ),
    pool.query<{ product: string; n: number }>(
      `SELECT product, COUNT(*)::int AS n FROM clicked_link
        WHERE url = $1 AND product IS NOT NULL GROUP BY product`,
      [url]
    ),
  ])
  const found: Record<string, number> = {}
  for (const r of f.rows) found[r.product] = r.n
  const served: Record<string, number> = {}
  for (const r of c.rows) served[r.product] = r.n
  return choosePriorityProduct(candidates, setting, found, served, priorityBlocksFor(setting, candidates))
}

/**
 * ONE PRODUCT PER LINK. Once a link has a product — the one whose comment was
 * found on the video (most found wins), else the first one served on it — that
 * product is the only one it is ever served. Without this, priority serving
 * walked down its list (8 tries each) and left a video with three products'
 * comments. Returns null for a link with no product yet.
 *
 * With priority serving on (TikTok), `exhausted` says the product has had its
 * tries and none of ours was found: serve nothing, as the old rule did once
 * every product was used up (the genre's block switch still applies).
 */
export async function pickStickyProductForUrl(
  url: string,
  candidates: readonly string[],
  priority?: PriorityServe | null
): Promise<{ product: string; exhausted: boolean } | null> {
  if (candidates.length === 0) return null
  await ensureClickedTable()
  const [f, c] = await Promise.all([
    pool.query<{ product: string; n: number }>(
      `SELECT product, COUNT(*)::int AS n FROM link_product_comment
        WHERE url = $1 AND product IS NOT NULL GROUP BY product`,
      [url]
    ),
    pool.query<{ product: string; n: number }>(
      `SELECT product, COUNT(*)::int AS n FROM clicked_link
        WHERE url = $1 AND product IS NOT NULL GROUP BY product
        ORDER BY MIN(clicked_at) ASC`,
      [url]
    ),
  ])
  const found: Record<string, number> = {}
  for (const r of f.rows) found[r.product] = r.n
  const served: Record<string, number> = {}
  for (const r of c.rows) served[r.product] = r.n
  let product: string | null = null
  let bestN = 0
  for (const p of candidates) {
    if ((found[p] ?? 0) > bestN) { product = p; bestN = found[p] }
  }
  if (!product) product = c.rows.map((r) => r.product).find((p) => candidates.includes(p)) ?? null
  if (!product) return null
  let exhausted = false
  if (priority?.enabled && platformFromUrl(url) === 'tiktok') {
    exhausted = !!choosePriorityProduct([product], priority, found, served, priorityBlocksFor(priority, candidates))?.exhausted
  }
  return { product, exhausted }
}

/** Stable 32-bit hash of a string — same URL, same number, every process. */
function hashUrl(url: string): number {
  let h = 2166136261
  for (let i = 0; i < url.length; i++) {
    h ^= url.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/**
 * Pick the product whose comment should be served next for `url`.
 *
 * The product already leading this video's comment section, so one product
 * dominates it. With nothing on the video yet, the URL itself decides — see the
 * note above this section for why that is a hash and not a draw.
 *
 * A product that is no longer active is ignored even if it leads, or an admin
 * turning a product off would leave every video it owns stuck on it.
 *
 * Returns null only when there are no products to choose from.
 */
export async function pickFairProductForUrl(
  url: string,
  candidates: readonly string[]
): Promise<string | null> {
  // The revive rule first (see ReviveRule): a covered link goes to its product
  // whatever leads it, and a reserved product stays off every other link.
  // PRIORITY SERVING, when the admin has it on (see PriorityServe above) —
  // TIKTOK LINKS ONLY: every other platform keeps the usual pick.
  //
  // It REPLACES the revive rule on those links, so it runs on the full list.
  // A reserved revive product would otherwise be the only product on the links
  // it covers (and those links blocked after its tries, the top products never
  // tried) and missing from every other link (blocked before it was tried).
  const priority = await getPriorityServe().catch(() => null)
  if (priority?.enabled && platformFromUrl(url) === 'tiktok' && candidates.length > 0) {
    const pick = await pickPriorityProductForUrl(url, candidates, priority).catch(() => null)
    if (pick?.exhausted) return null
    if (pick) return pick.product
  }

  const products = await applyReviveRule(url, candidates).catch(() => [...candidates])
  if (products.length === 0) return null

  // Ordered, so the hash maps a URL to the same product on every call. The
  // active list arrives in whatever order the query returned it.
  const active = [...products].sort()

  // A read failure must not silently reshuffle a video that already has a
  // leader, so it falls through to the hash — which at least keeps every user
  // of that video on one product, the same one, until the database is back.
  const counts = await getProductCountsForUrl(url).catch(() => ({}) as Record<string, number>)

  let best: string | null = null
  let bestN = 0
  for (const p of active) {
    const n = counts[p] ?? 0
    // Strictly greater: on a tie the earlier product in the sorted list holds
    // the lead rather than the two swapping back and forth.
    if (n > bestN) {
      best = p
      bestN = n
    }
  }
  if (best) return best

  return active[hashUrl(url) % active.length] ?? null
}

// ── Effective enforcement ────────────────────────────────────────────────────
// TWO INDEPENDENT RULES, each with its OWN per-platform switch and nothing else.
// There is no master switch: a platform's behaviour depends only on its own row.
//
//   • HOURLY QUOTA (N links per rolling window) — on when that platform's
//     `enabled` switch is on.
//   • LINK RETIREMENT (a link leaving the pool once enough distinct users have
//     clicked it) — on when that platform's `retireEnabled` switch is on.
//
// Everything that enforces either rule goes through here so the split is applied
// in exactly one place.

export interface EffectiveLimits {
  /** Per-platform rule with `limit` forced to 0 (unlimited) where not enforced. */
  limits: Record<string, PlatformLimit>
  /** Platforms whose HOURLY quota is active right now. */
  enforced: Set<string>
  /** Platforms whose links retire right now. */
  retirePlatforms: Set<string>
  /** retirePlatforms plus each genre's own rule, as one set — read it with retiresHere (lib/config). */
  retireTokens: Set<string>
  /** Each platform's retirement numbers (likes / divisor, min users), shared and per genre. */
  retireTable: RetireTable
  /**
   * The same three, for each genre that has rules of its own (a genre not listed
   * follows the three above). Read a link's genre, then use its entry if there is one.
   */
  byGenre: Record<string, { limits: Record<string, PlatformLimit>; enforced: Set<string>; retirePlatforms: Set<string> }>
}

export function getEffectivePlatformLimits(): Promise<EffectiveLimits> {
  // Cached: see lib/poolCache. This is a whole-table read and it used to
  // run on every request that touched the link pool.
  return cached('platformLimits', TTL.pool, getEffectivePlatformLimitsUncached)
}

async function getEffectivePlatformLimitsUncached(): Promise<EffectiveLimits> {
  const raw = await getPlatformLimits().catch(() => ({}) as Record<string, PlatformLimit>)
  const limits: Record<string, PlatformLimit> = {}
  const enforced = new Set<string>()
  const retirePlatforms = new Set<string>()
  for (const [p, rule] of Object.entries(raw)) {
    const hourlyOn = rule.enabled !== false
    if (hourlyOn) enforced.add(p)
    if (rule.retireEnabled !== false) retirePlatforms.add(p)
    // Hourly not enforced → advertise it as unlimited so nothing downstream locks.
    limits[p] = { ...rule, limit: hourlyOn ? rule.limit : 0 }
  }
  const byGenre: EffectiveLimits['byGenre'] = {}
  const overrides = await getGenreLimitOverrides().catch(() => ({}) as Record<string, Record<string, PlatformLimit>>)
  for (const [g, own] of Object.entries(overrides)) {
    const gl: Record<string, PlatformLimit> = {}
    const ge = new Set<string>()
    const gr = new Set<string>()
    for (const p of Object.keys(raw)) {
      const rule = own[p] ?? raw[p]
      if (rule.enabled !== false) ge.add(p)
      if (rule.retireEnabled !== false) gr.add(p)
      gl[p] = { ...rule, limit: rule.enabled !== false ? rule.limit : 0 }
    }
    byGenre[g] = { limits: gl, enforced: ge, retirePlatforms: gr }
  }
  const retireTokens = retireTokens_(retirePlatforms, Object.fromEntries(Object.entries(byGenre).map(([g, e]) => [g, e.retirePlatforms])))
  const pick = (r: PlatformLimit, p: string): RetireParams => ({
    divisor: r.retireDivisor ?? defaultRetireParams(p).divisor,
    floor: r.retireMin ?? defaultRetireParams(p).floor,
  })
  const retireTable: RetireTable = { shared: {}, byGenre: {} }
  for (const p of Object.keys(raw)) retireTable.shared[p] = pick(raw[p], p)
  for (const [g, own] of Object.entries(overrides)) {
    retireTable.byGenre[g] = {}
    for (const p of Object.keys(raw)) retireTable.byGenre[g][p] = pick(own[p] ?? raw[p], p)
  }
  return { limits, enforced, retirePlatforms, retireTokens, retireTable, byGenre }
}

// One platform's effective HOURLY rule, plus whether it's actually enforced.
// Used by the click endpoints before recording a click. Deliberately does NOT
// consult the master switch — that one only governs retirement.
export async function getEffectivePlatformLimit(
  platform: string,
  genre?: string
): Promise<PlatformLimit & { enforced: boolean }> {
  const rule = await getPlatformLimit(platform, genre)
  const enforced = rule.enabled !== false
  return { ...rule, limit: enforced ? rule.limit : 0, enforced }
}


// Save one platform's quota + wait window. Its two switches are left untouched
// (use setPlatformEnabled / setPlatformRetireEnabled for those).
export async function setPlatformLimit(platform: string, limit: number, windowMs: number, genre?: string): Promise<void> {
  // The table behind these cached reads is about to change; the next
  // reader rebuilds rather than being served last minute's answer.
  invalidate('platformLimits')
  await ensurePlatformLimitTable()
  const lim = Math.trunc(Number(limit))
  const win = Math.max(1000, Math.trunc(Number(windowMs)))
  if (genre) {
    // The genre's own rule: starts from what it uses now, then changes these two.
    const cur = await getPlatformLimit(platform, genre)
    await saveGenreRule(genre, platform, {
      ...cur,
      limit: Number.isFinite(lim) ? lim : DEFAULT_PLATFORM_LIMIT.limit,
      windowMs: win,
    })
    return
  }
  await pool.query(
    `INSERT INTO platform_limit
       (platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (platform) DO UPDATE SET
       hourly_limit = EXCLUDED.hourly_limit,
       window_ms    = EXCLUDED.window_ms,
       updated_at   = now()`,
    [
      platform,
      Number.isFinite(lim) ? lim : DEFAULT_PLATFORM_LIMIT.limit,
      win,
      DEFAULT_PLATFORM_LIMIT.enabled,
      DEFAULT_PLATFORM_LIMIT.retireEnabled,
      DEFAULT_PLATFORM_LIMIT.harvestEnabled,
    ]
  )
}

// Flip ONE of a platform's two switches, independently of the others and of the
// other switch. Inserts the platform's default rule first if it has never been
// saved, so a flag can be flipped before any limit is chosen.
async function saveGenreRule(genre: string, platform: string, r: PlatformLimit): Promise<void> {
  await pool.query(
    `INSERT INTO platform_limit_genre
       (genre, platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, retire_divisor, retire_min, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now())
     ON CONFLICT (genre, platform) DO UPDATE SET
       hourly_limit = EXCLUDED.hourly_limit, window_ms = EXCLUDED.window_ms,
       enabled = EXCLUDED.enabled, retire_enabled = EXCLUDED.retire_enabled,
       harvest_enabled = EXCLUDED.harvest_enabled,
       retire_divisor = EXCLUDED.retire_divisor, retire_min = EXCLUDED.retire_min, updated_at = now()`,
    [genre, platform, r.limit, r.windowMs, r.enabled, r.retireEnabled, r.harvestEnabled, r.retireDivisor ?? null, r.retireMin ?? null]
  )
}

/**
 * Save a platform's retirement numbers (likes / divisor = users needed, never fewer than min).
 * For a genre: that genre's own; otherwise the shared ones every genre follows.
 */
export async function setPlatformRetireParams(
  platform: string,
  divisor: unknown,
  min: unknown,
  genre?: string
): Promise<RetireParams> {
  await ensurePlatformLimitTable()
  invalidate('platformLimits')
  invalidate('retiringClickCounts')
  const p = clampRetireParams(divisor, min, defaultRetireParams(platform))
  if (genre) {
    const cur = await getPlatformLimit(platform, genre)
    await saveGenreRule(genre, platform, { ...cur, retireDivisor: p.divisor, retireMin: p.floor })
    return p
  }
  await pool.query(
    `INSERT INTO platform_limit
       (platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, retire_divisor, retire_min, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (platform) DO UPDATE SET
       retire_divisor = EXCLUDED.retire_divisor, retire_min = EXCLUDED.retire_min, updated_at = now()`,
    [
      platform,
      DEFAULT_PLATFORM_LIMIT.limit,
      DEFAULT_PLATFORM_LIMIT.windowMs,
      DEFAULT_PLATFORM_LIMIT.enabled,
      DEFAULT_PLATFORM_LIMIT.retireEnabled,
      DEFAULT_PLATFORM_LIMIT.harvestEnabled,
      p.divisor,
      p.floor,
    ]
  )
  return p
}

async function setPlatformFlag(
  platform: string,
  column: 'enabled' | 'retire_enabled' | 'harvest_enabled',
  value: boolean,
  genre?: string
): Promise<void> {
  await ensurePlatformLimitTable()
  invalidate('platformLimits')
  if (genre) {
    const cur = await getPlatformLimit(platform, genre)
    await saveGenreRule(genre, platform, {
      ...cur,
      enabled: column === 'enabled' ? value : cur.enabled,
      retireEnabled: column === 'retire_enabled' ? value : cur.retireEnabled,
      harvestEnabled: column === 'harvest_enabled' ? value : cur.harvestEnabled,
    })
    return
  }
  // `column` is a literal from the union above, never caller input.
  await pool.query(
    `INSERT INTO platform_limit
       (platform, hourly_limit, window_ms, enabled, retire_enabled, harvest_enabled, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())
     ON CONFLICT (platform) DO UPDATE SET
       ${column}  = EXCLUDED.${column},
       updated_at = now()`,
    [
      platform,
      DEFAULT_PLATFORM_LIMIT.limit,
      DEFAULT_PLATFORM_LIMIT.windowMs,
      column === 'enabled' ? value : DEFAULT_PLATFORM_LIMIT.enabled,
      column === 'retire_enabled' ? value : DEFAULT_PLATFORM_LIMIT.retireEnabled,
      column === 'harvest_enabled' ? value : DEFAULT_PLATFORM_LIMIT.harvestEnabled,
    ]
  )
}

/** Turn one platform's HOURLY quota on/off. */
export async function setPlatformEnabled(platform: string, enabled: boolean, genre?: string): Promise<void> {
  await setPlatformFlag(platform, 'enabled', enabled, genre)
}

/** Turn one platform's LINK RETIREMENT on/off (still gated by the master switch). */
export async function setPlatformRetireEnabled(platform: string, enabled: boolean, genre?: string): Promise<void> {
  await setPlatformFlag(platform, 'retire_enabled', enabled, genre)
}

/** Turn one platform's AUTOMATIC CHANNEL EXTRACTION on/off. */
export async function setPlatformHarvestEnabled(
  platform: string,
  enabled: boolean,
  genre?: string
): Promise<void> {
  await setPlatformFlag(platform, 'harvest_enabled', enabled, genre)
}

/**
 * The click platforms whose channels the automatic harvest may visit.
 *
 * Read on every harvest slice rather than cached: the switch has to take effect
 * on the next tick, not the next deploy.
 */
export async function getHarvestPlatforms(genre?: string): Promise<Set<string>> {
  const all = await getPlatformLimits(genre).catch(() => ({}) as Record<string, PlatformLimit>)
  const out = new Set<string>()
  for (const [p, rule] of Object.entries(all)) if (rule.harvestEnabled !== false) out.add(p)
  return out
}

// ── User profile / onboarding ────────────────────────────────────────────────
// NOTE: bank_account is sensitive PII. Lock down DB access and consider
// encrypting it at rest (see the app owner's security review).

let ensuredProfile: Promise<void> | null = null

export function ensureUserProfileTable(): Promise<void> {
  if (!ensuredProfile) {
    ensuredProfile = pool
      .query(`
        CREATE TABLE IF NOT EXISTS user_profile (
          user_id       TEXT PRIMARY KEY,
          name          TEXT NOT NULL,
          bank_account  TEXT NOT NULL,
          tiktok_url    TEXT,
          youtube_url   TEXT,
          instagram_url TEXT,
          created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- Normalised copies of each profile link, used to enforce that no two
        -- users register the same account. NULL when the user left it blank.
        -- How to reach the person. One of the two is required (see hasContact):
        -- pay goes out by bank transfer, but every question about a payment, a
        -- block or a rejected link is asked over Telegram or a phone call, and
        -- an account with neither is one nobody can contact about their own
        -- money. Added after the fact, so existing rows have NULL and the
        -- dashboard asks them for it before they can work.
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS phone    TEXT;
        -- Which bank the account number is at. A number alone is not a payment:
        -- the transfer needs the bank, and asking each worker on Telegram is how
        -- payday turned into a day of messages. Added after the fact, so existing
        -- rows have NULL and the dashboard asks them before they can work.
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS bank_name TEXT;
        -- When the TikTok link last CHANGED to a different account. The comment
        -- checks read only links opened since then: the ones before were opened
        -- with the old account, whose comments the new one cannot have.
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS tiktok_changed_at TIMESTAMPTZ;
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS telegram TEXT;
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS tiktok_url_norm    TEXT;
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS youtube_url_norm   TEXT;
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS instagram_url_norm TEXT;
      `)
      .then(async () => {
        // Unique indexes are the race-safe guarantee. They live in a separate
        // step because CREATE UNIQUE INDEX fails if pre-existing rows already
        // collide — in that case we fall back to the app-level check alone and
        // don't want the whole table-ensure to brick.
        for (const [col, idx] of [
          ['tiktok_url_norm', 'uq_profile_tiktok'],
          ['youtube_url_norm', 'uq_profile_youtube'],
          ['instagram_url_norm', 'uq_profile_instagram'],
        ] as const) {
          try {
            await pool.query(
              `CREATE UNIQUE INDEX IF NOT EXISTS ${idx}
               ON user_profile (${col}) WHERE ${col} IS NOT NULL`
            )
          } catch {
            /* pre-existing duplicates — app-level check still enforces it */
          }
        }
      })
      .then(() => undefined)
      .catch((e) => {
        ensuredProfile = null
        throw e
      })
  }
  return ensuredProfile
}

export interface UserProfile {
  name: string
  bank_account: string
  /**
   * The bank the account is at — one of ETHIOPIAN_BANKS or typed by hand.
   * null when not given; on a write, null KEEPS what is stored (see
   * upsertUserProfile), so a form that does not ask for it cannot wipe it.
   */
  bank_name: string | null
  tiktok_url: string | null
  youtube_url: string | null
  instagram_url: string | null
  /** Phone number, as typed but normalised. null when not given. */
  phone: string | null
  /** Telegram username without the @. null when not given. */
  telegram: string | null
}

/**
 * A phone number we could actually ring, or null.
 *
 * Kept deliberately loose: this is Ethiopia, where the same number is written
 * 0912345678, +251912345678 and 251912345678, and a form that rejects two of
 * those spellings is a form people give up on. Everything but the digits and a
 * leading + is dropped; anything under nine digits is not a number.
 */
export function normalizePhone(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const plus = s.startsWith('+')
  const digits = s.replace(/\D/g, '')
  if (digits.length < 9 || digits.length > 15) return null
  return (plus ? '+' : '') + digits
}

/**
 * A Telegram username without the @, or null.
 *
 * Telegram's own rule: 5–32 characters, letters, digits and underscores. People
 * paste it as @name, as t.me/name and as a full https://t.me/name link, and all
 * three mean the same person.
 */
export function normalizeTelegram(raw: string | null | undefined): string | null {
  let s = String(raw ?? '').trim()
  if (!s) return null
  s = s.replace(/^https?:\/\//i, '').replace(/^(www\.)?t(elegram)?\.me\//i, '')
  s = s.replace(/^@/, '').split(/[?#/]/)[0]
  return /^[A-Za-z0-9_]{5,32}$/.test(s) ? s : null
}

/**
 * Can this person be reached at all?
 *
 * EITHER is enough, which is what was asked for: some of these workers have a
 * phone and no Telegram, some the other way round, and demanding both would
 * lock out people who can be contacted perfectly well.
 */
export function hasContact(p: UserProfile | null): boolean {
  return !!(p && ((p.phone ?? '').trim() || (p.telegram ?? '').trim()))
}

/**
 * Canonicalise a profile URL for uniqueness comparison: lowercased, without
 * protocol / leading "www." / query string / fragment / trailing slash. So
 * "https://www.tiktok.com/@You/?lang=en" and "tiktok.com/@you" collide.
 * Returns null for blank input.
 */
export function normalizeProfileUrl(raw: string | null | undefined): string | null {
  let s = String(raw ?? '').trim()
  if (!s) return null
  s = s.toLowerCase()
  s = s.replace(/^https?:\/\//, '')
  s = s.replace(/^www\./, '')
  s = s.split(/[?#]/)[0]
  s = s.replace(/\/+$/, '')
  return s || null
}

// Which of the given links are already registered by a *different* user.
// Returns the list of platform names that collide (empty = all clear).
export async function findProfileLinkConflicts(
  userId: string,
  p: Pick<UserProfile, 'tiktok_url' | 'youtube_url' | 'instagram_url'>
): Promise<Array<'TikTok' | 'YouTube' | 'Instagram'>> {
  await ensureUserProfileTable()
  const tk = normalizeProfileUrl(p.tiktok_url)
  const yt = normalizeProfileUrl(p.youtube_url)
  const ig = normalizeProfileUrl(p.instagram_url)
  const { rows } = await pool.query<{ tiktok: boolean; youtube: boolean; instagram: boolean }>(
    `SELECT
       EXISTS(SELECT 1 FROM user_profile WHERE user_id <> $1 AND tiktok_url_norm    = $2) AS tiktok,
       EXISTS(SELECT 1 FROM user_profile WHERE user_id <> $1 AND youtube_url_norm   = $3) AS youtube,
       EXISTS(SELECT 1 FROM user_profile WHERE user_id <> $1 AND instagram_url_norm = $4) AS instagram`,
    [userId, tk, yt, ig]
  )
  const r = rows[0]
  const out: Array<'TikTok' | 'YouTube' | 'Instagram'> = []
  if (r?.tiktok) out.push('TikTok')
  if (r?.youtube) out.push('YouTube')
  if (r?.instagram) out.push('Instagram')
  return out
}

/**
 * Take a profile link off whoever else holds it, so an admin can reassign it.
 *
 * WHY THIS EXISTS RATHER THAN A SKIPPED CHECK. The uniqueness is not only an
 * app-level rule — there is a unique index on each *_url_norm column, because two
 * profiles pointing at one TikTok account would let the same comments verify both
 * of them. Ignoring the check would simply move the refusal from a readable 409
 * to a 23505 from Postgres.
 *
 * So the admin's edit does what the admin means by it: one account belongs to one
 * worker, the admin is saying which, and the previous holder loses the link. The
 * caller is told whose it was, because taking somebody's account off their profile
 * silently is not something that should be possible.
 *
 * Only the link is cleared — their name, bank details, contact and history stay.
 */
export async function releaseProfileLink(
  platform: 'tiktok' | 'youtube' | 'instagram',
  url: string | null,
  exceptUserId: string
): Promise<{ userId: string; name: string | null }[]> {
  const norm = normalizeProfileUrl(url)
  if (!norm) return []
  await ensureUserProfileTable()
  const col = `${platform}_url`
  const { rows } = await pool.query<{ user_id: string; name: string | null }>(
    `UPDATE user_profile
        SET ${col} = NULL, ${col}_norm = NULL, updated_at = now()
      WHERE user_id <> $1 AND ${col}_norm = $2
      RETURNING user_id, name`,
    [exceptUserId, norm]
  )
  return rows.map((r) => ({ userId: r.user_id, name: r.name }))
}

export async function getUserProfile(userId: string): Promise<UserProfile | null> {
  await ensureUserProfileTable()
  const { rows } = await pool.query<UserProfile>(
    `SELECT name, bank_account, bank_name, tiktok_url, youtube_url, instagram_url, phone, telegram
     FROM user_profile WHERE user_id = $1`,
    [userId]
  )
  return rows[0] ?? null
}

// Thrown when a profile link is already registered by another user. The route
// turns this into a friendly 409 instead of a generic 500.
export class ProfileLinkConflictError extends Error {
  platforms: string[]
  constructor(platforms: string[]) {
    super(`Profile link already in use: ${platforms.join(', ')}`)
    this.name = 'ProfileLinkConflictError'
    this.platforms = platforms
  }
}

export async function upsertUserProfile(userId: string, p: UserProfile): Promise<void> {
  await ensureUserProfileTable()
  const tkN = normalizeProfileUrl(p.tiktok_url)
  const ytN = normalizeProfileUrl(p.youtube_url)
  const igN = normalizeProfileUrl(p.instagram_url)
  try {
    await pool.query(
      `INSERT INTO user_profile
         (user_id, name, bank_account, tiktok_url, youtube_url, instagram_url,
          phone, telegram,
          tiktok_url_norm, youtube_url_norm, instagram_url_norm, bank_name, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
       ON CONFLICT (user_id) DO UPDATE SET
         name               = EXCLUDED.name,
         bank_account       = EXCLUDED.bank_account,
         tiktok_url         = EXCLUDED.tiktok_url,
         youtube_url        = EXCLUDED.youtube_url,
         instagram_url      = EXCLUDED.instagram_url,
         -- COALESCE, not EXCLUDED: several callers write a profile without ever
         -- asking for these — the admin editor, the block remediation form —
         -- and a plain overwrite would silently wipe the contact details of
         -- everyone whose link an admin corrected.
         phone              = COALESCE(EXCLUDED.phone, user_profile.phone),
         telegram           = COALESCE(EXCLUDED.telegram, user_profile.telegram),
         bank_name          = COALESCE(EXCLUDED.bank_name, user_profile.bank_name),
         tiktok_url_norm    = EXCLUDED.tiktok_url_norm,
         youtube_url_norm   = EXCLUDED.youtube_url_norm,
         instagram_url_norm = EXCLUDED.instagram_url_norm,
         -- Only when the account itself changes: tidying the same link (a query
         -- string, the www.) is not a new account.
         tiktok_changed_at  = CASE
                                WHEN user_profile.tiktok_url_norm IS DISTINCT FROM EXCLUDED.tiktok_url_norm
                                THEN now()
                                ELSE user_profile.tiktok_changed_at
                              END,
         updated_at         = now()`,
      [userId, p.name, p.bank_account, p.tiktok_url, p.youtube_url, p.instagram_url,
       normalizePhone(p.phone), normalizeTelegram(p.telegram),
       tkN, ytN, igN, p.bank_name?.trim() || null]
    )
  } catch (e) {
    // Race-safety net: a concurrent registration slipped a duplicate past the
    // app-level check, so a unique index rejected it (Postgres 23505).
    const code = (e as { code?: string })?.code
    const constraint = (e as { constraint?: string })?.constraint ?? ''
    if (code === '23505') {
      const platforms: string[] = []
      if (constraint.includes('tiktok')) platforms.push('TikTok')
      else if (constraint.includes('youtube')) platforms.push('YouTube')
      else if (constraint.includes('instagram')) platforms.push('Instagram')
      throw new ProfileLinkConflictError(platforms.length ? platforms : ['a profile link'])
    }
    throw e
  }
}

// A profile counts as "complete" once name + bank account are filled in.
/**
 * Does this person have to paste their TikTok link again?
 *
 * True only when they are otherwise FINISHED registering and the stored link
 * does not name an account — no @, a video URL, or a vm.tiktok.com short link
 * whose username is behind a redirect. Those cannot be repaired from here: the
 * account they point at is knowable only to the person holding the phone.
 *
 * Links that are merely untidy are not this. `tiktok.com/@you` and the app's
 * own `?_r=1&_t=…` share form both name the account perfectly well, so they are
 * canonicalised on save and their owners are never stopped — which is most
 * people. Asking 123 workers to resubmit a link that was already readable would
 * be a cost paid by them for a tidiness we could have applied ourselves.
 */
export function needsTiktokProfileFix(p: UserProfile | null): boolean {
  if (!p || !isProfileComplete(p)) return false
  return isTiktokProfileMisformatted(p.tiktok_url)
}

export function isProfileComplete(p: UserProfile | null): boolean {
  // TikTok is required; YouTube and Instagram are optional. A phone number or a
  // Telegram username is required — either one, not both.
  return (
    !!p &&
    p.name.trim().length > 0 &&
    p.bank_account.trim().length > 0 &&
    !!p.bank_name?.trim() &&
    !!p.tiktok_url?.trim() &&
    hasContact(p)
  )
}

/**
 * Is this an EXISTING worker whose only gap is the bank name?
 *
 * The same reasoning as needsContactOnly: someone who registered before the
 * bank name was asked for is told what changed and given one field, not sent
 * through registration again.
 */
export function needsBankNameOnly(p: UserProfile | null): boolean {
  return (
    !!p &&
    p.name.trim().length > 0 &&
    p.bank_account.trim().length > 0 &&
    !p.bank_name?.trim() &&
    !!p.tiktok_url?.trim() &&
    hasContact(p)
  )
}

/**
 * Is this an EXISTING user who only lacks a way to be contacted?
 *
 * The difference matters on screen. Somebody who has never registered is sent
 * to the form; somebody who registered months ago, has been working and is now
 * missing one new field should be told what changed and given a button — not
 * dropped into a form asking for their bank account again as though they were
 * new.
 */
export function needsContactOnly(p: UserProfile | null): boolean {
  return (
    !!p &&
    p.name.trim().length > 0 &&
    p.bank_account.trim().length > 0 &&
    !!p.tiktok_url?.trim() &&
    !hasContact(p)
  )
}

// ── Blocked users ────────────────────────────────────────────────────────────
// A blocked user can no longer sign in. There are three block reasons:
//   • 'bank'    — incorrect bank account. On next sign-in the user is asked for a
//                 NEW bank account number; entering a different one auto-unblocks.
//   • 'tiktok'  — TikTok account visibility restricted. On next sign-in the user
//                 is asked for a NEW TikTok profile link; a different one unblocks.
//   • 'forever' — hard block. No self-service path; only an admin can unblock.
// The blocked identifiers (email + bank / TikTok, depending on reason) are also
// barred from re-registration under any account. Rows persist even after the
// underlying user is deleted.

export type BlockReason = 'bank' | 'tiktok' | 'forever'
export function isBlockReason(v: unknown): v is BlockReason {
  return v === 'bank' || v === 'tiktok' || v === 'forever'
}

export interface BlockInfo {
  userId: string | null
  reason: BlockReason
  bankNorm: string | null
  tiktokNorm: string | null
  /** Decided by the nightly presence check rather than by a person. The screen
   *  a user sees says something different in that case — a machine's reading of
   *  their account is a thing they can answer. */
  auto: boolean
}

// Canonicalise a bank account number for matching: strip whitespace, lowercase.
export function normalizeBank(raw: string | null | undefined): string | null {
  const s = String(raw ?? '').replace(/\s+/g, '').toLowerCase()
  return s || null
}

let ensuredBlocked: Promise<void> | null = null

export function ensureBlockedUserTable(): Promise<void> {
  if (!ensuredBlocked) {
    ensuredBlocked = pool
      .query(`
        CREATE TABLE IF NOT EXISTS blocked_user (
          id          BIGSERIAL PRIMARY KEY,
          user_id     TEXT,
          email       TEXT,        -- lowercased sign-in email
          bank_norm   TEXT,        -- normalised bank account number
          tiktok_norm TEXT,        -- normalised TikTok profile link
          name        TEXT,
          reason      TEXT NOT NULL DEFAULT 'forever',  -- bank | tiktok | forever
          blocked_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- Was this block decided by the nightly comment-presence check rather
        -- than by a person? The reason says WHY; this says WHO, and the two are
        -- different questions — an automatic block is a machine's opinion and
        -- deserves a second look before it is treated as final.
        ALTER TABLE blocked_user ADD COLUMN IF NOT EXISTS auto BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE blocked_user ADD COLUMN IF NOT EXISTS reason TEXT NOT NULL DEFAULT 'forever';
        CREATE INDEX IF NOT EXISTS idx_blocked_email  ON blocked_user (email)       WHERE email       IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_blocked_bank   ON blocked_user (bank_norm)   WHERE bank_norm   IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_blocked_tiktok ON blocked_user (tiktok_norm) WHERE tiktok_norm IS NOT NULL;
        -- Users the automatic check may never block.
        --
        -- IT USED TO FILL ITSELF. Every unblock added a row, on the reasoning that
        -- a machine must not overturn a person's decision — otherwise unblocking
        -- somebody the nightly check still disagrees with lasts until 17:10 and
        -- undoes itself.
        --
        -- That is no longer wanted, and the reasoning cut the wrong way in
        -- practice: it made an unblock permanent immunity. Six real workers ended
        -- up outside the rule for good, invisibly, and the only record of it was a
        -- check quietly returning false. An unblock now RE-ARMS the check — see
        -- unblockUser — so the next sweep or button press judges them again on
        -- what their links actually show.
        --
        -- Nothing writes to this table any more. It is read, and kept, so that a
        -- row inserted by hand still protects somebody permanently if that is ever
        -- wanted.
        CREATE TABLE IF NOT EXISTS auto_block_exempt (
          user_id     TEXT PRIMARY KEY,
          exempted_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredBlocked = null
        throw e
      })
  }
  return ensuredBlocked
}

// Block a user with a reason. Only the identifiers relevant to the reason are
// stored (so the correctable reasons key on exactly the field the user must
// change): 'bank' → bank; 'tiktok' → TikTok; 'forever' → both. Email is always
// stored (that's how sign-in is blocked). Signs them out immediately.
/**
 * AUTO_BLOCKS_BEFORE_FOREVER (lib/config) AUTOMATIC BLOCKS, THEN FOREVER.
 *
 * An automatic block is a TikTok block, and a TikTok block can be cleared by the
 * person themselves by entering another TikTok link — which is how the same
 * workers were blocked and back at work eight times in a week. So every
 * automatic block is counted here, in a table an unblock never touches, and the
 * one after the third is permanent: reason 'forever', every identifier recorded,
 * nothing to fix on the paused screen.
 *
 * Counted from when this table first existed (2026-10-20), not from older
 * blocks: earlier ones were not recorded anywhere that survived an unblock, and
 * guessing at them from old messages would punish people for rules that were
 * not in force.
 */
// The number lives in lib/config, so the admin dashboard shows the same one.
import { AUTO_BLOCKS_BEFORE_FOREVER } from './config'
export { AUTO_BLOCKS_BEFORE_FOREVER }

let ensuredAutoBlockEvents: Promise<unknown> | null = null
function ensureAutoBlockEventTable() {
  ensuredAutoBlockEvents ??= pool.query(`
    CREATE TABLE IF NOT EXISTS auto_block_event (
      id         BIGSERIAL PRIMARY KEY,
      user_id    TEXT NOT NULL,
      reason     TEXT NOT NULL,
      blocked_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS auto_block_event_user_idx ON auto_block_event (user_id);
  `)
  return ensuredAutoBlockEvents
}

/** How many automatic blocks each user has had (see AUTO_BLOCKS_BEFORE_FOREVER). */
export async function getAutoBlockCounts(): Promise<Record<string, number>> {
  await ensureAutoBlockEventTable()
  const { rows } = await pool.query<{ user_id: string; n: number }>(
    'SELECT user_id, count(*)::int AS n FROM auto_block_event GROUP BY user_id'
  )
  return Object.fromEntries(rows.map((r) => [r.user_id, r.n]))
}

export async function blockUser(
  userId: string,
  reason: BlockReason = 'forever',
  auto = false
): Promise<void> {
  await ensureBlockedUserTable()
  // Never a machine's block on a test account, whichever path asked for it.
  if (auto && (await isTestUser(userId).catch(() => false))) return
  if (auto) {
    await ensureAutoBlockEventTable()
    const { rows } = await pool.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM auto_block_event WHERE user_id = $1',
      [userId]
    )
    // This is block number n+1. Past the allowance it is permanent.
    if ((rows[0]?.n ?? 0) >= AUTO_BLOCKS_BEFORE_FOREVER) reason = 'forever'
    await pool.query('INSERT INTO auto_block_event (user_id, reason) VALUES ($1, $2)', [userId, reason])
  }
  const [info, profile] = await Promise.all([
    getUserNameEmail(userId).catch(() => null),
    getUserProfile(userId).catch(() => null),
  ])
  const email = (info?.email || '').trim().toLowerCase() || null
  const bankAll = normalizeBank(profile?.bank_account)
  const tiktokAll = normalizeProfileUrl(profile?.tiktok_url)
  const name = (profile?.name || info?.name || '').trim() || null

  const bank = reason === 'bank' || reason === 'forever' ? bankAll : null
  const tiktok = reason === 'tiktok' || reason === 'forever' ? tiktokAll : null

  // Idempotent: replace any prior block row for this user id.
  await pool.query('DELETE FROM blocked_user WHERE user_id = $1', [userId]).catch(() => {})
  await pool.query(
    `INSERT INTO blocked_user (user_id, email, bank_norm, tiktok_norm, name, reason, auto)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [userId, email, bank, tiktok, name, reason, auto]
  )
  // Sign them out now (any current web sessions).
  await pool.query('DELETE FROM session WHERE "userId" = $1', [userId]).catch(() => {})
  // Revoke the native app token too, if any.
  await pool.query('DELETE FROM app_token WHERE user_id = $1', [userId]).catch(() => {})
}

// Unblock a user: clear rows by their user id AND their current email (covers a
// row that was captured before a delete/re-register).
export async function unblockUser(userId: string): Promise<void> {
  await ensureBlockedUserTable()
  const info = await getUserNameEmail(userId).catch(() => null)
  const email = (info?.email || '').trim().toLowerCase() || null
  await pool.query(
    'DELETE FROM blocked_user WHERE user_id = $1 OR (email IS NOT NULL AND email = $2)',
    [userId, email]
  )
  // AND THE CHECK IS RE-ARMED. An unblock used to add an auto_block_exempt row,
  // which put the person outside the automatic rule for the rest of time. It now
  // removes one instead: unblocking says "let them work", not "never judge them
  // again", so the next check — nightly or pressed by hand — reaches its own
  // verdict on the links they have opened since.
  //
  // The consequence is deliberate and worth knowing: unblock somebody whose
  // comments still cannot be found and tonight's sweep will block them again.
  // That is the answer being asked for — the block message tells them to
  // register a different TikTok account, and until that changes nothing about
  // their situation has.
  await pool.query('DELETE FROM auto_block_exempt WHERE user_id = $1', [userId]).catch(() => {})
}

/**
 * May the presence check block this user by itself?
 *
 * False when they are already blocked (re-blocking would only resend the same
 * message), or when a row has been put in auto_block_exempt by hand — which an
 * unblock no longer does. Errs to FALSE on
 * a database failure: not blocking someone who deserved it is a smaller mistake
 * than blocking someone who did not.
 */
export async function canAutoBlock(userId: string): Promise<boolean> {
  const r = await autoBlockStatus(userId)
  return !r.blocked && !r.exempt
}

/**
 * The two reasons an auto-block can be refused, told apart.
 *
 * canAutoBlock answers yes or no, which is all a sweep needs. An admin pressing
 * the button on one person needs to know WHICH — "already blocked" and "on the
 * exempt list" call for completely different next steps, and a message that
 * offers both leaves them no wiser. This came up on a real user: Faiz Seid abdu
 * has been exempt since September, and "already blocked, or exempt" read as
 * though the check had blocked him.
 */
/** Is this user one of the owner's test accounts (see isTestEmail)? Cached. */
export function isTestUser(userId: string): Promise<boolean> {
  return cached(`isTestUser:${userId}`, 5 * 60_000, async () => {
    const info = await getUserNameEmail(userId).catch(() => null)
    return isTestEmail(info?.email)
  })
}

export async function autoBlockStatus(
  userId: string
): Promise<{ blocked: boolean; exempt: boolean }> {
  await ensureBlockedUserTable()
  // A test account is exempt from every automatic block, whatever the table says.
  if (await isTestUser(userId).catch(() => false)) return { blocked: false, exempt: true }
  const { rows } = await pool.query<{ blocked: boolean; exempt: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM blocked_user WHERE user_id = $1) AS blocked,
            EXISTS (SELECT 1 FROM auto_block_exempt WHERE user_id = $1) AS exempt`,
    [userId]
  )
  const r = rows[0]
  return { blocked: !!r?.blocked, exempt: !!r?.exempt }
}

// Remove the block row(s) for this email (used after successful self-remediation).
export async function clearBlockByEmail(email: string | null | undefined): Promise<void> {
  const e = (email || '').trim().toLowerCase()
  if (!e) return
  await ensureBlockedUserTable()
  await pool.query('DELETE FROM blocked_user WHERE email = $1', [e])
}

// The block on this sign-in email, or null. Includes the reason + the exact
// identifiers the user must change to self-unblock.
export async function getBlockForEmail(email: string | null | undefined): Promise<BlockInfo | null> {
  const e = (email || '').trim().toLowerCase()
  if (!e) return null
  await ensureBlockedUserTable()
  const { rows } = await pool.query<{
    user_id: string | null
    reason: string
    bank_norm: string | null
    tiktok_norm: string | null
    auto: boolean
  }>(
    `SELECT user_id, reason, bank_norm, tiktok_norm, auto
     FROM blocked_user WHERE email = $1
     ORDER BY blocked_at DESC LIMIT 1`,
    [e]
  )
  const r = rows[0]
  if (!r) return null
  return {
    userId: r.user_id,
    reason: isBlockReason(r.reason) ? r.reason : 'forever',
    bankNorm: r.bank_norm,
    tiktokNorm: r.tiktok_norm,
    auto: r.auto === true,
  }
}

// Is this sign-in email blocked? (thin boolean wrapper over getBlockForEmail)
export async function isEmailBlocked(email: string | null | undefined): Promise<boolean> {
  return (await getBlockForEmail(email)) !== null
}

// For registration: which of email / bank account / TikTok link are blocked.
// Returns human-readable labels (empty = all clear).
export async function findBlockedRegistration(p: {
  email?: string | null
  bank_account?: string | null
  tiktok_url?: string | null
}): Promise<string[]> {
  await ensureBlockedUserTable()
  const email = (p.email || '').trim().toLowerCase() || null
  const bank = normalizeBank(p.bank_account)
  const tiktok = normalizeProfileUrl(p.tiktok_url)
  const { rows } = await pool.query<{ by_email: boolean; by_bank: boolean; by_tiktok: boolean }>(
    `SELECT
       EXISTS(SELECT 1 FROM blocked_user WHERE email       IS NOT NULL AND email       = $1) AS by_email,
       EXISTS(SELECT 1 FROM blocked_user WHERE bank_norm   IS NOT NULL AND bank_norm   = $2) AS by_bank,
       EXISTS(SELECT 1 FROM blocked_user WHERE tiktok_norm IS NOT NULL AND tiktok_norm = $3) AS by_tiktok`,
    [email, bank, tiktok]
  )
  const r = rows[0]
  const out: string[] = []
  if (r?.by_email) out.push('email')
  if (r?.by_bank) out.push('bank account')
  if (r?.by_tiktok) out.push('TikTok link')
  return out
}

// Every blocked sign-in email → its reason (for the admin list's blocked badge).
export async function getBlockedByEmail(): Promise<Map<string, { reason: BlockReason; auto: boolean }>> {
  await ensureBlockedUserTable()
  const { rows } = await pool.query<{ email: string | null; reason: string; auto: boolean }>(
    'SELECT email, reason, auto FROM blocked_user WHERE email IS NOT NULL'
  )
  const out = new Map<string, { reason: BlockReason; auto: boolean }>()
  for (const r of rows) {
    const e = (r.email || '').toLowerCase()
    if (e) out.set(e, { reason: isBlockReason(r.reason) ? r.reason : 'forever', auto: !!r.auto })
  }
  return out
}

// ── Admin / reset / activity / commented submissions ─────────────────────────

let ensuredAdmin: Promise<void> | null = null

export function ensureAdminTables(): Promise<void> {
  if (!ensuredAdmin) {
    ensuredAdmin = pool
      .query(`
        CREATE TABLE IF NOT EXISTS app_state (
          id       INT PRIMARY KEY DEFAULT 1,
          reset_at TIMESTAMPTZ NOT NULL DEFAULT 'epoch',
          CHECK (id = 1)
        );
        INSERT INTO app_state (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
        -- Global on/off for the 150-birr video task (admin controlled).
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS video_task_enabled BOOLEAN NOT NULL DEFAULT true;
        -- Global on/off for the repost ("Repost & earn") task. Defaults ON so
        -- adding the column doesn't silently switch a running task off.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS promo_task_enabled BOOLEAN NOT NULL DEFAULT true;

        -- Per-product comment length band. Admin-editable; the generator asks for
        -- a spread of lengths inside it and anything outside is discarded.
        CREATE TABLE IF NOT EXISTS product_comment_setting (
          product    TEXT PRIMARY KEY,
          word_min   INT NOT NULL,
          word_max   INT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        -- SERVE WHAT MEASURABLY WORKED, instead of what was generated.
        --
        -- Normally a click is answered from the written bank: a product's set for
        -- the video's audience, chosen at random. With this on, the answer comes
        -- from the comments that have actually been landing — the top few of this
        -- product's own comments over a recent window, ranked by reach, by yield,
        -- or by both.
        --
        -- It is a different trade, and the page says so: the bank is written per
        -- AUDIENCE and this list is not, so turning it on buys measured
        -- performance at the cost of matching the comment to the video.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_enabled BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_count INT NOT NULL DEFAULT 20;
        -- links | ratio | balanced — the three orders the frequency modal offers.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_rank TEXT NOT NULL DEFAULT 'balanced';
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_days INT NOT NULL DEFAULT 30;
        -- Spellings of the product name to serve the top list under.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS top_aliases TEXT[] NOT NULL DEFAULT '{}';
        -- How a comment is written, per product. Defaults match what the
        -- generator did before these were settable, so an existing row keeps
        -- producing exactly what it produced yesterday.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS emoji BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS split_brand BOOLEAN NOT NULL DEFAULT true;
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS quote_brand BOOLEAN NOT NULL DEFAULT true;
        -- The name written as part of the sentence, not as a brand (off = as before).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS in_sentence BOOLEAN NOT NULL DEFAULT false;
        -- Style switches written BOTH ways, about half the comments each
        -- (CommentStyle.mix): e.g. {splitBrand,quoteBrand}.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS style_mix TEXT[] NOT NULL DEFAULT '{}';
        -- A word range PER VOICE, {"tip": {"min": 5, "max": 10}}. A voice with no
        -- entry uses the product's own range (word_min / word_max).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS voice_bands JSONB NOT NULL DEFAULT '{}'::jsonb;
        -- The VOICE ORDER: ["question","tip",...]. Successive users of one link are
        -- served from successive voices in this list. Empty = no order (serve as before).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS voice_order JSONB NOT NULL DEFAULT '[]'::jsonb;
        -- First comment on a link quoted + split, later ones plain (CommentStyle.linkAware).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS link_aware BOOLEAN NOT NULL DEFAULT true;
        -- How personal comments sound: personal | balanced | impersonal (CommentStyle.personal).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS personal TEXT NOT NULL DEFAULT 'balanced';
        -- The name written as "name.com" (off | on | mix; CommentStyle.brandCom).
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS brand_com TEXT NOT NULL DEFAULT 'off';
        -- Question style vs plain statements. Defaults TRUE because that is what
        -- the generator was switched to; a row written before this column existed
        -- picks it up as well, which is intended - the two styles are a choice to
        -- try, not a migration to preserve.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS question BOOLEAN NOT NULL DEFAULT true;
        -- Which of the three pitches a comment makes. Replaces the question
        -- boolean above, which is left in place so a rollback still reads a
        -- sane value; the backfill below carries whatever it was set to.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS voice TEXT NOT NULL DEFAULT 'question';
        UPDATE product_comment_setting SET voice = CASE WHEN question THEN 'question' ELSE 'recommendation' END
         WHERE voice IS NULL OR voice NOT IN ('question','recommendation','informational','curious','story','tip','reaction','agree','skeptic');
        -- The system prompt, when an admin has edited it on the comments page.
        -- NULL means "build it from the settings", which is the normal case.
        ALTER TABLE product_comment_setting ADD COLUMN IF NOT EXISTS prompt TEXT;
        -- JSON array of products whose comments feed the app's comment pool (admin
        -- controlled). NULL = default to all non-deactivated products.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS active_comment_products TEXT;
        -- JSON {recency,isVideo,hearts} for the posted-date cluster score, set
        -- from the Recluster modal. NULL = use the compiled defaults in config.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS date_weights TEXT;
        -- Word band for generated REPLY drafts. Separate from the per-product
        -- comment band: a reply answers a comment first and needs more room
        -- than a drive-by product mention.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS reply_word_min INT;
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS reply_word_max INT;
        -- LEGACY: the old global quota master switch. No longer read or written —
        -- enforcement is per platform (platform_limit.enabled / .retire_enabled).
        -- Kept so existing rows/deploys don't break; safe to drop manually.
        ALTER TABLE app_state ADD COLUMN IF NOT EXISTS quota_enabled BOOLEAN NOT NULL DEFAULT false;

        -- Single-row store for globally-shared downloadable assets (the Android
        -- APK the admin uploads). Keyed so we can add more asset kinds later.
        CREATE TABLE IF NOT EXISTS app_asset (
          key          TEXT PRIMARY KEY,
          url          TEXT NOT NULL,
          filename     TEXT,
          size         BIGINT,
          version      TEXT,
          version_code INT,
          updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE app_asset ADD COLUMN IF NOT EXISTS version_code INT;

        -- Which app version each user is currently running (reported by the app).
        CREATE TABLE IF NOT EXISTS user_app (
          user_id      TEXT PRIMARY KEY,
          version_name TEXT,
          version_code INT,
          updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS user_login_day (
          user_id TEXT NOT NULL,
          day     DATE NOT NULL,
          PRIMARY KEY (user_id, day)
        );

        CREATE TABLE IF NOT EXISTS user_reset (
          user_id  TEXT PRIMARY KEY,
          reset_at TIMESTAMPTZ NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_product (
          user_id    TEXT PRIMARY KEY,
          product    TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS video_access (
          user_id      TEXT PRIMARY KEY,
          status       TEXT NOT NULL DEFAULT 'pending',  -- pending | approved | rejected
          requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          decided_at   TIMESTAMPTZ
        );

        CREATE TABLE IF NOT EXISTS video_submission (
          id          BIGSERIAL PRIMARY KEY,
          user_id     TEXT NOT NULL,
          url         TEXT NOT NULL,
          filename    TEXT,
          size        BIGINT,
          paid        BOOLEAN NOT NULL DEFAULT false,
          uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE video_submission ADD COLUMN IF NOT EXISTS paid BOOLEAN NOT NULL DEFAULT false;
        -- Per-submission review: pending (awaiting admin) | approved | rejected.
        ALTER TABLE video_submission ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending';
        ALTER TABLE video_submission ADD COLUMN IF NOT EXISTS reject_reason TEXT;
        -- Backfill: anything already paid was implicitly accepted.
        UPDATE video_submission SET status = 'approved' WHERE paid = true AND status = 'pending';

        -- Mailbox task: an address a worker created on the company's own
        -- domain. Reviewed per submission, exactly like video_submission:
        -- pending (awaiting an admin checking it exists) | approved | rejected.
        CREATE TABLE IF NOT EXISTS account_submission (
          id            BIGSERIAL PRIMARY KEY,
          user_id       TEXT NOT NULL,
          email         TEXT NOT NULL,
          status        TEXT NOT NULL DEFAULT 'pending',
          reject_reason TEXT,
          paid          BOOLEAN NOT NULL DEFAULT false,
          submitted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          reviewed_at   TIMESTAMPTZ,
          reviewed_by   TEXT
        );
        -- One address, one payment. Without this two workers can submit the
        -- same address and both be paid for it, and the second submission is
        -- not work — it is a copy of someone else's.
        CREATE UNIQUE INDEX IF NOT EXISTS account_submission_email_key
          ON account_submission (lower(email));
        CREATE INDEX IF NOT EXISTS account_submission_user_idx
          ON account_submission (user_id, submitted_at DESC);

        CREATE TABLE IF NOT EXISTS admin_message (
          id             BIGSERIAL PRIMARY KEY,
          target_user_id TEXT,  -- NULL = broadcast to all users
          body           TEXT NOT NULL,
          created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS message_read (
          message_id BIGINT NOT NULL,
          user_id    TEXT NOT NULL,
          read_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (message_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS message_reply (
          id         BIGSERIAL PRIMARY KEY,
          message_id BIGINT NOT NULL,
          user_id    TEXT NOT NULL,
          body       TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        -- WHICH USER MESSAGES THE ADMIN HAS SEEN.
        --
        -- Per reply rather than one "last looked at" timestamp: a watermark
        -- marks everything read the moment the admin glances at the page, so a
        -- message they meant to come back to is gone. A row here is somebody
        -- deciding they are finished with that one.
        CREATE TABLE IF NOT EXISTS admin_reply_read (
          reply_id BIGINT PRIMARY KEY,
          read_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS commented_submission (
          id           BIGSERIAL PRIMARY KEY,
          user_id      TEXT NOT NULL,
          platform     TEXT NOT NULL,
          count        INT  NOT NULL,
          sample_url   TEXT,
          submitted_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE commented_submission ADD COLUMN IF NOT EXISTS sample_url TEXT;

        CREATE TABLE IF NOT EXISTS comment_screenshot (
          id          BIGSERIAL PRIMARY KEY,
          user_id     TEXT NOT NULL,
          platform    TEXT NOT NULL,
          blob_url    TEXT NOT NULL,
          uploaded_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );

        -- When the admin approves/pays a user's comment earnings, we stamp the
        -- time here. Pending comment pay only counts comments after this stamp.
        CREATE TABLE IF NOT EXISTS comment_pay_marker (
          user_id TEXT PRIMARY KEY,
          paid_at TIMESTAMPTZ NOT NULL
        );

        -- Pay workflow: approved_at set when admin approves; when marked paid we
        -- record the amount + reset paid_ack so the user sees it once on next login.
        CREATE TABLE IF NOT EXISTS user_pay_status (
          user_id          TEXT PRIMARY KEY,
          approved_at      TIMESTAMPTZ,
          approved_amount  NUMERIC,      -- total birr snapshot at approval time
          last_paid_amount NUMERIC,
          last_paid_at     TIMESTAMPTZ,
          paid_ack         BOOLEAN NOT NULL DEFAULT false
        );
        -- Backfill the column for databases created before it existed.
        ALTER TABLE user_pay_status ADD COLUMN IF NOT EXISTS approved_amount NUMERIC;

        -- Long-lived per-user tokens for the native "Next bubble" Android app,
        -- minted after the user signs in with Google in the browser.
        CREATE TABLE IF NOT EXISTS app_token (
          token        TEXT PRIMARY KEY,
          user_id      TEXT NOT NULL,
          created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
          last_used_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS app_token_user_idx ON app_token (user_id);
        -- Video guides shown on the (public) /guide page. A list rather than a
        -- single asset: the guide covers several tasks, and each gets its own
        -- clip. The position column orders them; lang is a hint shown on the
        -- card, not a filter, so a clip is never hidden from someone who needs it.
        CREATE TABLE IF NOT EXISTS guide_video (
          id         SERIAL PRIMARY KEY,
          url        TEXT NOT NULL,
          filename   TEXT,
          size       BIGINT,
          title      TEXT NOT NULL DEFAULT '',
          note       TEXT NOT NULL DEFAULT '',
          lang       TEXT NOT NULL DEFAULT '',
          position   INT  NOT NULL DEFAULT 0,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS guide_video_pos_idx ON guide_video (position, id);
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredAdmin = null
        throw e
      })
  }
  return ensuredAdmin
}

export async function getResetAt(): Promise<Date> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ reset_at: Date }>('SELECT reset_at FROM app_state WHERE id = 1')
  return rows[0]?.reset_at ?? new Date(0)
}

// Global on/off for the 150-birr video task (admin controlled).
export async function getVideoTaskEnabled(): Promise<boolean> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ video_task_enabled: boolean }>(
    'SELECT video_task_enabled FROM app_state WHERE id = 1'
  )
  return rows[0]?.video_task_enabled ?? true
}

export async function setVideoTaskEnabled(enabled: boolean): Promise<void> {
  await ensureAdminTables()
  await pool.query('UPDATE app_state SET video_task_enabled = $1 WHERE id = 1', [enabled])
}

// Global on/off for the repost ("Repost & earn") task (admin controlled).
export async function getPromoTaskEnabled(): Promise<boolean> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ promo_task_enabled: boolean }>(
    'SELECT promo_task_enabled FROM app_state WHERE id = 1'
  )
  return rows[0]?.promo_task_enabled ?? true
}

export async function setPromoTaskEnabled(enabled: boolean): Promise<void> {
  await ensureAdminTables()
  await pool.query('UPDATE app_state SET promo_task_enabled = $1 WHERE id = 1', [enabled])
}

// ── Per-product comment length band ─────────────────────────────────────────
// How long a generated comment may be, per product. Unset products fall back to
// the COMMENT_WORD_MIN/MAX defaults, so this table only holds real overrides.

export interface WordBand {
  min: number
  max: number
}

/** Clamp an admin-supplied band to something a comment generator can satisfy. */
export function normaliseWordBand(min: unknown, max: unknown, dflt: WordBand): WordBand {
  // A blank field means "leave it alone", not 0 — Number('') is 0, which would
  // otherwise silently clamp an empty min box down to 1.
  const num = (v: unknown): number => (v === '' || v == null ? NaN : Math.round(Number(v)))
  const lo = num(min)
  const hi = num(max)
  const okLo = Number.isFinite(lo) ? Math.min(Math.max(lo, 1), 60) : dflt.min
  const okHi = Number.isFinite(hi) ? Math.min(Math.max(hi, 1), 60) : dflt.max
  // A reversed band would reject every rewrite, so order it rather than error.
  return okLo <= okHi ? { min: okLo, max: okHi } : { min: okHi, max: okLo }
}

export async function getProductWordBands(): Promise<Record<string, WordBand>> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ product: string; word_min: number; word_max: number }>(
    'SELECT product, word_min, word_max FROM product_comment_setting'
  )
  const out: Record<string, WordBand> = {}
  for (const r of rows) out[r.product] = { min: r.word_min, max: r.word_max }
  return out
}

export async function getProductWordBand(product: string, dflt: WordBand): Promise<WordBand> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ word_min: number; word_max: number }>(
    'SELECT word_min, word_max FROM product_comment_setting WHERE product = $1',
    [product]
  )
  const r = rows[0]
  return r ? { min: r.word_min, max: r.word_max } : dflt
}

/** Band and writing style together — one row, one query, one round trip. */
/** The per-voice word ranges as stored, cleaned: known voices, sane numbers. */
export function cleanVoiceBands(v: unknown): Record<string, WordBand> {
  const out: Record<string, WordBand> = {}
  if (!v || typeof v !== 'object') return out
  for (const voice of COMMENT_VOICES) {
    const b = (v as Record<string, unknown>)[voice] as { min?: unknown; max?: unknown } | null | undefined
    if (!b || typeof b !== 'object') continue
    const lo = Number(b.min)
    const hi = Number(b.max)
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue
    out[voice] = normaliseWordBand(lo, hi, { min: lo, max: hi })
  }
  return out
}

/** The range for one voice: its own if the admin set one, else the product's. */
export function bandForVoice(
  band: WordBand,
  voiceBands: Record<string, WordBand> | undefined,
  voice: string
): WordBand {
  return voiceBands?.[voice] ?? band
}

export async function getProductCommentSettings(
  product: string,
  dflt: WordBand
): Promise<{ band: WordBand; style: CommentStyle; top: TopListSetting; voiceBands: Record<string, WordBand> }> {
  await ensureAdminTables()
  const { rows } = await pool.query<{
    word_min: number
    word_max: number
    emoji: boolean
    split_brand: boolean
    quote_brand: boolean
    voice: string
    in_sentence: boolean | null
    style_mix: string[] | null
    link_aware: boolean | null
    personal: string | null
    brand_com: string | null
    top_enabled: boolean
    top_count: number
    top_rank: string
    top_days: number
    top_aliases: string[] | null
    voice_bands: unknown
  }>(
    `SELECT word_min, word_max, emoji, split_brand, quote_brand, voice, in_sentence, style_mix, link_aware, personal, brand_com,
            top_enabled, top_count, top_rank, top_days, top_aliases, voice_bands
       FROM product_comment_setting WHERE product = $1`,
    [product]
  )
  const r = rows[0]
  if (!r) return { band: dflt, style: DEFAULT_COMMENT_STYLE, top: DEFAULT_TOP_LIST, voiceBands: {} }
  return {
    voiceBands: cleanVoiceBands(r.voice_bands),
    // clampTopList validates the stored rank, so an unknown string falls back
    // rather than being trusted into the type.
    top: clampTopList({
      enabled: r.top_enabled,
      count: r.top_count,
      rank: isTopListRank(r.top_rank) ? r.top_rank : undefined,
      days: r.top_days,
      aliases: r.top_aliases ?? [],
    }),
    band: { min: r.word_min, max: r.word_max },
    style: {
      emoji: r.emoji,
      splitBrand: r.split_brand,
      quoteBrand: r.quote_brand,
      voice: isCommentVoice(r.voice) ? r.voice : DEFAULT_COMMENT_STYLE.voice,
      inSentence: r.in_sentence === true,
      mix: normaliseMix(r.style_mix),
      linkAware: r.link_aware !== false,
      personal: isPersonal(r.personal) ? r.personal : 'balanced',
      brandCom: isBrandCom(r.brand_com) ? r.brand_com : 'off',
    },
  }
}

/** The admin's edited system prompt for this product, or null to use the built one. */
export async function getProductPrompt(product: string): Promise<string | null> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ prompt: string | null }>(
    'SELECT prompt FROM product_comment_setting WHERE product = $1',
    [product]
  )
  const p = rows[0]?.prompt
  return p && p.trim() ? p : null
}

/** Save an edited prompt, or clear it (null / blank) to go back to the built one. */
export async function setProductPrompt(product: string, prompt: string | null): Promise<void> {
  await ensureAdminTables()
  const value = prompt && prompt.trim() ? prompt.trim() : null
  await pool.query(
    `INSERT INTO product_comment_setting (product, word_min, word_max, prompt, updated_at)
     VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (product) DO UPDATE SET prompt = EXCLUDED.prompt, updated_at = now()`,
    [product, COMMENT_WORD_MIN, COMMENT_WORD_MAX, value]
  )
}

export async function setProductCommentStyle(product: string, style: CommentStyle): Promise<void> {
  await ensureAdminTables()
  // The row may not exist yet — a product whose band was never touched still
  // needs somewhere to put the style, so this inserts the defaults alongside it.
  await pool.query(
    `INSERT INTO product_comment_setting (product, word_min, word_max, emoji, split_brand, quote_brand, voice, in_sentence, style_mix, link_aware, personal, brand_com, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, now())
     ON CONFLICT (product) DO UPDATE SET
       emoji = EXCLUDED.emoji,
       split_brand = EXCLUDED.split_brand,
       quote_brand = EXCLUDED.quote_brand,
       voice = EXCLUDED.voice,
       in_sentence = EXCLUDED.in_sentence,
       style_mix = EXCLUDED.style_mix,
       link_aware = EXCLUDED.link_aware,
       personal = EXCLUDED.personal,
       brand_com = EXCLUDED.brand_com,
       updated_at = now()`,
    [product, COMMENT_WORD_MIN, COMMENT_WORD_MAX, style.emoji, style.splitBrand, style.quoteBrand,
     style.voice, style.inSentence === true, normaliseMix(style.mix), style.linkAware !== false,
     isPersonal(style.personal) ? style.personal : 'balanced',
     isBrandCom(style.brandCom) ? style.brandCom : 'off']
  )
}

/** Save the "serve the top performers" setting, clamped. */
export async function setProductTopList(
  product: string,
  v: Partial<TopListSetting>
): Promise<TopListSetting> {
  await ensureAdminTables()
  const cur = (await getProductCommentSettings(product, {
    min: COMMENT_WORD_MIN,
    max: COMMENT_WORD_MAX,
  }).catch(() => null))?.top ?? DEFAULT_TOP_LIST
  const next = clampTopList({ ...cur, ...v })
  // An alias the matchers cannot read back as this product would make every
  // comment served under it invisible to the scan - refused, not stored.
  const bad = next.aliases.filter((a) => !aliasMatchesProduct(a, product))
  if (bad.length) {
    throw new Error(
      `Not a spelling of ${product}: ${bad.join(', ')}. Use letters that look like ` +
        `"${product}" (Greek/Cyrillic lookalikes, capitals, spaces or hyphens are fine).`
    )
  }
  await pool.query(
    `INSERT INTO product_comment_setting
       (product, word_min, word_max, top_enabled, top_count, top_rank, top_days, top_aliases, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
     ON CONFLICT (product) DO UPDATE SET
       top_enabled = EXCLUDED.top_enabled,
       top_count   = EXCLUDED.top_count,
       top_rank    = EXCLUDED.top_rank,
       top_days    = EXCLUDED.top_days,
       top_aliases = EXCLUDED.top_aliases,
       updated_at  = now()`,
    [product, COMMENT_WORD_MIN, COMMENT_WORD_MAX, next.enabled, next.count, next.rank, next.days,
     next.aliases]
  )
  // Saving is also the admin's "recompute": the list is cached for a couple of
  // minutes, and a save is exactly when they want to see today's numbers.
  invalidate(`topComments:${product}`)
  return next
}

/**
 * Set or clear per-voice word ranges. A voice mapped to a range is set; mapped to
 * null it is cleared (back to the product's range); a voice not mentioned is left
 * as it is.
 */
export async function setProductVoiceBands(
  product: string,
  changes: Record<string, WordBand | null>
): Promise<Record<string, WordBand>> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ voice_bands: unknown }>(
    'SELECT voice_bands FROM product_comment_setting WHERE product = $1',
    [product]
  )
  const next = cleanVoiceBands(rows[0]?.voice_bands)
  for (const [voice, b] of Object.entries(changes)) {
    if (!isCommentVoice(voice)) continue
    if (b === null) delete next[voice]
    else next[voice] = normaliseWordBand(b.min, b.max, b)
  }
  await pool.query(
    `INSERT INTO product_comment_setting (product, word_min, word_max, voice_bands, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, now())
     ON CONFLICT (product) DO UPDATE SET voice_bands = EXCLUDED.voice_bands, updated_at = now()`,
    [product, COMMENT_WORD_MIN, COMMENT_WORD_MAX, JSON.stringify(next)]
  )
  return next
}

/** A stored voice order cleaned: known voices only, each once, in order. */
export function cleanVoiceOrder(raw: unknown): CommentVoice[] {
  const out: CommentVoice[] = []
  if (Array.isArray(raw)) {
    for (const v of raw) if (isCommentVoice(v) && !out.includes(v)) out.push(v)
  }
  return out
}

/** The product's voice order; empty when none is set. */
export async function getVoiceOrder(product: string): Promise<CommentVoice[]> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ voice_order: unknown }>(
    'SELECT voice_order FROM product_comment_setting WHERE product = $1',
    [product]
  )
  return cleanVoiceOrder(rows[0]?.voice_order)
}

export async function setVoiceOrder(product: string, order: unknown): Promise<CommentVoice[]> {
  await ensureAdminTables()
  const next = cleanVoiceOrder(order)
  await pool.query(
    `INSERT INTO product_comment_setting (product, word_min, word_max, voice_order, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, now())
     ON CONFLICT (product) DO UPDATE SET voice_order = EXCLUDED.voice_order, updated_at = now()`,
    [product, COMMENT_WORD_MIN, COMMENT_WORD_MAX, JSON.stringify(next)]
  )
  return next
}

export async function setProductWordBand(product: string, band: WordBand): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    `INSERT INTO product_comment_setting (product, word_min, word_max, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (product) DO UPDATE SET
       word_min = EXCLUDED.word_min, word_max = EXCLUDED.word_max, updated_at = now()`,
    [product, band.min, band.max]
  )
}

// Products whose comments feed the app's comment pool. Defaults to every
// non-deactivated product when the admin hasn't chosen a subset.
export async function getActiveCommentProducts(): Promise<string[]> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ v: string | null }>(
    'SELECT active_comment_products AS v FROM app_state WHERE id = 1'
  )
  const raw = rows[0]?.v
  if (raw) {
    try {
      const arr = JSON.parse(raw)
      if (Array.isArray(arr)) {
        const clean = arr.filter((x): x is string => typeof x === 'string' && isProduct(x))
        // An explicitly-saved empty list is respected (no products active).
        return clean
      }
    } catch {
      /* fall through to default */
    }
  }
  return PRODUCTS.filter((p) => !DEACTIVATED_PRODUCTS.includes(p))
}

export async function setActiveCommentProducts(list: string[]): Promise<void> {
  await ensureAdminTables()
  const clean = Array.from(new Set(list.filter((p) => isProduct(p))))
  await pool.query('UPDATE app_state SET active_comment_products = $1 WHERE id = 1', [JSON.stringify(clean)])
}

/** Word band for reply drafts, falling back to the compiled defaults. */
export async function getReplyWordBand(dflt: WordBand): Promise<WordBand> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ lo: number | null; hi: number | null }>(
    'SELECT reply_word_min AS lo, reply_word_max AS hi FROM app_state WHERE id = 1'
  )
  const r = rows[0]
  if (!r || r.lo == null || r.hi == null) return dflt
  return { min: r.lo, max: r.hi }
}

/** Save the band, clamped and ordered. Returns what was stored. */
export async function setReplyWordBand(min: number, max: number): Promise<WordBand> {
  await ensureAdminTables()
  // Clamped: a 1-word reply cannot both answer a comment and name a product,
  // and past ~40 words it stops reading like a phone reply.
  const lo = Math.max(3, Math.min(40, Math.round(min)))
  const hi = Math.max(3, Math.min(40, Math.round(max)))
  const band = { min: Math.min(lo, hi), max: Math.max(lo, hi) }
  await pool.query('UPDATE app_state SET reply_word_min = $1, reply_word_max = $2 WHERE id = 1', [
    band.min,
    band.max,
  ])
  return band
}

// ── Posted-date cluster weights ──────────────────────────────────────────────
// Stored rather than compiled in, because changing them is an operational
// decision the admin makes from the Recluster modal. Both the recluster button
// and every upload read these, so a later upload can't silently re-score the
// pool with different weights than the ones the admin last applied.

/** The saved posted-date weights, or the compiled defaults if none are saved. */
export async function getDateWeights(): Promise<DateWeights> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ v: string | null }>(
    'SELECT date_weights AS v FROM app_state WHERE id = 1'
  )
  const raw = rows[0]?.v
  if (raw) {
    try {
      return normalizeDateWeights(JSON.parse(raw) as Partial<DateWeights>)
    } catch {
      /* unreadable JSON — fall through to the defaults */
    }
  }
  return { ...DEFAULT_DATE_WEIGHTS }
}

/** Saves weights, normalised to sum to 1. Returns what was actually stored. */
export async function setDateWeights(w: Partial<DateWeights>): Promise<DateWeights> {
  await ensureAdminTables()
  const clean = normalizeDateWeights(w)
  await pool.query('UPDATE app_state SET date_weights = $1 WHERE id = 1', [JSON.stringify(clean)])
  return clean
}

// ── Downloadable app asset: the Android APK (single, globally-shared) ─────────
export interface ApkInfo {
  url: string
  filename: string | null
  size: number | null
  version: string | null
  versionCode: number | null
  updated_at: string
}

export async function getApk(): Promise<ApkInfo | null> {
  await ensureAdminTables()
  const { rows } = await pool.query<{
    url: string
    filename: string | null
    size: string | null
    version: string | null
    version_code: number | null
    updated_at: string
  }>(
    `SELECT url, filename, size::text AS size, version, version_code, updated_at::text AS updated_at
     FROM app_asset WHERE key = 'apk'`
  )
  const r = rows[0]
  if (!r) return null
  return {
    url: r.url,
    filename: r.filename,
    size: r.size != null ? Number(r.size) : null,
    version: r.version,
    versionCode: r.version_code != null ? Number(r.version_code) : null,
    updated_at: r.updated_at,
  }
}

// Upsert the current APK. Returns the previous blob url (if any) so the caller
// can delete the superseded blob.
export async function setApk(meta: {
  url: string
  filename?: string | null
  size?: number | null
  version?: string | null
  versionCode?: number | null
}): Promise<{ prevUrl: string | null }> {
  await ensureAdminTables()
  const prev = await pool.query<{ url: string }>(`SELECT url FROM app_asset WHERE key = 'apk'`)
  await pool.query(
    `INSERT INTO app_asset (key, url, filename, size, version, version_code, updated_at)
     VALUES ('apk', $1, $2, $3, $4, $5, now())
     ON CONFLICT (key) DO UPDATE
       SET url = EXCLUDED.url, filename = EXCLUDED.filename, size = EXCLUDED.size,
           version = EXCLUDED.version, version_code = EXCLUDED.version_code, updated_at = now()`,
    [meta.url, meta.filename ?? null, meta.size ?? null, meta.version ?? null, meta.versionCode ?? null]
  )
  const prevUrl = prev.rows[0]?.url ?? null
  return { prevUrl: prevUrl && prevUrl !== meta.url ? prevUrl : null }
}

export interface GuideVideo {
  id: number
  url: string
  filename: string | null
  size: number | null
  title: string
  note: string
  lang: string
  position: number
}

/** Every guide clip, in the order the guide page shows them. */
export async function getGuideVideos(): Promise<GuideVideo[]> {
  await ensureAdminTables()
  const { rows } = await pool.query<GuideVideo>(
    `SELECT id, url, filename, size::int AS size, title, note, lang, position
       FROM guide_video ORDER BY position, id`
  )
  return rows
}

/** Append a clip. New clips go last, so adding one never reorders the guide. */
export async function addGuideVideo(v: {
  url: string
  filename?: string | null
  size?: number | null
  title?: string
  note?: string
  lang?: string
}): Promise<GuideVideo> {
  await ensureAdminTables()
  const { rows } = await pool.query<GuideVideo>(
    `INSERT INTO guide_video (url, filename, size, title, note, lang, position)
     VALUES ($1, $2, $3, $4, $5, $6,
             COALESCE((SELECT max(position) + 1 FROM guide_video), 0))
     RETURNING id, url, filename, size::int AS size, title, note, lang, position`,
    [
      v.url,
      v.filename ?? null,
      v.size ?? null,
      (v.title ?? '').slice(0, 200),
      (v.note ?? '').slice(0, 500),
      (v.lang ?? '').slice(0, 20),
    ]
  )
  return rows[0]
}

/** Edit a clip's text. Only the fields given are touched. */
export async function updateGuideVideo(
  id: number,
  patch: { title?: string; note?: string; lang?: string }
): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    `UPDATE guide_video
        SET title = COALESCE($2, title), note = COALESCE($3, note), lang = COALESCE($4, lang)
      WHERE id = $1`,
    [
      id,
      patch.title === undefined ? null : patch.title.slice(0, 200),
      patch.note === undefined ? null : patch.note.slice(0, 500),
      patch.lang === undefined ? null : patch.lang.slice(0, 20),
    ]
  )
}

/** Remove a clip. Returns its blob URL so the caller can delete the file too. */
export async function deleteGuideVideo(id: number): Promise<string | null> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ url: string }>(
    'DELETE FROM guide_video WHERE id = $1 RETURNING url',
    [id]
  )
  return rows[0]?.url ?? null
}

/**
 * Move a clip one place up or down.
 *
 * Positions are rewritten from the resulting order rather than swapped, so a
 * list that arrived with duplicate or gapped positions (an interrupted write,
 * an old row) comes out clean instead of getting stuck.
 */
export async function moveGuideVideo(id: number, dir: -1 | 1): Promise<void> {
  await ensureAdminTables()
  const all = await getGuideVideos()
  const i = all.findIndex((v) => v.id === id)
  const j = i + dir
  if (i < 0 || j < 0 || j >= all.length) return
  const order = all.map((v) => v.id)
  ;[order[i], order[j]] = [order[j], order[i]]
  await pool.query(
    `UPDATE guide_video AS g SET position = x.pos
       FROM unnest($1::int[]) WITH ORDINALITY AS x(id, pos)
      WHERE g.id = x.id`,
    [order]
  )
}

// Record which app version a user is running (called from the app status ping).
export async function recordAppVersion(
  userId: string,
  versionName: string | null,
  versionCode: number | null
): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    `INSERT INTO user_app (user_id, version_name, version_code, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (user_id) DO UPDATE
       SET version_name = EXCLUDED.version_name, version_code = EXCLUDED.version_code, updated_at = now()`,
    [userId, versionName, versionCode]
  )
}

// Per-user app version (the versionName the app reports) for the admin dashboard.
export async function getUserAppVersions(): Promise<Record<string, { name: string | null; code: number | null }>> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ user_id: string; version_name: string | null; version_code: number | null }>(
    `SELECT user_id, version_name, version_code FROM user_app`
  )
  const out: Record<string, { name: string | null; code: number | null }> = {}
  for (const r of rows) out[r.user_id] = { name: r.version_name, code: r.version_code != null ? Number(r.version_code) : null }
  return out
}

// Remove the APK record. Returns its blob url so the caller can delete the blob.
export async function deleteApk(): Promise<{ url: string | null }> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ url: string }>(
    `DELETE FROM app_asset WHERE key = 'apk' RETURNING url`
  )
  return { url: rows[0]?.url ?? null }
}

// ── Native app tokens (Google-signed-in mobile bubble) ───────────────────────
export async function createAppToken(userId: string): Promise<string> {
  await ensureAdminTables()
  const token = randomBytes(32).toString('hex')
  await pool.query('INSERT INTO app_token (user_id, token) VALUES ($1, $2)', [userId, token])
  return token
}

// Resolve a bearer token to a user id (and bump last_used_at). Null if unknown.
export async function getUserIdByAppToken(token: string): Promise<string | null> {
  if (!token) return null
  await ensureAdminTables()
  const { rows } = await pool.query<{ user_id: string }>(
    'UPDATE app_token SET last_used_at = now() WHERE token = $1 RETURNING user_id',
    [token]
  )
  return rows[0]?.user_id ?? null
}

// Basic identity for the app's "me" endpoint.
export async function getUserNameEmail(userId: string): Promise<{ name: string; email: string } | null> {
  const { rows } = await pool.query<{ name: string | null; email: string }>(
    'SELECT name, email FROM "user" WHERE id = $1',
    [userId]
  )
  const r = rows[0]
  return r ? { name: r.name ?? '', email: r.email } : null
}

// ── AI-generated comments (per product) ──────────────────────────────────────
// The LLM-rewritten click-to-copy comments live here so every serverless
// instance shares one set and we regenerate at most once per refresh window.
// `locked_at` is a short-lived lease so only one request regenerates at a time.
let ensuredComments: Promise<void> | null = null

export function ensureCommentsTable(): Promise<void> {
  if (!ensuredComments) {
    ensuredComments = pool
      .query(`
        -- Comments written for one PRODUCT and one AUDIENCE. Separate from
        -- generated_comments (which is keyed by product alone) so the live table
        -- keeps its primary key and older app builds keep working unchanged.
        CREATE TABLE IF NOT EXISTS category_comments (
          product      TEXT NOT NULL,
          category     TEXT NOT NULL,
          comments     JSONB NOT NULL DEFAULT '[]'::jsonb,
          generated_at TIMESTAMPTZ,
          locked_at    TIMESTAMPTZ,
          PRIMARY KEY (product, category)
        );
        -- The VOICES this set is built from, in the order they were added.
        --
        -- A set is a deliberate mix: generate on one voice, switch, add another.
        -- Without recording it, the nightly regeneration rebuilt the set from
        -- whatever single voice happened to be selected at the time, so every
        -- mix an admin built was flattened overnight and the work was lost.
        -- Empty means "whatever the product's current voice is", which is what
        -- every set did before this existed.
        ALTER TABLE category_comments
          ADD COLUMN IF NOT EXISTS voices JSONB NOT NULL DEFAULT '[]'::jsonb;
        -- The comments BY VOICE, as {"story": [...], "tip": [...]}. The comments
        -- column stays the flat list that is served (every voice's lines together,
        -- plus any older line written before voices were tracked); this says which
        -- voice each belongs to, so the page can show a tab per voice and a
        -- regeneration can replace one voice without touching the rest.
        ALTER TABLE category_comments
          ADD COLUMN IF NOT EXISTS by_voice JSONB NOT NULL DEFAULT '{}'::jsonb;
        CREATE TABLE IF NOT EXISTS generated_comments (
          product      TEXT PRIMARY KEY,
          comments     JSONB NOT NULL DEFAULT '[]'::jsonb,
          generated_at TIMESTAMPTZ,
          locked_at    TIMESTAMPTZ
        );
        -- An admin's own wording for one product's one audience prompt. When a
        -- row is here it is sent INSTEAD of the prompt built from the switches
        -- (lib/prompts fillEditedPrompt); no row means the built one.
        -- The admin's wording for one OPTION's piece of the prompt (Emoji, Name
        -- inside the sentence, each voice), per product. lib/prompts
        -- OPTION_PROMPT_KEYS. No row = the built wording.
        CREATE TABLE IF NOT EXISTS comment_option_prompt (
          product    TEXT NOT NULL,
          key        TEXT NOT NULL,
          text       TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (product, key)
        );
        CREATE TABLE IF NOT EXISTS comment_prompt_edit (
          product    TEXT NOT NULL,
          category   TEXT NOT NULL,
          prompt     TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (product, category)
        );
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredComments = null
        throw e
      })
  }
  return ensuredComments
}

/** The admin's wording for the options' prompt pieces, for one product. */
export async function getOptionPrompts(product: string): Promise<Record<string, string>> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ key: string; text: string }>(
    'SELECT key, text FROM comment_option_prompt WHERE product = $1',
    [product]
  )
  const out: Record<string, string> = {}
  for (const r of rows) out[r.key] = r.text
  return out
}

/** Save one option's wording, or (null) go back to the built one. '' is kept:
 *  it means "say nothing for this option". */
export async function setOptionPrompt(product: string, key: string, text: string | null): Promise<void> {
  await ensureCommentsTable()
  if (text === null) {
    await pool.query('DELETE FROM comment_option_prompt WHERE product = $1 AND key = $2', [product, key])
    return
  }
  await pool.query(
    `INSERT INTO comment_option_prompt (product, key, text, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (product, key) DO UPDATE SET text = EXCLUDED.text, updated_at = now()`,
    [product, key, text]
  )
}

/** The admin's edited prompts for one product, by audience. */
export async function getEditedPrompts(
  product: string
): Promise<Record<string, { prompt: string; updatedAt: string }>> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ category: string; prompt: string; updated_at: Date }>(
    'SELECT category, prompt, updated_at FROM comment_prompt_edit WHERE product = $1',
    [product]
  )
  const out: Record<string, { prompt: string; updatedAt: string }> = {}
  for (const r of rows) out[r.category] = { prompt: r.prompt, updatedAt: new Date(r.updated_at).toISOString() }
  return out
}

/** The edited prompt for one product's one audience, or null for the built one. */
export async function getEditedPrompt(product: string, category: string): Promise<string | null> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ prompt: string }>(
    'SELECT prompt FROM comment_prompt_edit WHERE product = $1 AND category = $2',
    [product, category]
  )
  const p = rows[0]?.prompt
  return p && p.trim() ? p : null
}

/** Save an edited prompt, or clear it (null / blank) to go back to the built one. */
export async function setEditedPrompt(product: string, category: string, prompt: string | null): Promise<void> {
  await ensureCommentsTable()
  if (!prompt || !prompt.trim()) {
    await pool.query('DELETE FROM comment_prompt_edit WHERE product = $1 AND category = $2', [product, category])
    return
  }
  await pool.query(
    `INSERT INTO comment_prompt_edit (product, category, prompt, updated_at) VALUES ($1, $2, $3, now())
     ON CONFLICT (product, category) DO UPDATE SET prompt = EXCLUDED.prompt, updated_at = now()`,
    [product, category, prompt]
  )
}

/** Products with at least one comment written in their bank, any audience. */
export async function productsWithComments(): Promise<Set<string>> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ product: string }>(
    `SELECT DISTINCT product FROM category_comments
      WHERE jsonb_typeof(comments) = 'array' AND jsonb_array_length(comments) > 0`
  )
  return new Set(rows.map((r) => r.product))
}

/** by_voice as stored, cleaned: known voices only, strings only. */
function cleanByVoice(v: unknown): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  if (!v || typeof v !== 'object') return out
  for (const voice of COMMENT_VOICES) {
    const list = (v as Record<string, unknown>)[voice]
    if (Array.isArray(list)) out[voice] = list.map(String)
  }
  return out
}

/** A comment's identity for de-duplication: letters and digits, any case. */
function commentKey(t: string): string {
  const k = t.toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim()
  return k || t.toLowerCase().trim()
}

export async function getCategoryComments(
  product: string,
  category: string
): Promise<{
  comments: string[]
  generated_at: Date | null
  voices: string[]
  /** The comments by voice; a line in `comments` that is in none of these predates voice tracking. */
  byVoice: Record<string, string[]>
} | null> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{
    comments: string[]
    generated_at: Date | null
    voices: string[]
    by_voice: unknown
  }>(
    'SELECT comments, generated_at, voices, by_voice FROM category_comments WHERE product = $1 AND category = $2',
    [product, category]
  )
  const r = rows[0]
  if (!r) return null
  return {
    comments: Array.isArray(r.comments) ? r.comments : [],
    byVoice: cleanByVoice(r.by_voice),
    generated_at: r.generated_at,
    // Only voices we still recognise: a voice removed from the product would
    // otherwise sit in the recipe forever and fail every regeneration.
    voices: (Array.isArray(r.voices) ? r.voices : []).map(String).filter(isCommentVoice),
  }
}

export async function saveCategoryComments(
  product: string,
  category: string,
  comments: string[],
  // The voices the set is now built from. Omitted leaves the recorded mix
  // alone, so a caller that only edits the text cannot erase the recipe.
  voices?: string[]
): Promise<void> {
  await ensureCommentsTable()
  const clean = voices === undefined ? null : voices.filter(isCommentVoice)
  await pool.query(
    `INSERT INTO category_comments (product, category, comments, voices, generated_at)
     VALUES ($1, $2, $3::jsonb, COALESCE($4::jsonb, '[]'::jsonb), now())
     ON CONFLICT (product, category) DO UPDATE SET
       comments = EXCLUDED.comments,
       voices = COALESCE($4::jsonb, category_comments.voices),
       generated_at = now(), locked_at = NULL`,
    [product, category, JSON.stringify(comments), clean === null ? null : JSON.stringify(clean)]
  )
}

/**
 * Write one VOICE's comments into a set, and keep the flat served list in step.
 *
 * replace (default): this voice's tab becomes exactly `lines`; the other voices
 *   are untouched. This is what Generate and the daily plan do, one voice at a time.
 * append: `lines` are added to the voice's tab (the "+ Add a batch" button).
 *
 * A line already present under ANOTHER voice is dropped rather than stored twice.
 * Lines that predate voice tracking (in the flat list, in no voice) are kept until
 * pruneUntagged is set - the last step of a complete generation - so a half-done
 * pass never shrinks what people are being served.
 *
 * Locked row, one transaction: the daily plan and an admin pressing Generate can
 * land on the same set at once.
 */
export async function saveVoiceBatch(
  product: string,
  category: string,
  voice: string,
  lines: string[],
  opts: { mode?: 'replace' | 'append'; pruneUntagged?: boolean } = {}
): Promise<{ added: number; total: number }> {
  if (!isCommentVoice(voice)) throw new Error(`Unknown voice: ${voice}`)
  await ensureCommentsTable()
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(
      'INSERT INTO category_comments (product, category) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [product, category]
    )
    const { rows } = await client.query<{ comments: unknown; by_voice: unknown }>(
      'SELECT comments, by_voice FROM category_comments WHERE product = $1 AND category = $2 FOR UPDATE',
      [product, category]
    )
    const flat: string[] = Array.isArray(rows[0]?.comments) ? (rows[0].comments as unknown[]).map(String) : []
    const byVoice = cleanByVoice(rows[0]?.by_voice)
    const tagged = new Set(Object.values(byVoice).flat())
    let untagged = flat.filter((c) => !tagged.has(c))

    const mine = opts.mode === 'append' ? byVoice[voice] ?? [] : []
    const seen = new Set<string>()
    for (const v of COMMENT_VOICES) if (v !== voice) for (const c of byVoice[v] ?? []) seen.add(commentKey(c))
    if (!opts.pruneUntagged) for (const c of untagged) seen.add(commentKey(c))
    for (const c of mine) seen.add(commentKey(c))
    const added: string[] = []
    for (const l of lines) {
      const k = commentKey(l)
      if (!k || seen.has(k)) continue
      seen.add(k)
      added.push(l)
    }
    byVoice[voice] = [...mine, ...added]
    if (opts.pruneUntagged) untagged = []
    const next = [...untagged, ...COMMENT_VOICES.flatMap((v) => byVoice[v] ?? [])]
    const voices = COMMENT_VOICES.filter((v) => (byVoice[v]?.length ?? 0) > 0)
    await client.query(
      `UPDATE category_comments
          SET comments = $3::jsonb, by_voice = $4::jsonb, voices = $5::jsonb,
              generated_at = now(), locked_at = NULL
        WHERE product = $1 AND category = $2`,
      [product, category, JSON.stringify(next), JSON.stringify(byVoice), JSON.stringify(voices)]
    )
    await client.query('COMMIT')
    return { added: added.length, total: next.length }
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {})
    throw e
  } finally {
    client.release()
  }
}

/** Drop the lines that belong to no voice (written before voices were tracked). */
export async function pruneUntaggedComments(product: string, category: string): Promise<number> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ comments: unknown; by_voice: unknown }>(
    'SELECT comments, by_voice FROM category_comments WHERE product = $1 AND category = $2',
    [product, category]
  )
  if (!rows[0]) return 0
  const flat: string[] = Array.isArray(rows[0].comments) ? (rows[0].comments as unknown[]).map(String) : []
  const byVoice = cleanByVoice(rows[0].by_voice)
  const tagged = COMMENT_VOICES.flatMap((v) => byVoice[v] ?? [])
  // Nothing tagged yet: pruning would empty the set.
  if (tagged.length === 0) return 0
  const taggedSet = new Set(tagged)
  const removed = flat.filter((c) => !taggedSet.has(c)).length
  if (removed === 0) return 0
  await pool.query('UPDATE category_comments SET comments = $3::jsonb WHERE product = $1 AND category = $2', [
    product,
    category,
    JSON.stringify(tagged),
  ])
  return removed
}

/**
 * Add a voice to a set's recorded mix, keeping the order it was added in.
 *
 * Separate from saving the comments because appending a batch does both and
 * they fail independently: a batch that generated but whose voice was not
 * recorded would be rebuilt without that voice the next night.
 */
export async function addCategoryVoice(
  product: string,
  category: string,
  voice: string
): Promise<string[]> {
  if (!isCommentVoice(voice)) return []
  await ensureCommentsTable()
  const { rows } = await pool.query<{ voices: string[] }>(
    `UPDATE category_comments
        SET voices = CASE
              WHEN voices @> $3::jsonb THEN voices
              ELSE voices || $3::jsonb
            END
      WHERE product = $1 AND category = $2
      RETURNING voices`,
    [product, category, JSON.stringify([voice])]
  )
  return (rows[0]?.voices ?? []).map(String).filter(isCommentVoice)
}

/** Replace a set's recorded mix outright (the admin editing the recipe). */
export async function setCategoryVoices(
  product: string,
  category: string,
  voices: string[]
): Promise<string[]> {
  await ensureCommentsTable()
  const clean = Array.from(new Set(voices.filter(isCommentVoice)))
  await pool.query(
    `INSERT INTO category_comments (product, category, voices)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (product, category) DO UPDATE SET voices = EXCLUDED.voices`,
    [product, category, JSON.stringify(clean)]
  )
  return clean
}

/** Lease-based lock, so two requests can't regenerate the same pair at once. */
export async function acquireCategoryLock(
  product: string,
  category: string,
  leaseMs: number
): Promise<boolean> {
  await ensureCommentsTable()
  const { rowCount } = await pool.query(
    `INSERT INTO category_comments (product, category, locked_at)
     VALUES ($1, $2, now())
     ON CONFLICT (product, category) DO UPDATE SET locked_at = now()
     WHERE category_comments.locked_at IS NULL
        OR category_comments.locked_at < now() - ($3::int || ' milliseconds')::interval`,
    [product, category, leaseMs]
  )
  return (rowCount ?? 0) > 0
}

export async function releaseCategoryLock(product: string, category: string): Promise<void> {
  await ensureCommentsTable()
  await pool
    .query('UPDATE category_comments SET locked_at = NULL WHERE product = $1 AND category = $2', [
      product,
      category,
    ])
    .catch(() => {})
}

export interface GeneratedComments {
  comments: string[]
  generated_at: Date | null
}

export async function getGeneratedComments(product: string): Promise<GeneratedComments | null> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ comments: string[]; generated_at: Date | null }>(
    'SELECT comments, generated_at FROM generated_comments WHERE product = $1',
    [product]
  )
  const r = rows[0]
  if (!r) return null
  return { comments: Array.isArray(r.comments) ? r.comments : [], generated_at: r.generated_at }
}

/**
 * How many comments each product holds, summed across its three audiences.
 *
 * The audience sets are the only comments there are, so this is the product's
 * whole stock. One query for the whole switcher rather than one per product:
 * the picker shows every product, and a count beside each is what makes it
 * obvious which ones have never been generated.
 */
export async function getCommentSetSizes(): Promise<Record<string, number>> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ product: string; n: number }>(
    `SELECT product, COALESCE(SUM(jsonb_array_length(comments)), 0)::int AS n
       FROM category_comments
      GROUP BY product`
  )
  const out: Record<string, number> = {}
  for (const r of rows) out[r.product] = r.n
  return out
}

// ── Dropping one comment an admin does not want ──────────────────────────────
// BY TEXT, not by position. The list on screen can be a regeneration behind the
// stored one, and deleting index 7 would then remove whatever happens to be
// seventh now — silently, and with nothing to point at afterwards. An exact
// string either matches the line that was on screen or matches nothing.
//
// generated_at is deliberately left alone. It drives the refresh schedule, and
// saveGeneratedComments resets it — so routing a delete through that would make
// removing one line look like a full regeneration and push the next one back.

/** Remove one comment from a product's set. Returns how many were removed. */
export async function deleteGeneratedComment(product: string, text: string): Promise<number> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ comments: string[] }>(
    'SELECT comments FROM generated_comments WHERE product = $1',
    [product]
  )
  const before = Array.isArray(rows[0]?.comments) ? rows[0].comments : []
  const after = before.filter((c) => String(c) !== text)
  if (after.length === before.length) return 0
  await pool.query('UPDATE generated_comments SET comments = $2::jsonb WHERE product = $1', [
    product,
    JSON.stringify(after),
  ])
  return before.length - after.length
}

/** Remove one comment from one audience's set. Returns how many were removed. */
export async function deleteCategoryComment(
  product: string,
  category: string,
  text: string
): Promise<number> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ comments: string[]; by_voice: unknown }>(
    'SELECT comments, by_voice FROM category_comments WHERE product = $1 AND category = $2',
    [product, category]
  )
  const before = Array.isArray(rows[0]?.comments) ? rows[0].comments : []
  const after = before.filter((c) => String(c) !== text)
  if (after.length === before.length) return 0
  // Out of its voice's tab as well, or it would reappear in the flat list on the
  // next generation.
  const byVoice = cleanByVoice(rows[0]?.by_voice)
  for (const v of Object.keys(byVoice)) byVoice[v] = byVoice[v].filter((c) => c !== text)
  await pool.query(
    'UPDATE category_comments SET comments = $3::jsonb, by_voice = $4::jsonb WHERE product = $1 AND category = $2',
    [product, category, JSON.stringify(after), JSON.stringify(byVoice)]
  )
  return before.length - after.length
}

export async function saveGeneratedComments(product: string, comments: string[]): Promise<void> {
  await ensureCommentsTable()
  await pool.query(
    `INSERT INTO generated_comments (product, comments, generated_at, locked_at)
     VALUES ($1, $2::jsonb, now(), NULL)
     ON CONFLICT (product) DO UPDATE SET
       comments     = EXCLUDED.comments,
       generated_at = now(),
       locked_at    = NULL`,
    [product, JSON.stringify(comments)]
  )
}

/**
 * Try to take the regeneration lease for a product. Returns true only to the
 * ONE caller that wins it; concurrent callers get false and should serve the
 * cached comments instead. A stale lease (older than leaseMs) can be re-taken
 * so a crashed generation never blocks forever.
 */
export async function acquireCommentLock(product: string, leaseMs: number): Promise<boolean> {
  await ensureCommentsTable()
  // Make sure a row exists so the UPDATE below can match it.
  await pool.query(
    `INSERT INTO generated_comments (product) VALUES ($1)
     ON CONFLICT (product) DO NOTHING`,
    [product]
  )
  const { rows } = await pool.query<{ product: string }>(
    `UPDATE generated_comments
        SET locked_at = now()
      WHERE product = $1
        AND (locked_at IS NULL OR locked_at < now() - ($2::text || ' milliseconds')::interval)
      RETURNING product`,
    [product, String(leaseMs)]
  )
  return rows.length > 0
}

export async function releaseCommentLock(product: string): Promise<void> {
  await ensureCommentsTable()
  await pool.query('UPDATE generated_comments SET locked_at = NULL WHERE product = $1', [product])
}

// Per-product freshness info for the admin dashboard.
export async function getCommentGenStatus(): Promise<
  Record<string, { count: number; generated_at: string | null }>
> {
  await ensureCommentsTable()
  const { rows } = await pool.query<{ product: string; count: string; generated_at: Date | null }>(
    `SELECT product, jsonb_array_length(comments) AS count, generated_at
       FROM generated_comments`
  )
  const out: Record<string, { count: number; generated_at: string | null }> = {}
  for (const r of rows) {
    out[r.product] = {
      count: Number(r.count) || 0,
      generated_at: r.generated_at ? new Date(r.generated_at).toISOString() : null,
    }
  }
  return out
}

// ── Promo videos (admin uploads, users download + repost) ────────────────────
let ensuredPromo: Promise<void> | null = null

export function ensurePromoTables(): Promise<void> {
  if (!ensuredPromo) {
    ensuredPromo = pool
      .query(`
        CREATE TABLE IF NOT EXISTS promo_video (
          id         BIGSERIAL PRIMARY KEY,
          url        TEXT NOT NULL,
          filename   TEXT,
          size       BIGINT,
          tags       TEXT NOT NULL DEFAULT '',
          product    TEXT,
          active     BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        ALTER TABLE promo_video ADD COLUMN IF NOT EXISTS product TEXT;

        CREATE TABLE IF NOT EXISTS promo_title (
          id         BIGSERIAL PRIMARY KEY,
          video_id   BIGINT NOT NULL,
          title      TEXT NOT NULL,
          claimed_by TEXT,
          claimed_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS promo_title_video_idx ON promo_title (video_id);

        CREATE TABLE IF NOT EXISTS promo_download (
          id            BIGSERIAL PRIMARY KEY,
          user_id       TEXT NOT NULL,
          video_id      BIGINT NOT NULL,
          downloaded_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (user_id, video_id)
        );

        CREATE TABLE IF NOT EXISTS promo_link (
          id           BIGSERIAL PRIMARY KEY,
          user_id      TEXT NOT NULL,
          video_id     BIGINT,
          title_id     BIGINT,
          platform     TEXT NOT NULL,
          url          TEXT NOT NULL,
          paid         BOOLEAN NOT NULL DEFAULT false,
          submitted_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS promo_link_user_idx ON promo_link (user_id);

        -- The dedicated account a user created to repost promos, per platform.
        -- Collected the first time they open the Repost & earn page.
        CREATE TABLE IF NOT EXISTS promo_account (
          user_id    TEXT NOT NULL,
          platform   TEXT NOT NULL,
          url        TEXT NOT NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          PRIMARY KEY (user_id, platform)
        );
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredPromo = null
        throw e
      })
  }
  return ensuredPromo
}

export interface PromoTitleRow {
  id: number
  title: string
  claimed_by: string | null
}
export interface PromoLinkRow {
  id: number
  video_id: number | null
  title_id: number | null
  platform: string
  url: string
  paid: boolean
  submitted_at: string
}
// What a user sees for one promo video.
export interface PromoVideoUser {
  id: number
  url: string
  filename: string | null
  size: number | null
  product: string | null
  created_at: string
  downloaded: boolean
  myLinks: PromoLinkRow[]
}

// Admin: add a promo video for a product. Titles + tags are generated by the AI
// per product, so the admin only supplies the video + which product it promotes.
export async function createPromoVideo(v: {
  url: string
  filename: string | null
  size: number | null
  product: string
}): Promise<number> {
  await ensurePromoTables()
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO promo_video (url, filename, size, product) VALUES ($1, $2, $3, $4) RETURNING id`,
    [v.url, v.filename, v.size, v.product]
  )
  return rows[0].id
}

export async function deletePromoVideo(id: number): Promise<void> {
  await ensurePromoTables()
  const { rows } = await pool.query<{ url: string }>('SELECT url FROM promo_video WHERE id = $1', [id])
  const url = rows[0]?.url
  if (url) {
    try {
      await del(url)
    } catch {
      /* best effort */
    }
  }
  await pool.query('DELETE FROM promo_title WHERE video_id = $1', [id])
  await pool.query('DELETE FROM promo_video WHERE id = $1', [id])
}

export async function setPromoActive(id: number, active: boolean): Promise<void> {
  await ensurePromoTables()
  await pool.query('UPDATE promo_video SET active = $2 WHERE id = $1', [id, active])
}

export async function setPromoLinkPaid(id: number, paid: boolean): Promise<void> {
  await ensurePromoTables()
  await pool.query('UPDATE promo_link SET paid = $2 WHERE id = $1', [id, paid])
}

// User: active videos + this user's own download / link state.
export async function getPromoVideosForUser(userId: string): Promise<PromoVideoUser[]> {
  await ensurePromoTables()
  const [videos, downloads, links] = await Promise.all([
    pool.query<{ id: number; url: string; filename: string | null; size: string | null; product: string | null; created_at: Date }>(
      `SELECT id, url, filename, size, product, created_at FROM promo_video WHERE active ORDER BY created_at DESC`
    ),
    pool.query<{ video_id: number }>(`SELECT video_id FROM promo_download WHERE user_id = $1`, [userId]),
    pool.query<PromoLinkRow>(
      `SELECT id, video_id, title_id, platform, url, paid,
              to_char(submitted_at, 'YYYY-MM-DD"T"HH24:MI') AS submitted_at
         FROM promo_link WHERE user_id = $1 ORDER BY submitted_at DESC`,
      [userId]
    ),
  ])
  const downloaded = new Set(downloads.rows.map((r) => r.video_id))
  return videos.rows.map((v) => ({
    id: v.id,
    url: v.url,
    filename: v.filename,
    size: v.size != null ? Number(v.size) : null,
    product: v.product,
    created_at: new Date(v.created_at).toISOString(),
    downloaded: downloaded.has(v.id),
    myLinks: links.rows.filter((l) => l.video_id === v.id),
  }))
}

// The user's dedicated repost accounts, keyed by platform (empty = not set up).
export async function getPromoAccounts(userId: string): Promise<Record<string, string>> {
  await ensurePromoTables()
  const { rows } = await pool.query<{ platform: string; url: string }>(
    'SELECT platform, url FROM promo_account WHERE user_id = $1',
    [userId]
  )
  const out: Record<string, string> = {}
  for (const r of rows) out[r.platform] = r.url
  return out
}

// Save/replace the dedicated account links the user entered (skips blanks).
export async function savePromoAccounts(
  userId: string,
  accounts: { platform: string; url: string }[]
): Promise<void> {
  await requirePromoTaskOn()
  await ensurePromoTables()
  for (const a of accounts) {
    const url = a.url.trim()
    if (!url) continue
    await pool.query(
      `INSERT INTO promo_account (user_id, platform, url) VALUES ($1, $2, $3)
       ON CONFLICT (user_id, platform) DO UPDATE SET url = EXCLUDED.url`,
      [userId, a.platform, url]
    )
  }
}

export async function recordPromoDownload(userId: string, videoId: number): Promise<void> {
  await ensurePromoTables()
  await pool.query(
    `INSERT INTO promo_download (user_id, video_id) VALUES ($1, $2)
     ON CONFLICT (user_id, video_id) DO NOTHING`,
    [userId, videoId]
  )
}

// How many links this user submitted for a platform TODAY (server day, UTC).
export async function countPromoLinksToday(userId: string, platform: string): Promise<number> {
  await ensurePromoTables()
  const { rows } = await pool.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM promo_link
      WHERE user_id = $1 AND platform = $2 AND submitted_at >= date_trunc('day', now())`,
    [userId, platform]
  )
  return rows[0]?.n ?? 0
}

/**
 * Refuse anything that would record repost work while the task is off.
 *
 * THE CHECK LIVES WITH THE WRITE, not only in the routes. Six routes carried a
 * copy of it, and a copy in six places is a hole waiting for the seventh — an
 * older app build, a new endpoint, a script. This is the one place the rows are
 * actually inserted, so nothing can get past it.
 *
 * Fail closed on purpose: if the flag cannot be read, the answer is no. A paused
 * task that accepts a submission during a database hiccup has to pay for it.
 */
async function requirePromoTaskOn(): Promise<void> {
  const on = await getPromoTaskEnabled().catch(() => false)
  if (!on) throw new Error('The repost task is turned off')
}

export async function submitPromoLink(
  userId: string,
  v: { videoId: number | null; titleId: number | null; platform: string; url: string }
): Promise<void> {
  await requirePromoTaskOn()
  await ensurePromoTables()
  await pool.query(
    `INSERT INTO promo_link (user_id, video_id, title_id, platform, url)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, v.videoId, v.titleId, v.platform, v.url]
  )
}

export async function getUserPromoLinkCount(userId: string): Promise<number> {
  await ensurePromoTables()
  const { rows } = await pool.query<{ n: number }>(
    'SELECT COUNT(*)::int AS n FROM promo_link WHERE user_id = $1',
    [userId]
  )
  return rows[0]?.n ?? 0
}

// Admin view: every video with all its submitted links.
export interface PromoVideoAdmin {
  id: number
  url: string
  filename: string | null
  size: number | null
  product: string | null
  active: boolean
  created_at: string
  links: (PromoLinkRow & { userId: string; userName: string })[]
}

export async function getPromoAdminData(): Promise<PromoVideoAdmin[]> {
  await ensurePromoTables()
  const [videos, links, users] = await Promise.all([
    pool.query<{ id: number; url: string; filename: string | null; size: string | null; product: string | null; active: boolean; created_at: Date }>(
      `SELECT id, url, filename, size, product, active, created_at FROM promo_video ORDER BY created_at DESC`
    ),
    pool.query<PromoLinkRow & { user_id: string }>(
      `SELECT id, user_id, video_id, title_id, platform, url, paid,
              to_char(submitted_at, 'YYYY-MM-DD"T"HH24:MI') AS submitted_at
         FROM promo_link ORDER BY submitted_at DESC`
    ),
    pool.query<{ id: string; name: string | null; email: string }>(
      `SELECT id, name, email FROM "user"`
    ),
  ])
  const nameOf = new Map(users.rows.map((u) => [u.id, u.name || u.email]))
  return videos.rows.map((v) => ({
    id: v.id,
    url: v.url,
    filename: v.filename,
    size: v.size != null ? Number(v.size) : null,
    product: v.product,
    active: v.active,
    created_at: new Date(v.created_at).toISOString(),
    links: links.rows
      .filter((l) => l.video_id === v.id)
      .map((l) => ({ ...l, userId: l.user_id, userName: nameOf.get(l.user_id) ?? l.user_id })),
  }))
}

// ── AI-generated promo captions (titles + extra tags) per product ─────────────
let ensuredPromoGen: Promise<void> | null = null

export function ensurePromoGenTable(): Promise<void> {
  if (!ensuredPromoGen) {
    ensuredPromoGen = pool
      .query(`
        CREATE TABLE IF NOT EXISTS generated_promo (
          product      TEXT PRIMARY KEY,
          titles       JSONB NOT NULL DEFAULT '[]'::jsonb,
          extra_tags   JSONB NOT NULL DEFAULT '[]'::jsonb,
          generated_at TIMESTAMPTZ,
          locked_at    TIMESTAMPTZ
        );
      `)
      .then(() => undefined)
      .catch((e) => {
        ensuredPromoGen = null
        throw e
      })
  }
  return ensuredPromoGen
}

export interface GeneratedPromo {
  titles: string[]
  extraTags: string[]
  generated_at: Date | null
}

export async function getGeneratedPromo(product: string): Promise<GeneratedPromo | null> {
  await ensurePromoGenTable()
  const { rows } = await pool.query<{ titles: string[]; extra_tags: string[]; generated_at: Date | null }>(
    'SELECT titles, extra_tags, generated_at FROM generated_promo WHERE product = $1',
    [product]
  )
  const r = rows[0]
  if (!r) return null
  return {
    titles: Array.isArray(r.titles) ? r.titles : [],
    extraTags: Array.isArray(r.extra_tags) ? r.extra_tags : [],
    generated_at: r.generated_at,
  }
}

export async function saveGeneratedPromo(
  product: string,
  titles: string[],
  extraTags: string[]
): Promise<void> {
  await ensurePromoGenTable()
  await pool.query(
    `INSERT INTO generated_promo (product, titles, extra_tags, generated_at, locked_at)
     VALUES ($1, $2::jsonb, $3::jsonb, now(), NULL)
     ON CONFLICT (product) DO UPDATE SET
       titles = EXCLUDED.titles, extra_tags = EXCLUDED.extra_tags,
       generated_at = now(), locked_at = NULL`,
    [product, JSON.stringify(titles), JSON.stringify(extraTags)]
  )
}

export async function acquirePromoLock(product: string, leaseMs: number): Promise<boolean> {
  await ensurePromoGenTable()
  await pool.query(
    `INSERT INTO generated_promo (product) VALUES ($1) ON CONFLICT (product) DO NOTHING`,
    [product]
  )
  const { rows } = await pool.query<{ product: string }>(
    `UPDATE generated_promo SET locked_at = now()
      WHERE product = $1
        AND (locked_at IS NULL OR locked_at < now() - ($2::text || ' milliseconds')::interval)
      RETURNING product`,
    [product, String(leaseMs)]
  )
  return rows.length > 0
}

export async function releasePromoLock(product: string): Promise<void> {
  await ensurePromoGenTable()
  await pool.query('UPDATE generated_promo SET locked_at = NULL WHERE product = $1', [product])
}

// ── Referrals ────────────────────────────────────────────────────────────────
//
// Every user has a referral username. Somebody who enters it while registering
// is attributed to them permanently, and 20% of that person's COMMENT pay is
// then owed to the referrer ON TOP of what the worker earns -- nothing is taken
// off the worker.
//
// Three facts are stored, and each answers a different question:
//
//   user_profile.referral_code   what to give out. One per user, unique.
//   referral                     who introduced whom. Written once, never
//                                updated: the whole arrangement is worthless if
//                                it can be changed after the work is done.
//   referral_pay_marker          when the REFERRER was last paid their
//                                commission. Separate from comment_pay_marker
//                                because paying the worker must not clear the
//                                referrer's balance, and paying the referrer
//                                must not clear the worker's.
//
// AND NOTHING DONE TO THE WORKER CLEARS IT EITHER. Having its own marker was
// not enough on its own: the commission window was also floored by the
// WORKER's user_reset row, so the admin's habit of marking somebody paid and
// then resetting them took the commission with it — owed to a third party who
// was never paid and never told. The window now moves for exactly one reason,
// which is the referrer being paid.

let ensuredReferral: Promise<void> | null = null

export function ensureReferralTables(): Promise<void> {
  if (!ensuredReferral) {
    ensuredReferral = ensureUserProfileTable()
      .then(() =>
        pool.query(`
        -- The shareable handle. On user_profile because it is an attribute of
        -- the person, and because everything that displays a user already
        -- reads this table.
        ALTER TABLE user_profile ADD COLUMN IF NOT EXISTS referral_code TEXT;

        -- Who introduced whom. user_id is the PRIMARY KEY, so a user has AT
        -- MOST ONE referrer, for ever: a second registration cannot re-point
        -- somebody's earnings at a different person.
        CREATE TABLE IF NOT EXISTS referral (
          user_id     TEXT PRIMARY KEY,
          referrer_id TEXT NOT NULL,
          -- The code as it was typed, kept verbatim. If a code is ever
          -- reassigned or a name is edited, this is the only record of what the
          -- person actually entered.
          code        TEXT NOT NULL,
          created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          -- Nobody refers themselves. Enforced here as well as in the route:
          -- this is the cheapest fraud there is.
          CHECK (user_id <> referrer_id)
        );
        CREATE INDEX IF NOT EXISTS referral_referrer_idx ON referral (referrer_id);

        -- When each referrer was last paid their commission.
        CREATE TABLE IF NOT EXISTS referral_pay_marker (
          user_id TEXT PRIMARY KEY,
          paid_at TIMESTAMPTZ NOT NULL
        );
      `)
      )
      .then(async () => {
        // A separate step, like the profile link indexes above it: CREATE
        // UNIQUE INDEX fails outright if existing rows already collide, and a
        // collision here must not brick every referral read.
        try {
          await pool.query(
            `CREATE UNIQUE INDEX IF NOT EXISTS uq_profile_referral_code
               ON user_profile (referral_code) WHERE referral_code IS NOT NULL`
          )
        } catch {
          /* pre-existing duplicates - assignReferralCode still checks */
        }
      })
      .then(() => undefined)
      .catch((e) => {
        ensuredReferral = null
        throw e
      })
  }
  return ensuredReferral
}

/**
 * Give this user a referral code if they have none, and return it.
 *
 * Idempotent: a user who already has one keeps it. That is the important half —
 * a code that changed would break every referral already made with it, and
 * people share these in screenshots and voice notes that are not recalled.
 *
 * Races are settled by the unique index rather than by checking first: two
 * requests can both read "abebek is free". On a collision it tries the next
 * candidate, and after enough tries falls back to a suffix nothing can collide
 * with.
 */
export async function assignReferralCode(
  userId: string,
  name: string,
  email: string
): Promise<string | null> {
  await ensureReferralTables()
  const existing = await pool.query<{ referral_code: string | null }>(
    'SELECT referral_code FROM user_profile WHERE user_id = $1',
    [userId]
  )
  if (existing.rows.length === 0) return null // no profile row yet
  if (existing.rows[0].referral_code) return existing.rows[0].referral_code

  const base = referralCodeFrom(name, email)
  for (let n = 1; n <= 50; n++) {
    const code = candidateCode(base, n)
    try {
      const { rows } = await pool.query<{ referral_code: string }>(
        `UPDATE user_profile SET referral_code = $2
          WHERE user_id = $1 AND referral_code IS NULL
          RETURNING referral_code`,
        [userId, code]
      )
      // No row means somebody assigned one concurrently; read theirs.
      if (rows.length === 0) {
        const again = await pool.query<{ referral_code: string | null }>(
          'SELECT referral_code FROM user_profile WHERE user_id = $1',
          [userId]
        )
        return again.rows[0]?.referral_code ?? null
      }
      return rows[0].referral_code
    } catch (e) {
      if ((e as { code?: string })?.code === '23505') continue // taken, try next
      throw e
    }
  }
  // Fifty names collided. Fall back to something that cannot: the user id is
  // unique by definition.
  const last = candidateCode(base, 1).slice(0, 8) + userId.replace(/[^a-z0-9]/gi, '').slice(0, 8).toLowerCase()
  const { rows } = await pool.query<{ referral_code: string }>(
    `UPDATE user_profile SET referral_code = $2
      WHERE user_id = $1 AND referral_code IS NULL
      RETURNING referral_code`,
    [userId, last]
  )
  return rows[0]?.referral_code ?? last
}

/** Backfill: every user who has a profile but no code yet gets one. */
export async function assignMissingReferralCodes(): Promise<number> {
  await ensureReferralTables()
  const { rows } = await pool.query<{ user_id: string; name: string; email: string | null }>(
    `SELECT p.user_id, p.name, u.email
       FROM user_profile p LEFT JOIN "user" u ON u.id = p.user_id
      WHERE p.referral_code IS NULL`
  )
  let n = 0
  for (const r of rows) {
    const code = await assignReferralCode(r.user_id, r.name, r.email ?? '').catch(() => null)
    if (code) n++
  }
  return n
}

/** This user's own referral code, or null if they have no profile row yet. */
export async function getUserReferralCode(userId: string): Promise<string | null> {
  await ensureReferralTables()
  const { rows } = await pool.query<{ referral_code: string | null }>(
    'SELECT referral_code FROM user_profile WHERE user_id = $1',
    [userId]
  )
  return rows[0]?.referral_code ?? null
}

/** The user who owns a referral code, or null. Case and punctuation-insensitive. */
export async function findUserByReferralCode(raw: string): Promise<string | null> {
  const code = normalizeReferralCode(raw)
  if (!code) return null
  await ensureReferralTables()
  const { rows } = await pool.query<{ user_id: string }>(
    'SELECT user_id FROM user_profile WHERE referral_code = $1',
    [code]
  )
  return rows[0]?.user_id ?? null
}

export interface ReferralOf {
  referrerId: string
  code: string
  referrerName: string | null
  createdAt: string
}

/** Who referred this user, if anyone. */
export async function getReferralOf(userId: string): Promise<ReferralOf | null> {
  await ensureReferralTables()
  const { rows } = await pool.query<{
    referrer_id: string
    code: string
    created_at: Date
    name: string | null
  }>(
    `SELECT r.referrer_id, r.code, r.created_at, p.name
       FROM referral r LEFT JOIN user_profile p ON p.user_id = r.referrer_id
      WHERE r.user_id = $1`,
    [userId]
  )
  const r = rows[0]
  return r
    ? {
        referrerId: r.referrer_id,
        code: r.code,
        referrerName: r.name,
        createdAt: new Date(r.created_at).toISOString(),
      }
    : null
}

/**
 * Attribute a new user to a referrer.
 *
 * ON CONFLICT DO NOTHING, not DO UPDATE: the row is written once. A user who
 * already has a referrer keeps them, whatever a later request says.
 */
export async function recordReferral(
  userId: string,
  referrerId: string,
  code: string
): Promise<boolean> {
  if (!userId || !referrerId || userId === referrerId) return false
  await ensureReferralTables()
  const { rowCount } = await pool.query(
    `INSERT INTO referral (user_id, referrer_id, code) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO NOTHING`,
    [userId, referrerId, normalizeReferralCode(code)]
  )
  return (rowCount ?? 0) > 0
}

export interface ReferredMember {
  userId: string
  name: string | null
  joinedAt: string
  /** Comments that count toward the referrer's CURRENT unpaid commission. */
  comments: number
  /** Every comment they have ever been credited for. */
  lifetimeComments: number
  /** Commission on `comments` — REFERRAL_SHARE of what they were paid, so a
   *  Reddit comment (2 birr) earns more than a TikTok one. */
  birr: number
  lifetimeBirr: number
}

export interface ReferralEarnings {
  /** The referrer's own code, for sharing. */
  code: string | null
  /** People who registered with it. */
  people: number
  /** Comments those people made that this referrer has not been paid for. */
  comments: number
  birr: number
  /** Everything ever earned from them, paid or not. */
  lifetimeComments: number
  lifetimeBirr: number
  members: ReferredMember[]
}

/**
 * What a referrer is owed, and from whom.
 *
 * THE TIME WINDOW IS THE WHOLE POINT, so it is worth being explicit. A comment
 * counts toward the current commission when it was submitted after all of:
 *
 *   the global reset          everybody's counters start there;
 *   the WORKER's own reset    an admin wiping a user's work wipes it for
 *                             everyone, or a reset would leave the referrer
 *                             being paid for work the worker no longer is;
 *   the REFERRER's last
 *   commission payout         which is what clears this balance.
 *
 * Note what is NOT in that list: the worker's own comment_pay_marker. Paying
 * the worker must not clear the referrer's commission -- they are two separate
 * debts for the same work, and the earlier draft of this had them sharing one
 * marker, which silently zeroed a referrer's balance every time one of their
 * people was paid.
 */
export async function getReferralEarnings(userId: string): Promise<ReferralEarnings> {
  await Promise.all([ensureReferralTables(), ensureAdminTables()])
  const resetAt = await getResetAt()
  const [codeRes, membersRes] = await Promise.all([
    pool.query<{ referral_code: string | null }>(
      'SELECT referral_code FROM user_profile WHERE user_id = $1',
      [userId]
    ),
    pool.query<{
      user_id: string
      name: string | null
      created_at: Date
      n: string | null
      lifetime: string | null
      pay: number | null
      lifetime_pay: number | null
    }>(
      `SELECT r.user_id,
              p.name,
              r.created_at,
              COALESCE(SUM(cs.count) FILTER (
                -- WHOSE PAYOUT CLOSES THIS WINDOW: the REFERRER'S, and nobody
                -- else's. referral_pay_marker is keyed on the referrer, so the
                -- commission is owed until the person it is owed TO is marked paid.
                --
                -- THE MEMBER'S OWN RESET USED TO BE IN HERE TOO (a join on
                -- user_reset.user_id = r.user_id) and it quietly cancelled other
                -- people's money. The admin routine is to mark a worker paid and
                -- then reset them, a minute apart; the reset moved this floor to
                -- now, and every comment that worker had ever made stopped earning
                -- their referrer anything. It had happened to seven pairs before it
                -- was found, one of them 10,638 comments: paying Sami Saeed wiped
                -- the commission owed to Faiz Seid abdu, who was never paid it and
                -- had done nothing but introduce him.
                --
                -- Nothing a MEMBER does or has done to them belongs in this floor.
                -- The work happened. The commission was earned when it happened, and
                -- it is a debt to a third party from that moment on.
                WHERE cs.submitted_at >= GREATEST(
                        $2::timestamptz,
                        COALESCE(rpm.paid_at, $2::timestamptz))
              ), 0) AS n,
              COALESCE(SUM(cs.count * ${commentPayRateSql('cs.platform')}) FILTER (
                WHERE cs.submitted_at >= GREATEST(
                        $2::timestamptz,
                        COALESCE(rpm.paid_at, $2::timestamptz))
              ), 0)::float8 AS pay,
              -- "in total", which is what the dashboard calls it: everything
              -- since the global reset, paid or not. Floored by the member's
              -- reset it was not a total of anything — a worker watched their
              -- own lifetime referral earnings fall because somebody else was
              -- reset.
              COALESCE(SUM(cs.count) FILTER (
                WHERE cs.submitted_at >= $2::timestamptz
              ), 0) AS lifetime,
              COALESCE(SUM(cs.count * ${commentPayRateSql('cs.platform')}) FILTER (
                WHERE cs.submitted_at >= $2::timestamptz
              ), 0)::float8 AS lifetime_pay
         FROM referral r
         LEFT JOIN user_profile p          ON p.user_id  = r.user_id
         LEFT JOIN commented_submission cs ON cs.user_id = r.user_id
         LEFT JOIN referral_pay_marker rpm ON rpm.user_id = r.referrer_id
        WHERE r.referrer_id = $1
        GROUP BY r.user_id, p.name, r.created_at
        ORDER BY r.created_at`,
      [userId, resetAt]
    ),
  ])

  const members: ReferredMember[] = membersRes.rows.map((r) => ({
    userId: r.user_id,
    name: r.name,
    joinedAt: new Date(r.created_at).toISOString(),
    comments: Number(r.n ?? 0),
    lifetimeComments: Number(r.lifetime ?? 0),
    birr: Number(r.pay ?? 0) * REFERRAL_SHARE,
    lifetimeBirr: Number(r.lifetime_pay ?? 0) * REFERRAL_SHARE,
  }))
  const comments = members.reduce((a, m) => a + m.comments, 0)
  const lifetimeComments = members.reduce((a, m) => a + m.lifetimeComments, 0)
  return {
    code: codeRes.rows[0]?.referral_code ?? null,
    people: members.length,
    comments,
    birr: members.reduce((a, m) => a + m.birr, 0),
    lifetimeComments,
    lifetimeBirr: members.reduce((a, m) => a + m.lifetimeBirr, 0),
    members,
  }
}

/** The same, for every referrer at once — one pass, for the admin dashboard. */
export async function getAllReferralEarnings(): Promise<Record<string, ReferralEarnings>> {
  await Promise.all([ensureReferralTables(), ensureAdminTables()])
  const resetAt = await getResetAt()
  const { rows } = await pool.query<{
    referrer_id: string
    referrer_code: string | null
    user_id: string
    name: string | null
    created_at: Date
    n: string | null
    lifetime: string | null
    pay: number | null
    lifetime_pay: number | null
  }>(
    `SELECT r.referrer_id,
            rp.referral_code AS referrer_code,
            r.user_id,
            p.name,
            r.created_at,
            -- The same two windows as getReferralEarnings, and they have to
            -- stay the same: this is what the admin approves a payment against,
            -- and that one is what the worker is shown. See the comments there.
            COALESCE(SUM(cs.count) FILTER (
              WHERE cs.submitted_at >= GREATEST(
                      $1::timestamptz,
                      COALESCE(rpm.paid_at, $1::timestamptz))
            ), 0) AS n,
            COALESCE(SUM(cs.count) FILTER (
              WHERE cs.submitted_at >= $1::timestamptz
            ), 0) AS lifetime,
            COALESCE(SUM(cs.count * ${commentPayRateSql('cs.platform')}) FILTER (
              WHERE cs.submitted_at >= GREATEST(
                      $1::timestamptz,
                      COALESCE(rpm.paid_at, $1::timestamptz))
            ), 0)::float8 AS pay,
            COALESCE(SUM(cs.count * ${commentPayRateSql('cs.platform')}) FILTER (
              WHERE cs.submitted_at >= $1::timestamptz
            ), 0)::float8 AS lifetime_pay
       FROM referral r
       LEFT JOIN user_profile p          ON p.user_id  = r.user_id
       LEFT JOIN user_profile rp         ON rp.user_id = r.referrer_id
       LEFT JOIN commented_submission cs ON cs.user_id = r.user_id
       LEFT JOIN referral_pay_marker rpm ON rpm.user_id = r.referrer_id
      GROUP BY r.referrer_id, rp.referral_code, r.user_id, p.name, r.created_at
      ORDER BY r.referrer_id, r.created_at`,
    [resetAt]
  )
  const out: Record<string, ReferralEarnings> = {}
  for (const r of rows) {
    const e =
      (out[r.referrer_id] ??= {
        code: r.referrer_code,
        people: 0,
        comments: 0,
        birr: 0,
        lifetimeComments: 0,
        lifetimeBirr: 0,
        members: [],
      })
    e.members.push({
      userId: r.user_id,
      name: r.name,
      joinedAt: new Date(r.created_at).toISOString(),
      comments: Number(r.n ?? 0),
      lifetimeComments: Number(r.lifetime ?? 0),
      birr: Number(r.pay ?? 0) * REFERRAL_SHARE,
      lifetimeBirr: Number(r.lifetime_pay ?? 0) * REFERRAL_SHARE,
    })
    e.people++
    e.comments += Number(r.n ?? 0)
    e.lifetimeComments += Number(r.lifetime ?? 0)
    e.birr += Number(r.pay ?? 0) * REFERRAL_SHARE
    e.lifetimeBirr += Number(r.lifetime_pay ?? 0) * REFERRAL_SHARE
  }
  return out
}

// ── A user's own pending (unpaid / unapproved) earnings, per task ─────────────
export interface PendingTask {
  count: number
  birr: number
  /** Comments only: how many of `count` were on Reddit (paid at its own rate). */
  reddit?: number
}
export interface PendingPayments {
  comments: PendingTask
  video: PendingTask
  promo: PendingTask
  /**
   * Mailboxes an admin has validated.
   *
   * NOT in `total`: email work is settled on the Email tasks page, where it is
   * checked. Reported here so the user card can show what that page owes them,
   * and so nobody has to open two screens to see the whole picture.
   */
  accounts: PendingTask
  /**
   * 20% of the comment pay earned by people this user referred.
   *
   * `count` is those people's comments, not this user's own -- the two must
   * never be added together, and the dashboard labels it accordingly. Paid ON
   * TOP: nothing is deducted from the worker who made the comments.
   */
  referrals: PendingTask
  /**
   * Mailboxes submitted but NOT yet validated.
   *
   * Deliberately outside `total`: the address is worth nothing until someone
   * has confirmed it exists, and approveUserPay snapshots `total`, so counting
   * it there would let a payout approve work nobody had checked. The user is
   * shown it as unapproved, which is what it is.
   */
  accountsAwaiting: PendingTask
  total: number
  approved: boolean // admin has approved (some of) the current pending pay
  approvedBirr: number // birr already approved (snapshot at approval)
  unapprovedBirr: number // birr earned since approval — not yet approved
}

export async function getUserPendingPayments(userId: string): Promise<PendingPayments> {
  await Promise.all([ensureAdminTables(), ensurePromoTables()])
  const resetAt = await getResetAt()
  const [commentedRes, videoRes, promoRes, accountRes, statusRes, referralRes] = await Promise.all([
    // Comment pay: counts comments after the effective reset AND after the last
    // time the admin marked this user's comment pay as paid.
    pool.query<{ n: number; pay: number; reddit: number }>(
      `SELECT COALESCE(SUM(cs.count), 0)::float8 AS n,
              COALESCE(SUM(cs.count * ${commentPayRateSql('cs.platform')}), 0)::float8 AS pay,
              COALESCE(SUM(cs.count) FILTER (WHERE cs.platform = 'reddit'), 0)::float8 AS reddit
         FROM commented_submission cs
         LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         LEFT JOIN comment_pay_marker cpm ON cpm.user_id = cs.user_id
        WHERE cs.user_id = $1
          AND cs.submitted_at >= GREATEST(
                $2::timestamptz,
                COALESCE(ur.reset_at, $2::timestamptz),
                COALESCE(cpm.paid_at, $2::timestamptz))`,
      [userId, resetAt]
    ),
    // Video pay is owed only for APPROVED submissions not yet marked paid.
    pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM video_submission WHERE user_id = $1 AND paid = false AND status = 'approved'`,
      [userId]
    ),
    pool.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM promo_link WHERE user_id = $1 AND paid = false`,
      [userId]
    ),
    // Two counts from one table: validated-and-unpaid (owed) and awaiting
    // validation (shown, not owed).
    pool.query<{ ok: number; waiting: number }>(
      `SELECT
         COUNT(*) FILTER (WHERE status = 'approved' AND paid = false)::int AS ok,
         COUNT(*) FILTER (WHERE status = 'pending')::int                  AS waiting
       FROM account_submission WHERE user_id = $1`,
      [userId]
    ),
    pool.query<{ approved_at: Date | null; approved_amount: string | null }>(
      `SELECT approved_at, approved_amount FROM user_pay_status WHERE user_id = $1`,
      [userId]
    ),
    // Commission on the comments of everybody this user referred. Its own
    // window -- see getReferralEarnings for why the worker's payout must not
    // clear it.
    getReferralEarnings(userId).catch(() => null),
  ])
  const commentsCount = commentedRes.rows[0]?.n ?? 0
  const videoCount = videoRes.rows[0]?.n ?? 0
  const promoCount = promoRes.rows[0]?.n ?? 0
  const accountCount = accountRes.rows[0]?.ok ?? 0
  const awaitingCount = accountRes.rows[0]?.waiting ?? 0
  const comments: PendingTask = {
    count: commentsCount,
    birr: commentedRes.rows[0]?.pay ?? 0,
    reddit: commentedRes.rows[0]?.reddit ?? 0,
  }
  const video: PendingTask = { count: videoCount, birr: videoCount * VIDEO_PAYMENT_BIRR }
  const promo: PendingTask = { count: promoCount, birr: promoCount * PROMO_PAY_BIRR }
  const accounts: PendingTask = { count: accountCount, birr: accountCount * ACCOUNT_PAY_BIRR }
  const referrals: PendingTask = {
    count: referralRes?.comments ?? 0,
    birr: referralRes?.birr ?? 0,
  }
  const accountsAwaiting: PendingTask = {
    count: awaitingCount,
    birr: awaitingCount * ACCOUNT_PAY_BIRR,
  }
  // MAILBOX MONEY IS NOT IN THE TOTAL, and neither is the awaiting kind.
  //
  // Email work is approved, paid and marked on the Email tasks page — one address
  // at a time, by whoever just checked it. Leaving it inside this total meant the
  // same money appeared in two places: the admin approves a balance on the user
  // card that silently includes mailboxes already settled elsewhere, and the two
  // screens disagree about what is owed. `accounts` is still reported, so the
  // card can SHOW it; it is simply not part of the sum anybody approves here.
  const total = comments.birr + video.birr + promo.birr + referrals.birr

  // The approved amount is frozen when the admin approves; anything earned after
  // that is unapproved. total only grows while approved (a paid-mark clears it).
  const st = statusRes.rows[0]
  const approved = !!st?.approved_at
  const approvedSnapshot = st?.approved_amount != null ? Number(st.approved_amount) : 0
  const approvedBirr = approved ? Math.min(approvedSnapshot, total) : 0
  const unapprovedBirr = Math.max(0, total - approvedBirr)

  return {
    comments,
    video,
    promo,
    accounts,
    referrals,
    accountsAwaiting,
    total,
    approved,
    // Everything awaiting validation is unapproved by definition, so it joins
    // the number the user is shown under that heading.
    approvedBirr,
    unapprovedBirr: unapprovedBirr + accountsAwaiting.birr,
  }
}

// ── The mailbox task ─────────────────────────────────────────────────────────

export interface AccountSubmission {
  id: number
  userId: string
  email: string
  status: 'pending' | 'approved' | 'rejected'
  rejectReason: string | null
  paid: boolean
  submittedAt: string
  reviewedAt: string | null
}

/** A message a user sent, that the admin has not finished with. */
export interface UnreadReply {
  id: number
  userId: string
  userName: string
  userEmail: string
  /** What they wrote. */
  body: string
  createdAt: string
  /** The admin message they were replying to, if it still exists. Without it a
   *  reply reads as a statement out of nowhere. */
  toMessage: string | null
  /** So the admin can answer where the person actually reads things. */
  phone: string | null
  telegram: string | null
}

/**
 * Messages from users that nobody has marked as dealt with.
 *
 * Newest first, and capped: an inbox nobody has opened for a month is still a
 * popup somebody has to get past, and thirty is more than anyone will answer in
 * one sitting.
 */
export async function getUnreadReplies(limit = 30): Promise<UnreadReply[]> {
  await ensureAdminTables()
  const { rows } = await pool.query(
    `SELECT r.id, r.user_id, r.body, r.created_at::text AS created_at,
            m.body AS to_message,
            COALESCE(u.name, '')  AS user_name,
            COALESCE(u.email, '') AS user_email,
            p.phone, p.telegram
       FROM message_reply r
       LEFT JOIN admin_message m ON m.id = r.message_id
       LEFT JOIN "user" u        ON u.id = r.user_id
       LEFT JOIN user_profile p  ON p.user_id = r.user_id
      WHERE NOT EXISTS (SELECT 1 FROM admin_reply_read x WHERE x.reply_id = r.id)
      ORDER BY r.created_at DESC
      LIMIT $1`,
    [Math.min(200, Math.max(1, limit))]
  )
  return rows.map((r) => ({
    id: Number(r.id),
    userId: String(r.user_id),
    userName: String(r.user_name ?? ''),
    userEmail: String(r.user_email ?? ''),
    body: String(r.body ?? ''),
    createdAt: new Date(r.created_at as string).toISOString(),
    toMessage: r.to_message == null ? null : String(r.to_message),
    phone: r.phone ? String(r.phone) : null,
    telegram: r.telegram ? String(r.telegram) : null,
  }))
}

/** Mark messages as dealt with. Idempotent: pressing it twice is not an error. */
export async function markRepliesRead(ids: number[]): Promise<number> {
  await ensureAdminTables()
  const clean = ids.map(Number).filter((n) => Number.isFinite(n) && n > 0)
  if (!clean.length) return 0
  const { rowCount } = await pool.query(
    `INSERT INTO admin_reply_read (reply_id)
     SELECT unnest($1::bigint[]) ON CONFLICT (reply_id) DO NOTHING`,
    [clean]
  )
  return rowCount ?? 0
}

/** One submission plus who made it, for the admin queue. */
export interface AccountSubmissionRow extends AccountSubmission {
  userName: string
  userEmail: string
  /** How to reach them. Reviewing a mailbox means asking about it — the
   *  password does not work, the address is a typo, it is already registered —
   *  and the sign-in email is not something these workers read. */
  phone: string | null
  telegram: string | null
}

const accountRow = (r: Record<string, unknown>): AccountSubmission => ({
  id: Number(r.id),
  userId: String(r.user_id),
  email: String(r.email),
  status: String(r.status) as AccountSubmission['status'],
  rejectReason: r.reject_reason == null ? null : String(r.reject_reason),
  paid: r.paid === true,
  submittedAt: new Date(r.submitted_at as string).toISOString(),
  reviewedAt: r.reviewed_at ? new Date(r.reviewed_at as string).toISOString() : null,
})

/**
 * Record a mailbox a worker says they created.
 *
 * Returns why it was refused rather than throwing, because every refusal here
 * is something the worker needs told in words: the address is already claimed,
 * or it is not on the company domain.
 */
export async function submitAccountEmail(
  userId: string,
  email: string
): Promise<{ ok: boolean; error?: string; submission?: AccountSubmission }> {
  await ensureAdminTables()
  const clean = String(email ?? '').trim().toLowerCase()
  if (!clean) return { ok: false, error: 'Enter the email address you created.' }
  try {
    const { rows } = await pool.query(
      `INSERT INTO account_submission (user_id, email) VALUES ($1, $2)
       ON CONFLICT DO NOTHING
       RETURNING id, user_id, email, status, reject_reason, paid, submitted_at, reviewed_at`,
      [userId, clean]
    )
    if (rows.length === 0) {
      return { ok: false, error: 'That address has already been submitted.' }
    }
    return { ok: true, submission: accountRow(rows[0]) }
  } catch (e) {
    return { ok: false, error: String(e) }
  }
}

/** Everything one user has submitted, newest first. */
export async function getUserAccountSubmissions(userId: string): Promise<AccountSubmission[]> {
  await ensureAdminTables()
  const { rows } = await pool.query(
    `SELECT id, user_id, email, status, reject_reason, paid, submitted_at, reviewed_at
       FROM account_submission WHERE user_id = $1 ORDER BY submitted_at DESC`,
    [userId]
  )
  return rows.map(accountRow)
}

/** The admin queue: submissions with the worker who made each one. */
export async function getAccountSubmissions(opts: {
  status?: string
  q?: string
  limit?: number
}): Promise<AccountSubmissionRow[]> {
  await ensureAdminTables()
  const where: string[] = []
  const args: unknown[] = []
  if (opts.status && opts.status !== 'all') {
    args.push(opts.status)
    where.push(`a.status = $${args.length}`)
  }
  if (opts.q && opts.q.trim()) {
    args.push(`%${opts.q.trim().toLowerCase()}%`)
    where.push(
      `(lower(a.email) LIKE $${args.length} OR lower(u.name) LIKE $${args.length}` +
        ` OR lower(u.email) LIKE $${args.length}` +
        // Searchable by contact as well: an admin holding a phone number is
        // trying to find out whose submission it is.
        ` OR lower(COALESCE(p.phone, '')) LIKE $${args.length}` +
        ` OR lower(COALESCE(p.telegram, '')) LIKE $${args.length})`
    )
  }
  args.push(Math.min(1000, Math.max(1, opts.limit ?? 500)))
  const { rows } = await pool.query(
    `SELECT a.id, a.user_id, a.email, a.status, a.reject_reason, a.paid,
            a.submitted_at, a.reviewed_at,
            COALESCE(u.name, '')  AS user_name,
            COALESCE(u.email, '') AS user_email,
            p.phone, p.telegram
       FROM account_submission a
       LEFT JOIN "user" u ON u.id = a.user_id
       LEFT JOIN user_profile p ON p.user_id = a.user_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY (a.status = 'pending') DESC, a.submitted_at DESC
      LIMIT $${args.length}`,
    args
  )
  return rows.map((r) => ({
    ...accountRow(r),
    userName: String(r.user_name ?? ''),
    userEmail: String(r.user_email ?? ''),
    phone: r.phone ? String(r.phone) : null,
    telegram: r.telegram ? String(r.telegram) : null,
  }))
}

/**
 * Approve or reject one submission.
 *
 * Only a PENDING submission may be reviewed. Re-reviewing an approved one would
 * either pay twice or claw back pay the worker has already been told they have,
 * and neither belongs behind a single button.
 */
export async function reviewAccountSubmission(
  id: number,
  adminId: string,
  approve: boolean,
  reason: string
): Promise<{ ok: boolean; error?: string }> {
  await ensureAdminTables()
  const { rowCount } = await pool.query(
    `UPDATE account_submission
        SET status = $2, reject_reason = $3, reviewed_at = now(), reviewed_by = $4
      WHERE id = $1 AND status = 'pending'`,
    [id, approve ? 'approved' : 'rejected', approve ? null : reason.trim() || null, adminId]
  )
  if (!rowCount) return { ok: false, error: 'That submission has already been reviewed.' }
  return { ok: true }
}

/**
 * Mark approved mailboxes as PAID, per submission or for one worker.
 *
 * EMAIL WORK IS PAID ON ITS OWN. Every other task settles through the user card:
 * approve the whole balance, then mark the whole balance paid. Mailboxes do not
 * fit that — they are checked one at a time on their own page, they are worth a
 * flat rate each, and the person paying them is usually looking at the address
 * they just validated, not at somebody's month.
 *
 * Nothing new is needed to keep the two apart: `paid` already lives on the
 * submission row, and the pending total only counts `status = 'approved' AND paid
 * = false`. So a row marked here leaves the main balance by itself — no second
 * ledger, no chance of paying it twice from two places.
 *
 * ONLY APPROVED ROWS. A pending mailbox is worth nothing until somebody has
 * confirmed it exists, and a rejected one is worth nothing at all; paying either
 * would be paying for work that was never accepted.
 */
export async function markAccountSubmissionsPaid(v: {
  ids?: number[]
  userId?: string
}): Promise<{ paid: number; birr: number }> {
  await ensureAdminTables()
  const ids = (v.ids ?? []).filter((n) => Number.isFinite(n) && n > 0)
  const userId = (v.userId ?? '').trim()
  if (ids.length === 0 && !userId) return { paid: 0, birr: 0 }
  // ONE BRANCH EACH, spelled out. The first version of this built a single
  // statement with `id = ANY($1) OR $2 IS NULL`, which reads as "these rows, or
  // this user's rows" and means "these rows, or EVERY row" the moment one
  // argument is absent. Marking every worker's mailboxes paid is not a thing to
  // leave to operator precedence.
  const { rowCount } = ids.length
    ? await pool.query(
        `UPDATE account_submission SET paid = true
          WHERE status = 'approved' AND paid = false AND id = ANY($1::bigint[])`,
        [ids]
      )
    : await pool.query(
        `UPDATE account_submission SET paid = true
          WHERE status = 'approved' AND paid = false AND user_id = $1`,
        [userId]
      )
  const paid = rowCount ?? 0
  return { paid, birr: paid * ACCOUNT_PAY_BIRR }
}

/** Undo a payment mark, for the one that was pressed by mistake. */
export async function unmarkAccountSubmissionPaid(id: number): Promise<boolean> {
  await ensureAdminTables()
  const { rowCount } = await pool.query(
    `UPDATE account_submission SET paid = false WHERE id = $1 AND paid = true`,
    [id]
  )
  return (rowCount ?? 0) > 0
}

/**
 * What email work is owed, per worker, for the page that pays it.
 *
 * Approved-and-unpaid is the money; the other two counts are there so the page
 * can show the whole picture without a second query, and so "why is this person
 * not in the list" has an answer on screen.
 */
export interface AccountPayRow {
  userId: string
  name: string
  email: string
  phone: string | null
  telegram: string | null
  owed: number
  owedBirr: number
  paidCount: number
  pendingCount: number
}

export async function getAccountPayByUser(): Promise<AccountPayRow[]> {
  await ensureAdminTables()
  const { rows } = await pool.query<{
    user_id: string
    name: string
    email: string
    phone: string | null
    telegram: string | null
    owed: number
    paid_count: number
    pending_count: number
  }>(
    `SELECT a.user_id,
            COALESCE(u.name, '')  AS name,
            COALESCE(u.email, '') AS email,
            p.phone, p.telegram,
            COUNT(*) FILTER (WHERE a.status = 'approved' AND NOT a.paid)::int AS owed,
            COUNT(*) FILTER (WHERE a.status = 'approved' AND a.paid)::int     AS paid_count,
            COUNT(*) FILTER (WHERE a.status = 'pending')::int                 AS pending_count
       FROM account_submission a
       LEFT JOIN "user" u ON u.id = a.user_id
       LEFT JOIN user_profile p ON p.user_id = a.user_id
      GROUP BY a.user_id, u.name, u.email, p.phone, p.telegram
     HAVING COUNT(*) FILTER (WHERE a.status = 'approved' AND NOT a.paid) > 0
         OR COUNT(*) FILTER (WHERE a.status = 'pending') > 0
      ORDER BY 6 DESC, 8 DESC`
  )
  return rows.map((r) => ({
    userId: r.user_id,
    name: r.name,
    email: r.email,
    phone: r.phone,
    telegram: r.telegram,
    owed: r.owed,
    owedBirr: r.owed * ACCOUNT_PAY_BIRR,
    paidCount: r.paid_count,
    pendingCount: r.pending_count,
  }))
}

/** How many mailboxes are waiting for someone to check them. */
export async function countPendingAccountSubmissions(): Promise<number> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM account_submission WHERE status = 'pending'`
  )
  return rows[0]?.n ?? 0
}

/** The domain workers must create their mailbox on. Admin-settable. */
const ACCOUNT_DOMAIN_KEY = 'account_task_domain'

export async function getAccountTaskDomain(): Promise<string> {
  const saved = await getAppState(ACCOUNT_DOMAIN_KEY).catch(() => null)
  return (saved ?? '').trim() || ACCOUNT_TASK_DEFAULT_DOMAIN
}

export async function setAccountTaskDomain(domain: string): Promise<string> {
  const clean = String(domain ?? '').trim().toLowerCase().replace(/^@/, '')
  await setAppState(ACCOUNT_DOMAIN_KEY, clean)
  return clean
}

/** The password workers set on the mailbox. Blank = do not tell them one. */
const ACCOUNT_PASSWORD_KEY = 'account_task_password'

export async function getAccountTaskPassword(): Promise<string> {
  const saved = await getAppState(ACCOUNT_PASSWORD_KEY).catch(() => null)
  return (saved ?? '').trim() || ACCOUNT_TASK_DEFAULT_PASSWORD
}

export async function setAccountTaskPassword(password: string): Promise<string> {
  // Trimmed, never lowercased: a password is not a domain.
  const clean = String(password ?? '').trim()
  await setAppState(ACCOUNT_PASSWORD_KEY, clean)
  return clean
}

/** The recovery address workers put on the mailbox. Blank = do not ask for one. */
const ACCOUNT_RECOVERY_KEY = 'account_task_recovery'

export async function getAccountTaskRecovery(): Promise<string> {
  const saved = await getAppState(ACCOUNT_RECOVERY_KEY).catch(() => null)
  return (saved ?? '').trim() || ACCOUNT_TASK_DEFAULT_RECOVERY
}

export async function setAccountTaskRecovery(email: string): Promise<string> {
  // Lowercased, like the domain: an address is not case-sensitive in practice,
  // and two spellings of the same one would read as a change when it is not.
  const clean = String(email ?? '').trim().toLowerCase()
  await setAppState(ACCOUNT_RECOVERY_KEY, clean)
  return clean
}

/** Whether the task is open at all. Off by default: a task with no domain set
 *  cannot be done, and one nobody is ready to review should not be advertised. */
const ACCOUNT_OPEN_KEY = 'account_task_open'

export async function getAccountTaskOpen(): Promise<boolean> {
  const raw = await getAppState(ACCOUNT_OPEN_KEY).catch(() => null)
  return raw === '1'
}

export async function setAccountTaskOpen(open: boolean): Promise<boolean> {
  await setAppState(ACCOUNT_OPEN_KEY, open ? '1' : '0')
  return open
}

// ── Which platforms each product's comments may be served on ─────────────────
//
// A product can be right for one site and wrong for another: what reads as
// natural under a TikTok video is not what an Instagram audience is there for,
// and a product with no Instagram landing page should not be advertised to
// Instagram traffic at all.
//
// Stored as { product: platform[] }. A product that is ABSENT is allowed
// everywhere — that is the default every product starts from, and it keeps this
// setting opt-in: nothing changes until an admin narrows something. An EMPTY
// array is a deliberate "nowhere", which is different, and is honoured.
const PRODUCT_PLATFORMS_KEY = 'comment_product_platforms'

export async function getProductPlatforms(): Promise<Record<string, string[]>> {
  const raw = await getAppState(PRODUCT_PLATFORMS_KEY).catch(() => null)
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Record<string, string[]> = {}
    for (const [product, list] of Object.entries(parsed as Record<string, unknown>)) {
      if (!isProduct(product) || !Array.isArray(list)) continue
      out[product] = list
        .map((x) => String(x))
        .filter((p): p is ClickPlatform => (CLICK_PLATFORMS as readonly string[]).includes(p))
    }
    return out
  } catch {
    return {}
  }
}

export async function setProductPlatforms(map: Record<string, string[]>): Promise<
  Record<string, string[]>
> {
  const clean: Record<string, string[]> = {}
  for (const [product, list] of Object.entries(map ?? {})) {
    if (!isProduct(product) || !Array.isArray(list)) continue
    const platforms = Array.from(
      new Set(
        list
          .map((x) => String(x))
          .filter((p) => (CLICK_PLATFORMS as readonly string[]).includes(p))
      )
    )
    // Every platform ticked is the same as no restriction. Stored as absent so
    // the default and the "all of them" case cannot drift apart, and so adding
    // a new platform later does not silently exclude it from every product.
    if (platforms.length === CLICK_PLATFORMS.length) continue
    clean[product] = platforms
  }
  await setAppState(PRODUCT_PLATFORMS_KEY, JSON.stringify(clean))
  return getProductPlatforms()
}

/**
 * The active products allowed on ONE platform, in their configured order.
 *
 * The order matters: serveCommentForUrl picks fairly among whatever this
 * returns, so silently reordering would change which product leads a video.
 */
export async function activeProductsForPlatform(platform: string): Promise<string[]> {
  const [active, byProduct] = await Promise.all([
    getActiveCommentProducts().catch(() => [] as string[]),
    getProductPlatforms().catch(() => ({}) as Record<string, string[]>),
  ])
  const p = String(platform ?? '')
  return active.filter((product) => {
    const allowed = byProduct[product]
    // Absent = everywhere. Present = exactly these, empty included.
    return allowed === undefined || allowed.includes(p)
  })
}

// Admin approves a user's pending pay (does NOT reset counters). The user then
// sees "(Approved)" instead of "(Unapproved)".
export async function approveUserPay(userId: string): Promise<void> {
  await ensureAdminTables()
  // Snapshot the total being approved; earnings submitted later stay unapproved.
  const pending = await getUserPendingPayments(userId)
  await pool.query(
    `INSERT INTO user_pay_status (user_id, approved_at, approved_amount) VALUES ($1, now(), $2)
     ON CONFLICT (user_id) DO UPDATE SET approved_at = now(), approved_amount = $2`,
    [userId, pending.total]
  )
}

// Inverse of approveUserPay (used by undo).
export async function unapproveUserPay(userId: string): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    'UPDATE user_pay_status SET approved_at = NULL, approved_amount = NULL WHERE user_id = $1',
    [userId]
  )
}

// Permanently delete a user and all of their data (admin action). Best-effort
// deletes the user's uploaded blobs (screenshots + videos) too. Broadcast admin
// messages are kept; only messages targeted at this user are removed.
/**
 * A blocked user being deleted is blocked FOR GOOD.
 *
 * The block row outlives the delete (it is keyed by email, bank and TikTok, not
 * only by the user id), but a 'bank' or 'tiktok' block is one the person can
 * clear themselves by entering a new value — so a deleted, blocked person could
 * sign in with the same Google account, fix one field and be back. Deleting
 * someone who is blocked means they are not coming back: the block becomes
 * 'forever' and records every identifier they had, so the same email, bank
 * account or TikTok profile is refused at sign-in and at registration.
 *
 * Read before anything is deleted, since the profile is what holds the bank
 * account and the TikTok link. Returns whether a block was sealed.
 */
async function sealBlockOnDelete(userId: string): Promise<boolean> {
  await ensureBlockedUserTable()
  const [info, profile] = await Promise.all([
    getUserNameEmail(userId).catch(() => null),
    getUserProfile(userId).catch(() => null),
  ])
  const email = (info?.email || '').trim().toLowerCase() || null
  const { rowCount } = await pool.query(
    `UPDATE blocked_user
        SET reason      = 'forever',
            email       = COALESCE(email, $2),
            bank_norm   = COALESCE($3, bank_norm),
            tiktok_norm = COALESCE($4, tiktok_norm)
      WHERE user_id = $1 OR (email IS NOT NULL AND email = $2)`,
    [userId, email, normalizeBank(profile?.bank_account), normalizeProfileUrl(profile?.tiktok_url)]
  )
  return (rowCount ?? 0) > 0
}

export async function deleteUser(userId: string): Promise<void> {
  await Promise.all([ensureAdminTables(), ensurePromoTables()])
  // First, while their profile still exists.
  await sealBlockOnDelete(userId)

  // Collect the user's uploaded blob URLs before removing the rows.
  let blobUrls: string[] = []
  try {
    const [shots, vids] = await Promise.all([
      pool.query<{ blob_url: string }>('SELECT blob_url FROM comment_screenshot WHERE user_id = $1', [userId]),
      pool.query<{ url: string }>('SELECT url FROM video_submission WHERE user_id = $1', [userId]),
    ])
    blobUrls = [...shots.rows.map((r) => r.blob_url), ...vids.rows.map((r) => r.url)].filter(Boolean)
  } catch {
    /* ignore — blob cleanup is best-effort */
  }

  const userTables = [
    'clicked_link', 'user_profile', 'user_login_day', 'user_reset', 'user_product',
    'video_access', 'video_submission', 'message_read', 'message_reply',
    'commented_submission', 'comment_screenshot', 'comment_pay_marker',
    'user_pay_status', 'app_token', 'promo_download', 'promo_link', 'promo_account',
  ]
  // Keyed by reply, not by user, so it cannot ride along in the loop below —
  // and left behind it would mark a future reply as already dealt with.
  await pool
    .query(
      `DELETE FROM admin_reply_read WHERE reply_id IN
         (SELECT id FROM message_reply WHERE user_id = $1)`,
      [userId]
    )
    .catch(() => {})
  for (const t of userTables) {
    await pool.query(`DELETE FROM ${t} WHERE user_id = $1`, [userId]).catch(() => {})
  }
  // Messages targeted at this user (keep broadcasts, target_user_id IS NULL).
  await pool.query('DELETE FROM admin_message WHERE target_user_id = $1', [userId]).catch(() => {})
  // Better Auth tables — remove sessions/accounts before the user row.
  await pool.query('DELETE FROM session WHERE "userId" = $1', [userId]).catch(() => {})
  await pool.query('DELETE FROM account WHERE "userId" = $1', [userId]).catch(() => {})
  await pool.query('DELETE FROM "user" WHERE id = $1', [userId])

  // Best-effort: delete the user's uploaded blobs so they don't linger.
  for (const url of blobUrls) {
    await del(url).catch(() => {})
  }
}

// Everything needed to reverse a markUserPaid.
export interface MarkPaidUndo {
  /** This payment's pay_log row, removed by the undo. */
  payLogId?: number
  videoIds: number[]
  promoIds: number[]
  /** The "you have been paid" message sent with this payment, so undo can
   *  withdraw it — telling someone they were paid and then silently reversing
   *  it would be worse than never telling them. */
  messageId?: number
  prevMarkerPaidAt: string | null
  /** The referral marker before this payment. Optional so an undo descriptor
   *  recorded before commissions existed still reverses everything it knew
   *  about, instead of failing on a field it has never heard of. */
  prevReferralPaidAt?: string | null
  prevStatus: {
    approved_at: string | null
    approved_amount: number | null
    last_paid_amount: number | null
    last_paid_at: string | null
    paid_ack: boolean
  } | null
}

// Admin marks a user paid: reset all pending counters and record the paid
// amount so the user sees it once on next login. Returns the amount paid plus
// an undo descriptor capturing exactly what changed.
// ── PAYMENT LOG: every "Mark paid", for the admin's "last 10 payment days" ──
//
// user_pay_status keeps only a worker's LAST payment, so nothing could say what
// was paid out on a given day. Every payment is now a row here; undoing it
// deletes the row. The payments made before the log existed are read back once
// from the snapshot the dashboard saves just before each payment (its
// pendingTotal), so the history does not start empty.

/** The timezone payment days are counted in. */
const PAY_DAY_TZ = 'Africa/Addis_Ababa'
/** A snapshot total above this is not a real payment (one test row holds 1.3 billion). */
const PAY_BACKFILL_MAX = 100_000

let payLogReady: Promise<void> | null = null
function ensurePayLog(): Promise<void> {
  if (!payLogReady) {
    payLogReady = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS pay_log (
          id       BIGSERIAL PRIMARY KEY,
          user_id  TEXT NOT NULL,
          amount   NUMERIC NOT NULL,
          paid_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
          source   TEXT NOT NULL DEFAULT 'paid'
        );
        CREATE INDEX IF NOT EXISTS pay_log_paid_at ON pay_log (paid_at DESC);
        -- What the payment was for, by genre (apportionPayByGenre), recorded
        -- when it is made. Null on payments made before this existed.
        ALTER TABLE pay_log ADD COLUMN IF NOT EXISTS by_genre JSONB;
      `)
      // The backfill, once: snapshots older than the first logged payment.
      await ensureSnapshotTable()
      await pool.query(
        `INSERT INTO pay_log (user_id, amount, paid_at, source)
         SELECT s.user_id, (s.snapshot->>'pendingTotal')::numeric, s.created_at, 'snapshot'
           FROM user_snapshot s
          WHERE NOT EXISTS (SELECT 1 FROM pay_log WHERE source = 'snapshot')
            AND jsonb_typeof(s.snapshot->'pendingTotal') = 'number'
            AND (s.snapshot->>'pendingTotal')::numeric > 0
            AND (s.snapshot->>'pendingTotal')::numeric <= $1
            AND s.created_at < COALESCE((SELECT min(paid_at) FROM pay_log WHERE source = 'paid'), now())`,
        [PAY_BACKFILL_MAX]
      )
    })().catch((e) => {
      payLogReady = null
      throw e
    })
  }
  return payLogReady
}

export interface PayDay {
  /** YYYY-MM-DD, Addis Ababa time. */
  day: string
  /** Birr paid out that day. */
  total: number
  /** How many workers were paid. */
  workers: number
  payments: number
  /** Who, and how much, biggest first. */
  people: { name: string; amount: number }[]
  /**
   * Birr paid that day BY GENRE (apportioned — see apportionPayByGenre).
   * 'other' is pay that belongs to no genre (videos, reposts); 'unsplit' is a
   * payment nothing was left to split it by.
   */
  byGenre: Record<string, number>
  /** Some of the day's split was rebuilt from the pre-payment snapshot
   *  (payments made before the split was recorded), so it is approximate. */
  estimated: boolean
}

/**
 * One payment's birr divided between genres, the way the pay card divides it:
 * the comment pay in proportion to the worker's own links per genre over the
 * same window, the referral commission in proportion to their members' links,
 * and the rest (videos, reposts — work with no genre) as 'other'. A part with
 * no links to divide it by stays 'unsplit' rather than being guessed.
 */
export function apportionPayByGenre(
  parts: { comments: number; referrals: number; total: number },
  w: { own?: Record<string, number>; referral?: Record<string, number> } | null | undefined
): Record<string, number> {
  const out: Record<string, number> = {}
  const add = (k: string, v: number) => { if (v > 0) out[k] = (out[k] ?? 0) + v }
  const split = (amount: number, weights: Record<string, number> = {}) => {
    const t = Object.values(weights).reduce((a, b) => a + (Number(b) || 0), 0)
    if (amount <= 0) return
    if (t <= 0) return add('unsplit', amount)
    for (const [g, n] of Object.entries(weights)) add(g === '(none)' ? 'unsplit' : g, (amount * (Number(n) || 0)) / t)
  }
  split(parts.comments, w?.own)
  split(parts.referrals, w?.referral)
  add('other', parts.total - Math.max(0, parts.comments) - Math.max(0, parts.referrals))
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] * 100) / 100
  return out
}

/**
 * The first click on a product outside the humanizer genre: cocodly, 2026-10-17
 * 13:22 UTC (measured from clicked_link; tintfolio was clicked earlier but was a
 * humanizer product then). A payment made before it can only have been for
 * humanizer work — which matters because the snapshots of those payments
 * predate the per-genre link counts and could otherwise not be split at all.
 */
const ONLY_HUMANIZER_BEFORE = Date.parse('2026-10-17T13:22:11Z')

/** The last `n` days on which any payment was made, newest first. */
export async function getRecentPayDays(n = 10): Promise<PayDay[]> {
  await ensurePayLog()
  await ensureSnapshotTable()
  // One row PER PAYMENT, with its recorded split — or, for payments made
  // before the split was recorded, the snapshot saved just before it (Mark
  // paid saves one a moment earlier; the backfilled rows ARE snapshots).
  const { rows } = await pool.query<{
    day: string; user_id: string; name: string | null; amount: string; paid_at: Date
    by_genre: Record<string, number> | null
    w_own: Record<string, number> | null; w_ref: Record<string, number> | null
  }>(
    `WITH d AS (
       SELECT DISTINCT (paid_at AT TIME ZONE $2)::date AS day FROM pay_log ORDER BY 1 DESC LIMIT $1
     )
     SELECT (l.paid_at AT TIME ZONE $2)::date::text AS day, l.user_id,
            COALESCE(NULLIF(u.name, ''), u.email) AS name,
            l.amount::text AS amount, l.paid_at, l.by_genre,
            s.snapshot->'payClicksByGenre' AS w_own,
            s.snapshot->'referralClicksByGenre' AS w_ref
       FROM pay_log l
       JOIN d ON d.day = (l.paid_at AT TIME ZONE $2)::date
       LEFT JOIN "user" u ON u.id = l.user_id
       LEFT JOIN LATERAL (
         SELECT snapshot FROM user_snapshot
          WHERE l.by_genre IS NULL AND user_id = l.user_id
            AND created_at BETWEEN l.paid_at - interval '15 minutes' AND l.paid_at + interval '1 minute'
          ORDER BY created_at DESC LIMIT 1
       ) s ON true`,
    [n, PAY_DAY_TZ]
  )
  const byDay = new Map<string, PayDay & { who: Map<string, { name: string; amount: number }> }>()
  for (const r of rows) {
    const d = byDay.get(r.day) ?? {
      day: r.day, total: 0, workers: 0, payments: 0, people: [],
      byGenre: {} as Record<string, number>, estimated: false, who: new Map(),
    }
    const amt = Math.round(Number(r.amount) * 100) / 100
    d.total += amt
    d.payments += 1
    const p = d.who.get(r.user_id) ?? { name: r.name ?? r.user_id.slice(0, 8), amount: 0 }
    p.amount += amt
    d.who.set(r.user_id, p)
    let split = r.by_genre
    if (!split) {
      if (new Date(r.paid_at).getTime() < ONLY_HUMANIZER_BEFORE && !Object.keys(r.w_own ?? {}).length) {
        // Before any other genre was served there was nothing else it could
        // have been for — exact, not an estimate.
        split = { humanizer: amt }
      } else {
        // Rebuilt: no comment/referral breakdown was kept, so the whole amount
        // is divided by the worker's own links (comment pay is nearly all of it).
        split = apportionPayByGenre(
          { comments: amt, referrals: 0, total: amt },
          { own: { ...(r.w_own ?? {}) } }
        )
        d.estimated = true
      }
    }
    for (const [g, v] of Object.entries(split)) d.byGenre[g] = (d.byGenre[g] ?? 0) + Number(v || 0)
    byDay.set(r.day, d)
  }
  return Array.from(byDay.values())
    .map(({ who, ...d }) => ({
      ...d,
      total: Math.round(d.total * 100) / 100,
      workers: who.size,
      people: Array.from(who.values())
        .map((p) => ({ ...p, amount: Math.round(p.amount * 100) / 100 }))
        .sort((a, b) => b.amount - a.amount),
      byGenre: Object.fromEntries(
        Object.entries(d.byGenre).map(([g, v]) => [g, Math.round(v * 100) / 100]).filter(([, v]) => Number(v) > 0)
      ),
    }))
    .sort((a, b) => b.day.localeCompare(a.day))
}

export async function markUserPaid(userId: string): Promise<{ amount: number; undo: MarkPaidUndo }> {
  await Promise.all([ensureAdminTables(), ensurePromoTables()])
  const pending = await getUserPendingPayments(userId) // amount BEFORE resetting
  const amount = pending.total
  // WHAT IT IS FOR, BY GENRE — measured now, before the markers below move the
  // window the weights are read over. Never allowed to fail the payment.
  const byGenre = await getResetAt()
    .then((resetAt) => getPayGenreWeights(resetAt))
    .then((w) => apportionPayByGenre(
      { comments: pending.comments.birr, referrals: pending.referrals.birr, total: amount },
      w[userId]
    ))
    .catch(() => null)

  // Capture prior state so undo can restore it exactly.
  const mk = await pool.query<{ paid_at: Date }>(
    'SELECT paid_at FROM comment_pay_marker WHERE user_id = $1',
    [userId]
  )
  const prevMarkerPaidAt = mk.rows[0]?.paid_at ? new Date(mk.rows[0].paid_at).toISOString() : null
  const rmk = await pool.query<{ paid_at: Date }>(
    'SELECT paid_at FROM referral_pay_marker WHERE user_id = $1',
    [userId]
  )
  const prevReferralPaidAt = rmk.rows[0]?.paid_at
    ? new Date(rmk.rows[0].paid_at).toISOString()
    : null
  const st = await pool.query<{
    approved_at: Date | null
    approved_amount: string | null
    last_paid_amount: string | null
    last_paid_at: Date | null
    paid_ack: boolean
  }>('SELECT approved_at, approved_amount, last_paid_amount, last_paid_at, paid_ack FROM user_pay_status WHERE user_id = $1', [userId])
  const s = st.rows[0]
  const prevStatus = s
    ? {
        approved_at: s.approved_at ? new Date(s.approved_at).toISOString() : null,
        approved_amount: s.approved_amount != null ? Number(s.approved_amount) : null,
        last_paid_amount: s.last_paid_amount != null ? Number(s.last_paid_amount) : null,
        last_paid_at: s.last_paid_at ? new Date(s.last_paid_at).toISOString() : null,
        paid_ack: s.paid_ack,
      }
    : null

  const v = await pool.query<{ id: number }>(
    'UPDATE video_submission SET paid = true WHERE user_id = $1 AND paid = false RETURNING id',
    [userId]
  )
  const p = await pool.query<{ id: number }>(
    'UPDATE promo_link SET paid = true WHERE user_id = $1 AND paid = false RETURNING id',
    [userId]
  )
  await pool.query(
    `INSERT INTO comment_pay_marker (user_id, paid_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET paid_at = now()`,
    [userId]
  )
  // The commission was part of `amount`, so it has to be cleared by the same
  // payment. Its own marker: clearing it through comment_pay_marker would mean
  // paying a worker also wiped the commission owed to whoever referred them.
  await pool.query(
    `INSERT INTO referral_pay_marker (user_id, paid_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET paid_at = now()`,
    [userId]
  )
  await pool.query(
    `INSERT INTO user_pay_status (user_id, last_paid_amount, last_paid_at, paid_ack, approved_at, approved_amount)
     VALUES ($1, $2, now(), false, NULL, NULL)
     ON CONFLICT (user_id) DO UPDATE SET
       last_paid_amount = $2, last_paid_at = now(), paid_ack = false, approved_at = NULL, approved_amount = NULL`,
    [userId, amount]
  )
  // The payment log. Never allowed to fail the payment itself.
  const logged = await ensurePayLog()
    .then(() =>
      pool.query<{ id: string }>(
        'INSERT INTO pay_log (user_id, amount, by_genre) VALUES ($1, $2, $3) RETURNING id',
        [userId, amount, byGenre ? JSON.stringify(byGenre) : null]
      )
    )
    .then((r) => Number(r.rows[0]?.id ?? 0))
    .catch(() => 0)
  return {
    amount,
    undo: {
      payLogId: logged || undefined,
      videoIds: v.rows.map((r) => r.id),
      promoIds: p.rows.map((r) => r.id),
      prevMarkerPaidAt,
      prevReferralPaidAt,
      prevStatus,
    },
  }
}

// Reverse a markUserPaid using its undo descriptor.
export async function undoMarkPaid(userId: string, u: MarkPaidUndo): Promise<void> {
  await Promise.all([ensureAdminTables(), ensurePromoTables()])
  if (u.payLogId) {
    await ensurePayLog()
      .then(() => pool.query('DELETE FROM pay_log WHERE id = $1 AND user_id = $2', [u.payLogId, userId]))
      .catch(() => {})
  }
  if (u.videoIds.length) {
    await pool.query('UPDATE video_submission SET paid = false WHERE id = ANY($1::bigint[])', [u.videoIds])
  }
  if (u.promoIds.length) {
    await pool.query('UPDATE promo_link SET paid = false WHERE id = ANY($1::bigint[])', [u.promoIds])
  }
  if (u.prevMarkerPaidAt) {
    await pool.query(
      `INSERT INTO comment_pay_marker (user_id, paid_at) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET paid_at = $2`,
      [userId, u.prevMarkerPaidAt]
    )
  } else {
    await pool.query('DELETE FROM comment_pay_marker WHERE user_id = $1', [userId])
  }
  // Only touched when the descriptor carries the field. An undo recorded before
  // commissions existed says nothing about the referral marker, and `undefined`
  // must not be read as "there was none" — that would hand the referrer their
  // whole history again.
  if (u.prevReferralPaidAt !== undefined) {
    if (u.prevReferralPaidAt) {
      await pool.query(
        `INSERT INTO referral_pay_marker (user_id, paid_at) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET paid_at = $2`,
        [userId, u.prevReferralPaidAt]
      )
    } else {
      await pool.query('DELETE FROM referral_pay_marker WHERE user_id = $1', [userId])
    }
  }
  if (u.prevStatus) {
    await pool.query(
      `INSERT INTO user_pay_status (user_id, approved_at, approved_amount, last_paid_amount, last_paid_at, paid_ack)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (user_id) DO UPDATE SET
         approved_at = $2, approved_amount = $3, last_paid_amount = $4, last_paid_at = $5, paid_ack = $6`,
      [userId, u.prevStatus.approved_at, u.prevStatus.approved_amount, u.prevStatus.last_paid_amount, u.prevStatus.last_paid_at, u.prevStatus.paid_ack]
    )
  } else {
    await pool.query('DELETE FROM user_pay_status WHERE user_id = $1', [userId])
  }
}

// Returns the amount the user was just paid, exactly once (the first call after
// a payout), then marks it acknowledged so it isn't shown again.
export async function consumePayNotice(userId: string): Promise<number | null> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ last_paid_amount: string | null }>(
    `UPDATE user_pay_status SET paid_ack = true
      WHERE user_id = $1 AND paid_ack = false AND last_paid_amount IS NOT NULL
      RETURNING last_paid_amount`,
    [userId]
  )
  const amt = rows[0]?.last_paid_amount
  return amt != null ? Number(amt) : null
}

// Per-user pending pay for the admin dashboard, in one batched pass.
export async function getAllPendingPay(): Promise<Record<string, PendingPayments>> {
  await Promise.all([ensureAdminTables(), ensurePromoTables()])
  const resetAt = await getResetAt()
  const [commented, video, promo, accounts, status, referrals] = await Promise.all([
    pool.query<{ user_id: string; n: number; pay: number; reddit: number }>(
      `SELECT cs.user_id, COALESCE(SUM(cs.count), 0)::float8 AS n,
              COALESCE(SUM(cs.count * ${commentPayRateSql('cs.platform')}), 0)::float8 AS pay,
              COALESCE(SUM(cs.count) FILTER (WHERE cs.platform = 'reddit'), 0)::float8 AS reddit
         FROM commented_submission cs
         LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         LEFT JOIN comment_pay_marker cpm ON cpm.user_id = cs.user_id
        WHERE cs.submitted_at >= GREATEST(
                $1::timestamptz,
                COALESCE(ur.reset_at, $1::timestamptz),
                COALESCE(cpm.paid_at, $1::timestamptz))
        GROUP BY cs.user_id`,
      [resetAt]
    ),
    pool.query<{ user_id: string; n: number }>(
      `SELECT user_id, COUNT(*)::int AS n FROM video_submission WHERE paid = false AND status = 'approved' GROUP BY user_id`
    ),
    pool.query<{ user_id: string; n: number }>(
      `SELECT user_id, COUNT(*)::int AS n FROM promo_link WHERE paid = false GROUP BY user_id`
    ),
    pool.query<{ user_id: string; ok: number; waiting: number }>(
      `SELECT user_id,
              COUNT(*) FILTER (WHERE status = 'approved' AND paid = false)::int AS ok,
              COUNT(*) FILTER (WHERE status = 'pending')::int                  AS waiting
         FROM account_submission GROUP BY user_id`
    ),
    pool.query<{ user_id: string; approved_at: Date | null; approved_amount: string | null }>(
      `SELECT user_id, approved_at, approved_amount FROM user_pay_status`
    ),
    // Commission per REFERRER. Note which markers appear and which do not: the
    // worker's own reset counts (their work is void for everyone), the
    // referrer's payout counts (it is what clears this), and the worker's
    // comment_pay_marker deliberately does NOT — paying a worker must not wipe
    // the commission owed to whoever brought them in.
    getAllReferralEarnings().catch(() => ({}) as Record<string, ReferralEarnings>),
  ])
  const out: Record<string, PendingPayments> = {}
  const ensure = (uid: string): PendingPayments =>
    (out[uid] ??= {
      comments: { count: 0, birr: 0 },
      video: { count: 0, birr: 0 },
      promo: { count: 0, birr: 0 },
      accounts: { count: 0, birr: 0 },
      referrals: { count: 0, birr: 0 },
      accountsAwaiting: { count: 0, birr: 0 },
      total: 0,
      approved: false,
      approvedBirr: 0,
      unapprovedBirr: 0,
    })
  for (const r of commented.rows) ensure(r.user_id).comments = { count: r.n, birr: r.pay, reddit: r.reddit }
  for (const r of video.rows) ensure(r.user_id).video = { count: r.n, birr: r.n * VIDEO_PAYMENT_BIRR }
  for (const r of promo.rows) ensure(r.user_id).promo = { count: r.n, birr: r.n * PROMO_PAY_BIRR }
  for (const r of accounts.rows) {
    const p = ensure(r.user_id)
    p.accounts = { count: r.ok, birr: r.ok * ACCOUNT_PAY_BIRR }
    p.accountsAwaiting = { count: r.waiting, birr: r.waiting * ACCOUNT_PAY_BIRR }
  }
  for (const [uid, e] of Object.entries(referrals)) {
    ensure(uid).referrals = { count: e.comments, birr: e.birr }
  }
  const snapshots: Record<string, number | null> = {}
  for (const r of status.rows) {
    if (r.approved_at) ensure(r.user_id).approved = true
    snapshots[r.user_id] = r.approved_amount != null ? Number(r.approved_amount) : null
  }
  for (const uid of Object.keys(out)) {
    const p = out[uid]
    // Same rule as getUserPendingPayments, both halves of it: awaiting-validation
    // mailboxes are not payable, and VALIDATED ones are not in this total either
    // — they are paid on the Email tasks page.
    p.total = p.comments.birr + p.video.birr + p.promo.birr + p.referrals.birr
    p.approvedBirr = p.approved ? Math.min(snapshots[uid] ?? 0, p.total) : 0
    p.unapprovedBirr = Math.max(0, p.total - p.approvedBirr) + p.accountsAwaiting.birr
  }
  return out
}

// ── Promo download daily limit ───────────────────────────────────────────────
// How many videos the user has downloaded today, plus when the quota resets.
export async function getPromoDownloadInfo(
  userId: string
): Promise<{ usedToday: boolean; nextResetMs: number }> {
  await ensurePromoTables()
  const { rows } = await pool.query<{ n: number; next_ms: string }>(
    `SELECT
       (SELECT COUNT(*) FROM promo_download
          WHERE user_id = $1 AND downloaded_at >= date_trunc('day', now()))::int AS n,
       (extract(epoch from (date_trunc('day', now()) + interval '1 day')) * 1000)::bigint::text AS next_ms`,
    [userId]
  )
  return {
    usedToday: (rows[0]?.n ?? 0) >= PROMO_DOWNLOAD_DAILY_LIMIT,
    nextResetMs: Number(rows[0]?.next_ms ?? 0),
  }
}

// True if the user has already downloaded this specific video (re-downloads are
// always allowed and don't consume the daily quota).
export async function hasDownloadedVideo(userId: string, videoId: number): Promise<boolean> {
  await ensurePromoTables()
  const { rows } = await pool.query(
    'SELECT 1 FROM promo_download WHERE user_id = $1 AND video_id = $2',
    [userId, videoId]
  )
  return rows.length > 0
}

export async function countPromoDownloadsToday(userId: string): Promise<number> {
  await ensurePromoTables()
  const { rows } = await pool.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM promo_download
      WHERE user_id = $1 AND downloaded_at >= date_trunc('day', now())`,
    [userId]
  )
  return rows[0]?.n ?? 0
}

// Admin: all stored promo captions, keyed by product (for display).
export async function getAllGeneratedPromo(): Promise<
  Record<string, { titles: string[]; extraTags: string[]; generatedAt: string | null }>
> {
  await ensurePromoGenTable()
  const { rows } = await pool.query<{
    product: string
    titles: string[]
    extra_tags: string[]
    generated_at: Date | null
  }>('SELECT product, titles, extra_tags, generated_at FROM generated_promo')
  const out: Record<string, { titles: string[]; extraTags: string[]; generatedAt: string | null }> = {}
  for (const r of rows) {
    out[r.product] = {
      titles: Array.isArray(r.titles) ? r.titles : [],
      extraTags: Array.isArray(r.extra_tags) ? r.extra_tags : [],
      generatedAt: r.generated_at ? new Date(r.generated_at).toISOString() : null,
    }
  }
  return out
}

// The reset: move the "since last reset" window to now. Click history is NOT
// deleted (it's needed to keep already-opened links hidden) — the metrics just
// count from this new point, so all totals show as 0 again.
// Delete a set of screenshots (Blob files + DB rows). Blob deletion is
// best-effort so a reset never fails just because a file couldn't be removed.
async function deleteScreenshots(where: string, params: unknown[]): Promise<void> {
  const { rows } = await pool.query<{ blob_url: string }>(
    `SELECT blob_url FROM comment_screenshot ${where}`,
    params
  )
  const urls = rows.map((r) => r.blob_url).filter(Boolean)
  if (urls.length) {
    try {
      await del(urls)
    } catch {
      /* ignore blob-deletion errors */
    }
  }
  await pool.query(`DELETE FROM comment_screenshot ${where}`, params)
}

// Returns the previous global reset_at (ISO) so an undo can restore it. Deleted
// screenshots are NOT restorable.
export async function resetAllData(): Promise<string> {
  await ensureAdminTables()
  const prev = await pool.query<{ reset_at: Date }>('SELECT reset_at FROM app_state WHERE id = 1')
  const prevIso = prev.rows[0]?.reset_at ? new Date(prev.rows[0].reset_at).toISOString() : new Date(0).toISOString()
  await pool.query('UPDATE app_state SET reset_at = now() WHERE id = 1')
  // Reset wipes every user's uploaded screenshots from the backend.
  await deleteScreenshots('', [])
  return prevIso
}

export async function restoreGlobalReset(prevIso: string): Promise<void> {
  await ensureAdminTables()
  await pool.query('UPDATE app_state SET reset_at = $1 WHERE id = 1', [prevIso])
}

// Reset a single user: their "since reset" window moves to now, independent of
// the global reset. Effective window = the later of the global and per-user reset.
// Also deletes that user's uploaded screenshots (Blob files + DB rows).
// Returns the previous per-user reset_at (ISO) or null if none, for undo.
export async function resetUserData(userId: string): Promise<string | null> {
  await ensureAdminTables()
  const prev = await pool.query<{ reset_at: Date }>(
    'SELECT reset_at FROM user_reset WHERE user_id = $1',
    [userId]
  )
  const prevIso = prev.rows[0]?.reset_at ? new Date(prev.rows[0].reset_at).toISOString() : null
  await pool.query(
    `INSERT INTO user_reset (user_id, reset_at) VALUES ($1, now())
     ON CONFLICT (user_id) DO UPDATE SET reset_at = now()`,
    [userId]
  )
  await deleteScreenshots('WHERE user_id = $1', [userId])
  return prevIso
}

export async function restoreUserReset(userId: string, prevIso: string | null): Promise<void> {
  await ensureAdminTables()
  if (prevIso) {
    await pool.query(
      `INSERT INTO user_reset (user_id, reset_at) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET reset_at = $2`,
      [userId, prevIso]
    )
  } else {
    await pool.query('DELETE FROM user_reset WHERE user_id = $1', [userId])
  }
}

export async function recordLoginDay(userId: string): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    `INSERT INTO user_login_day (user_id, day) VALUES ($1, current_date)
     ON CONFLICT (user_id, day) DO NOTHING`,
    [userId]
  )
}

// True if the user has any login-day record (call BEFORE recordLoginDay to tell
// whether this is their very first login).
export async function hasAnyLoginDay(userId: string): Promise<boolean> {
  await ensureAdminTables()
  const { rows } = await pool.query('SELECT 1 FROM user_login_day WHERE user_id = $1 LIMIT 1', [userId])
  return rows.length > 0
}

// The product a user is assigned to advertise (null if unassigned).
export async function getUserProduct(userId: string): Promise<string | null> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ product: string }>(
    'SELECT product FROM user_product WHERE user_id = $1',
    [userId]
  )
  return rows[0]?.product ?? null
}

export async function setUserProduct(userId: string, product: string): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    `INSERT INTO user_product (user_id, product, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (user_id) DO UPDATE SET product = EXCLUDED.product, updated_at = now()`,
    [userId, product]
  )
}

// Clear a user's product assignment (used when undoing the first assignment).
export async function clearUserProduct(userId: string): Promise<void> {
  await ensureAdminTables()
  await pool.query('DELETE FROM user_product WHERE user_id = $1', [userId])
}

// ── Video task (request access → admin approval → upload → download) ─────────

export type VideoStatus = 'pending' | 'approved' | 'rejected'

export interface VideoSubmission {
  id: number
  url: string
  filename: string | null
  size: number
  paid: boolean
  status: VideoStatus
  reject_reason: string | null
  uploaded_at: string
}

export async function getVideoAccess(userId: string): Promise<VideoStatus | null> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ status: string }>(
    'SELECT status FROM video_access WHERE user_id = $1',
    [userId]
  )
  return (rows[0]?.status as VideoStatus) ?? null
}

// User asks for permission. Never downgrades an already-approved user.
export async function requestVideoAccess(userId: string): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    `INSERT INTO video_access (user_id, status) VALUES ($1, 'pending')
     ON CONFLICT (user_id) DO UPDATE SET status = 'pending', requested_at = now(), decided_at = NULL
     WHERE video_access.status <> 'approved'`,
    [userId]
  )
}

// Admin approves/rejects.
export async function setVideoAccess(userId: string, status: VideoStatus): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    `INSERT INTO video_access (user_id, status, decided_at) VALUES ($1, $2, now())
     ON CONFLICT (user_id) DO UPDATE SET status = $2, decided_at = now()`,
    [userId, status]
  )
}

export async function addVideoSubmission(
  userId: string,
  url: string,
  filename: string | null,
  size: number
): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    'INSERT INTO video_submission (user_id, url, filename, size) VALUES ($1, $2, $3, $4)',
    [userId, url, filename, size]
  )
}

export async function getVideoSubmissions(userId: string): Promise<VideoSubmission[]> {
  await ensureAdminTables()
  const { rows } = await pool.query<{
    id: string
    url: string
    filename: string | null
    size: string | null
    paid: boolean
    status: string
    reject_reason: string | null
    uploaded_at: string
  }>(
    `SELECT id, url, filename, size, paid, status, reject_reason, uploaded_at::text AS uploaded_at
     FROM video_submission WHERE user_id = $1 ORDER BY uploaded_at DESC`,
    [userId]
  )
  return rows.map((r) => ({
    id: Number(r.id),
    url: r.url,
    filename: r.filename,
    size: Number(r.size ?? 0),
    paid: r.paid,
    status: (r.status as VideoStatus) ?? 'pending',
    reject_reason: r.reject_reason,
    uploaded_at: r.uploaded_at,
  }))
}

export async function setVideoPaid(id: number, paid: boolean): Promise<void> {
  await ensureAdminTables()
  await pool.query('UPDATE video_submission SET paid = $2 WHERE id = $1', [id, paid])
}

// Admin accept/reject a single submission. On reject with a reason, notify the
// user via an admin message. Returns the submission's owner + filename.
export async function setVideoSubmissionStatus(
  id: number,
  status: VideoStatus,
  reason: string | null
): Promise<{ userId: string; filename: string | null } | null> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ user_id: string; filename: string | null }>(
    `UPDATE video_submission
     SET status = $2, reject_reason = $3
     WHERE id = $1
     RETURNING user_id, filename`,
    [id, status, status === 'rejected' ? reason : null]
  )
  const r = rows[0]
  if (!r) return null
  return { userId: r.user_id, filename: r.filename }
}

// ── Admin → user messages ────────────────────────────────────────────────────

export interface UserMessage {
  id: number
  body: string
  created_at: string
}

// targetUserId null = broadcast to every user.
export async function addAdminMessage(
  targetUserId: string | null,
  body: string
): Promise<number> {
  await ensureAdminTables()
  // Returns the row id so a caller that sends a message as part of a reversible
  // action (marking a payment) can withdraw it again on undo.
  const { rows } = await pool.query<{ id: string }>(
    'INSERT INTO admin_message (target_user_id, body) VALUES ($1, $2) RETURNING id',
    [targetUserId, body]
  )
  return Number(rows[0]?.id ?? 0)
}

// Messages a user hasn't dismissed yet (broadcast or addressed to them).
export async function getUnreadMessages(userId: string): Promise<UserMessage[]> {
  await ensureAdminTables()
  const { rows } = await pool.query<{ id: string; body: string; created_at: string }>(
    `SELECT m.id, m.body, m.created_at::text AS created_at
     FROM admin_message m
     WHERE (m.target_user_id IS NULL OR m.target_user_id = $1)
       AND NOT EXISTS (
         SELECT 1 FROM message_read r WHERE r.message_id = m.id AND r.user_id = $1
       )
     ORDER BY m.created_at DESC`,
    [userId]
  )
  return rows.map((r) => ({ id: Number(r.id), body: r.body, created_at: r.created_at }))
}

export async function markMessageRead(userId: string, messageId: number): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    'INSERT INTO message_read (message_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
    [messageId, userId]
  )
}

// A user replies to an admin message. Only allowed for a message addressed to
// them (or a broadcast).
export async function addMessageReply(
  userId: string,
  messageId: number,
  body: string
): Promise<boolean> {
  await ensureAdminTables()
  const { rows } = await pool.query(
    `SELECT 1 FROM admin_message WHERE id = $1 AND (target_user_id IS NULL OR target_user_id = $2)`,
    [messageId, userId]
  )
  if (rows.length === 0) return false
  await pool.query(
    'INSERT INTO message_reply (message_id, user_id, body) VALUES ($1, $2, $3)',
    [messageId, userId, body]
  )
  return true
}

// Admin: delete a single reply.
export async function deleteMessageReply(replyId: number): Promise<void> {
  await ensureAdminTables()
  await pool.query('DELETE FROM message_reply WHERE id = $1', [replyId])
  // Its read-mark goes with it. Leaving one behind is a row that outlives what
  // it describes, and the only thing it can ever do is mark some future reply
  // as already dealt with.
  await pool.query('DELETE FROM admin_reply_read WHERE reply_id = $1', [replyId])
}

// Admin: delete a message and everything tied to it (replies + read receipts).
export async function deleteAdminMessage(messageId: number): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    `DELETE FROM admin_reply_read WHERE reply_id IN
       (SELECT id FROM message_reply WHERE message_id = $1)`,
    [messageId]
  )
  await pool.query('DELETE FROM message_reply WHERE message_id = $1', [messageId])
  await pool.query('DELETE FROM message_read WHERE message_id = $1', [messageId])
  await pool.query('DELETE FROM admin_message WHERE id = $1', [messageId])
}

/**
 * Set a worker's pending pay to `newTotal` birr, by adjusting their COMMENTS.
 *
 * WHY COMMENTS. Pending pay is not stored; it is counted, from comment reports,
 * videos, reposts and referral commission, each over its own window. The only
 * part that is a plain number of units is the comment count, so the change is
 * written as one more comment report: platform 'adjustment', a count of
 * +N or -N comments, dated now. Everything that counts comments then agrees with
 * it without being taught about edits:
 *
 *   their pending pay      the report is inside their current pay window;
 *   their REFERRER'S pay   commission is 20% of the comment pay of the people
 *                          they referred, counted from the same reports — so
 *                          lowering a worker's pay lowers what their referrer
 *                          earns on them, and raising it raises it;
 *   paying them            the paid-mark moves the window past it, like any
 *                          other report, so an edit is never paid twice.
 *
 * The other parts (videos, reposts, the referral commission this worker earns
 * on OTHER people) are left as they are, so the new total cannot go below them.
 * Comment pay is 0.5 birr a comment, so the total is rounded to the nearest
 * half birr. Returns the comment delta written and the pending pay after it.
 */
export interface PayAdjustment {
  id: number
  beforeBirr: number
  afterBirr: number
  deltaComments: number
  /** The referrer's commission change it caused, in birr (0 when none). */
  referrerDeltaBirr: number
  byEmail: string | null
  at: string
}

let ensuredPayAdj: Promise<unknown> | null = null
function ensurePayAdjustmentTable() {
  ensuredPayAdj ??= pool.query(`
    CREATE TABLE IF NOT EXISTS pay_adjustment (
      id                  BIGSERIAL PRIMARY KEY,
      user_id             TEXT NOT NULL,
      before_birr         NUMERIC NOT NULL,
      after_birr          NUMERIC NOT NULL,
      delta_comments      INT NOT NULL,
      referrer_delta_birr NUMERIC NOT NULL DEFAULT 0,
      by_email            TEXT,
      created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE INDEX IF NOT EXISTS pay_adjustment_user_idx ON pay_adjustment (user_id, created_at DESC);
  `)
  return ensuredPayAdj
}

/**
 * Every pending-pay edit for these users, newest first — what it was, what it
 * became, and who changed it. Kept forever: the edit itself is a comment
 * adjustment that a payout later folds into "paid", so without this log
 * nothing would show that the amount was ever different.
 */
export async function getPayAdjustments(userIds?: string[]): Promise<Record<string, PayAdjustment[]>> {
  await ensurePayAdjustmentTable()
  const { rows } = await pool.query<{
    id: string; user_id: string; before_birr: string; after_birr: string
    delta_comments: number; referrer_delta_birr: string; by_email: string | null; created_at: Date
  }>(
    `SELECT * FROM pay_adjustment
      WHERE ($1::text[] IS NULL OR user_id = ANY($1::text[]))
      ORDER BY created_at DESC`,
    [userIds?.length ? userIds : null]
  )
  const out: Record<string, PayAdjustment[]> = {}
  for (const r of rows) {
    ;(out[r.user_id] ??= []).push({
      id: Number(r.id),
      beforeBirr: Number(r.before_birr),
      afterBirr: Number(r.after_birr),
      deltaComments: r.delta_comments,
      referrerDeltaBirr: Number(r.referrer_delta_birr),
      byEmail: r.by_email,
      at: new Date(r.created_at).toISOString(),
    })
  }
  return out
}

export async function adjustPendingPay(
  userId: string,
  newTotal: number,
  byEmail: string | null = null
): Promise<{ deltaComments: number; before: PendingPayments; after: PendingPayments }> {
  const before = await getUserPendingPayments(userId)
  const floor = before.total - before.comments.birr
  if (!Number.isFinite(newTotal) || newTotal < floor) {
    throw new Error(
      `Pending pay cannot go below ${floor} birr: that much is videos, reposts and referral ` +
        'commission, which are not changed here.'
    )
  }
  const deltaComments = Math.round((newTotal - before.total) / COMMENT_PAY_RATE)
  if (deltaComments !== 0) {
    await addCommentedSubmission(userId, 'adjustment', deltaComments, null)
  }
  const after = await getUserPendingPayments(userId)
  // THE HISTORY: what it was, what it became, and the commission it moved.
  if (deltaComments !== 0) {
    await ensurePayAdjustmentTable()
    const referred = await pool
      .query('SELECT 1 FROM referral WHERE user_id = $1', [userId])
      .then((r) => (r.rowCount ?? 0) > 0)
      .catch(() => false)
    await pool.query(
      `INSERT INTO pay_adjustment (user_id, before_birr, after_birr, delta_comments, referrer_delta_birr, by_email)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, before.total, after.total, deltaComments, referred ? deltaComments * REFERRAL_PAY_RATE : 0, byEmail]
    )
  }
  return { deltaComments, before, after }
}

export async function addCommentedSubmission(
  userId: string,
  platform: string,
  count: number,
  sampleUrl: string | null
): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    'INSERT INTO commented_submission (user_id, platform, count, sample_url) VALUES ($1, $2, $3, $4)',
    [userId, platform, count, sampleUrl]
  )
}

export async function addScreenshot(userId: string, platform: string, blobUrl: string): Promise<void> {
  await ensureAdminTables()
  await pool.query(
    'INSERT INTO comment_screenshot (user_id, platform, blob_url) VALUES ($1, $2, $3)',
    [userId, platform, blobUrl]
  )
}

export interface AdminUserRow {
  id: string
  name: string
  email: string
  image: string | null
  createdAt: string
  product: string | null
  profile: UserProfile | null
  clicksByPlatform: Record<string, number>
  /**
   * The same clicks split by the GENRE of the product stamped on each one.
   *
   * Exact, not estimated: clicked_link.product is frozen at click time, so a
   * click says which genre's video the worker was sent to. Sums to
   * totalClicks, with clicks made before the products had genres landing in
   * '(none)'.
   */
  clicksByGenre: Record<string, number>
  totalClicks: number
  /**
   * WEIGHTS FOR DIVIDING THIS USER'S COMMENT PAY BY GENRE — counts of
   * clicks, not money.
   *
   * Money cannot be measured per genre. commented_submission holds a platform
   * and a count and no product, because the app asks a worker "how many TikTok
   * videos did you comment on" and that is the whole report. So comment pay is
   * APPORTIONED by the mix of links that worker opened inside the same window
   * the pay is counted over — those links are the work the comments were
   * made on, and they are the only product-stamped record of it.
   *
   * The window matters and is not the one clicksByGenre uses: comment pay is
   * floored by GREATEST(global reset, their reset, their last comment payout),
   * so a worker paid twice already must be weighted on the clicks since that
   * payout and not on everything since the reset — otherwise work that is
   * already settled votes on money that is still owed.
   *
   * Empty when they have pay but no clicks in that window; the dashboard then
   * reports their pay as unsplit rather than guessing (3 of 98 workers and 0.1%
   * of the money when this was written).
   */
  payClicksByGenre: Record<string, number>
  /**
   * The same, for referral commission: the clicks of the people THIS user
   * referred, inside the commission window.
   *
   * Their members' mix, not their own. The commission is 20% of those people's
   * comment pay, so it follows the genre THEY worked; a referrer who clicks
   * nothing still earns it. Its window is floored by the REFERRER's payout and
   * nothing else, matching getReferralEarnings — see the long note there
   * for why a member's reset must never enter it.
   */
  referralClicksByGenre: Record<string, number>
  commentedByPlatform: Record<string, number>
  totalCommented: number
  sampleUrls: Record<string, string[]>
  loginDays: string[]
  dailyClicks: { day: string; count: number }[]
  dailyComments: { day: string; count: number }[]
  /**
   * The day this user's counting starts: the later of the global reset and
   * their own, as an ISO date.
   *
   * Sent per user because the two differ. A worker reset individually last
   * Tuesday has a fortnight's totals measured over three days, and dividing
   * their work by the GLOBAL reset would make them look a third as productive
   * as they are.
   */
  countingFrom: string
  screenshots: { platform: string; url: string; uploaded_at: string }[]
  videoStatus: VideoStatus | null
  videoSubmissions: VideoSubmission[]
  promoLinks: { id: number; platform: string; url: string; paid: boolean; submitted_at: string }[]
  replies: { id: number; messageId: number; body: string; created_at: string; toMessage: string | null }[]
  validUntil: string | null // TikTok-comment verification: valid through this date (ISO), or null
  verifyFailed: boolean // a verification ran but did NOT find the account (→ warning)
  blocked: boolean // admin blocked this user from signing in / re-registering
  blockReason: BlockReason | null // why they're blocked (null when not blocked)
  /** True when the nightly presence check blocked them, not a person. */
  blockAuto: boolean
  /**
   * When they last did ANY work — a click, a comment report, a video, a repost,
   * a mailbox — or null if they never have.
   *
   * Not scoped to the reset: this answers "are they still here", which a reset
   * has nothing to say about.
   */
  lastWorkAt: string | null
  lastSnapshotDay: string | null // day of this user's most recent saved past-state
  /** This user's own referral username, so an admin can look one up when a new
   *  worker says who invited them. Null until they have a profile. */
  referralCode: string | null
}

// How many days the admin dashboard's daily-clicks table covers.
export const ADMIN_DAILY_CLICK_DAYS = 7

export interface AdminData {
  resetAt: string
  users: AdminUserRow[]
  /** Links clicked per product SINCE THE RESET — grouped by the product stamped
   *  on each click, so it is unaffected by users being reassigned later. */
  clicksByProduct: Record<string, number>
  /** Clicks per calendar day for the last ADMIN_DAILY_CLICK_DAYS days, all users.
   *  Zero-filled, oldest first, and NOT scoped to the reset (it is a rolling
   *  window). `byProduct` holds the same days split by the click's product. */
  dailyClicks: { day: string; count: number }[]
  /** New accounts per day over the same window (getDailySignups). */
  dailySignups?: SignupDay[]
  dailyClicksByProduct: Record<string, { day: string; count: number }[]>
  /** The same days split by the PLATFORM stamped on each click. Separate
   *  from the product split: one says which product is advertised, the
   *  other which site the work happened on. */
  dailyClicksByPlatform: Record<string, { day: string; count: number }[]>
  /** TikTok, per day of the same window: the DISTINCT links clicked, how many
   *  of them the comment scan has read, and how many it found one of our
   *  products' comments on. */
  dailyTiktokLinks: TiktokDayLinks[]
  /** The same per PRODUCT: TikTok links clicked for it, and how many carry
   *  THAT product's comments (not just any of ours). */
  dailyTiktokLinksByProduct: Record<string, TiktokDayLinks[]>
  autoUpdates: AutoUpdateTimes | null
  /** The last 10 days a payment was made on, newest first. */
  payDays: PayDay[]
}

/** When the automatic comment reads last ran — shown on the daily-clicks table,
 *  since its "with our comments" numbers are only as fresh as those reads. */
export interface AutoUpdateTimes {
  /** The 10-minute served-link check: when the last one finished, and the end
   *  of the window it read (links clicked before this are covered). */
  servedCheckAt: string | null
  servedUpTo: string | null
  servedRunning: boolean
  /** The 6-hour cycle: when the last one started, and when it finished (null
   *  while it is still running). */
  cycleStartedAt: string | null
  cycleFinishedAt: string | null
}

export async function getAutoUpdateTimes(): Promise<AutoUpdateTimes> {
  const ms = (v: string | null) => {
    const n = Number(v)
    return Number.isFinite(n) && n > 0 ? new Date(n).toISOString() : null
  }
  const [doneAt, upTo, running, cycle] = await Promise.all([
    getAppState('pipeline_served_done_at').catch(() => null),
    getAppState('pipeline_served_to').catch(() => null),
    getAppState('pipeline_served_running').catch(() => null),
    pool
      .query<{ started_at: Date; finished_at: Date | null }>(
        'SELECT started_at, finished_at FROM pipeline_cycle ORDER BY started_at DESC LIMIT 1'
      )
      .then((r) => r.rows[0] ?? null)
      .catch(() => null),
  ])
  return {
    servedCheckAt: ms(doneAt),
    servedUpTo: ms(upTo),
    servedRunning: running === '1',
    cycleStartedAt: cycle ? new Date(cycle.started_at).toISOString() : null,
    cycleFinishedAt: cycle?.finished_at ? new Date(cycle.finished_at).toISOString() : null,
  }
}

export interface TiktokDayLinks {
  day: string
  unique: number
  scanned: number
  withOurs: number
  /** Links carrying a comment of ours posted by the TikTok account of a
   *  worker who was served that link (per product: naming that product). */
  withOwn: number
}

/**
 * Each worker's TikTok handle(s), lowercased: the @name in their profile link,
 * and the handle a presence check learned. A comment the scan found is THEIRS
 * when its username is one of these.
 */
const WORKER_HANDLES_SQL = `
  SELECT user_id, lower(substring(tiktok_url from '@([^/?#]+)')) AS handle
    FROM user_profile WHERE tiktok_url ~ '@[^/?#]+'
  UNION
  SELECT user_id, lower(handle) FROM tiktok_account`

/** One link clicked on a day, for the daily-clicks table's link list. */
export interface DayLinkRow {
  url: string
  platform: string | null
  /** Clicks on it that day (for the product asked about). */
  clicks: number
  last: string
  /** Of our comments the scan found on it (any product); null = never scanned. */
  ours: number | null
}

/**
 * The links clicked on one calendar day for one product ('(none)' = clicks
 * with no product), most-clicked first. The day is cut the same way the
 * daily-clicks table cuts it (clicked_at::date), so the list adds up to the
 * number that was clicked.
 */
export async function getDayLinks(day: string, product: string, limit = 5000): Promise<DayLinkRow[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Bad day')
  await ensureClickedTable()
  const { rows } = await pool.query<{
    url: string
    platform: string | null
    clicks: number
    last: Date
    ours: number | null
  }>(
    `SELECT cl.url, MAX(cl.platform) AS platform, COUNT(*)::int AS clicks, MAX(cl.clicked_at) AS last,
            MAX(s.our_count)::int AS ours
       FROM clicked_link cl
       LEFT JOIN link_comment_scan s ON s.url = cl.url
      WHERE cl.clicked_at::date = $1::date
        AND COALESCE(NULLIF(cl.product, ''), '(none)') = $2
      GROUP BY cl.url
      ORDER BY clicks DESC, last DESC
      LIMIT $3`,
    [day, product, limit]
  )
  return rows.map((r) => ({
    url: r.url,
    platform: r.platform,
    clicks: r.clicks,
    last: new Date(r.last).toISOString(),
    ours: r.ours === null || r.ours === undefined ? null : Number(r.ours),
  }))
}

/**
 * The links behind a "by platform" cell of the daily-clicks table: clicked on
 * `day` on `platform`, by products in `products` (null = every click) — the
 * same cut the cell's count was made with. Each link carries who clicked it and
 * the comment(s) they were handed, which is what a Reddit post is checked for.
 */
export async function getDayPlatformLinks(
  day: string,
  platform: string,
  products: string[] | null,
  limit = 5000
): Promise<(DayLinkRow & { workers: string[]; comments: string[] })[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Bad day')
  await ensureClickedTable()
  const { rows } = await pool.query<{
    url: string
    clicks: number
    last: Date
    ours: number | null
    workers: string[] | null
    comments: string[] | null
  }>(
    `SELECT cl.url, COUNT(*)::int AS clicks, MAX(cl.clicked_at) AS last,
            MAX(s.our_count)::int AS ours,
            array_remove(array_agg(DISTINCT COALESCE(NULLIF(u.name, ''), u.email)), NULL) AS workers,
            array_remove(array_agg(DISTINCT NULLIF(btrim(cl.served_comment), '')), NULL) AS comments
       FROM clicked_link cl
       LEFT JOIN link_comment_scan s ON s.url = cl.url
       LEFT JOIN "user" u ON u.id = cl.user_id
      WHERE cl.clicked_at::date = $1::date
        AND COALESCE(NULLIF(cl.platform, ''), '(none)') = $2
        AND ($3::text[] IS NULL OR cl.product = ANY($3::text[]))
      GROUP BY cl.url
      ORDER BY last DESC
      LIMIT $4`,
    [day, platform, products, limit]
  )
  return rows.map((r) => ({
    url: r.url,
    platform,
    clicks: r.clicks,
    last: new Date(r.last).toISOString(),
    ours: r.ours === null || r.ours === undefined ? null : Number(r.ours),
    workers: r.workers ?? [],
    comments: r.comments ?? [],
  }))
}

/**
 * The TikTok links behind a "with the worker's own comment" cell: clicked on
 * `day`, and carrying a comment of ours posted by the TikTok account of a
 * worker who was served the link. Same cut as the table's count —
 *
 * - `product` given (a product row): clicks for that product, and the worker's
 *   comment must name that product;
 * - `product` null (the TikTok platform row): any product in `products` (null =
 *   every click), and the comment may name any of ours.
 *
 * `handles` are the worker accounts whose comment was found there.
 */
export async function getDayOwnLinks(
  day: string,
  product: string | null,
  products: string[] | null,
  limit = 5000
): Promise<(DayLinkRow & { handles: string[] })[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('Bad day')
  await ensureClickedTable()
  const { rows } = await pool.query<{
    url: string
    platform: string | null
    clicks: number
    last: Date
    ours: number | null
    handles: string[] | null
  }>(
    `WITH h AS (${WORKER_HANDLES_SQL}),
          w AS (SELECT DISTINCT p.url, p.product, h.user_id, lower(p.username) AS handle
                  FROM link_product_comment p JOIN h ON h.handle = lower(p.username)),
          c AS (SELECT cl.* FROM clicked_link cl
                 WHERE cl.clicked_at::date = $1::date
                   AND cl.platform = 'tiktok'
                   AND ($2::text IS NULL OR cl.product = $2::text)
                   AND ($3::text[] IS NULL OR cl.product = ANY($3::text[]))),
          hit AS (SELECT c.url, array_agg(DISTINCT w.handle) AS handles
                    FROM c JOIN w ON w.url = c.url AND w.user_id = c.user_id
                                 AND ($2::text IS NULL OR w.product = c.product)
                   GROUP BY c.url)
     SELECT c.url, MAX(c.platform) AS platform, COUNT(*)::int AS clicks, MAX(c.clicked_at) AS last,
            MAX(s.our_count)::int AS ours, hit.handles
       FROM c
       JOIN hit ON hit.url = c.url
       LEFT JOIN link_comment_scan s ON s.url = c.url
      GROUP BY c.url, hit.handles
      ORDER BY clicks DESC, last DESC
      LIMIT $4`,
    [day, product, products, limit]
  )
  return rows.map((r) => ({
    url: r.url,
    platform: r.platform,
    clicks: r.clicks,
    last: new Date(r.last).toISOString(),
    ours: r.ours === null || r.ours === undefined ? null : Number(r.ours),
    handles: (r.handles ?? []).filter(Boolean),
  }))
}

/**
 * The links one worker clicked on one platform since their reset — the same
 * window as the card's "clicked" and "commented" counts — most recent first.
 * For checking a worker's Reddit comment count (Reddit pays more) against what
 * they actually opened.
 */
export async function getUserPlatformLinks(
  userId: string,
  platform: string,
  limit = 5000
): Promise<{ url: string; clicks: number; first: string; last: string; product: string | null }[]> {
  await ensureClickedTable()
  const resetAt = await getResetAt()
  const { rows } = await pool.query<{ url: string; clicks: number; first: Date; last: Date; product: string | null }>(
    `SELECT cl.url, COUNT(*)::int AS clicks, MIN(cl.clicked_at) AS first, MAX(cl.clicked_at) AS last,
            MAX(NULLIF(cl.product, '')) AS product
       FROM clicked_link cl LEFT JOIN user_reset ur ON ur.user_id = cl.user_id
      WHERE cl.user_id = $1 AND cl.platform = $2
        AND cl.clicked_at >= GREATEST($3::timestamptz, COALESCE(ur.reset_at, $3::timestamptz))
      GROUP BY cl.url
      ORDER BY last DESC
      LIMIT $4`,
    [userId, platform, resetAt, limit]
  )
  return rows.map((r) => ({
    url: r.url,
    clicks: r.clicks,
    first: new Date(r.first).toISOString(),
    last: new Date(r.last).toISOString(),
    product: r.product,
  }))
}

// Clicks per product since `resetAt`, plus the last N days of clicks (total and
// split by product). Kept out of getAdminData's big Promise.all so the shape
// stays readable; runs as one round-trip each.
async function getClickAggregates(
  resetAt: Date,
  /**
   * Only clicks stamped with one of these products, or every click when null.
   *
   * The admin's master genre switch passes its genre's products. A click knows
   * which product it was made for (clicked_link.product, frozen at click time),
   * so this is an exact cut, not an estimate. Clicks with no product stamped
   * belong to no genre and fall outside every one of them.
   */
  products: string[] | null = null
): Promise<{
  clicksByProduct: Record<string, number>
  dailyClicks: { day: string; count: number }[]
  dailyClicksByProduct: Record<string, { day: string; count: number }[]>
  dailyClicksByPlatform: Record<string, { day: string; count: number }[]>
  dailyTiktokLinks: TiktokDayLinks[]
  dailyTiktokLinksByProduct: Record<string, TiktokDayLinks[]>
}> {
  const days = ADMIN_DAILY_CLICK_DAYS
  const [totals, daily, tiktok, tiktokByProduct] = await Promise.all([
    pool.query<{ product: string; n: number }>(
      `SELECT COALESCE(NULLIF(cl.product, ''), '(none)') AS product, COUNT(*)::int AS n
         FROM clicked_link cl LEFT JOIN user_reset ur ON ur.user_id = cl.user_id
        WHERE cl.clicked_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
          AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
        GROUP BY 1`,
      [resetAt, products]
    ),
    // generate_series zero-fills days with no clicks, so the table always shows
    // the full window instead of silently skipping quiet days.
    pool.query<{ day: string; product: string | null; platform: string | null; n: number }>(
      `SELECT d::date::text AS day,
              COALESCE(NULLIF(cl.product, ''), '(none)') AS product,
              COALESCE(NULLIF(cl.platform, ''), '(none)') AS platform,
              COUNT(cl.id)::int AS n
         FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, '1 day') d
         -- IN THE JOIN, not a WHERE: a WHERE on cl.product would drop the
         -- zero-filled days the series exists to keep, and a quiet day for this
         -- genre would vanish from the table instead of showing a 0.
         LEFT JOIN clicked_link cl ON cl.clicked_at::date = d::date
               AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
        GROUP BY 1, 2, 3 ORDER BY 1`,
      [days, products]
    ),
    // TikTok's distinct links per day, and what the comment scan says of them.
    // "With ours" is any of our products' comments found on the video, whoever
    // posted it — the question is whether the link carries ours at all.
    // "With own" — the comment found is by the worker who was SERVED the link
    // (their TikTok handle), not just anyone's comment naming one of ours.
    pool.query<{ day: string; uniq: number; scanned: number; ours: number; own: number }>(
      `WITH h AS (${WORKER_HANDLES_SQL}),
            w AS (SELECT DISTINCT p.url, h.user_id
                    FROM link_product_comment p JOIN h ON h.handle = lower(p.username))
       SELECT d::date::text AS day,
              COUNT(DISTINCT cl.url)::int AS uniq,
              COUNT(DISTINCT s.url)::int AS scanned,
              COUNT(DISTINCT o.url)::int AS ours,
              COUNT(DISTINCT w.url)::int AS own
         FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, '1 day') d
         LEFT JOIN clicked_link cl ON cl.clicked_at::date = d::date
               AND cl.platform = 'tiktok'
               AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
         LEFT JOIN link_comment_scan s ON s.url = cl.url
         LEFT JOIN (SELECT DISTINCT url FROM link_product_comment) o ON o.url = cl.url
         LEFT JOIN w ON w.url = cl.url AND w.user_id = cl.user_id
        GROUP BY 1 ORDER BY 1`,
      [days, products]
    ),
    // Per product: the links clicked FOR it, and how many carry ITS comments.
    pool.query<{ day: string; product: string; uniq: number; scanned: number; ours: number; own: number }>(
      `WITH h AS (${WORKER_HANDLES_SQL}),
            w AS (SELECT DISTINCT p.url, p.product, h.user_id
                    FROM link_product_comment p JOIN h ON h.handle = lower(p.username))
       SELECT cl.clicked_at::date::text AS day,
              cl.product,
              COUNT(DISTINCT cl.url)::int AS uniq,
              COUNT(DISTINCT s.url)::int AS scanned,
              COUNT(DISTINCT o.url)::int AS ours,
              COUNT(DISTINCT w.url)::int AS own
         FROM clicked_link cl
         LEFT JOIN link_comment_scan s ON s.url = cl.url
         LEFT JOIN (SELECT DISTINCT url, product FROM link_product_comment) o
                ON o.url = cl.url AND o.product = cl.product
         LEFT JOIN w ON w.url = cl.url AND w.user_id = cl.user_id AND w.product = cl.product
        WHERE cl.platform = 'tiktok' AND cl.product IS NOT NULL AND cl.product <> ''
          AND cl.clicked_at::date >= CURRENT_DATE - ($1::int - 1)
          AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
        GROUP BY 1, 2`,
      [days, products]
    ),
  ])

  const clicksByProduct: Record<string, number> = {}
  for (const r of totals.rows) clicksByProduct[r.product] = r.n

  // Every day in the window, in order — the series guarantees they all appear.
  const allDays = Array.from(new Set(daily.rows.map((r) => r.day))).sort()
  const zero = () => allDays.map((day) => ({ day, count: 0 }))
  const dailyTotals = zero()
  const byProduct: Record<string, { day: string; count: number }[]> = {}
  const byPlatform: Record<string, { day: string; count: number }[]> = {}
  const idx = new Map(allDays.map((d, i) => [d, i]))
  for (const r of daily.rows) {
    if (!r.n) continue // the LEFT JOIN's empty days come back as 0
    const i = idx.get(r.day)
    if (i === undefined) continue
    // One row per (day, product, platform) now, so a day's total is the sum of
    // its rows rather than a single row's count.
    dailyTotals[i].count += r.n
    ;(byProduct[r.product ?? '(none)'] ??= zero())[i].count += r.n
    ;(byPlatform[r.platform ?? '(none)'] ??= zero())[i].count += r.n
  }
  return {
    clicksByProduct,
    dailyClicks: dailyTotals,
    dailyClicksByProduct: byProduct,
    dailyClicksByPlatform: byPlatform,
    dailyTiktokLinks: tiktok.rows.map((r) => ({
      day: r.day,
      unique: r.uniq,
      scanned: r.scanned,
      withOurs: r.ours,
      withOwn: r.own,
    })),
    dailyTiktokLinksByProduct: (() => {
      const out: Record<string, TiktokDayLinks[]> = {}
      for (const r of tiktokByProduct.rows) {
        const i = idx.get(r.day)
        if (i === undefined) continue
        const series = (out[r.product] ??= allDays.map((day) => ({ day, unique: 0, scanned: 0, withOurs: 0, withOwn: 0 })))
        series[i] = { day: r.day, unique: r.uniq, scanned: r.scanned, withOurs: r.ours, withOwn: r.own }
      }
      return out
    })(),
  }
}

// Everything the admin dashboard needs, all scoped to "since the last reset".
/**
 * When each user last did any work, whatever kind it was.
 *
 * FIVE TABLES, ONE ANSWER. A worker can be busy without clicking — uploading a
 * video, submitting reposts, sending mailboxes — so "idle" has to mean idle at
 * all of them, not just at the one that is easiest to query.
 *
 * NOT SCOPED TO THE RESET, deliberately. Every other count on the admin page is
 * measured from the reset because it is about output since then; this is about
 * whether somebody is still here, and a reset last Tuesday does not make a
 * fortnight of silence into three days of it.
 *
 * Cached with the click counts: it is five grouped aggregates and the answer
 * moves once a day per person.
 */
export function getLastWorkByUser(): Promise<Record<string, string>> {
  return cached('lastWorkByUser', TTL.clicks, getLastWorkByUserUncached)
}

async function getLastWorkByUserUncached(): Promise<Record<string, string>> {
  await Promise.all([ensureAdminTables(), ensureClickedTable(), ensurePromoTables()])
  const { rows } = await pool.query<{ user_id: string; at: Date }>(
    `SELECT user_id, max(at) AS at FROM (
       SELECT user_id, max(clicked_at)   AS at FROM clicked_link        GROUP BY user_id
       UNION ALL
       -- An admin's pay adjustment is not work the person did.
       SELECT user_id, max(submitted_at) AS at FROM commented_submission
        WHERE platform <> 'adjustment' GROUP BY user_id
       UNION ALL
       SELECT user_id, max(uploaded_at)  AS at FROM video_submission     GROUP BY user_id
       UNION ALL
       SELECT user_id, max(submitted_at) AS at FROM promo_link           GROUP BY user_id
       UNION ALL
       SELECT user_id, max(submitted_at) AS at FROM account_submission   GROUP BY user_id
     ) x GROUP BY user_id`
  )
  const out: Record<string, string> = {}
  for (const r of rows) out[r.user_id] = r.at.toISOString()
  return out
}

/**
 * Per-user weights for dividing pay between genres, as click counts.
 *
 * See AdminUserRow.payClicksByGenre for why pay has to be apportioned at all:
 * clicks carry a product, pay does not. Two grouped aggregates, cached with the
 * other click counts since they move at the same rate.
 */
export interface PayGenreWeights {
  /** Their own clicks in their own comment-pay window, by genre. */
  own: Record<string, number>
  /** Their members' clicks in the commission window, by genre. */
  referral: Record<string, number>
}

export function getPayGenreWeights(resetAt: Date): Promise<Record<string, PayGenreWeights>> {
  // resetAt is IN the key. It is an argument, and the 60s TTL would otherwise
  // keep serving weights measured from the old floor for a minute after a
  // reset, against pay that is not cached at all.
  return cached(
    `payGenreWeights:${resetAt.getTime()}`,
    TTL.clicks,
    () => getPayGenreWeightsUncached(resetAt)
  )
}

async function getPayGenreWeightsUncached(
  resetAt: Date
): Promise<Record<string, PayGenreWeights>> {
  await Promise.all([ensureAdminTables(), ensureClickedTable(), ensureReferralTables()])
  const [own, referral] = await Promise.all([
    // THE SAME FLOOR THE COMMENT PAY USES. getUserPendingPayments counts
    // comments from GREATEST(global reset, their reset, their last comment
    // payout); the clicks that divide that pay have to start at the same
    // instant or the weights describe a different period than the money.
    pool.query<{ user_id: string; product: string; n: number }>(
      `WITH win AS (
         SELECT u.user_id,
                GREATEST($1::timestamptz,
                         COALESCE(ur.reset_at, $1::timestamptz),
                         COALESCE(cpm.paid_at, $1::timestamptz)) AS floor_at
           FROM (SELECT DISTINCT user_id FROM commented_submission) u
           LEFT JOIN user_reset ur          ON ur.user_id  = u.user_id
           LEFT JOIN comment_pay_marker cpm ON cpm.user_id = u.user_id
       )
       SELECT cl.user_id, COALESCE(cl.product, '') AS product, COUNT(*)::int AS n
         FROM clicked_link cl JOIN win w ON w.user_id = cl.user_id
        WHERE cl.clicked_at >= w.floor_at
        GROUP BY 1, 2`,
      [resetAt]
    ),
    // The commission window, floored by the REFERRER's payout alone. Grouped
    // onto the referrer: these are their members' clicks, which is what their
    // commission is a share of.
    pool.query<{ referrer_id: string; product: string; n: number }>(
      `WITH win AS (
         SELECT r.referrer_id, r.user_id AS member_id,
                GREATEST($1::timestamptz, COALESCE(rpm.paid_at, $1::timestamptz)) AS floor_at
           FROM referral r
           LEFT JOIN referral_pay_marker rpm ON rpm.user_id = r.referrer_id
       )
       SELECT w.referrer_id, COALESCE(cl.product, '') AS product, COUNT(*)::int AS n
         FROM win w
         JOIN clicked_link cl ON cl.user_id = w.member_id AND cl.clicked_at >= w.floor_at
        GROUP BY 1, 2`,
      [resetAt]
    ),
  ])

  const out: Record<string, PayGenreWeights> = {}
  const slot = (id: string): PayGenreWeights => (out[id] ??= { own: {}, referral: {} })
  // STRICT, NOT genreOfProduct: that falls back to 'humanizer' for anything it
  // does not know, which would quietly file an unstamped click as humanizer
  // money. An unknown product is its own bucket and the dashboard says so.
  const bucket = (product: string): string => PRODUCT_GENRE[product] ?? '(none)'
  for (const r of own.rows) {
    const g = slot(r.user_id).own
    g[bucket(r.product)] = (g[bucket(r.product)] ?? 0) + r.n
  }
  for (const r of referral.rows) {
    const g = slot(r.referrer_id).referral
    g[bucket(r.product)] = (g[bucket(r.product)] ?? 0) + r.n
  }
  return out
}

export async function getAdminData(
  /**
   * The admin's master genre. Every CLICK below is cut to its products, so the
   * Links-clicked figure, the per-day table, each worker's clicks and the pay
   * apportioned from them are all about one genre at once.
   *
   * What it cannot cut: comment reports carry a platform and a count and no
   * product, so comment totals stay all-genre and are labelled that way on the
   * page. Omitted, everything is all-genre, which is how this behaved before
   * the switch existed.
   */
  genre: string | null = null
): Promise<AdminData> {
  await Promise.all([ensureAdminTables(), ensureClickedTable(), ensureUserProfileTable()])
  const resetAt = await getResetAt()
  // null, not [], for "every product": an empty array would match nothing and
  // turn an unknown genre into an empty dashboard rather than a full one.
  const genreProducts = genre && isGenre(genre) ? productsInGenre(genre) : null

  const [
    users,
    clicks,
    userResets,
    daily,
    logins,
    commented,
    samples,
    shots,
    profiles,
    dailyComments,
    products,
    videoAccess,
    videoSubs,
    replies,
    promoLinkRows,
  ] = (
    await Promise.all([
      pool.query(`SELECT id, name, email, image, "createdAt"::text AS created_at FROM "user" ORDER BY "createdAt"`),
      pool.query(
        // Product comes back beside the platform so the page can split a
        // worker's clicks by genre as well as by site. One row per
        // (user, platform, product) now, so the reader below must ADD rather
        // than assign.
        `SELECT cl.user_id, cl.platform, COALESCE(cl.product, '') AS product, COUNT(*)::int AS n
         FROM clicked_link cl LEFT JOIN user_reset ur ON ur.user_id = cl.user_id
         WHERE cl.clicked_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
           AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
         GROUP BY cl.user_id, cl.platform, cl.product`,
        [resetAt, genreProducts]
      ),
      // Who was reset on their own, and when. Every count above is measured
      // from GREATEST(global, theirs), so a rate has to divide by the same
      // thing or it is arithmetic on two different periods.
      pool.query(`SELECT user_id, reset_at::date::text AS day FROM user_reset`),
      pool.query(
        `SELECT cl.user_id, cl.clicked_at::date::text AS day, COUNT(*)::int AS n
         FROM clicked_link cl LEFT JOIN user_reset ur ON ur.user_id = cl.user_id
         WHERE cl.clicked_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
           AND ($2::text[] IS NULL OR cl.product = ANY($2::text[]))
         GROUP BY cl.user_id, day ORDER BY day`,
        [resetAt, genreProducts]
      ),
      pool.query(
        `SELECT uld.user_id, uld.day::text AS day
         FROM user_login_day uld LEFT JOIN user_reset ur ON ur.user_id = uld.user_id
         WHERE uld.day >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))::date
         ORDER BY day`,
        [resetAt]
      ),
      pool.query(
        `SELECT cs.user_id, cs.platform, COALESCE(SUM(cs.count), 0)::float8 AS n
         FROM commented_submission cs LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         WHERE cs.submitted_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
         GROUP BY cs.user_id, cs.platform`,
        [resetAt]
      ),
      pool.query(
        `SELECT cs.user_id, cs.platform, cs.sample_url
         FROM commented_submission cs LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         WHERE cs.submitted_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
           AND cs.sample_url IS NOT NULL AND cs.sample_url <> ''
         ORDER BY cs.submitted_at`,
        [resetAt]
      ),
      pool.query(
        `SELECT cst.user_id, cst.platform, cst.blob_url, cst.uploaded_at::text AS uploaded_at
         FROM comment_screenshot cst LEFT JOIN user_reset ur ON ur.user_id = cst.user_id
         WHERE cst.uploaded_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
         ORDER BY cst.uploaded_at`,
        [resetAt]
      ),
      pool.query(
        `SELECT user_id, name, bank_account, bank_name, tiktok_url, youtube_url, instagram_url,
                phone, telegram, referral_code
           FROM user_profile`
      ),
      pool.query(
        `SELECT cs.user_id, cs.submitted_at::date::text AS day, COALESCE(SUM(cs.count), 0)::float8 AS n
         FROM commented_submission cs LEFT JOIN user_reset ur ON ur.user_id = cs.user_id
         WHERE cs.submitted_at >= GREATEST($1::timestamptz, COALESCE(ur.reset_at, $1::timestamptz))
         GROUP BY cs.user_id, day ORDER BY day`,
        [resetAt]
      ),
      pool.query(`SELECT user_id, product FROM user_product`),
      pool.query(`SELECT user_id, status FROM video_access`),
      pool.query(
        `SELECT user_id, id, url, filename, size, paid, status, reject_reason, uploaded_at::text AS uploaded_at
         FROM video_submission ORDER BY uploaded_at DESC`
      ),
      pool.query(
        `SELECT r.id, r.user_id, r.message_id, r.body, r.created_at::text AS created_at, m.body AS to_message
         FROM message_reply r LEFT JOIN admin_message m ON m.id = r.message_id
         ORDER BY r.created_at DESC`
      ),
      pool.query(
        `SELECT user_id, id, platform, url, paid, submitted_at::text AS submitted_at
         FROM promo_link ORDER BY submitted_at DESC`
      ),
    ])
  ).map((r) => r.rows) as [
    { id: string; name: string | null; email: string; image: string | null; created_at: string }[],
    { user_id: string; platform: string; product: string; n: number }[],
    { user_id: string; day: string }[],
    { user_id: string; day: string; n: number }[],
    { user_id: string; day: string }[],
    { user_id: string; platform: string; n: number }[],
    { user_id: string; platform: string; sample_url: string }[],
    { user_id: string; platform: string; blob_url: string; uploaded_at: string }[],
    (UserProfile & { user_id: string; referral_code: string | null })[],
    { user_id: string; day: string; n: number }[],
    { user_id: string; product: string }[],
    { user_id: string; status: string }[],
    {
      user_id: string
      id: string
      url: string
      filename: string | null
      size: string | null
      paid: boolean
      status: string
      reject_reason: string | null
      uploaded_at: string
    }[],
    { id: string; user_id: string; message_id: string; body: string; created_at: string; to_message: string | null }[],
    { user_id: string; id: string; platform: string; url: string; paid: boolean; submitted_at: string }[],
  ]

  // The global reset as a day, and each user's own override of it.
  const resetDay = new Date(resetAt).toISOString().slice(0, 10)
  const ownReset = new Map(userResets.map((r) => [r.user_id, r.day]))

  // When each user last did anything, for the "hide idle workers" filter on the
  // page. Its own cached query rather than derived from the counts above,
  // because those are scoped to the reset and this must not be.
  const lastWork = await getLastWorkByUser().catch(() => ({}) as Record<string, string>)

  // How each user's pay divides between genres. Fetched here rather than in the
  // big Promise.all above because the rows below need it already resolved.
  const payWeights = await getPayGenreWeights(resetAt).catch(
    () => ({}) as Record<string, PayGenreWeights>
  )

  const byId = new Map<string, AdminUserRow>()
  for (const u of users) {
    byId.set(u.id, {
      id: u.id,
      name: u.name ?? '',
      email: u.email,
      image: u.image,
      createdAt: u.created_at,
      product: null,
      profile: null,
      clicksByPlatform: {},
      clicksByGenre: {},
      totalClicks: 0,
      payClicksByGenre: payWeights[u.id]?.own ?? {},
      referralClicksByGenre: payWeights[u.id]?.referral ?? {},
      commentedByPlatform: {},
      totalCommented: 0,
      sampleUrls: {},
      loginDays: [],
      dailyClicks: [],
      dailyComments: [],
      // Whichever is later, and never before they existed: a rate over days
      // that predate the account is a rate over days nobody could have worked.
      countingFrom: [resetDay, ownReset.get(u.id) ?? '', (u.created_at ?? '').slice(0, 10)]
        .filter(Boolean)
        .sort()
        .pop() as string,
      screenshots: [],
      videoStatus: null,
      videoSubmissions: [],
      promoLinks: [],
      replies: [],
      validUntil: null,
      verifyFailed: false,
      blocked: false,
      blockReason: null,
      blockAuto: false,
      lastWorkAt: lastWork[u.id] ?? null,
      lastSnapshotDay: null,
      referralCode: null,
    })
  }

  // TikTok-verification validity (separate lightweight query so the big tuple
  // above stays untouched).
  const validity = await getAllUserValidity().catch(
    () => ({}) as Record<string, { validUntil: string | null; checkedAt: string | null }>
  )
  for (const [uid, v] of Object.entries(validity)) {
    const u = byId.get(uid)
    if (u) {
      u.validUntil = v.validUntil
      // A row with a checked_at but no valid_until = a verification ran and did
      // NOT find the account.
      u.verifyFailed = !v.validUntil && !!v.checkedAt
    }
  }

  // Most recent saved past-state per user (for the "past states" button label).
  const latestSnapshots = await getLatestSnapshotByUser().catch(
    () => ({}) as Record<string, { day: string; created_at: string }>
  )
  for (const [uid, s] of Object.entries(latestSnapshots)) {
    const u = byId.get(uid)
    if (u) u.lastSnapshotDay = s.day
  }

  // Blocked users (matched by sign-in email) + their reason.
  const blockedByEmail = await getBlockedByEmail().catch(
    () => new Map<string, { reason: BlockReason; auto: boolean }>()
  )
  if (blockedByEmail.size) {
    for (const u of Array.from(byId.values())) {
      const hit = u.email ? blockedByEmail.get(u.email.toLowerCase()) : undefined
      if (hit) {
        u.blocked = true
        u.blockReason = hit.reason
        u.blockAuto = hit.auto
      }
    }
  }

  for (const p of profiles) {
    const u = byId.get(p.user_id)
    if (u) {
      u.profile = {
        name: p.name,
        bank_account: p.bank_account,
        bank_name: p.bank_name ?? null,
        tiktok_url: p.tiktok_url,
        youtube_url: p.youtube_url,
        instagram_url: p.instagram_url,
        phone: p.phone ?? null,
        telegram: p.telegram ?? null,
      }
      u.referralCode = p.referral_code ?? null
    }
  }
  for (const c of clicks) {
    const u = byId.get(c.user_id)
    if (u) {
      // ADDED, not assigned: the query now returns one row per product within
      // each platform, so a platform's total is the sum of its rows.
      u.clicksByPlatform[c.platform] = (u.clicksByPlatform[c.platform] ?? 0) + c.n
      const g = PRODUCT_GENRE[c.product] ?? '(none)'
      u.clicksByGenre[g] = (u.clicksByGenre[g] ?? 0) + c.n
      u.totalClicks += c.n
    }
  }
  for (const d of daily) {
    const u = byId.get(d.user_id)
    if (u) u.dailyClicks.push({ day: d.day, count: d.n })
  }
  for (const d of dailyComments) {
    const u = byId.get(d.user_id)
    if (u) u.dailyComments.push({ day: d.day, count: d.n })
  }
  for (const pr of products) {
    const u = byId.get(pr.user_id)
    if (u) u.product = pr.product
  }
  for (const va of videoAccess) {
    const u = byId.get(va.user_id)
    if (u) u.videoStatus = va.status as VideoStatus
  }
  for (const vs of videoSubs) {
    const u = byId.get(vs.user_id)
    if (u)
      u.videoSubmissions.push({
        id: Number(vs.id),
        url: vs.url,
        filename: vs.filename,
        size: Number(vs.size ?? 0),
        paid: vs.paid,
        status: (vs.status as VideoStatus) ?? 'pending',
        reject_reason: vs.reject_reason ?? null,
        uploaded_at: vs.uploaded_at,
      })
  }
  for (const pl of promoLinkRows) {
    const u = byId.get(pl.user_id)
    if (u)
      u.promoLinks.push({
        id: Number(pl.id),
        platform: pl.platform,
        url: pl.url,
        paid: pl.paid,
        submitted_at: pl.submitted_at,
      })
  }
  for (const rp of replies) {
    const u = byId.get(rp.user_id)
    if (u)
      u.replies.push({
        id: Number(rp.id),
        messageId: Number(rp.message_id),
        body: rp.body,
        created_at: rp.created_at,
        toMessage: rp.to_message,
      })
  }
  for (const l of logins) {
    const u = byId.get(l.user_id)
    if (u) u.loginDays.push(l.day)
  }
  for (const c of commented) {
    const u = byId.get(c.user_id)
    if (u) {
      u.commentedByPlatform[c.platform] = c.n
      u.totalCommented += c.n
    }
  }
  for (const s of samples) {
    const u = byId.get(s.user_id)
    if (u) (u.sampleUrls[s.platform] ??= []).push(s.sample_url)
  }
  for (const s of shots) {
    const u = byId.get(s.user_id)
    if (u) u.screenshots.push({ platform: s.platform, url: s.blob_url, uploaded_at: s.uploaded_at })
  }

  const aggregates = await getClickAggregates(resetAt, genreProducts).catch(() => ({
    clicksByProduct: {} as Record<string, number>,
    dailyClicks: [] as { day: string; count: number }[],
    dailyClicksByProduct: {} as Record<string, { day: string; count: number }[]>,
    dailyClicksByPlatform: {} as Record<string, { day: string; count: number }[]>,
    dailyTiktokLinks: [] as TiktokDayLinks[],
    dailyTiktokLinksByProduct: {} as Record<string, TiktokDayLinks[]>,
  }))

  const autoUpdates = await getAutoUpdateTimes().catch(() => null)
  const payDays = await getRecentPayDays(10).catch(() => [] as PayDay[])
  const dailySignups = await getDailySignups(ADMIN_DAILY_CLICK_DAYS).catch(() => [] as SignupDay[])
  return { resetAt: resetAt.toISOString(), users: Array.from(byId.values()), ...aggregates, autoUpdates, payDays, dailySignups }
}

export interface SignupDay {
  day: string
  count: number
  /** Who joined that day (profile name, else account name, else email), oldest first. */
  names: string[]
}

/**
 * New accounts per calendar day for the last `days` days, zero-filled, oldest
 * first — the same days, on the same database clock, as the daily-clicks table.
 * Every account counts, whatever happened to it since (blocked ones included).
 */
export async function getDailySignups(days: number): Promise<SignupDay[]> {
  await ensureUserProfileTable()
  const { rows } = await pool.query<{ day: string; n: number; names: string[] | null }>(
    `SELECT d::date::text AS day,
            COUNT(u.id)::int AS n,
            array_agg(COALESCE(NULLIF(p.name, ''), NULLIF(u.name, ''), u.email) ORDER BY u."createdAt")
              FILTER (WHERE u.id IS NOT NULL) AS names
       FROM generate_series(CURRENT_DATE - ($1::int - 1), CURRENT_DATE, '1 day') d
       LEFT JOIN "user" u ON u."createdAt"::date = d::date
       LEFT JOIN user_profile p ON p.user_id = u.id
      GROUP BY 1 ORDER BY 1`,
    [Math.max(1, days)]
  )
  return rows.map((r) => ({ day: r.day, count: r.n, names: r.names ?? [] }))
}

// ── THE SAME READS, FOR A HANDFUL OF URLS ───────────────────────────────────
// The admin Links page used to load each of these tables whole (a 135 MB title
// table, a million-row click count…) to show one window of rows. These read only
// the rows asked for - one indexed lookup per table - so the page can fill in a
// window's columns without the whole table (lib/adminLinks hydrateAdminLinks).

export async function getClickCountsForUrls(urls: string[]): Promise<Record<string, Record<string, number>>> {
  if (urls.length === 0) return {}
  await Promise.all([ensureClickedTable(), ensureAdminTables()])
  const { rows } = await pool.query<{ product: string; url: string; n: number }>(
    `SELECT cl.product, cl.url, COUNT(*)::int AS n
       FROM clicked_link cl
      WHERE cl.product IS NOT NULL
        AND cl.url = ANY($2::text[])
        AND cl.user_id NOT IN (SELECT id FROM "user" WHERE lower(email) = ANY($1::text[]))
      GROUP BY cl.product, cl.url`,
    [CLICK_EXCLUDED_EMAILS, urls]
  )
  const out: Record<string, Record<string, number>> = {}
  for (const r of rows) (out[r.product] ??= {})[r.url] = r.n
  return out
}

export async function getLinkTitlesForUrls(urls: string[]): Promise<Record<string, string>> {
  if (urls.length === 0) return {}
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; title: string }>(
    'SELECT url, title FROM link_title WHERE url = ANY($1::text[])',
    [urls]
  )
  const out: Record<string, string> = {}
  for (const r of rows) if (r.title && !isGenericTitle(r.title)) out[r.url] = r.title
  return out
}

export async function getProductCommentCountsForUrls(urls: string[]): Promise<Record<string, Record<string, number>>> {
  if (urls.length === 0) return {}
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; product: string; n: number }>(
    `SELECT url, product, COUNT(*)::int AS n FROM link_product_comment
      WHERE url = ANY($1::text[]) GROUP BY url, product`,
    [urls]
  )
  const out: Record<string, Record<string, number>> = {}
  for (const r of rows) (out[r.url] ??= {})[r.product] = r.n
  return out
}

export async function getScanCoverageForUrls(urls: string[]): Promise<Record<string, ScanCoverage>> {
  if (urls.length === 0) return {}
  await ensureClickedTable()
  const { rows } = await pool.query<{ url: string; read_count: number; total_count: number | null; complete: boolean }>(
    'SELECT url, read_count, total_count, complete FROM link_comment_scan WHERE url = ANY($1::text[])',
    [urls]
  )
  const out: Record<string, ScanCoverage> = {}
  for (const r of rows) out[r.url] = { read: r.read_count, total: r.total_count, complete: r.complete }
  return out
}

export async function getLinkStatsForUrls(urls: string[]): Promise<Record<string, LinkStat>> {
  if (urls.length === 0) return {}
  await ensureClickedTable()
  const { rows } = await pool.query<LinkStatRow>(
    'SELECT url, heart_count, view_count, is_photo, duration_sec, fetched_at FROM link_stat WHERE url = ANY($1::text[])',
    [urls]
  )
  const out: Record<string, LinkStat> = {}
  for (const r of rows) out[r.url] = linkStatOf(r)
  return out
}

export async function getChannelBiosForHandles(handles: string[]): Promise<Record<string, string>> {
  if (handles.length === 0) return {}
  await ensureClickedTable()
  const { rows } = await pool.query<{ handle: string; bio: string }>(
    'SELECT handle, bio FROM channel_bio WHERE handle = ANY($1::text[])',
    [handles]
  )
  const out: Record<string, string> = {}
  for (const r of rows) out[r.handle] = r.bio
  return out
}

/** Which of these URLs the ratio rule retires (empty when the rule is off). */
export async function getRatioRetiredAmong(links: { url: string; genre: string }[]): Promise<Set<string>> {
  if (links.length === 0) return new Set()
  const { shared, byGenre } = await getOurRatioRules()
  // Each link is held to ITS genre's rule: group by rule, one query per distinct rule.
  const groups = new Map<string, { rule: RatioRule; urls: string[] }>()
  for (const l of links) {
    const rule = byGenre[l.genre] ?? shared
    if (!(rule.pct > 0)) continue
    const k = ruleKey(rule)
    const g = groups.get(k) ?? { rule, urls: [] }
    g.urls.push(l.url)
    groups.set(k, g)
  }
  const out = new Set<string>()
  if (groups.size === 0) return out
  await ensureClickedTable()
  for (const { rule, urls } of Array.from(groups.values())) {
    const { rows } = await pool.query<{ url: string }>(
      `SELECT s.url FROM link_comment_scan s
         LEFT JOIN ${PENDING_SERVED_SQL} ON p.url = s.url
        WHERE s.url = ANY($1::text[]) AND ${ratioSql(rule.pct, rule.min, rule.steps)}`,
      [urls]
    )
    for (const r of rows) out.add(r.url)
  }
  return out
}

// ── COMMENTS HANDED TO THE LIKER ────────────────────────────────────────────
//
// /api/links/comment does not record a click (a liker's comment is not a
// worker's work), so until the comment scan finds a comment on TikTok the
// dashboard has no idea it was handed out — and the next account asking for
// the same link got a style that was already about to be there (question
// after question). This remembers what was handed out, per link and product,
// for a day, so the style spread (lib/commentStyleSig pickForLink) counts it.
let likerServedReady: Promise<void> | null = null
function ensureLikerServed(): Promise<void> {
  if (!likerServedReady) {
    likerServedReady = pool
      .query(
        `CREATE TABLE IF NOT EXISTS liker_served_comment (
           url     TEXT NOT NULL,
           product TEXT NOT NULL,
           text    TEXT NOT NULL,
           at      TIMESTAMPTZ NOT NULL DEFAULT now()
         );
         CREATE INDEX IF NOT EXISTS liker_served_comment_url ON liker_served_comment (url);`
      )
      .then(() => undefined)
      .catch((e) => {
        likerServedReady = null
        throw e
      })
  }
  return likerServedReady
}

export async function getLikerServedTexts(url: string, product: string): Promise<string[]> {
  await ensureLikerServed()
  const { rows } = await pool.query<{ text: string }>(
    `SELECT text FROM liker_served_comment
      WHERE url = $1 AND product = $2 AND at > now() - interval '24 hours'`,
    [url, product]
  )
  return rows.map((r) => r.text)
}

export async function recordLikerServed(url: string, product: string, text: string): Promise<void> {
  await ensureLikerServed()
  await pool.query(
    `INSERT INTO liker_served_comment (url, product, text) VALUES ($1, $2, $3)`,
    [url, product, text]
  )
  // Old rows are worthless after a day; trim occasionally so the table stays small.
  if (Math.random() < 0.02) {
    await pool.query(`DELETE FROM liker_served_comment WHERE at < now() - interval '2 days'`)
  }
}
