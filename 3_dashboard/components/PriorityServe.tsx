'use client'

import { useEffect, useState } from 'react'
import { GENRE_LABELS } from '@/lib/config'

// Admin panel for PRIORITY SERVING (lib/db PriorityServe): rank the products,
// set how many serves each gets on a link before the next one is tried. The
// ranking is per genre on screen — a link is only ever served its own genre's
// products — and saved as one list.

interface Setting {
  enabled: boolean
  order: string[]
  tries: number
}
interface ProductRow {
  id: string
  genre: string
  active: boolean
}

export default function PriorityServe({ genre }: { genre?: string } = {}) {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<Setting | null>(null)
  const [draft, setDraft] = useState<Setting | null>(null)
  const [products, setProducts] = useState<ProductRow[]>([])
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')

  useEffect(() => {
    fetch('/api/admin/priority-serve', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return
        setSaved(d.setting)
        setDraft(d.setting)
        setProducts(d.products ?? [])
      })
      .catch(() => {})
  }, [])

  async function save(next: Setting) {
    setBusy(true)
    setErr('')
    setNote('')
    try {
      const res = await fetch('/api/admin/priority-serve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setting: next }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(d?.error || 'Could not save.')
        return
      }
      setSaved(d.setting)
      setDraft(d.setting)
      setNote('Saved — serving follows it within a minute or two.')
    } catch {
      setErr('Network error while saving.')
    } finally {
      setBusy(false)
    }
  }

  if (!saved || !draft) return null

  // Every product in the stored order, then any never ranked, so the list on
  // screen is the full ranking that gets saved.
  const ids = products.map((p) => p.id)
  const full = [...draft.order.filter((p) => ids.includes(p)), ...ids.filter((p) => !draft.order.includes(p)).sort()]
  const genres = Array.from(new Set(products.map((p) => p.genre))).filter((g) => !genre || g === genre)
  const byId = new Map(products.map((p) => [p.id, p]))

  function move(id: string, dir: -1 | 1) {
    if (!draft) return
    const g = byId.get(id)?.genre
    const same = full.filter((p) => byId.get(p)?.genre === g)
    const i = same.indexOf(id)
    const j = i + dir
    if (j < 0 || j >= same.length) return
    const swapped = [...same]
    ;[swapped[i], swapped[j]] = [swapped[j], swapped[i]]
    // Put the genre's new order back into the slots its products held.
    let k = 0
    const next = full.map((p) => (byId.get(p)?.genre === g ? swapped[k++] : p))
    setDraft({ ...draft, order: next })
  }

  const dirty =
    JSON.stringify(full) !== JSON.stringify([...saved.order.filter((p) => ids.includes(p)), ...ids.filter((p) => !saved.order.includes(p)).sort()]) ||
    draft.tries !== saved.tries

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/40">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left"
      >
        <span className="text-sm font-semibold text-white">
          🥇 Priority serving{' '}
          <span className="font-normal text-zinc-500">— try products in order, lock in the one that sticks</span>
        </span>
        <span className="flex items-center gap-2">
          <span
            className={`text-[11px] rounded px-1.5 py-0.5 border ${
              saved.enabled
                ? 'text-emerald-200 bg-emerald-600/15 border-emerald-500/40'
                : 'text-zinc-400 bg-zinc-800 border-zinc-700'
            }`}
          >
            {saved.enabled ? `on · ${saved.tries} tries each` : 'off'}
          </span>
          <span className="text-zinc-500 text-xs">{open ? '▴' : '▾'}</span>
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3">
          <p className="text-xs text-zinc-500 leading-relaxed">
            On: every link is first served the <b className="text-zinc-300">top</b> product of its genre. After
            that product has been served the set number of times on the link and the comment check has found
            none of ours there, the link moves to the <b className="text-zinc-300">next</b> product, and so on
            (past the last it starts again from the top). As soon as the check finds one of our comments on a
            link, the link is <b className="text-zinc-300">locked</b> to that product — nothing else is served on
            it again. Off: the usual way — the product already leading a link keeps it. The comment check reads
            served links every 10 minutes, about 10 minutes after they are served.
          </p>
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
            <button
              type="button"
              onClick={() => void save({ ...draft, order: full, enabled: !saved.enabled })}
              disabled={busy}
              className={`rounded-lg px-3 py-1 border disabled:opacity-40 ${
                saved.enabled
                  ? 'border-zinc-700 text-zinc-300 hover:bg-zinc-800'
                  : 'border-emerald-500/50 bg-emerald-600/20 text-emerald-200 hover:bg-emerald-600/30'
              }`}
            >
              {saved.enabled ? 'Turn off' : 'Turn on'}
            </button>
            <label className="flex items-center gap-2">
              <span>Tries per product on a link</span>
              <input
                type="number"
                min={1}
                step={1}
                value={draft.tries}
                onChange={(e) => setDraft({ ...draft, tries: Math.max(1, Math.round(Number(e.target.value) || 1)) })}
                disabled={busy}
                className="w-16 bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-center text-zinc-100 tabular-nums"
              />
            </label>
            <button
              type="button"
              onClick={() => void save({ ...draft, order: full })}
              disabled={busy || !dirty}
              className="rounded-lg px-3 py-1 border border-zinc-700 bg-zinc-800 text-white hover:bg-zinc-700 disabled:opacity-40"
            >
              {busy ? 'Saving…' : 'Save order and tries'}
            </button>
            {note && <span className="text-emerald-400 text-[11px]">{note}</span>}
            {err && <span className="text-red-400 text-[11px]">{err}</span>}
          </div>
          {genres.map((g) => {
            const list = full.filter((p) => byId.get(p)?.genre === g)
            return (
              <div key={g}>
                <p className="text-[11px] uppercase tracking-wide text-zinc-500 mb-1">{GENRE_LABELS[g] ?? g}</p>
                <ol className="space-y-1">
                  {list.map((p, i) => {
                    const row = byId.get(p)
                    return (
                      <li
                        key={p}
                        className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-2 py-1 text-sm"
                      >
                        <span className="w-6 text-zinc-500 tabular-nums text-xs">{i + 1}.</span>
                        <span className={row?.active ? 'text-zinc-100' : 'text-zinc-500'}>{p}</span>
                        {!row?.active && <span className="text-[10px] text-zinc-600">not active — skipped</span>}
                        <span className="ml-auto flex gap-1">
                          <button
                            type="button"
                            onClick={() => move(p, -1)}
                            disabled={busy || i === 0}
                            className="text-xs px-1.5 rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800 disabled:opacity-30"
                            aria-label={`Move ${p} up`}
                          >
                            ▲
                          </button>
                          <button
                            type="button"
                            onClick={() => move(p, 1)}
                            disabled={busy || i === list.length - 1}
                            className="text-xs px-1.5 rounded border border-zinc-700 text-zinc-300 hover:bg-zinc-800 disabled:opacity-30"
                            aria-label={`Move ${p} down`}
                          >
                            ▼
                          </button>
                        </span>
                      </li>
                    )
                  })}
                </ol>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
