'use client'

import { useEffect, useRef, useState } from 'react'

// 💬 Extract served links — read the comments of every TikTok link that has been
// handed to a worker, from the beginning or since a chosen time.
//
// The job lives on the server (/api/admin/links/scan-served), which records
// each link as it is read. This component only asks for the next slice until
// there is none left, so anything that interrupts it — an error, a closed tab —
// is repaired by pressing the button again: it carries on where it stopped.

interface JobInfo { since: number; until: number; total: number; done: number; withOurs: number; startedAt: number }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
/** About 50 links a minute. */
const roughly = (links: number) => {
  const min = Math.max(1, Math.round(links / 50))
  return min < 90 ? `${min} minute(s)` : `${(min / 60).toFixed(1)} hours`
}
const when = (ms: number) => (ms ? new Date(ms).toLocaleString() : 'the beginning')

export default function ServedExtract({ onDone }: { onDone?: () => void }) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'all' | 'since'>('since')
  const [sinceText, setSinceText] = useState('')
  const [count, setCount] = useState<number | null>(null)
  const [job, setJob] = useState<JobInfo | null>(null)
  const [running, setRunning] = useState(false)
  const [done, setDone] = useState(0)
  const [total, setTotal] = useState(0)
  const [withOurs, setWithOurs] = useState(0)
  const [unread, setUnread] = useState(0)
  const [note, setNote] = useState('')
  const [state, setState] = useState<'idle' | 'running' | 'done' | 'stopped' | 'failed'>('idle')
  const stop = useRef(false)

  const since = mode === 'all' ? 0 : sinceText ? new Date(sinceText).getTime() : NaN
  const sinceOk = Number.isFinite(since)

  // The unfinished job, if any, when the box opens.
  useEffect(() => {
    if (!open || running) return
    fetch('/api/admin/links/scan-served')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setJob(d?.job ?? null))
      .catch(() => {})
  }, [open, running])

  // How many links the chosen start time covers.
  useEffect(() => {
    if (!open || running || !sinceOk) { setCount(null); return }
    let off = false
    const t = setTimeout(() => {
      fetch(`/api/admin/links/scan-served?since=${since ? encodeURIComponent(new Date(since).toISOString()) : ''}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (!off) setCount(typeof d?.total === 'number' ? d.total : null) })
        .catch(() => {})
    }, 300)
    return () => { off = true; clearTimeout(t) }
  }, [open, running, since, sinceOk])

  async function run(from: number, fresh: boolean) {
    stop.current = false
    setRunning(true)
    setState('running')
    setUnread(0)
    setNote(fresh ? 'Starting…' : 'Carrying on from where it stopped…')
    let offset = 0
    let pass = 1
    let passUnread = 0
    let errors = 0
    let first = true
    try {
      for (;;) {
        if (stop.current) { setState('stopped'); setNote('Stopped. What was read is saved — press Continue to carry on.'); return }
        let d: Record<string, unknown> | null = null
        let failure = ''
        try {
          const res = await fetch('/api/admin/links/scan-served', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ since: from, offset, fresh: fresh && first }),
          })
          d = await res.json().catch(() => null)
          if (!res.ok || !d) failure = String(d?.error || `the server answered ${res.status}`)
        } catch {
          failure = 'the connection dropped'
        }
        if (failure) {
          // NOT THE END. Everything read so far is saved on the server; wait
          // and ask again, longer each time. A slice that was cut off is
          // simply asked for again and skips what it had finished.
          errors++
          if (errors > 12) {
            setState('failed')
            setNote(`Stopped after ${errors - 1} tries in a row (${failure}). Nothing is lost — press Continue to carry on from here.`)
            return
          }
          const wait = Math.min(60, 3 * errors)
          setNote(`A request failed (${failure}) — trying again in ${wait}s (try ${errors} of 12). Nothing is lost.`)
          await sleep(wait * 1000)
          continue
        }
        errors = 0
        first = false
        const r = d as { total: number; done: number; nextOffset: number; passEnd: boolean; unreadable: number; withOurs: number }
        setTotal(r.total)
        setDone(r.done)
        setWithOurs(r.withOurs)
        passUnread += r.unreadable || 0
        setNote(
          `${r.withOurs.toLocaleString()} link(s) carry one of our comments` +
            (passUnread ? ` · ${passUnread.toLocaleString()} could not be read yet` : '') +
            (pass > 1 ? ` · pass ${pass}: trying the unread ones again` : '')
        )
        if (r.passEnd) {
          const left = r.total - r.done
          // Another go at what would not read — twice more, then they are said.
          if (left > 0 && pass < 3 && passUnread > 0) {
            pass++
            passUnread = 0
            offset = 0
            await sleep(4000)
            continue
          }
          await fetch('/api/admin/links/scan-served', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ since: from, finish: true }),
          }).catch(() => {})
          setUnread(left)
          setState('done')
          setNote(
            `Done — ${r.done.toLocaleString()} link(s) read, ${r.withOurs.toLocaleString()} carry one of our comments.` +
              (left > 0 ? ` ${left.toLocaleString()} could not be read after three tries (deleted, private or refused).` : '')
          )
          onDone?.()
          return
        }
        offset = r.nextOffset
      }
    } finally {
      setRunning(false)
    }
  }

  const shownTotal = total || job?.total || 0
  const shownDone = total ? done : job?.done ?? 0
  const pct = state === 'done' ? 100 : shownTotal ? Math.min(100, Math.round((100 * shownDone) / shownTotal)) : 0
  const sameAsJob = !!job && sinceOk && job.since === since

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Read the comments of every TikTok link that has been served to a worker — from the beginning or since a time you pick: our products' comments on each, and how many others there are. It resumes where it stopped."
        className={`text-sm rounded-lg px-3 py-1.5 border transition-colors ${
          running
            ? 'text-amber-200 bg-amber-600/20 border-amber-500/40'
            : 'text-white bg-zinc-800 hover:bg-zinc-700 border-zinc-700'
        }`}
      >
        {running ? `💬 Extracting served links… ${pct}%` : '💬 Extract served links'}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={() => setOpen(false)}>
          <div
            className="bg-zinc-900 border border-zinc-700 rounded-xl max-w-md w-full p-5 max-h-[92vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="text-sm font-semibold text-white mb-1">Extract comments from served links</div>
            <div className="text-xs text-zinc-500 mb-4 leading-relaxed">
              Reads the comments of every TikTok link that was handed to a worker and saves, for each link,
              our products&apos; comments and how many comments there are from everyone else.
            </div>

            <div className="space-y-2 mb-4">
              <label className="flex items-center gap-2 text-sm text-zinc-200">
                <input type="radio" checked={mode === 'since'} disabled={running} onChange={() => setMode('since')} />
                Links served after
                <input
                  type="datetime-local"
                  value={sinceText}
                  disabled={running || mode !== 'since'}
                  onChange={(e) => setSinceText(e.target.value)}
                  className="text-sm text-zinc-100 bg-zinc-800 border border-zinc-700 rounded-md px-2 py-1 disabled:opacity-40"
                />
              </label>
              <label className="flex items-center gap-2 text-sm text-zinc-200">
                <input type="radio" checked={mode === 'all'} disabled={running} onChange={() => setMode('all')} />
                Every link ever served (from the beginning)
              </label>
              {!running && sinceOk && count !== null && (
                <div className="text-xs text-zinc-500">
                  {count.toLocaleString()} link(s) — roughly {roughly(count)} of reading.
                </div>
              )}
            </div>

            {job && !running && state !== 'done' && (
              <div className="text-xs text-amber-300/90 bg-amber-500/10 border border-amber-500/30 rounded-lg p-2.5 mb-4 leading-relaxed">
                An extraction of links served since {when(job.since)} stopped at{' '}
                {job.done.toLocaleString()} of {job.total.toLocaleString()}.
                <button
                  type="button"
                  onClick={() => { setTotal(job.total); setDone(job.done); setWithOurs(job.withOurs); void run(job.since, false) }}
                  className="ml-2 underline text-amber-200 hover:text-white"
                >
                  Continue it
                </button>
              </div>
            )}

            {(state !== 'idle' || running) && (
              <div className="mb-4" role="status" aria-live="polite">
                <div className="flex items-baseline justify-between gap-2 mb-1">
                  <span className="text-xs text-zinc-300 tabular-nums">
                    {shownDone.toLocaleString()} of {shownTotal.toLocaleString()} links
                  </span>
                  <span className="text-xs text-zinc-400 tabular-nums">{pct}%</span>
                </div>
                <div className="h-2.5 rounded-full bg-zinc-800 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
                  <div
                    className={`h-full transition-all duration-700 ${
                      state === 'done' ? 'bg-emerald-500' : state === 'failed' ? 'bg-red-500' : state === 'stopped' ? 'bg-amber-500' : 'bg-teal-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="text-xs text-zinc-500 mt-1.5 leading-relaxed">{note}</div>
                {state === 'done' && unread > 0 && (
                  <div className="text-[11px] text-zinc-600 mt-1">Our comments found so far: {withOurs.toLocaleString()} link(s).</div>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              {running ? (
                <button
                  type="button"
                  onClick={() => { stop.current = true; setNote('Stopping after this batch…') }}
                  className="flex-1 text-sm text-amber-200 bg-amber-600/20 border border-amber-500/40 hover:bg-amber-600/30 rounded-lg px-3 py-2"
                >
                  ■ Stop
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!sinceOk || count === 0}
                  onClick={() => {
                    if (sameAsJob) { setTotal(job!.total); setDone(job!.done); void run(since, false); return }
                    if (job && !confirm(
                      `An unfinished extraction (since ${when(job.since)}, ${job.done.toLocaleString()} of ${job.total.toLocaleString()}) will be dropped and a new one started. Carry on?`
                    )) return
                    setTotal(count ?? 0); setDone(0); setWithOurs(0)
                    void run(since, true)
                  }}
                  className="flex-1 text-sm text-white bg-teal-600 hover:bg-teal-500 disabled:opacity-40 rounded-lg px-3 py-2 transition-colors"
                >
                  {sameAsJob ? '▶ Continue from where it stopped' : '💬 Start extracting'}
                </button>
              )}
              {!running && sameAsJob && (
                <button
                  type="button"
                  onClick={() => {
                    if (!confirm('Start again from the first link? What was read stays saved, but every link is read again.')) return
                    setTotal(count ?? 0); setDone(0); setWithOurs(0)
                    void run(since, true)
                  }}
                  className="text-sm text-zinc-400 hover:text-zinc-200 border border-zinc-700 rounded-lg px-3 py-2"
                >
                  Start over
                </button>
              )}
              <button type="button" onClick={() => setOpen(false)} className="text-sm text-zinc-400 hover:text-zinc-200 rounded-lg px-3 py-2">
                Close
              </button>
            </div>
            {running && (
              <div className="text-[11px] text-zinc-600 mt-2">
                Keep this page open while it runs. If it is closed or fails, press the button again and it carries on.
              </div>
            )}
          </div>
        </div>
      )}
    </>
  )
}
