import { NextRequest, NextResponse } from 'next/server'
import { generateVoice } from '@/lib/commentGen'
import {
  getActiveCommentProducts,
  getAppState,
  pool,
  pruneUntaggedComments,
  setAppState,
} from '@/lib/db'
import {
  audiencesForProduct,
  COMMENT_VOICES,
  isProduct,
  type LinkCategory,
  type Product,
} from '@/lib/config'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

// The daily comment plan, triggered by Vercel Cron (see vercel.json).
// Vercel sends `Authorization: Bearer $CRON_SECRET`; we reject anything else so
// the endpoint can't be run by outsiders. The lazy path in getFreshCategoryComments
// only fills a set that is EMPTY - it makes a real user's click wait on a model call,
// which is exactly what this exists to avoid.
//
// WHAT IT WRITES: for every active product, every audience that product's genre
// uses, EVERY VOICE (COMMENT_VOICES) - one batch each, written into that voice's
// tab on the Comments page (generateVoice). The sets people are served are the
// union of the tabs.
//
// RESUMABLE, BECAUSE THE PLAN IS BIGGER THAN ONE REQUEST. Products x audiences x
// voices is a hundred-odd model calls, and one invocation has 60 seconds. So the
// plan is a list of tasks (product / audience / voice) for this 3-day period (UTC), and each
// run does as many as fit in ~45 seconds, then stops. The cron fires every few
// minutes through the small hours and each run carries on from the tasks not done
// yet (kept in app_kv, `daily_comments:<day>`); once the day's plan is complete
// every later run - for the rest of the 3 days - answers at once.
//
// A task that fails (the model rate-limits, a batch comes back empty) is retried on
// a later run and given up on after MAX_TRIES, so one broken voice cannot hold the
// plan open or starve the others. The older lines that belong to no voice are
// dropped from an audience only when its last voice has been written cleanly.
//
// ACTIVE PRODUCTS ONLY: rewriting products that are switched off spends the
// tokens-per-minute budget on comments that cannot be served.
//
// ONE RUN AT A TIME: a lease row stops overlapping invocations from doing the
// same task twice.

const BUDGET_MS = 45_000
const MAX_TRIES = 3
const LEASE_KEY = 'daily_comments_lease'

interface Plan {
  day: string
  /** tasks finished, as "product/category/voice" */
  done: string[]
  /** failed attempts per task */
  tries: Record<string, number>
  startedAt: number
  finishedAt: number | null
}

/**
 * EVERY 3 DAYS, not every day. The plan belongs to a 3-day period (UTC days counted from
 * 1970-01-01 in blocks of three) and is named by the period's first day. The cron still
 * fires every day, but once a period's plan is finished the later runs in the same period
 * answer at once, and the next plan starts when the next period begins. A plan that did
 * not finish on its first day carries on over the following days of its period.
 */
const COMMENT_PLAN_EVERY_DAYS = 3
function planPeriodStart(now = Date.now()): string {
  const days = Math.floor(now / 86_400_000)
  const start = days - (days % COMMENT_PLAN_EVERY_DAYS)
  return new Date(start * 86_400_000).toISOString().slice(0, 10)
}

const planKey = (day: string) => `daily_comments:${day}`
const taskKey = (p: string, c: string, v: string) => `${p}/${c}/${v}`

async function readPlan(day: string): Promise<Plan | null> {
  try {
    const j = JSON.parse((await getAppState(planKey(day))) || 'null')
    return j && Array.isArray(j.done) ? (j as Plan) : null
  } catch {
    return null
  }
}

async function claimLease(): Promise<boolean> {
  await getAppState(LEASE_KEY).catch(() => null) // makes sure app_kv exists
  const r = await pool.query(
    `INSERT INTO app_kv (key, value) VALUES ($1, 'running')
     ON CONFLICT (key) DO UPDATE SET value = 'running', updated_at = now()
       WHERE app_kv.updated_at < now() - interval '55 seconds'`,
    [LEASE_KEY]
  )
  return (r.rowCount ?? 0) > 0
}

async function releaseLease(): Promise<void> {
  await pool
    .query(`UPDATE app_kv SET updated_at = now() - interval '1 hour' WHERE key = $1`, [LEASE_KEY])
    .catch(() => {})
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET
  if (secret) {
    const auth = req.headers.get('authorization')
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
  }
  const day = planPeriodStart()
  try {
    const existing = await readPlan(day)
    if (existing?.finishedAt) {
      return NextResponse.json({ ok: true, day, finished: true, done: existing.done.length })
    }
    if (!(await claimLease())) return NextResponse.json({ ok: true, day, skipped: 'another run is working' })

    try {
      // getActiveCommentProducts defaults to every non-deactivated product when the
      // admin has not chosen a subset, and is empty only when they switched all off.
      const products = (await getActiveCommentProducts().catch(() => [] as string[])).filter(
        isProduct
      ) as Product[]

      const plan: Plan = existing ?? { day, done: [], tries: {}, startedAt: Date.now(), finishedAt: null }
      const done = new Set(plan.done)

      // The whole day's task list, in a fixed order so a resumed run finds its place.
      const tasks: { product: Product; category: LinkCategory; voice: (typeof COMMENT_VOICES)[number] }[] = []
      for (const product of products) {
        for (const category of audiencesForProduct(product)) {
          for (const voice of COMMENT_VOICES) tasks.push({ product, category, voice })
        }
      }

      const deadline = Date.now() + BUDGET_MS
      let ran = 0
      let failedNow = 0
      for (const t of tasks) {
        const k = taskKey(t.product, t.category, t.voice)
        if (done.has(k)) continue
        if ((plan.tries[k] ?? 0) >= MAX_TRIES) continue
        if (Date.now() >= deadline) break
        const siblings = COMMENT_VOICES.map((v) => taskKey(t.product, t.category, v))
        const last = COMMENT_VOICES[COMMENT_VOICES.length - 1] === t.voice
        try {
          // Prune the older untagged lines with the audience's LAST voice, and only
          // when every other voice of it has been written cleanly.
          const clean = siblings.filter((s) => s !== k).every((s) => done.has(s))
          await generateVoice(t.product, t.category, t.voice, { pruneUntagged: last && clean })
          done.add(k)
          ran++
        } catch {
          plan.tries[k] = (plan.tries[k] ?? 0) + 1
          failedNow++
        }
      }
      plan.done = Array.from(done)

      const remaining = tasks.filter(
        (t) => !done.has(taskKey(t.product, t.category, t.voice)) &&
          (plan.tries[taskKey(t.product, t.category, t.voice)] ?? 0) < MAX_TRIES
      ).length
      if (remaining === 0) {
        plan.finishedAt = Date.now()
        // Sets whose last voice never wrote cleanly still get their older lines
        // tidied once every voice has had its chances.
        for (const product of products) {
          for (const category of audiencesForProduct(product)) {
            const ok = COMMENT_VOICES.some((v) => done.has(taskKey(product, category, v)))
            if (ok) await pruneUntaggedComments(product, category).catch(() => 0)
          }
        }
      }
      await setAppState(planKey(day), JSON.stringify(plan))
      return NextResponse.json({
        ok: true,
        day,
        products,
        finished: remaining === 0,
        total: tasks.length,
        done: plan.done.length,
        ranNow: ran,
        failedNow,
        gaveUp: tasks.filter((t) => (plan.tries[taskKey(t.product, t.category, t.voice)] ?? 0) >= MAX_TRIES).length,
      })
    } finally {
      await releaseLease()
    }
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 500 })
  }
}
