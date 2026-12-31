'use client'

import { useEffect, useState } from 'react'

interface Day {
  day: string
  clicks: number
  links: number
  withComment: number
  checked: number
  found: number
  tooNew: number
  queued: number
  waiting: number
  lagMed: number | null
  lagP90: number | null
}
interface Report {
  days: Day[]
  check: { everyMinutes: number; lagMinutes: number; lastFinishedAt: string | null; running: boolean }
  at: string
}

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '–')
const mins = (m: number | null) => (m == null ? '–' : m < 90 ? `${Math.round(m)} min` : `${(m / 60).toFixed(1)} h`)
const n = (v: number) => v.toLocaleString()

const EVERY = [1, 2, 3, 5, 10, 15, 30, 60]
const LAG = [2, 5, 10, 15, 20, 30, 45, 60, 90, 120]

/** How often the check starts and how long after a click it reads — saved at once, live next minute. */
function Timing({ onSaved }: { onSaved: () => void }) {
  const [t, setT] = useState<{ everyMin: number; lagMin: number } | null>(null)
  const [msg, setMsg] = useState('')
  useEffect(() => {
    fetch('/api/admin/served-check').then((r) => r.json()).then((d) => d.timing && setT(d.timing)).catch(() => {})
  }, [])
  async function save(next: { everyMin: number; lagMin: number }) {
    setT(next); setMsg('Saving…')
    try {
      const r = await fetch('/api/admin/served-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || 'failed')
      setT(d.timing); setMsg('Saved — applies from the next minute.'); onSaved()
    } catch (e) { setMsg(`Could not save: ${String(e)}`) }
  }
  if (!t) return null
  const sel = 'rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-100'
  const opts = (list: number[], cur: number) => (list.includes(cur) ? list : [...list, cur].sort((a, b) => a - b))
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-800 p-3">
      <span>Start a check every</span>
      <select className={sel} value={t.everyMin} onChange={(e) => void save({ ...t, everyMin: Number(e.target.value) })}>
        {opts(EVERY, t.everyMin).map((m) => <option key={m} value={m}>{m} min</option>)}
      </select>
      <span>and read links served at least</span>
      <select className={sel} value={t.lagMin} onChange={(e) => void save({ ...t, lagMin: Number(e.target.value) })}>
        {opts(LAG, t.lagMin).map((m) => <option key={m} value={m}>{m} min</option>)}
      </select>
      <span>ago.</span>
      <span className="text-zinc-500">{msg}</span>
    </div>
  )
}

/**
 * Is the comment check working? Per day: how many TikTok links were served, how many of those
 * clicks were handed one of our comments, how many have been read back since, and how many of
 * those show the served comment on the link.
 */
export default function ServedReport() {
  const [data, setData] = useState<Report | null>(null)
  const [days, setDays] = useState(7)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const load = (d: number, fresh = false) => {
    setBusy(true)
    setErr('')
    fetch(`/api/admin/served-report?days=${d}${fresh ? '&fresh=1' : ''}`, { cache: 'no-store' })
      .then(async (r) => {
        const j = await r.json().catch(() => null)
        if (!r.ok || !j) throw new Error(j?.error || 'failed')
        setData(j)
      })
      .catch((e) => setErr(e instanceof Error ? e.message : 'failed'))
      .finally(() => setBusy(false))
  }

  const today = data?.days[0]
  const ago = data?.check.lastFinishedAt
    ? Math.round((Date.now() - new Date(data.check.lastFinishedAt).getTime()) / 60000)
    : null

  return (
    <details
      className="mb-4 rounded-xl border border-zinc-800 bg-zinc-900/40"
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open && !data && !busy) load(days)
      }}
    >
      <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-zinc-200">
        📋 Comment check report — links served per day and how many were verified
      </summary>
      <div className="space-y-3 border-t border-zinc-800 p-4 text-xs text-zinc-300">
        <div className="flex flex-wrap items-center gap-2">
          {[3, 7, 14, 30].map((d) => (
            <button
              key={d}
              onClick={() => {
                setDays(d)
                load(d)
              }}
              className={`rounded border px-2 py-1 ${days === d ? 'border-emerald-500 text-emerald-300' : 'border-zinc-700 text-zinc-400'}`}
            >
              {d} days
            </button>
          ))}
          <button onClick={() => load(days, true)} disabled={busy} className="rounded border border-zinc-700 px-2 py-1 text-zinc-400">
            {busy ? 'Loading…' : 'Refresh'}
          </button>
          <span className="text-zinc-500">The first load can take 10–20 s; results are kept for 5 min.</span>
        </div>
        {err && <div className="text-red-400">{err}</div>}
        <Timing onSaved={() => load(days, true)} />
        {data && (
          <>
            <div className="rounded-lg border border-zinc-800 p-3 leading-relaxed">
              <b>Is the check running?</b>{' '}
              {data.check.running ? 'A check is reading links now. ' : ''}
              {ago == null ? 'No check has finished yet. ' : `Last check finished ${ago < 1 ? 'just now' : `${ago} min ago`}. `}
              It starts every {data.check.everyMinutes} min and reads links served at least {data.check.lagMinutes} min before.
              {today && (
                <>
                  {' '}
                  Today a link is read about <b>{mins(today.lagMed)}</b> after the click (slowest 1 in 10: {mins(today.lagP90)}); {n(today.queued + today.tooNew)} waiting their turn (under 30 min, normal), {n(today.waiting)} overdue (over 30 min).
                </>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-right">
                <thead className="text-zinc-500">
                  <tr>
                    <th className="py-1 text-left font-normal">Day (UTC)</th>
                    <th className="font-normal">Links served</th>
                    <th className="font-normal">Clicks</th>
                    <th className="font-normal" title="Clicks that were handed one of our comments to post">With a comment</th>
                    <th className="font-normal" title="Read again at least 10 min after the click">Checked</th>
                    <th className="font-normal" title="Checked clicks whose served comment is on the link (text match)">Comment found</th>
                    <th className="font-normal" title="Served over 30 min ago and still not read">Overdue (&gt;30 min)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.days.map((d) => (
                    <tr key={d.day} className="border-t border-zinc-800">
                      <td className="py-1 text-left">{d.day}</td>
                      <td>{n(d.links)}</td>
                      <td>{n(d.clicks)}</td>
                      <td>{n(d.withComment)}</td>
                      <td>
                        {n(d.checked)} <span className="text-zinc-500">({pct(d.checked, d.withComment)})</span>
                      </td>
                      <td>
                        <b className="text-emerald-300">{n(d.found)}</b> <span className="text-zinc-500">({pct(d.found, d.checked)})</span>
                      </td>
                      <td className={d.waiting > 0 ? 'text-amber-300' : 'text-zinc-500'}>{n(d.waiting)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="leading-relaxed text-zinc-500">
              Checked = the link was read again at least 10 min after the click. Comment found = of those, how many show the comment we served.
              The rest are not always unposted: the comment may have been deleted or hidden by TikTok, sit below the comments we can read, or be
              reworded. Clicks under 30 min old that are not read yet are just waiting for the next check window and are not counted as overdue. Overdue = still not read after 30 min; it should stay near zero while the check keeps up.
            </div>
          </>
        )}
      </div>
    </details>
  )
}
