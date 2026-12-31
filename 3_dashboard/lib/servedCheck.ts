import { getAppState, setAppState } from './db'

/**
 * THE SERVED-LINK CHECK'S TIMING — set on the admin dashboard.
 *
 * The check (lib/pipeline servedCheckTick) reads the comments of TikTok links
 * that workers were sent to. `everyMin` is how often a new check window starts;
 * `lagMin` is how long after a click the link is read, which is the time a
 * worker has to post before we look. Both were constants; they are read from
 * here on every tick now, so a change applies at the next minute with no
 * redeploy. The pipeline cron ticks once a minute, so 1 is the fastest.
 */
export interface ServedCheckTiming {
  everyMin: number
  lagMin: number
}

export const DEFAULT_SERVED_CHECK: ServedCheckTiming = { everyMin: 3, lagMin: 10 }
const KEY = 'served_check_timing'

const int = (v: unknown, lo: number, hi: number, d: number) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d
}

export function clampServedCheck(v: unknown): ServedCheckTiming {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  return {
    everyMin: int(o.everyMin, 1, 120, DEFAULT_SERVED_CHECK.everyMin),
    lagMin: int(o.lagMin, 1, 240, DEFAULT_SERVED_CHECK.lagMin),
  }
}

export async function getServedCheck(): Promise<ServedCheckTiming> {
  try {
    const raw = await getAppState(KEY)
    return raw ? clampServedCheck(JSON.parse(raw)) : { ...DEFAULT_SERVED_CHECK }
  } catch {
    return { ...DEFAULT_SERVED_CHECK }
  }
}

export async function setServedCheck(v: unknown): Promise<ServedCheckTiming> {
  const s = clampServedCheck(v)
  await setAppState(KEY, JSON.stringify(s))
  return s
}
