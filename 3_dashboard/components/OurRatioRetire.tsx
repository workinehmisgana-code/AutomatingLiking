'use client'

import { useEffect, useState } from 'react'
import { genreLabel } from '@/lib/config'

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

  async function save(v: number, min: number = Number(minDraft) || 0, reset = false) {
    setBusy(true)
    setNote('')
    try {
      const res = await fetch('/api/admin/ratio-retire', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reset ? { genre, reset: true } : { pct: v, minComments: min, ...(genre ? { genre } : {}) }),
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
      setNote('Saved — the feeds use it within a minute.')
    } finally {
      setBusy(false)
    }
  }

  if (pct === null) return <div className="text-xs text-zinc-600">Loading ratio retirement…</div>
  const changed = Number(draft) !== pct || (Number(minDraft) || 0) !== minComments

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
              (minComments > 0 ? ` · at least ${minComments.toLocaleString()} of ours` : '')
            : 'off'}
        </span>
      </div>
      <label className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-zinc-300">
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
