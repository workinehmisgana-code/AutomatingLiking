'use client'

import { useEffect, useState } from 'react'
import { genreLabel } from '@/lib/config'

interface Step { upTo: string; pct: string; min: string }
const toDraft = (s: { upTo: number | null; pct: number; min: number }[]): Step[] =>
  s.map((r) => ({ upTo: r.upTo === null ? '' : String(r.upTo), pct: String(r.pct), min: String(r.min) }))
// Comment-count bands 10 wide, then 20 wide; the share falls as the section grows.
const SUGGESTED: Step[] = [
  { upTo: '10', pct: '50', min: '2' },
  { upTo: '20', pct: '40', min: '2' },
  { upTo: '30', pct: '30', min: '3' },
  { upTo: '50', pct: '25', min: '3' },
  { upTo: '70', pct: '20', min: '4' },
  { upTo: '90', pct: '15', min: '5' },
  { upTo: '', pct: '10', min: '5' },
]

/**
 * The ratio retirement setting: a TikTok link leaves every worker's list once
 * our products' comments make up this percentage of its comments.
 */
export default function OurRatioRetire({ genre = '' }: { genre?: string } = {}) {
  // With the master genre switch on a genre this is THAT genre's own rule (a value you have not
  // changed follows the shared one); on All it is the shared rule the other genres follow.
  const [own, setOwn] = useState({ pct: false, min: false })
  const [pct, setPct] = useState<number | null>(null)
  const [draft, setDraft] = useState('')
  const [minComments, setMinComments] = useState(0)
  const [minDraft, setMinDraft] = useState('0')
  const [retired, setRetired] = useState(0)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  // Size tiers: saved ones, and the table being edited.
  const [steps, setSteps] = useState<Step[]>([])
  const [rows, setRows] = useState<Step[]>([])

  useEffect(() => {
    setPct(null)
    fetch('/api/admin/ratio-retire' + (genre ? `?genre=${encodeURIComponent(genre)}` : ''), { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return
        setOwn(d.own ?? { pct: false, min: false })
        setPct(d.pct)
        setDraft(String(d.pct))
        setMinComments(Number(d.minComments) || 0)
        setMinDraft(String(Number(d.minComments) || 0))
        setRetired(Number(d.retired) || 0)
        setSteps(toDraft(d.steps ?? []))
        setRows(toDraft(d.steps ?? []))
      })
      .catch(() => {})
  }, [genre])

  // The retired count follows the comment scan, which keeps landing while the page is open: re-read it
  // every minute (only the count, so a value being typed is never overwritten).
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden) return
      fetch('/api/admin/ratio-retire' + (genre ? `?genre=${encodeURIComponent(genre)}` : ''), { cache: 'no-store' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => d && setRetired(Number(d.retired) || 0))
        .catch(() => {})
    }, 60_000)
    return () => clearInterval(t)
  }, [genre])

  async function save(v: number, min: number = Number(minDraft) || 0, reset = false, tiers?: Step[]) {
    setBusy(true)
    setNote('')
    try {
      const body = reset
        ? { genre, reset: true }
        : tiers
          ? {
              steps: tiers.map((r) => ({ upTo: r.upTo.trim() === '' ? null : Number(r.upTo), pct: Number(r.pct), min: Number(r.min) || 0 })),
              ...(genre ? { genre } : {}),
            }
          : { pct: v, minComments: min, ...(genre ? { genre } : {}) }
      const res = await fetch('/api/admin/ratio-retire', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        setNote(d?.error || 'Could not save.')
        return
      }
      setOwn(d.own ?? { pct: false, min: false })
      setPct(d.pct)
      setDraft(String(d.pct))
      setMinComments(Number(d.minComments) || 0)
      setMinDraft(String(Number(d.minComments) || 0))
      setRetired(Number(d.retired) || 0)
      setSteps(toDraft(d.steps ?? []))
      setRows(toDraft(d.steps ?? []))
      setNote('Saved — the feeds use it within a minute.')
    } finally {
      setBusy(false)
    }
  }

  if (pct === null) return <div className="text-xs text-zinc-600">Loading ratio retirement…</div>
  const changed = Number(draft) !== pct || (Number(minDraft) || 0) !== minComments
  const tiered = steps.length > 0
  const rowsChanged = JSON.stringify(rows) !== JSON.stringify(steps)
  const rowsOk = rows.every((r, i) => r.pct.trim() !== '' && (r.upTo.trim() !== '' ? Number(r.upTo) >= 1 : i === rows.length - 1))
  const setRow = (i: number, k: keyof Step, v: string) => setRows(rows.map((r, j) => (j === i ? { ...r, [k]: v } : r)))
  const cell = 'w-16 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-center text-zinc-100 tabular-nums disabled:opacity-50'

  return (
    <div className="mt-3 rounded-lg border border-zinc-800 p-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-300">
        <span className="text-sm font-semibold text-white">🎯 TikTok: retire by our comment share</span>
        {genre && (
          <span className="text-[11px] text-emerald-300/90">
            {genreLabel(genre)} ·{' '}
            {own.pct || own.min
              ? `own${own.pct && own.min ? '' : own.pct ? ' percentage' : ' minimum'}, the rest shared`
              : 'shared'}
            {(own.pct || own.min) && (
              <button
                type="button"
                onClick={() => void save(0, 0, true)}
                disabled={busy}
                className="ml-1 underline text-zinc-400 hover:text-zinc-200 disabled:opacity-50"
              >
                use shared
              </button>
            )}
          </span>
        )}
        <span
          className={`text-[11px] rounded px-1.5 py-0.5 border ${
            pct > 0
              ? 'text-amber-200 bg-amber-600/15 border-amber-500/40'
              : 'text-zinc-400 bg-zinc-800 border-zinc-700'
          }`}
        >
          {pct > 0
            ? `on · ${retired.toLocaleString()} link(s) retired now` +
              (tiered ? ` · ${steps.length} size tier(s)` : minComments > 0 ? ` · at least ${minComments.toLocaleString()} of ours` : '')
            : 'off'}
        </span>
      </div>
      <label className={`mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-zinc-300 ${tiered ? 'opacity-40' : ''}`}>
        <span>Retire a TikTok link once our products&apos; comments are</span>
        <input
          type="number"
          inputMode="decimal"
          min={0}
          max={100}
          step={0.5}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={busy}
          className="w-16 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-center text-zinc-100 tabular-nums disabled:opacity-50"
        />
        <span>% or more of its comments</span>
        <span className="font-semibold text-amber-300">AND</span>
        <span>at least</span>
        <input
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          value={minDraft}
          onChange={(e) => setMinDraft(e.target.value)}
          disabled={busy}
          className="w-20 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-center text-zinc-100 tabular-nums disabled:opacity-50"
        />
        <span>of its comments are our products&apos;</span>
        <button
          type="button"
          onClick={() => void save(Number(draft))}
          disabled={busy || !changed || draft.trim() === ''}
          className="text-xs text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-3 py-1 disabled:opacity-40"
        >
          {busy ? 'Saving…' : 'Save'}
        </button>
        {pct > 0 && (
          <button
            type="button"
            onClick={() => void save(0, minComments)}
            disabled={busy}
            className="text-xs text-zinc-400 hover:text-zinc-200 border border-zinc-700 rounded-lg px-3 py-1 disabled:opacity-40"
          >
            Turn off
          </button>
        )}
        {note && <span className="text-[11px] text-emerald-400">{note}</span>}
      </label>
      {tiered && <p className="text-[11px] text-amber-300/80 mt-1">The size tiers below are in use; the single percentage above is ignored until you remove them.</p>}

      <div className="mt-3 border-t border-zinc-800 pt-3 text-xs text-zinc-300">
        <div className="mb-1 font-semibold text-zinc-200">Size tiers — the more comments a video has, the smaller the share needed</div>
        <div className="space-y-1.5">
          {rows.map((r, i) => (
            <div key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="w-28">{r.upTo.trim() === '' ? 'Videos above that' : 'Videos with up to'}</span>
              {r.upTo.trim() === '' && i === rows.length - 1 ? (
                <span className="w-16 text-center text-zinc-500">∞</span>
              ) : (
                <input type="number" min={1} step={1} value={r.upTo} disabled={busy} onChange={(e) => setRow(i, 'upTo', e.target.value)} className={cell} />
              )}
              <span>comments: retire at</span>
              <input type="number" min={0} max={100} step={0.5} value={r.pct} disabled={busy} onChange={(e) => setRow(i, 'pct', e.target.value)} className={cell} />
              <span>% and at least</span>
              <input type="number" min={0} step={1} value={r.min} disabled={busy} onChange={(e) => setRow(i, 'min', e.target.value)} className={cell} />
              <span>of ours</span>
              <button type="button" disabled={busy} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="text-zinc-500 hover:text-red-300">✕</button>
            </div>
          ))}
          {rows.length === 0 && <div className="text-zinc-500">No tiers: the single percentage above applies to every video.</div>}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" disabled={busy} onClick={() => {
            const open = rows.findIndex((r) => r.upTo.trim() === '')
            const last = rows.filter((r) => r.upTo.trim() !== '').pop()
            const next: Step = { upTo: String((Number(last?.upTo) || 0) + 10), pct: last?.pct ?? '50', min: last?.min ?? '2' }
            setRows(open >= 0 ? [...rows.slice(0, open), next, ...rows.slice(open)] : [...rows, next])
          }} className="border border-zinc-700 rounded-lg px-3 py-1 text-zinc-300 hover:bg-zinc-800">+ Add a tier</button>
          <button type="button" disabled={busy} onClick={() => setRows(SUGGESTED)} className="border border-zinc-700 rounded-lg px-3 py-1 text-zinc-300 hover:bg-zinc-800">Fill with suggested tiers</button>
          <button type="button" disabled={busy || !rowsChanged || !rowsOk} onClick={() => void save(0, 0, false, rows)} className="text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-3 py-1 disabled:opacity-40">{busy ? 'Saving…' : 'Save tiers'}</button>
          {tiered && <button type="button" disabled={busy} onClick={() => void save(0, 0, false, [])} className="text-zinc-400 hover:text-zinc-200 border border-zinc-700 rounded-lg px-3 py-1">Remove tiers</button>}
        </div>
        <p className="text-[11px] text-zinc-600 mt-1.5">
          A video falls in the first tier whose limit its comment count (as the scan reports it) does not exceed; the last tier,
          with no limit, takes everything above. Each tier has its own share and its own minimum of ours. Nothing changes until you save.
        </p>
      </div>

      <p className="text-[11px] text-zinc-600 mt-1.5">
        Counted from the comment scan: our comments found on the video over the comment count
        TikTok reports. A link that has not been scanned yet is not affected. Works alongside the
        click quota — a link retires on whichever comes first. 0 % turns it off. The minimum is
        how many of our products&apos; comments the scan must have found on the video (0 = no
        minimum): a link with fewer of ours stays in circulation whatever its share, so a small
        section is not retired by one or two of ours.
      </p>
    </div>
  )
}
