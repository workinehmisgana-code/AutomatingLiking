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
  /** Per genre: block a link once every product had its tries with none of ours found. */
  blockExhausted: Record<string, boolean>
}
interface ProductRow {
  id: string
  genre: string
  active: boolean
}
interface BlockedLink {
  url: string
  genre: string
  blockedAt: string
  title: string
  note: string | null
}

export default function PriorityServe({ genre }: { genre?: string } = {}) {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<Setting | null>(null)
  const [draft, setDraft] = useState<Setting | null>(null)
  const [products, setProducts] = useState<ProductRow[]>([])
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [blockedCounts, setBlockedCounts] = useState<Record<string, number>>({})
  // The modal: null closed, else the links (loading while undefined).
  const [modal, setModal] = useState<{ links?: BlockedLink[]; error?: string } | null>(null)

  async function openBlocked() {
    setModal({})
    try {
      const res = await fetch(
        `/api/admin/priority-serve?blocked=1${genre ? `&genre=${encodeURIComponent(genre)}` : ''}`,
        { cache: 'no-store' }
      )
      const d = await res.json().catch(() => ({}))
      if (!res.ok) setModal({ error: d?.error || 'Could not load the list.' })
      else setModal({ links: Array.isArray(d.links) ? d.links : [] })
    } catch {
      setModal({ error: 'Network error.' })
    }
  }

  useEffect(() => {
    fetch('/api/admin/priority-serve', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d) return
        setSaved(d.setting)
        setDraft(d.setting)
        setProducts(d.products ?? [])
        setBlockedCounts(d.blockedCounts ?? {})
      })
      .catch(() => {})
  }, [])

  // keepDraft: a switch was flipped, so an unsaved reorder / tries edit stays as typed.
  async function save(next: Setting, keepDraft = false) {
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
      setDraft((prev) =>
        keepDraft && prev ? { ...prev, enabled: d.setting.enabled, blockExhausted: d.setting.blockExhausted } : d.setting
      )
      if (d.blockedCounts) setBlockedCounts(d.blockedCounts)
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
  // Blocked links in the genres on screen (one genre, or all of them).
  const blockedTotal = Object.entries(blockedCounts)
    .filter(([g]) => !genre || g === genre)
    .reduce((n, [, v]) => n + v, 0)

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
          <span className="font-normal text-zinc-500">— TikTok: try products in order, lock in the one that sticks</span>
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
          {blockedTotal > 0 && (
            <span className="text-[11px] rounded px-1.5 py-0.5 border text-rose-200 bg-rose-600/15 border-rose-500/40">
              {blockedTotal.toLocaleString()} blocked
            </span>
          )}
          <span className="text-zinc-500 text-xs">{open ? '▴' : '▾'}</span>
        </span>
      </button>
      {open && (
        <div className="px-4 pb-4 space-y-3">
          <p className="text-xs text-zinc-500 leading-relaxed">
            TikTok links only — other platforms keep the usual way. On, it replaces the revive rule on TikTok
            links and goes <b className="text-zinc-300">strictly in order</b>: every TikTok link is first served the <b className="text-zinc-300">top</b> product of its genre, and no lower product is served on it while a higher one still has tries. After
            that product has been served the set number of times on the link and the comment check has found
            none of ours there, the link moves to the <b className="text-zinc-300">next</b> product, and so on.
            After the <b className="text-zinc-300">last</b> product has had its tries too with none of ours
            found, each genre&apos;s own switch decides: <b className="text-zinc-300">block the link</b> — not
            served again for any product, reason shown on the Blocked links list (lifted by itself if the last
            try&apos;s comment turns up in a later check) — or start again from the top. As soon as the check finds one of our comments on a
            link, the link is <b className="text-zinc-300">locked</b> to that product — nothing else is served on
            it again. Off: the usual way — the product already leading a link keeps it. The comment check reads
            served links every 10 minutes, about 10 minutes after they are served.
          </p>
          <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-300">
            <button
              type="button"
              onClick={() => void save({ ...saved, enabled: !saved.enabled }, true)}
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
            <button
              type="button"
              onClick={() => void openBlocked()}
              className="rounded-lg px-3 py-1 border border-rose-500/40 bg-rose-600/10 text-rose-200 hover:bg-rose-600/20"
              title="The links priority serving blocked because every product had its tries and none of ours was found"
            >
              🚫 Blocked links: {blockedTotal.toLocaleString()}
            </button>
            {note && <span className="text-emerald-400 text-[11px]">{note}</span>}
            {err && <span className="text-red-400 text-[11px]">{err}</span>}
          </div>
          {modal && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
              onClick={() => setModal(null)}
            >
              <div
                className="w-full max-w-4xl max-h-[85vh] flex flex-col rounded-xl border border-zinc-800 bg-zinc-900 shadow-xl"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-zinc-800">
                  <h3 className="text-sm font-semibold text-white">
                    🚫 Blocked by priority serving
                    {genre ? ` — ${GENRE_LABELS[genre] ?? genre}` : ''}
                    {modal.links && (
                      <span className="ml-2 font-normal text-zinc-500">
                        {modal.links.length.toLocaleString()}
                        {modal.links.length < blockedTotal ? ` of ${blockedTotal.toLocaleString()} (newest)` : ''} link
                        {modal.links.length === 1 ? '' : 's'}
                      </span>
                    )}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setModal(null)}
                    className="text-zinc-400 hover:text-white text-lg leading-none"
                    aria-label="Close"
                  >
                    ×
                  </button>
                </div>
                <div className="overflow-y-auto">
                  {!modal.links && !modal.error && <p className="px-4 py-6 text-xs text-zinc-500">Loading…</p>}
                  {modal.error && <p className="px-4 py-6 text-xs text-red-400">{modal.error}</p>}
                  {modal.links && modal.links.length === 0 && (
                    <p className="px-4 py-6 text-xs text-zinc-500">No links blocked by priority serving yet.</p>
                  )}
                  {modal.links?.map((l) => (
                    <div key={`${l.url}|${l.genre}`} className="px-4 py-2 border-b border-zinc-800/60 text-xs">
                      <div className="flex items-center gap-3">
                        <span className="w-32 shrink-0 text-zinc-500 tabular-nums">
                          {new Date(l.blockedAt).toLocaleString()}
                        </span>
                        <span className="w-20 shrink-0 text-zinc-400">{GENRE_LABELS[l.genre] ?? l.genre}</span>
                        <a
                          href={l.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate text-zinc-200 hover:text-rose-300"
                        >
                          {l.url}
                        </a>
                      </div>
                      {l.title && <p className="mt-0.5 pl-[13.75rem] truncate text-[11px] text-zinc-500">{l.title}</p>}
                      {l.note && <p className="mt-0.5 pl-[13.75rem] text-[11px] text-amber-400/80">{l.note}</p>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          {genres.map((g) => {
            const list = full.filter((p) => byId.get(p)?.genre === g)
            return (
              <div key={g}>
                <div className="flex flex-wrap items-center gap-3 mb-1">
                  <p className="text-[11px] uppercase tracking-wide text-zinc-500">{GENRE_LABELS[g] ?? g}</p>
                  <label
                    className="flex items-center gap-1.5 text-[11px] text-zinc-300"
                    title="On: once every product has had its tries on a link and none of ours was found, the link is blocked (reason recorded). Off: it starts again from the top product."
                  >
                    <input
                      type="checkbox"
                      checked={saved.blockExhausted?.[g] === true}
                      disabled={busy}
                      onChange={(e) =>
                        void save(
                          {
                            ...saved,
                            blockExhausted: { ...(saved.blockExhausted ?? {}), [g]: e.target.checked },
                          },
                          true
                        )
                      }
                      className="accent-rose-500"
                    />
                    Block the link when every product is used up
                    <span className={saved.blockExhausted?.[g] ? 'text-rose-300' : 'text-zinc-500'}>
                      ({saved.blockExhausted?.[g] ? 'on' : 'off'})
                    </span>
                  </label>
                </div>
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
