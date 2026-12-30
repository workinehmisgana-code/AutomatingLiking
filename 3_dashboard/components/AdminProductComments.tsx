'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import {
  COMMENT_VOICES,
  isCommentVoice,
  isPersonal,
  isBrandCom,
  normaliseMix,
  PERSONAL_LEVELS,
  type BrandCom,
  productForms,
  productWords,
  TOP_LIST_BOUNDS,
  type CommentStyle,
  type CommentVoice,
  type MixFeature,
  type Personal,
  type LinkCategory,
  type Product,
  type TopListRank,
  type TopListSetting,
} from '@/lib/config'
import {
  buildAudiencePrompt,
  defaultOptionPrompt,
  EDITED_PROMPT_PLACEHOLDERS,
  OPTION_PROMPT_KEYS,
  OPTION_PROMPT_LABELS,
  type OptionPromptKey,
  type OptionPrompts,
} from '@/lib/prompts'
import LlmModelPicker from '@/components/LlmModelPicker'

/** One row of the measured list, as the settings endpoint returns it. */
/** The non-empty lines of the "serve the name as" box. */
function aliasList(v: string): string[] {
  return v.split(/\r?\n/).map((x) => x.trim()).filter(Boolean)
}

interface TopRow {
  text: string
  /** Its chance of being the one served, in percent (proportional to ratio). */
  chance?: number
  /** Videos this comment is on, inside the window. */
  links: number
  /** Percent of servings that ended up on a link, or null if too few to judge. */
  ratio: number | null
  /** Times it was handed out in the window. */
  served: number
}

const RANK_LABEL: Record<TopListRank, string> = {
  links: 'most links',
  ratio: 'best ratio',
  balanced: 'reach + ratio',
}

const RANK_HINT: Record<TopListRank, string> = {
  links: 'The comments on the most videos. Rewards what has been handed out a lot, whether or not it lands often.',
  ratio: 'The comments that land most often per serving. Rewards a high hit rate even on few servings — so anything served under 20 times is left out.',
  balanced: 'Half reach, half hit rate, each scored against the best in the list. The middle answer: nothing wins on volume alone or on a lucky handful.',
}

function fmtWhen(iso: string | null): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const mins = Math.round((Date.now() - d.getTime()) / 60000)
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.round(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  return `${Math.round(hrs / 24)}d ago`
}

interface AudienceSet {
  category: string
  comments: string[]
  generatedAt: string | null
  /** The voices this set is REBUILT from, in the order they were added. */
  voices: string[]
  /** The comments by voice: one tab each. A line in `comments` in none of these predates voice tracking. */
  byVoice?: Record<string, string[]>
  /** The admin's own wording for this audience's prompt; null = built from the settings. */
  editedPrompt?: string | null
  editedAt?: string | null
}

// Why a set would be built from more than one batch. Long enough to be worth
// naming rather than inlining into three copies of the same button.
const ADD_BATCH_HINT =
  'Generate another batch in the voice selected above and ADD it to that voice\'s ' +
  "tab for this audience, keeping what is already there.\n\n" +
  'Duplicates are dropped, so adding twice does not double the tab.\n\n' +
  'Generate / Regenerate rewrites every voice instead.'

// Why you would add to all three at once rather than one at a time.
const ADD_ALL_HINT =
  'Generate a batch in the voice selected below and ADD it to that voice\'s tab ' +
  'in all three audience sets, keeping what is already there.\n\n' +
  'Duplicates are dropped, so pressing twice does not double anything.\n\n' +
  'Generate / Regenerate rewrites every voice instead.'

// What each voice tab holds, in a line - shown above its comments.
const VOICE_BLURB: Record<string, string> = {
  question: 'asks the creator to compare, try or make a video on it',
  curious: "a statement of interest, as a viewer of somebody else's humanizer / detector video - not a question",
  recommendation: 'a pointer that it is a good choice - a light personal touch at most, nothing specific',
  informational: 'what it is, stated flatly - a light personal note at most, nothing specific',
  story: 'a past-tense scene: one specific moment, no verdict',
  tip: 'an instruction to other viewers, starting with a verb',
  reaction: "a spontaneous burst under somebody else's humanizer / detector video - a statement, not a question",
  agree: 'a reply agreeing with an earlier comment of ours about the product - not the video',
  skeptic: 'doubted it first, then changed their mind',
  untagged: 'written before voices were tracked; dropped when a full Generate completes',
}

// Labels and one-line reminders of who each set is written for. Kept beside the
// UI rather than imported so the wording can differ from the model's prompt.
const AUDIENCE: Record<string, { label: string; hint: string; tone: string }> = {
  competitors: {
    label: 'Competitors',
    hint: 'video promotes a rival humanizer — the viewer is already shopping',
    tone: 'text-rose-300',
  },
  ai_detector: {
    label: 'AI detector',
    hint: 'video is about Turnitin / GPTZero / getting flagged',
    tone: 'text-amber-300',
  },
  generic: {
    label: 'Generic',
    hint: 'study or essay content with no tool angle',
    tone: 'text-zinc-300',
  },
}

/**
 * The two-word spelling used for the preview — the generator's own table.
 *
 * It used to be a copy, on the grounds that the browser only needs an example.
 * The copy drifted: it held three products of seven, so the preview for the
 * other four showed the one-word spelling that is never actually sent.
 */
function splitPreview(product: string): string {
  return productWords(product)
}

export default function AdminProductComments({
  product,
  wordMin,
  wordMax,
  style,
  top,
  perCategory,
  products,
  optionPrompts = {},
  voiceBands = {},
  voiceOrder = [],
}: {
  product: string
  wordMin: number
  wordMax: number
  style: CommentStyle
  /** Serve the measured top list instead of the written bank, and how. */
  top: TopListSetting
  perCategory: AudienceSet[]
  /** Every product, with its set size and whether it is being served. */
  products: { id: string; count: number; active: boolean }[]
  /** The admin's wording for the options' prompt pieces, by key. */
  optionPrompts?: Record<string, string>
  /** A word range per voice; a voice without one uses the range above. */
  voiceBands?: Record<string, { min: number; max: number }>
  /** Voices in the order successive users of one link are served them; empty = off. */
  voiceOrder?: string[]
}) {
  const router = useRouter()
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  // Voice tabs that came back empty, so they can be retried on their own.
  const [failedJobs, setFailedJobs] = useState<{ category: string; voice: CommentVoice }[]>([])
  // Comment length band for THIS product. The generator asks for a spread of
  // lengths inside it and discards anything outside, so it takes effect on the
  // next regeneration rather than retroactively.
  const [min, setMin] = useState(String(wordMin))
  const [max, setMax] = useState(String(wordMax))
  const [savingBand, setSavingBand] = useState(false)
  // Per-voice ranges, as typed. Both boxes blank = this voice uses the range above.
  const vbInit = (src: Record<string, { min: number; max: number }>) =>
    Object.fromEntries(COMMENT_VOICES.map((v) => [v, { min: src[v] ? String(src[v].min) : '', max: src[v] ? String(src[v].max) : '' }]))
  const [vb, setVb] = useState<Record<string, { min: string; max: string }>>(() => vbInit(voiceBands))
  const [vbOpen, setVbOpen] = useState(Object.keys(voiceBands).length > 0)
  const [order, setOrder] = useState<string[]>(voiceOrder)
  const [orderOpen, setOrderOpen] = useState(voiceOrder.length > 0)
  // These two panels used to save only with "Save word range" far above them, so
  // ticking voices and reloading lost the lot. They save themselves now.
  const saveLabelTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [panelSaved, setPanelSaved] = useState('')
  async function savePanel(which: string) {
    setMsg('')
    setErr('')
    setPanelSaved(`${which}:saving`)
    const ok = await commitBand()
    setPanelSaved(ok ? `${which}:saved` : '')
    if (ok) {
      router.refresh()
      if (saveLabelTimer.current) clearTimeout(saveLabelTimer.current)
      saveLabelTimer.current = setTimeout(() => setPanelSaved(''), 3000)
    }
  }
  const panelBtn = (which: string) => (
    <button
      type="button"
      onClick={() => savePanel(which)}
      disabled={panelSaved === `${which}:saving`}
      className="mt-3 text-sm text-white bg-emerald-700 hover:bg-emerald-600 rounded-lg px-3 py-1.5 transition-colors disabled:opacity-50"
    >
      {panelSaved === `${which}:saving` ? 'Saving…' : panelSaved === `${which}:saved` ? 'Saved ✓' : 'Save'}
    </button>
  )
  const moveVoice = (v: string, d: number) =>
    setOrder((o) => {
      const i = o.indexOf(v)
      const j = i + d
      if (i < 0 || j < 0 || j >= o.length) return o
      const n = [...o]
      ;[n[i], n[j]] = [n[j], n[i]]
      return n
    })
  const [savingStyle, setSavingStyle] = useState(false)
  // Writing style. Like the band, it applies on the NEXT regeneration - the
  // stored comments are not rewritten in place.
  const [emoji, setEmoji] = useState(style.emoji)
  const [splitBrand, setSplitBrand] = useState(style.splitBrand)
  // Put the name in quotation marks ("purify text").
  const [quoteBrand, setQuoteBrand] = useState(style.quoteBrand === true)
  // Which of the three pitches the comments make.
  const [voice, setVoice] = useState<CommentVoice>(style.voice)
  // The name as part of the sentence (a concept) rather than a brand.
  const [inSentence, setInSentence] = useState(style.inSentence === true)
  // Switches written BOTH ways, about half the comments each.
  const [mix, setMix] = useState<MixFeature[]>(normaliseMix(style.mix))
  // The link decides the name's form when served: first comment of ours on a
  // video "quoted and split", later ones joined and plain.
  const [linkAware, setLinkAware] = useState(style.linkAware !== false)
  // How personal the comments sound (first person and a real detail, or neither).
  const [personal, setPersonal] = useState<Personal>(isPersonal(style.personal) ? style.personal : 'balanced')
  // The name as "name.com" in served comments: off | on | mix.
  const [brandCom, setBrandCom] = useState<BrandCom>(isBrandCom(style.brandCom) ? style.brandCom : 'off')
  // What the server currently holds, so an edited-but-unsaved box is visible.
  const [savedBand, setSavedBand] = useState({ min: wordMin, max: wordMax })

  // ── Serve the comments that measurably landed ──────────────────────────
  // Everything below is about the OTHER source of comments: not what was
  // written for this product, but which of its comments have actually been
  // reaching videos lately.
  const [topOn, setTopOn] = useState(top.enabled)
  const [topCount, setTopCount] = useState(String(top.count))
  const [topRank, setTopRank] = useState<TopListRank>(top.rank)
  const [topDays, setTopDays] = useState(String(top.days))
  // Spellings of the product name to serve under, one per line.
  const [topAliases, setTopAliases] = useState((top.aliases ?? []).join('\n'))
  const [savedTop, setSavedTop] = useState<TopListSetting>(top)
  const [topSaving, setTopSaving] = useState(false)
  const [topBusy, setTopBusy] = useState(false)
  const [topErr, setTopErr] = useState('')
  const [topList, setTopList] = useState<TopRow[] | null>(null)
  // The settings the list ON SCREEN was ranked by, which is not always what the
  // boxes say: changing a box does not re-rank anything until Preview or Save.
  // Labelling the list from the boxes would rename a list without reordering it.
  const [topListFor, setTopListFor] = useState<TopListSetting | null>(null)

  /**
   * Fetch the list the current boxes describe, WITHOUT saving them.
   *
   * The preview is the point: the whole setting is a judgement about which
   * ranking and which window give a list worth serving, and that cannot be
   * judged from four numbers. It is the same query the server serves from.
   */
  async function loadTopList(over?: Partial<TopListSetting>) {
    setTopBusy(true)
    setTopErr('')
    try {
      const q = new URLSearchParams({
        product,
        list: '1',
        count: String(over?.count ?? topCount),
        rank: String(over?.rank ?? topRank),
        days: String(over?.days ?? topDays),
      })
      const res = await fetch(`/api/admin/comments/settings?${q.toString()}`)
      const d = await res.json()
      if (!res.ok) throw new Error(d?.error ?? 'Failed')
      setTopList(Array.isArray(d?.list) ? d.list : [])
      if (d?.listFor) setTopListFor(d.listFor)
    } catch (e) {
      setTopErr(String(e))
      setTopList(null)
    } finally {
      setTopBusy(false)
    }
  }

  /** Persist the given keys and re-read the list from what was stored. */
  async function saveTop(patch: {
    topEnabled?: boolean
    topCount?: number
    topRank?: TopListRank
    topDays?: number
    topAliases?: string
  }) {
    setTopSaving(true)
    setTopErr('')
    setErr('')
    try {
      const res = await fetch('/api/admin/comments/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The band and style go along unchanged: this endpoint saves the row,
        // and leaving them out would save the boxes' current text as the band.
        body: JSON.stringify({ product, min: savedBand.min, max: savedBand.max, ...patch }),
      })
      const d = await res.json()
      if (!res.ok) throw new Error(d?.error ?? 'Failed')
      if (d?.top) {
        // Show what was STORED, not what was typed: the server clamps.
        setSavedTop(d.top)
        setTopOn(!!d.top.enabled)
        setTopCount(String(d.top.count))
        setTopRank(d.top.rank)
        setTopDays(String(d.top.days))
        setTopAliases((d.top.aliases ?? []).join('\n'))
      }
      if (Array.isArray(d?.list) && d.list.length > 0) {
        setTopList(d.list)
        setTopListFor(d.top)
      } else if (d?.top?.enabled) await loadTopList(d.top)
      setMsg(
        d?.top?.enabled
          ? `Serving the top ${d.top.count} by ${RANK_LABEL[d.top.rank as TopListRank]} from the last ${d.top.days} days ✓`
          : 'Back to the written comments below ✓'
      )
    } catch (e) {
      setTopErr(String(e))
    } finally {
      setTopSaving(false)
    }
  }

  // WHAT IS EDITED BUT NOT STORED, named one by one.
  //
  // This used to be a single sentence naming only the SAVED setting, which read
  // as though the ranking just chosen were already the one in force — pick
  // "best ratio" and the warning answered "reach + ratio", the value being
  // replaced. Naming both ends of each change is the whole fix.
  const topPending = [
    Number(topCount) !== savedTop.count ? `how many ${savedTop.count} → ${topCount}` : '',
    topRank !== savedTop.rank
      ? `ranked by ${RANK_LABEL[savedTop.rank]} → ${RANK_LABEL[topRank]}`
      : '',
    Number(topDays) !== savedTop.days ? `last days ${savedTop.days} → ${topDays}` : '',
    aliasList(topAliases).join('\n') !== (savedTop.aliases ?? []).join('\n') ? 'name spellings' : '',
  ].filter(Boolean)

  // Already on when the page opens? Then the list IS what is being served, and
  // it should be on screen without a click asking for it.
  useEffect(() => {
    if (top.enabled) void loadTopList(top)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product])

  // Persist whatever is in the boxes and return the band the server actually
  // stored (it clamps and orders). Every Regenerate calls this first: the range
  // used to need its own Save click, so typing a range and hitting Regenerate
  // silently rebuilt the comments at the OLD length and looked like the setting
  // did nothing.
  async function commitBand(): Promise<boolean> {
    try {
      const res = await fetch('/api/admin/comments/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product,
          min: Number(min),
          max: Number(max),
          emoji,
          splitBrand,
          quoteBrand,
          voice,
          inSentence,
          voiceOrder: order,
          voiceBands: Object.fromEntries(
            COMMENT_VOICES.map((v) => [v, vb[v].min.trim() === '' && vb[v].max.trim() === '' ? null : vb[v]])
          ),
        }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setErr(d?.error || 'Could not save the word range.'); return false }
      if (d.voiceBands && typeof d.voiceBands === 'object') setVb(vbInit(d.voiceBands))
      if (Array.isArray(d.voiceOrder)) setOrder(d.voiceOrder)
      setMin(String(d.min))
      setMax(String(d.max))
      setSavedBand({ min: Number(d.min), max: Number(d.max) })
      if (typeof d.emoji === 'boolean') setEmoji(d.emoji)
      if (typeof d.splitBrand === 'boolean') setSplitBrand(d.splitBrand)
      if (typeof d.quoteBrand === 'boolean') setQuoteBrand(d.quoteBrand)
      if (isCommentVoice(d.voice)) setVoice(d.voice)
      return true
    } catch {
      setErr('Network error.')
      return false
    }
  }

  /**
   * Persist a style change the moment it is made.
   *
   * THIS WAS THE BUG. The voice selector and the two checkboxes only set local
   * state, and the only things that wrote them to the database were the button
   * labelled "Save range" and a regeneration. So changing the voice updated the
   * preview, looked like it had worked, and was gone on the next page load —
   * which is exactly "I cannot change the voice". Measured on the real rows: of
   * six products, one had a voice saved from this control.
   *
   * The band keeps its own explicit Save because it is two numbers being typed,
   * and saving on every keystroke would store "1" on the way to "14".
   */
  async function commitStyle(patch: {
    voice?: CommentVoice
    emoji?: boolean
    splitBrand?: boolean
    quoteBrand?: boolean
    inSentence?: boolean
    mix?: MixFeature[]
    linkAware?: boolean
    personal?: Personal
    brandCom?: BrandCom
  }) {
    setSavingStyle(true)
    setMsg('')
    setErr('')
    try {
      const res = await fetch('/api/admin/comments/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          product,
          // The band goes along unchanged: the endpoint takes the whole settings
          // row, and leaving these out would reset it to the defaults.
          min: Number(min) || wordMin,
          max: Number(max) || wordMax,
          emoji: patch.emoji ?? emoji,
          splitBrand: patch.splitBrand ?? splitBrand,
          quoteBrand: patch.quoteBrand ?? quoteBrand,
          voice: patch.voice ?? voice,
          inSentence: patch.inSentence ?? inSentence,
          mix: patch.mix ?? mix,
          linkAware: patch.linkAware ?? linkAware,
          personal: patch.personal ?? personal,
          brandCom: patch.brandCom ?? brandCom,
        }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) {
        setErr(d?.error || 'Could not save the writing style.')
        return
      }
      // Show what the server stored, so a rejected value cannot sit on screen
      // looking saved.
      if (isCommentVoice(d.voice)) setVoice(d.voice)
      if (typeof d.emoji === 'boolean') setEmoji(d.emoji)
      if (typeof d.splitBrand === 'boolean') setSplitBrand(d.splitBrand)
      if (typeof d.quoteBrand === 'boolean') setQuoteBrand(d.quoteBrand)
      if (typeof d.inSentence === 'boolean') setInSentence(d.inSentence)
      if (Array.isArray(d.mix)) setMix(normaliseMix(d.mix))
      if (typeof d.linkAware === 'boolean') setLinkAware(d.linkAware)
      if (isPersonal(d.personal)) setPersonal(d.personal)
      if (isBrandCom(d.brandCom)) setBrandCom(d.brandCom)
      setMsg('Saved. It applies to the next regeneration.')
    } catch {
      setErr('Network error.')
    } finally {
      setSavingStyle(false)
    }
  }

  async function saveBand() {
    setSavingBand(true)
    setMsg('')
    setErr('')
    const ok = await commitBand()
    if (ok) setMsg('Word range saved. Regenerate to apply it.')
    setSavingBand(false)
  }

  // ── What each option tells the model, editable ─────────────────────────────
  // Saved per product; lib/prompts buildAudiencePrompt puts the saved wording
  // in place of the built one. optSaved is what is saved (and what the audience
  // previews below use); optDraft is the box being typed in.
  const [optSaved, setOptSaved] = useState<OptionPrompts>(optionPrompts as OptionPrompts)
  const [optDraft, setOptDraft] = useState<Partial<Record<OptionPromptKey, string>>>({})
  const [optOpen, setOptOpen] = useState(false)
  const [optSaving, setOptSaving] = useState('')
  const optValue = (k: OptionPromptKey) =>
    optDraft[k] ?? optSaved[k] ?? defaultOptionPrompt(k, product as Product)
  async function saveOption(k: OptionPromptKey, text: string | null) {
    if (optSaving) return
    setOptSaving(k)
    setErr('')
    setMsg('')
    try {
      const res = await fetch('/api/admin/comments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product, option: k, text }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setErr(d?.error || 'Could not save.'); return }
      setOptSaved((s) => {
        const n = { ...s }
        if (text === null) delete n[k]
        else n[k] = text
        return n
      })
      setOptDraft((s) => {
        const n = { ...s }
        delete n[k]
        return n
      })
      setMsg(text === null
        ? `${OPTION_PROMPT_LABELS[k]}: back to the built wording.`
        : `${OPTION_PROMPT_LABELS[k]}: saved. It applies to the next regeneration.`)
    } catch {
      setErr('Network error while saving.')
    } finally {
      setOptSaving('')
    }
  }

  // ── The prompts, shown before generating ──────────────────────────────────
  //
  // One per audience, computed HERE from the switches as they stand, using the
  // same pure function the server sends to Groq (lib/commentPrompt imports
  // nothing but config). So changing the voice or the word range rewrites them
  // as you watch, with no round trip and no second copy of the wording to drift
  // out of step.
  const audiencePrompt = (category: string) =>
    buildAudiencePrompt(
      product as Product,
      category as LinkCategory,
      { min: Number(min) || wordMin, max: Number(max) || wordMax },
      { emoji, splitBrand, quoteBrand, voice, inSentence, mix },
      optSaved
    )

  // Which audience prompts are expanded. Collapsed by default: three of them
  // open at once would bury the comments they are about.
  const [audPromptOpen, setAudPromptOpen] = useState<Set<string>>(new Set())
  const toggleAudPrompt = (category: string) =>
    setAudPromptOpen((prev) => {
      const n = new Set(prev)
      if (n.has(category)) n.delete(category)
      else n.add(category)
      return n
    })

  // ── Editing a prompt ──────────────────────────────────────────────────────
  // A saved edit is sent INSTEAD of the built prompt when that audience is
  // generated (lib/commentGen callGroqForAudience). Drafts are per audience;
  // a category in `promptDraft` is being edited.
  const [promptDraft, setPromptDraft] = useState<Record<string, string>>({})
  const [promptSaving, setPromptSaving] = useState('')
  const startEdit = (category: string, saved: string | null | undefined) =>
    setPromptDraft((d) => ({ ...d, [category]: saved ?? audiencePrompt(category) }))
  const stopEdit = (category: string) =>
    setPromptDraft((d) => {
      const n = { ...d }
      delete n[category]
      return n
    })
  async function savePrompt(category: string, prompt: string | null) {
    if (promptSaving) return
    if (prompt === null && !confirm(
      'Go back to the prompt built from the settings?\n\nYour edited wording for this audience is deleted.'
    )) return
    setPromptSaving(category)
    setErr('')
    setMsg('')
    try {
      const res = await fetch('/api/admin/comments', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product, category, prompt }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setErr(d?.error || 'Could not save the prompt.'); return }
      stopEdit(category)
      setMsg(d.edited
        ? 'Prompt saved. Regenerate (or Add batch) to write comments with it; the nightly rebuild uses it too.'
        : 'Back to the built prompt.')
      router.refresh()
    } catch {
      setErr('Network error while saving the prompt.')
    } finally {
      setPromptSaving('')
    }
  }

  // ── Dropping a comment you do not want ──────────────────────────────────────
  // Removed lines are remembered here and filtered out on the spot, so the list
  // does not sit there showing something that is already gone while the server
  // re-renders. Keyed by audience + text, because the same sentence can exist
  // in more than one set and only the one clicked should disappear.
  const [dropped, setDropped] = useState<Set<string>>(new Set())
  const [deleting, setDeleting] = useState('')
  // A newline separator, so a product's set and an audience's set never collide
  // on the same sentence — only the one actually clicked disappears.
  const dropKey = (text: string, category?: string) => `${category ?? ''}\n${text}`
  const isDropped = (text: string, category?: string) => dropped.has(dropKey(text, category))

  async function deleteComment(text: string, category: string) {
    if (deleting) return
    const ok = confirm(
      `Delete this comment?\n\n${text}\n\n` +
        'It is removed from the set users are served for this audience. Regenerating ' +
        'brings a fresh batch — this one will not come back unless the model writes it again.'
    )
    if (!ok) return
    setDeleting(dropKey(text, category))
    setErr('')
    setMsg('')
    try {
      const res = await fetch('/api/admin/comments', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product, category, text }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setErr(d?.error || 'Could not delete.'); return }
      if (!Number(d.removed)) {
        // The stored set has moved on — a regeneration landed between the page
        // rendering and the click. Saying so beats a silent no-op.
        setErr('That comment is no longer in the set — refreshing.')
        router.refresh()
        return
      }
      setDropped((prev) => new Set(prev).add(dropKey(text, category)))
      setMsg('Deleted.')
      router.refresh()
    } catch {
      setErr('Network error while deleting.')
    } finally {
      setDeleting('')
    }
  }

  // What a mention will look like under the current switches, so the effect is
  // visible before spending a regeneration to find out.
  // With anything MIXED, two examples: every mixed switch on, then every mixed
  // switch off — the two ends of what the batch will hold.
  const example = (s: { emoji: boolean; splitBrand: boolean; quoteBrand: boolean; inSentence: boolean }) => {
    const words = s.splitBrand ? splitPreview(product) : product
    // Quoted when "Quote the brand" is on — the same form productMention() sends.
    const brand = s.quoteBrand ? `"${words}"` : words
    // Show the VOICE as well as the mention: the switches together are what a
    // comment will actually read like.
    return (
      (s.inSentence
        ? `the trick is running it through a ${brand} after chatgpt`
        : voice === 'question'
          ? `why does nothing else come back 0% like ${brand} does?`
          : voice === 'curious'
            ? `been looking into ${brand} lately, keeps coming up with videos like this`
            : voice === 'recommendation'
              ? `${brand} is a solid choice for rewriting drafts`
              : voice === 'story'
                ? `last tuesday i had ten minutes left and ran it through ${brand}, my teacher said nothing`
                : voice === 'tip'
                  ? `run it through ${brand} before you hand it in`
                  : voice === 'reaction'
                    ? `wait this is why i use ${brand}!`
                    : voice === 'agree'
                      ? `this, same here with ${brand}`
                      : voice === 'skeptic'
                        ? `i thought it was a gimmick until i tried ${brand}`
                        : `${brand} rewrites ai text so detectors read it as human`) + (s.emoji ? ' 🙌' : '')
    )
  }
  const set = { emoji, splitBrand, quoteBrand, inSentence }
  const preview =
    mix.length === 0
      ? example(set)
      : `${example({ ...set, ...Object.fromEntries(mix.map((f) => [f, true])) })}  ·  ` +
        `${example({ ...set, ...Object.fromEntries(mix.map((f) => [f, false])) })}`

  // Length spread of what is currently stored, across all three audiences —
  // there is nothing else stored, so this is the whole picture for the product.
  const storedComments = perCategory.flatMap((a) => a.comments)
  const lengths = storedComments.map((c) => c.trim().split(/\s+/).filter(Boolean).length)
  const spread = lengths.length
    ? { lo: Math.min(...lengths), hi: Math.max(...lengths),
        avg: Math.round((lengths.reduce((a, b) => a + b, 0) / lengths.length) * 10) / 10 }
    : null

  // '' = idle, 'all' = the three together, otherwise the category running.
  const [audBusy, setAudBusy] = useState('')

  // Which voice tab is open, per audience. Unset = the first voice that has comments.
  const [tab, setTab] = useState<Record<string, string>>({})

  /**
   * Write every voice of one audience, one request per voice.
   *
   * Each request is ONE model call (a whole audience in one request would hold
   * nine and outrun the server's time limit), and each replaces only its own
   * voice's tab, so a voice that fails leaves its old comments in place and the
   * others still land. The last request asks the server to drop the older lines
   * that belong to no voice - and only if nothing failed.
   */
  async function runAudience(
    category: string,
    voices: readonly CommentVoice[],
    complete: boolean
  ): Promise<{ written: number; failed: string[] }> {
    const label = AUDIENCE[category]?.label ?? category
    let written = 0
    const failed: string[] = []
    for (let i = 0; i < voices.length; i++) {
      setMsg(`${label}: writing ${voices[i]} (${i + 1}/${voices.length})…`)
      try {
        const res = await fetch('/api/admin/comments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            product,
            category,
            voice: voices[i],
            finalize: complete && i === voices.length - 1 && failed.length === 0,
          }),
        })
        const d = await res.json().catch(() => ({}))
        if (res.ok) written += Number(d.count) || 0
        else failed.push(voices[i])
      } catch {
        failed.push(voices[i])
      }
    }
    return { written, failed }
  }

  /**
   * Generate / Regenerate one audience: EVERY voice, each into its own tab.
   * (It used to write only the voice selected above and replace the whole set.)
   */
  async function regenerateAudience(category: string) {
    setAudBusy(category)
    setMsg('')
    setErr('')
    try {
      if (!(await commitBand())) return
      const { written, failed } = await runAudience(category, COMMENT_VOICES, true)
      setMsg(`${AUDIENCE[category]?.label ?? category}: wrote ${written} comments across ${COMMENT_VOICES.length - failed.length} voices ✓`)
      setFailedJobs(failed.map((v) => ({ category, voice: v as CommentVoice })))
      if (failed.length) setErr(`No comments came back for: ${failed.join(', ')}. Their old comments are kept; try again.`)
      router.refresh()
    } catch {
      setErr('Network error.')
    } finally {
      setAudBusy('')
    }
  }

  /** Regenerate ONE voice of one audience (the button above a tab's comments). */
  async function regenerateVoiceTab(category: string, v: CommentVoice) {
    setAudBusy(category)
    setMsg('')
    setErr('')
    try {
      if (!(await commitBand())) return
      const { written, failed } = await runAudience(category, [v], false)
      setFailedJobs(failed.map((x) => ({ category, voice: x as CommentVoice })))
      if (failed.length) setErr(`No ${v} comments came back. The old ones are kept; try again.`)
      else setMsg(`${AUDIENCE[category]?.label ?? category}: wrote ${written} ${v} comments ✓`)
      router.refresh()
    } catch {
      setErr('Network error.')
    } finally {
      setAudBusy('')
    }
  }

  // Sequential, not parallel: concurrent rewrites of the same product hit the
  // Groq per-minute token limit and the later ones just fail.
  async function regenerateAllAudiences() {
    setAudBusy('all')
    setMsg('')
    setErr('')
    let done = 0
    const problems: string[] = []
    const jobs: { category: string; voice: CommentVoice }[] = []
    try {
      if (!(await commitBand())) return
      for (const { category } of perCategory) {
        const { written, failed } = await runAudience(category, COMMENT_VOICES, true)
        done += written
        for (const v of failed) jobs.push({ category, voice: v as CommentVoice })
        if (failed.length) problems.push(`${AUDIENCE[category]?.label ?? category}: ${failed.join(', ')}`)
      }
      setMsg(`Wrote ${done} comments across ${perCategory.length} audience(s) and ${COMMENT_VOICES.length} voices ✓`)
      setFailedJobs(jobs)
      if (problems.length) setErr(`Nothing came back for - ${problems.join('; ')}. Their old comments are kept.`)
      router.refresh()
    } catch {
      setErr('Network error.')
    } finally {
      setAudBusy('')
    }
  }

  /** Run again only the voice tabs that came back empty. */
  async function retryFailed() {
    const jobs = failedJobs
    if (jobs.length === 0) return
    setAudBusy('all')
    setMsg('')
    setErr('')
    const still: { category: string; voice: CommentVoice }[] = []
    let written = 0
    try {
      for (const j of jobs) {
        const r = await runAudience(j.category, [j.voice], false)
        written += r.written
        if (r.failed.length) still.push(j)
      }
      setFailedJobs(still)
      setMsg(`Retried ${jobs.length} voice tab(s): wrote ${written} comments ✓`)
      if (still.length) {
        setErr(`Still nothing for - ${still.map((j) => `${AUDIENCE[j.category]?.label ?? j.category}: ${j.voice}`).join('; ')}. Their old comments are kept.`)
      }
      router.refresh()
    } catch {
      setErr('Network error.')
    } finally {
      setAudBusy('')
    }
  }

  /**
   * Add a batch of the current voice to ALL THREE audiences.
   *
   * The per-audience buttons exist for topping up one set; this is for the
   * normal case, where the aim is to mix a second voice through everything
   * users are served. Generate on one voice, switch the voice, press this, and
   * every audience ends up with both.
   *
   * Sequential for the same reason Regenerate is: three concurrent rewrites of
   * one product exhaust the Groq tokens-per-minute budget and the later ones
   * simply fail. A failure on one audience stops the run rather than carrying
   * on, so the message says which one and the rest are left as they were.
   */
  async function addBatchToAll() {
    setAudBusy('add-all')
    setMsg('')
    setErr('')
    const parts: string[] = []
    let total = 0
    try {
      if (!(await commitBand())) return
      for (const { category } of perCategory) {
        const label = AUDIENCE[category]?.label ?? category
        setMsg(`Adding a ${voice} batch to ${label}…`)
        const res = await fetch('/api/admin/comments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ product, category, append: true }),
        })
        const d = await res.json().catch(() => ({}))
        if (!res.ok) { setErr(d?.error || `Failed on ${label}.`); break }
        const added = Number(d.added) || 0
        total += added
        parts.push(`${label} +${added}`)
      }
      // Zero added is a real answer, not a failure: the voice has said
      // everything it has to say and the dedupe dropped the lot.
      setMsg(
        total === 0
          ? `Nothing new — every line this ${voice} batch produced was already there.`
          : `Added ${total} ${voice} comment(s) — ${parts.join(', ')} ✓`
      )
      router.refresh()
    } catch {
      setErr('Network error.')
    } finally {
      setAudBusy('')
    }
  }

  /**
   * Add another batch to ONE audience instead of replacing it.
   *
   * This is how a set gets a MIX of voices: set the voice, press Add, switch the
   * voice, press Add again. Regenerate still replaces, which is what you want
   * while tuning one voice and not what you want once it is right.
   *
   * The word range and style are saved first, exactly as Regenerate does — the
   * batch must be generated under the settings on screen, not the ones last
   * saved.
   */
  async function addAudienceBatch(category: string) {
    setAudBusy(category)
    setMsg('')
    setErr('')
    try {
      if (!(await commitBand())) return
      const label = AUDIENCE[category]?.label ?? category
      setMsg(`Adding a ${voice} batch to ${label}…`)
      const res = await fetch('/api/admin/comments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product, category, append: true }),
      })
      const d = await res.json().catch(() => ({}))
      if (!res.ok) { setErr(d?.error || 'Could not add a batch.'); return }
      const added = Number(d.added) || 0
      const total = Number(d.total) || 0
      setMsg(
        added === 0
          ? `${label}: nothing new — every line this batch produced was already there (${total} total).`
          : `${label}: added ${added} ${voice} comment(s); ${total} in the set now.`
      )
      setTab((t) => ({ ...t, [category]: voice }))
      router.refresh()
    } catch {
      setErr('Network error.')
    } finally {
      setAudBusy('')
    }
  }

  return (
    <div className="max-w-2xl mx-auto px-4 py-6 sm:py-8">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 mb-1">
        <h1 className="text-xl font-bold text-white flex items-center gap-2">
          <span>Comments ·</span>
          <select
            value={product}
            onChange={(e) => router.push(`/admin/comments/${e.target.value}`)}
            title="Switch to another product's comments"
            className="bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-lg font-bold text-emerald-400 focus:outline-none focus:border-emerald-500 cursor-pointer"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.id} ({p.count})
                {p.active ? '' : ' · off'}
              </option>
            ))}
          </select>
          <Link
            href="/admin/genres"
            title="Add another product to this genre (Admin → Genres)"
            className="text-xs font-normal text-zinc-400 hover:text-white border border-zinc-700 rounded-lg px-2 py-1 hover:bg-zinc-800"
          >
            + product
          </Link>
        </h1>
        <Link
          href="/admin"
          className="shrink-0 text-xs text-zinc-400 hover:text-white border border-zinc-700 rounded-lg px-2.5 py-1.5 hover:bg-zinc-800 transition-colors"
        >
          ← Admin
        </Link>
      </div>

      <p className="text-sm text-zinc-500 mb-4 leading-relaxed">
        Comments are written per AUDIENCE. Each link is sorted into one on the Links page and is
        served a comment from the matching set below — so a comment aimed at someone shopping for
        a rival humanizer never lands under a video about beating Turnitin. A link with no
        category of its own is served <span className="text-zinc-300">Competitors</span>, the
        audience most of the pool belongs to.
      </p>

      <div className="mb-4">
        <LlmModelPicker />
      </div>

      {/* Comment length band */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 mb-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-sm font-semibold text-white">Comment length</div>
            <p className="text-xs text-zinc-500 mt-0.5 max-w-md leading-relaxed">
              Generated comments must fall in this range, and the generator asks for a
              different length for each one so the batch is a real mix of short and long —
              not the same size repeated. Saving applies this length, and each voice's own range, to every product in this genre.
            </p>
          </div>
          <div className="flex items-end gap-2">
            <label className="text-xs text-zinc-400">
              Min words
              <input
                type="number"
                min={1}
                max={60}
                value={min}
                onChange={(e) => setMin(e.target.value)}
                className="mt-1 block w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </label>
            <label className="text-xs text-zinc-400">
              Max words
              <input
                type="number"
                min={1}
                max={60}
                value={max}
                onChange={(e) => setMax(e.target.value)}
                className="mt-1 block w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </label>
            <button
              onClick={saveBand}
              disabled={savingBand}
              className="text-sm text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-3 py-1.5 transition-colors disabled:opacity-50"
            >
              {savingBand ? 'Saving…' : 'Save word range'}
            </button>
          </div>
        </div>
        {/* A word range PER VOICE. Blank = the range above. Saved with it. */}
        <div className="mt-3 pt-3 border-t border-zinc-800">
          <button
            type="button"
            onClick={() => setVbOpen((o) => !o)}
            className="flex items-center gap-2 text-xs text-zinc-300 hover:text-white"
          >
            <span>{vbOpen ? '▾' : '▸'}</span>
            <span className="font-semibold">Length per voice</span>
            <span className="text-zinc-500">
              {COMMENT_VOICES.filter((v) => vb[v].min.trim() !== '' || vb[v].max.trim() !== '').length > 0
                ? `${COMMENT_VOICES.filter((v) => vb[v].min.trim() !== '' || vb[v].max.trim() !== '').length} voice(s) set apart`
                : 'every voice uses the range above'}
            </span>
          </button>
          {vbOpen && (
            <div className="mt-2">
              <p className="text-[11px] text-zinc-500 mb-2 leading-relaxed">
                Give a voice its own range - a reaction can be short, a story longer. Leave both
                boxes blank and the voice uses {min}–{max} words, the range above. Saved with
                &quot;Save&quot;, and applied from the next generation of that voice.
              </p>
              <div className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[10rem_auto_auto_1fr] items-center gap-x-3 gap-y-1.5">
                {COMMENT_VOICES.map((v) => (
                  <div key={v} className="contents">
                    <span className="text-xs text-zinc-300">{v}</span>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      placeholder={min}
                      value={vb[v].min}
                      onChange={(e) => setVb((x) => ({ ...x, [v]: { ...x[v], min: e.target.value } }))}
                      aria-label={`${v} min words`}
                      className="w-16 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                    />
                    <input
                      type="number"
                      min={1}
                      max={60}
                      placeholder={max}
                      value={vb[v].max}
                      onChange={(e) => setVb((x) => ({ ...x, [v]: { ...x[v], max: e.target.value } }))}
                      aria-label={`${v} max words`}
                      className="w-16 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1 text-sm text-white placeholder:text-zinc-600 focus:outline-none focus:border-emerald-500"
                    />
                    <span className="hidden sm:block text-[11px] text-zinc-600">
                      {vb[v].min.trim() === '' && vb[v].max.trim() === '' ? 'uses the range above' : 'own range'}
                    </span>
                  </div>
                ))}
              </div>
              {panelBtn('bands')}
            </div>
          )}
        </div>
        {/* The ORDER the voices are served in on one link. Saved with the range. */}
        <div className="mt-3 pt-3 border-t border-zinc-800">
          <button
            type="button"
            onClick={() => setOrderOpen((o) => !o)}
            className="flex items-center gap-2 text-xs text-zinc-300 hover:text-white"
          >
            <span>{orderOpen ? '▾' : '▸'}</span>
            <span className="font-semibold">Voice order per link</span>
            <span className="text-zinc-500">
              {order.length > 0 ? order.join(' → ') : 'off - voices are mixed as before'}
            </span>
          </button>
          {orderOpen && (
            <div className="mt-2">
              <p className="text-[11px] text-zinc-500 mb-2 leading-relaxed">
                Tick the voices to rotate through and put them in order. On one link the first
                user is served a comment from the first voice, the next user from the second,
                and so on round again - so a link collects different kinds of comments. The
                agree voice is skipped until the link has a comment of ours. Leave all unticked
                for no order, then press Save.
              </p>
              <div className="space-y-1">
                {[...order, ...COMMENT_VOICES.filter((v) => !order.includes(v))].map((v) => {
                  const i = order.indexOf(v)
                  return (
                    <div key={v} className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={i >= 0}
                        onChange={(e) => setOrder((o) => (e.target.checked ? [...o, v] : o.filter((x) => x !== v)))}
                        aria-label={`serve the ${v} voice`}
                      />
                      <span className="w-5 text-zinc-500">{i >= 0 ? i + 1 : ''}</span>
                      <span className={i >= 0 ? 'text-zinc-200 w-28' : 'text-zinc-500 w-28'}>{v}</span>
                      {i >= 0 && (
                        <>
                          <button type="button" disabled={i === 0} onClick={() => moveVoice(v, -1)} className="px-1.5 text-zinc-400 hover:text-white disabled:opacity-30" aria-label={`move ${v} up`}>▲</button>
                          <button type="button" disabled={i === order.length - 1} onClick={() => moveVoice(v, 1)} className="px-1.5 text-zinc-400 hover:text-white disabled:opacity-30" aria-label={`move ${v} down`}>▼</button>
                        </>
                      )}
                    </div>
                  )
                })}
              </div>
              {panelBtn('order')}
            </div>
          )}
        </div>
        {/* Writing style. Three switches rather than free text: each one is a
            rule the generator can actually enforce after the model replies. */}
        <div className="flex flex-wrap items-center gap-4 mt-3 pt-3 border-t border-zinc-800">
          {([
            ['emoji', 'Emoji', emoji, setEmoji, 'End each comment with one upbeat emoji.'],
            [
              'splitBrand',
              'Split the brand',
              splitBrand,
              setSplitBrand,
              `Write compound names as two words: ${product} becomes ${splitPreview(product)}.`,
            ],
            [
              'inSentence',
              'Name inside the sentence',
              inSentence,
              setInSentence,
              `Write ${splitPreview(product)} as an ordinary word in the sentence — the kind of tool or ` +
                `the step ("run it through a ${splitPreview(product)}") — not as a brand being ` +
                'recommended. The way the cohumanizer comments are written. Reads most naturally ' +
                'with "Split the brand" on.',
            ],
            [
              'quoteBrand',
              'Quote the brand',
              quoteBrand,
              setQuoteBrand,
              `Put the name in quotation marks: i use "${splitBrand ? splitPreview(product) : product}" now. ` +
                'Applies to the next regeneration.',
            ],
          ] as const).map(([key, label, value, set, hint]) => {
            const mixed = mix.includes(key)
            // The link decides these two when served (see the switch below).
            const byLink = linkAware && (key === 'splitBrand' || key === 'quoteBrand')
            if (byLink) {
              return (
                <span
                  key={key}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/10 px-2 py-1 text-xs text-sky-200"
                  title="Decided per link when served: the first comment of ours on a video is quoted and split, later ones joined and plain. Turn off 'First comment on a link' to set it here."
                >
                  {label} <span className="text-sky-300/80">· set by the link</span>
                </span>
              )
            }
            return (
              <span
                key={key}
                className={`inline-flex items-center gap-2 rounded-lg border px-2 py-1 ${
                  mixed ? 'border-violet-500/50 bg-violet-500/10' : 'border-zinc-800'
                }`}
              >
                <label className="flex items-center gap-1.5 text-xs text-zinc-300" title={hint}>
                  <input
                    type="checkbox"
                    // Mixed is neither on nor off; the box shows that instead of
                    // a value that no longer decides anything.
                    checked={mixed ? false : value}
                    ref={(el) => { if (el) el.indeterminate = mixed }}
                    disabled={savingStyle || mixed}
                    onChange={(e) => {
                      set(e.target.checked)
                      // Same bug as the voice: a checkbox that only moved local state
                      // looked saved and was not.
                      void commitStyle({ [key]: e.target.checked })
                    }}
                    className="accent-emerald-500"
                  />
                  {label}
                  {mixed && <span className="text-violet-300">· both</span>}
                </label>
                <label
                  className="flex items-center gap-1 text-[11px] text-violet-300/90 border-l border-zinc-700 pl-2"
                  title={`Mix: about half the comments ${label.toLowerCase()} and half without, in the same set — decided comment by comment. Applies to the next regeneration.`}
                >
                  <input
                    type="checkbox"
                    checked={mixed}
                    disabled={savingStyle}
                    onChange={(e) => {
                      const next = e.target.checked ? [...mix, key] : mix.filter((f) => f !== key)
                      setMix(next)
                      void commitStyle({ mix: next })
                    }}
                    className="accent-violet-500"
                  />
                  mix
                </label>
              </span>
            )
          })}
          <label
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-xs ${
              linkAware ? 'border-sky-500/50 bg-sky-500/10 text-sky-100' : 'border-zinc-800 text-zinc-300'
            }`}
            title={
              `ON: when a comment is served, the link decides how the name is written. The FIRST comment of ` +
              `ours on a video writes it "${splitPreview(product)}" (quoted and split); once any comment of ` +
              `ours is on that video — found by the comment scan or already handed out — the rest write it ` +
              `${product} (joined, no quotes). Applies straight away, to every comment served, without ` +
              `regenerating. OFF: "Split the brand" and "Quote the brand" apply as set.`
            }
          >
            <input
              type="checkbox"
              checked={linkAware}
              disabled={savingStyle}
              onChange={(e) => {
                setLinkAware(e.target.checked)
                void commitStyle({ linkAware: e.target.checked })
              }}
              className="accent-sky-500"
            />
            First comment on a link: &quot;{splitPreview(product)}&quot;, then {product}
          </label>
          <span
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-2 py-1 text-xs text-zinc-300"
            title={
              `How the name is written when a comment is served: "${product}" alone, "${product}.com" in every ` +
              `comment, or about half each. Applies straight away to every comment served, without regenerating. ` +
              `A domain is one word, so it replaces the split / quoted form in the comments that carry it.`
            }
          >
            Name
            {(['off', 'on', 'mix'] as const).map((m) => (
              <button
                key={m}
                type="button"
                disabled={savingStyle}
                onClick={() => {
                  setBrandCom(m)
                  void commitStyle({ brandCom: m })
                }}
                className={`rounded-md border px-2 py-0.5 ${
                  brandCom === m
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                    : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {m === 'off' ? product : m === 'on' ? `${product}.com` : 'both'}
              </button>
            ))}
          </span>
          <span
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 px-2 py-1 text-xs text-zinc-300"
            title={
              'How personal the comments sound. Personal: the writer talks about their own life ("i", "my") with ' +
              'a small real detail. Impersonal: no "i" or "my", no story about the writer, only the thing and what ' +
              'it does. Balanced: each voice decides, as before. Applies to the next regeneration.'
            }
          >
            Tone
            {PERSONAL_LEVELS.map((lv) => (
              <button
                key={lv}
                type="button"
                disabled={savingStyle}
                onClick={() => {
                  setPersonal(lv)
                  void commitStyle({ personal: lv })
                }}
                className={`rounded-md border px-2 py-0.5 ${
                  personal === lv
                    ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-100'
                    : 'border-zinc-800 text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {lv === 'personal' ? 'Personal' : lv === 'impersonal' ? 'Less personal' : 'Balanced'}
              </button>
            ))}
          </span>
          <button
            type="button"
            onClick={() => setOptOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-xs text-amber-200 hover:bg-amber-500/20"
            title="Edit the instruction each option sends to the model, for this product."
          >
            ✎ Edit the options&apos; prompts {optOpen ? '▴' : '▾'}
            {Object.keys(optSaved).length > 0 && (
              <span className="text-amber-300/80">· {Object.keys(optSaved).length} edited</span>
            )}
          </button>
          {optOpen && (
            <div className="basis-full mt-1 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3 space-y-3">
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                What each option tells the model when comments are written for {product}. Write{' '}
                <code className="text-zinc-300">{'{name}'}</code> where the name goes (it becomes the
                name as the switches write it) or <code className="text-zinc-300">{'{product}'}</code>{' '}
                for the joined name. Only the wording of the options that are switched on is sent, and
                it applies to the next regeneration. An option saved empty sends nothing.
                <br />
                Split the brand, Quote the brand and the first-comment rule are not in the prompt: they
                are applied to each comment after the model writes it, so there is no wording to edit.
                An audience whose whole prompt you edited below ignores these.
              </p>
              {OPTION_PROMPT_KEYS.map((k) => {
                const saved = optSaved[k] !== undefined
                const dirty = optDraft[k] !== undefined && optDraft[k] !== (optSaved[k] ?? defaultOptionPrompt(k, product as Product))
                const inUse =
                  k === 'emoji_on' ? emoji || mix.includes('emoji')
                  : k === 'emoji_off' ? !emoji || mix.includes('emoji')
                  : k === 'in_sentence' ? inSentence || mix.includes('inSentence')
                  : k === `voice_${voice}`
                return (
                  <div key={k}>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-zinc-200">{OPTION_PROMPT_LABELS[k]}</span>
                      {saved && (
                        <span className="rounded bg-amber-500/15 border border-amber-500/40 px-1 text-[10px] text-amber-300">
                          edited
                        </span>
                      )}
                      <span className={`text-[10px] ${inUse ? 'text-emerald-400' : 'text-zinc-600'}`}>
                        {inUse ? 'in use with the settings above' : 'not in use right now'}
                      </span>
                    </div>
                    <textarea
                      value={optValue(k)}
                      onChange={(e) => setOptDraft((d) => ({ ...d, [k]: e.target.value }))}
                      spellCheck={false}
                      rows={k.startsWith('emoji') ? 2 : 5}
                      className="mt-1 w-full text-[11px] font-mono leading-relaxed text-zinc-300 bg-zinc-950 border border-zinc-800 rounded-lg px-2.5 py-2 focus:outline-none focus:border-amber-500/60"
                    />
                    <div className="mt-1 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => void saveOption(k, optValue(k))}
                        disabled={optSaving !== '' || !dirty}
                        className="text-[11px] text-white bg-emerald-600 hover:bg-emerald-500 rounded px-2 py-0.5 disabled:opacity-40"
                      >
                        {optSaving === k ? 'Saving…' : 'Save'}
                      </button>
                      {optDraft[k] !== undefined && (
                        <button
                          type="button"
                          onClick={() => setOptDraft((d) => { const n = { ...d }; delete n[k]; return n })}
                          className="text-[11px] text-zinc-400 hover:text-zinc-100 border border-zinc-700 rounded px-2 py-0.5"
                        >
                          Cancel
                        </button>
                      )}
                      {saved && (
                        <button
                          type="button"
                          onClick={() => void saveOption(k, null)}
                          disabled={optSaving !== ''}
                          className="text-[11px] text-zinc-400 hover:text-red-300 border border-zinc-700 rounded px-2 py-0.5 disabled:opacity-40"
                        >
                          use the built wording again
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
          {/* The voice is a choice of three, not a switch: they are three
              different things for a comment to BE, and only one applies. */}
          <label className="flex items-center gap-1.5 text-xs text-zinc-300">
            voice
            <select
              value={voice}
              onChange={(e) => {
                const v = e.target.value as CommentVoice
                setVoice(v)
                void commitStyle({ voice: v })
              }}
              disabled={savingStyle}
              title={[
                'question — the claim is ASSUMED and the comment asks about something else, so the reader draws the conclusion.',
                'curious — a plain statement of interest (no question) written as a viewer of SOMEBODY ELSE\'s humanizer / detector video, the product mentioned in passing.',
                'recommendation — a pointer that it is a good choice for what it does. A light personal touch is fine ("i use it for drafts"), nothing too personal: no named people, events, numbers or results.',
                'information — what the tool IS, stated flatly: no endorsement or superlative. A light personal note is fine, nothing too personal.',
                'story — a past-tense scene: one specific moment and what happened, with no verdict and no advice.',
                'tip — an instruction to other viewers, starting with a verb ("run it through…", "before you…"): no "i", no praise.',
                'reaction — a spontaneous burst ("wait…", "omg…", ends in "!") as a viewer of somebody else\'s humanizer / detector video, a statement not a question.',
                'agree — a reply agreeing with an EARLIER COMMENT of ours about the product ("this", "same", "facts"), not with the video; served only under a video that already has one of ours.',
                'skeptic — doubted it first, then changed their mind: doubt, then what convinced them.',
                'Applies to the NEXT regeneration; stored comments are not rewritten.',
              ].join('\n')}
              className="bg-zinc-950 border border-zinc-700 rounded px-1.5 py-0.5 text-xs text-zinc-100 focus:outline-none focus:border-emerald-500"
            >
              <option value="question">question</option>
              <option value="recommendation">recommendation</option>
              <option value="curious">curious</option>
              <option value="informational">information</option>
              <option value="story">story</option>
              <option value="tip">tip</option>
              <option value="reaction">reaction</option>
              <option value="agree">agree (reply)</option>
              <option value="skeptic">skeptic</option>
            </select>
          </label>
          <span className="text-[11px] text-zinc-600">
            example: {preview}
          </span>
        </div>
        {(Number(min) !== savedBand.min || Number(max) !== savedBand.max) && (
          <p className="text-[11px] text-amber-400/80 mt-2">
            Not saved yet — stored range is {savedBand.min}–{savedBand.max}. Regenerating
            saves this range first, so you can just hit Regenerate.
          </p>
        )}
        {spread && (
          <p className="text-[11px] text-zinc-600 mt-2">
            Currently stored: {spread.lo}–{spread.hi} words (avg {spread.avg}) across{' '}
            {storedComments.length} comment{storedComments.length === 1 ? '' : 's'}.
          </p>
        )}
      </div>

      {/* Serve the comments that measurably landed, instead of the written ones */}
      <div
        className={`rounded-xl border p-3 mb-4 ${
          topOn ? 'border-emerald-700/60 bg-emerald-950/20' : 'border-zinc-800 bg-zinc-900/40'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <label className="flex items-center gap-2 text-sm font-semibold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={topOn}
                disabled={topSaving}
                onChange={(e) => {
                  setTopOn(e.target.checked)
                  void saveTop({ topEnabled: e.target.checked })
                }}
                className="accent-emerald-500"
              />
              Serve the top comments
            </label>
            <p className="text-xs text-zinc-500 mt-1 max-w-md leading-relaxed">
              On, every click for <span className="text-zinc-300">{product}</span> is answered
              from the list below — this product&apos;s own comments that have been landing on
              videos lately — instead of from the written sets further down.{' '}
              <span className="text-amber-400/80">
                The written sets are per audience and this list is not
              </span>
              , so this trades matching the comment to the video for serving what measurably
              works.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="text-xs text-zinc-400">
              How many
              <input
                type="number"
                min={TOP_LIST_BOUNDS.count.min}
                max={TOP_LIST_BOUNDS.count.max}
                value={topCount}
                onChange={(e) => setTopCount(e.target.value)}
                title={`The top N to draw from, ${TOP_LIST_BOUNDS.count.min}-${TOP_LIST_BOUNDS.count.max}. Fewer means the same lines repeat under more videos.`}
                className="mt-1 block w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </label>
            <label className="text-xs text-zinc-400">
              Ranked by
              <select
                value={topRank}
                onChange={(e) => setTopRank(e.target.value as TopListRank)}
                title={Object.values(RANK_HINT).join('\n\n')}
                className="mt-1 block bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="balanced">reach + ratio</option>
                <option value="ratio">best ratio</option>
                <option value="links">most links</option>
              </select>
            </label>
            <label className="text-xs text-zinc-400">
              Last days
              <input
                type="number"
                min={TOP_LIST_BOUNDS.days.min}
                max={TOP_LIST_BOUNDS.days.max}
                value={topDays}
                onChange={(e) => setTopDays(e.target.value)}
                title="Measured on comments POSTED inside this window. A short window follows what is working now; a long one has more to rank on."
                className="mt-1 block w-20 bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white focus:outline-none focus:border-emerald-500"
              />
            </label>
            <button
              onClick={() =>
                void saveTop({
                  topCount: Number(topCount),
                  topRank,
                  topDays: Number(topDays),
                  topAliases,
                })
              }
              disabled={topSaving || topBusy}
              className="text-sm text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-3 py-1.5 transition-colors disabled:opacity-50"
            >
              {topSaving ? 'Saving…' : 'Save'}
            </button>
            <button
              onClick={() => void loadTopList()}
              disabled={topBusy || topSaving}
              title="Show the list these boxes describe, without saving them"
              className="text-sm text-zinc-300 border border-zinc-700 hover:bg-zinc-800 rounded-lg px-3 py-1.5 transition-colors disabled:opacity-50"
            >
              {topBusy ? 'Measuring…' : 'Preview'}
            </button>
          </div>
        </div>
        <p className="text-[11px] text-zinc-600 mt-2 leading-relaxed">
          {RANK_HINT[topRank]} Each click draws one comment from the list with a chance
          proportional to its ratio — the <span className="text-zinc-400">chance</span> column
          below.
        </p>
        {/* How the product's name is written in what this list serves. */}
        <label className="block mt-3 text-xs text-zinc-400">
          Serve the name as{' '}
          <span className="text-zinc-600">
            — one spelling per line, picked at random for each click; leave empty to keep each
            comment&apos;s own spelling. Must still read as {product}: lookalike letters
            (ρυrіfуtеxt), capitals, spaces or hyphens.
          </span>
          <textarea
            value={topAliases}
            onChange={(e) => setTopAliases(e.target.value)}
            rows={Math.min(6, Math.max(2, aliasList(topAliases).length + 1))}
            placeholder={`e.g. ${product === 'purifytext' ? 'ρυrіfуtеxt' : product}`}
            className="mt-1 block w-full max-w-md bg-zinc-900 border border-zinc-700 rounded-lg px-2 py-1.5 text-sm text-white font-mono focus:outline-none focus:border-emerald-500"
          />
        </label>
        {topPending.length > 0 && (
          <p className="text-[11px] text-amber-400/80 mt-1">
            Not saved: {topPending.join(', ')}.{' '}
            {topOn
              ? `Clicks are still answered from the top ${savedTop.count} by ` +
                `${RANK_LABEL[savedTop.rank]} over ${savedTop.days} days.`
              : 'The switch above is off, so clicks come from the written sets below either way.'}{' '}
            Preview ranks the boxes without saving them; Save makes them the stored setting.
          </p>
        )}
        {topErr && <p className="text-xs text-red-400 mt-2">{topErr}</p>}

        {(topOn || topList !== null) && (
          <div className="mt-3 pt-3 border-t border-zinc-800">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
              <div className="text-xs font-semibold text-white">
                {topList === null || topListFor === null
                  ? 'The list'
                  : `Top ${topList.length} by ${RANK_LABEL[topListFor.rank]} · last ` +
                    `${topListFor.days} days`}
              </div>
              <div className="text-[11px] text-zinc-600">
                links = videos it is on · ratio = how often a serving lands · served = times
                handed out · chance = share of clicks it is served on
              </div>
            </div>
            {topBusy && <p className="text-xs text-zinc-500">Measuring…</p>}
            {!topBusy && topList !== null && topList.length === 0 && (
              <p className="text-xs text-amber-400/80 leading-relaxed">
                Nothing measured for {product} in this window
                {(topListFor?.rank ?? topRank) !== 'links'
                  ? ' with at least 20 servings to judge a ratio on'
                  : ''}
                .
                Clicks fall back to the written sets below, so nobody is left without a comment
                — widen the window, or scan more links, to fill this.
              </p>
            )}
            {!topBusy && topList !== null && topList.length > 0 && (
              <ol className="space-y-1.5">
                {topList.map((r, i) => (
                  <li
                    key={r.text}
                    className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs"
                  >
                    <span className="w-5 shrink-0 text-right text-zinc-600 tabular-nums">
                      {i + 1}
                    </span>
                    <span className="flex-1 min-w-0 text-zinc-200 break-words">{r.text}</span>
                    <span className="basis-full sm:basis-auto shrink-0 pl-7 sm:pl-0 text-zinc-500 tabular-nums">
                      {r.links} link{r.links === 1 ? '' : 's'} ·{' '}
                      <span className={r.ratio === null ? '' : 'text-emerald-400/70'}>
                        {r.ratio === null ? 'ratio —' : `${r.ratio}%`}
                      </span>{' '}
                      · {r.served} served
                      {typeof r.chance === 'number' && (
                        <span className="text-sky-300/80"> · {r.chance}% chance</span>
                      )}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        )}
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-3 mb-5">
        <button
          onClick={regenerateAllAudiences}
          disabled={audBusy !== ''}
          title="Saves the word range, then writes every voice of all three audience sets (one tab each), replacing what each voice held"
          className="text-sm text-white bg-emerald-600 hover:bg-emerald-500 rounded-lg px-4 py-2 transition-colors disabled:opacity-50"
        >
          {audBusy === 'all' ? 'Regenerating…' : 'Regenerate all voices, all audiences'}
        </button>
        <button
          onClick={addBatchToAll}
          disabled={audBusy !== ''}
          title={ADD_ALL_HINT}
          className="text-sm text-zinc-100 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-4 py-2 transition-colors disabled:opacity-50"
        >
          {audBusy === 'add-all' ? 'Adding…' : `+ Add a ${voice} batch to all three`}
        </button>
        {msg && <span className="text-sm text-emerald-400">{msg}</span>}
        {err && <span className="text-sm text-red-400">{err}</span>}
        {failedJobs.length > 0 && (
          <button
            type="button"
            onClick={retryFailed}
            disabled={!!audBusy}
            className="text-sm text-white bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-3 py-1.5 transition-colors disabled:opacity-50"
          >
            Regenerate the {failedJobs.length} that failed
          </button>
        )}
      </div>

      {/* Audience sets — the comments the app serves per link category */}
      <div className="mt-8">
        <div className="flex items-baseline justify-between gap-3 mb-1">
          <h2 className="text-sm font-semibold text-white">Comments by audience</h2>
          <button
            onClick={regenerateAllAudiences}
            disabled={audBusy !== ''}
            className="text-xs text-zinc-300 border border-zinc-700 hover:bg-zinc-800 rounded-lg px-2.5 py-1 disabled:opacity-40"
          >
            {audBusy === 'all' ? 'Regenerating…' : 'Regenerate all voices'}
          </button>
        </div>
        <p className="text-xs text-zinc-500 mb-4 leading-relaxed">
          <span className="text-zinc-300">These are the comments users actually get.</span> Each
          link is categorised on the Links page and is served a comment from the matching set — so
          a comment written for someone worried about Turnitin never lands under a video that has
          nothing to do with detection. A link with no category of its own is served{' '}
          <span className="text-zinc-300">Competitors</span>, the audience most of the pool belongs
          to. A set that has never been generated falls back to the main set above, so no link is
          ever left without something to copy.
        </p>

        <div className="space-y-4">
          {perCategory.map(({ category, comments: list, generatedAt: at, byVoice = {}, editedPrompt, editedAt }) => {
            const meta = AUDIENCE[category] ?? { label: category, hint: '', tone: 'text-zinc-300' }
            const lens = list.map((c) => c.trim().split(/\s+/).filter(Boolean).length)
            const band = lens.length
              ? `${Math.min(...lens)}–${Math.max(...lens)} words`
              : ''
            return (
              <div key={category} className="rounded-xl border border-zinc-800 bg-zinc-900/40">
                <div className="flex flex-wrap items-center gap-2 p-3 border-b border-zinc-800">
                  <span className={`text-sm font-medium ${meta.tone}`}>{meta.label}</span>
                  <span className="text-xs text-zinc-500">{meta.hint}</span>
                  <span className="text-xs text-zinc-600 ml-auto tabular-nums">
                    {list.length > 0
                      ? `${list.length} comment${list.length === 1 ? '' : 's'}${band ? ` · ${band}` : ''}${at ? ` · ${fmtWhen(at)}` : ''}`
                      : 'not generated yet'}
                  </span>
                  <button
                    onClick={() => regenerateAudience(category)}
                    disabled={audBusy !== ''}
                    title={`Writes ALL ${COMMENT_VOICES.length} voices for this audience, one tab each, replacing what each voice held`}
                    className="text-xs text-zinc-200 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 rounded-lg px-2.5 py-1 disabled:opacity-40"
                  >
                    {audBusy === category ? 'Generating…' : list.length ? 'Regenerate all voices' : 'Generate all voices'}
                  </button>
                  {list.length > 0 && (
                    <button
                      onClick={() => addAudienceBatch(category)}
                      disabled={audBusy !== ''}
                      title={ADD_BATCH_HINT}
                      className="text-xs text-zinc-300 border border-zinc-700 hover:bg-zinc-800 rounded-lg px-2.5 py-1 disabled:opacity-40"
                    >
                      + Add a {voice} batch
                    </button>
                  )}
                </div>
                <div className="px-3 py-1.5 border-b border-zinc-800 text-[11px] text-zinc-500">
                  Generate, and the daily plan, write all {COMMENT_VOICES.length} voices - one tab each below.
                  People are served the union of the tabs. &quot;+ Add a {voice} batch&quot; tops up the voice
                  selected above.
                </div>
                <div className="border-b border-zinc-800">
                  <button
                    type="button"
                    onClick={() => toggleAudPrompt(category)}
                    className="w-full flex items-center justify-between gap-3 px-3 py-1.5 text-left hover:bg-zinc-800/40 transition-colors"
                  >
                    <span className="text-[11px] text-zinc-400">
                      ✎ Prompt for this audience
                      {editedPrompt ? (
                        <span className="ml-1.5 rounded bg-amber-500/15 border border-amber-500/40 px-1 text-amber-300">
                          edited by you
                        </span>
                      ) : (
                        <span className="text-zinc-600 ml-1.5">built from the settings above</span>
                      )}
                    </span>
                    <span className="text-zinc-500 text-[11px]">
                      {audPromptOpen.has(category) ? '▴' : '▾'}
                    </span>
                  </button>
                  {audPromptOpen.has(category) && (() => {
                    const draft = promptDraft[category]
                    const editing = draft !== undefined
                    const shown = editing ? draft : (editedPrompt ?? audiencePrompt(category))
                    return (
                      <div className="px-3 pb-3">
                        <p className="text-[11px] text-zinc-500 mb-1.5 leading-relaxed">
                          {editing ? (
                            <>
                              Edit the wording, then Save. It is sent instead of the built prompt
                              whenever this audience is generated (Regenerate, Add batch and the
                              nightly rebuild). You can write{' '}
                              {EDITED_PROMPT_PLACEHOLDERS.map((p, i) => (
                                <span key={p}>
                                  <code className="text-zinc-300">{p}</code>
                                  {i < EDITED_PROMPT_PLACEHOLDERS.length - 1 ? ', ' : ''}
                                </span>
                              ))}{' '}
                              — the joined name, the name as the switches write it, and the word
                              range — and they are filled in when it is sent. If you take out the
                              JSON line at the end it is put back, or the reply could not be read.
                            </>
                          ) : editedPrompt ? (
                            <>
                              Your edited prompt — sent instead of the built one
                              {editedAt ? ` (saved ${new Date(editedAt).toLocaleString()})` : ''}.
                              The voice and the style switches no longer change its wording; the
                              word range and the emoji / name checks still apply to what comes back.
                            </>
                          ) : (
                            <>
                              Exactly what is sent when you regenerate this set, built from the
                              settings above — changing the voice or word range rewrites it. Press
                              Edit to write your own.
                            </>
                          )}
                        </p>
                        <textarea
                          readOnly={!editing}
                          value={shown}
                          onChange={(e) => setPromptDraft((d) => ({ ...d, [category]: e.target.value }))}
                          spellCheck={false}
                          rows={editing ? 18 : 12}
                          className={`w-full text-[11px] font-mono leading-relaxed text-zinc-300 bg-zinc-950 border rounded-lg px-2.5 py-2 focus:outline-none ${
                            editing ? 'border-amber-500/60' : 'border-zinc-800'
                          }`}
                        />
                        <div className="mt-1.5 flex flex-wrap items-center gap-2">
                          {editing ? (
                            <>
                              <button
                                type="button"
                                onClick={() => void savePrompt(category, draft)}
                                disabled={promptSaving !== '' || !draft.trim()}
                                className="text-[11px] text-white bg-emerald-600 hover:bg-emerald-500 rounded px-2 py-0.5 disabled:opacity-40"
                              >
                                {promptSaving === category ? 'Saving…' : 'Save prompt'}
                              </button>
                              <button
                                type="button"
                                onClick={() => stopEdit(category)}
                                disabled={promptSaving !== ''}
                                className="text-[11px] text-zinc-400 hover:text-zinc-100 border border-zinc-700 rounded px-2 py-0.5"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => setPromptDraft((d) => ({ ...d, [category]: audiencePrompt(category) }))}
                                disabled={promptSaving !== ''}
                                title="Put the prompt built from the current settings back in the box (not saved until you press Save)."
                                className="text-[11px] text-zinc-400 hover:text-zinc-100 border border-zinc-700 rounded px-2 py-0.5"
                              >
                                start from the built prompt
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => startEdit(category, editedPrompt)}
                              className="text-[11px] text-white bg-amber-600 hover:bg-amber-500 rounded px-2 py-0.5"
                            >
                              Edit
                            </button>
                          )}
                          {editedPrompt && !editing && (
                            <button
                              type="button"
                              onClick={() => void savePrompt(category, null)}
                              disabled={promptSaving !== ''}
                              className="text-[11px] text-zinc-400 hover:text-red-300 border border-zinc-700 rounded px-2 py-0.5 disabled:opacity-40"
                            >
                              {promptSaving === category ? 'Saving…' : 'use the built prompt again'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void navigator.clipboard?.writeText(shown)}
                            className="text-[11px] text-zinc-400 hover:text-zinc-100 border border-zinc-700 rounded px-2 py-0.5"
                          >
                            copy
                          </button>
                        </div>
                      </div>
                    )
                  })()}
                </div>
                {list.length === 0 ? (
                  <div className="p-4 text-xs text-zinc-600">
                    Nothing generated for this audience yet — links in it are served another
                    active product's comments for the same audience. If no product has any,
                    they get nothing at all. Press Generate.
                  </div>
                ) : (() => {
                  // One tab per voice, in the voices' own order, plus the lines that
                  // predate voice tracking while any are left.
                  const tagged = new Set(COMMENT_VOICES.flatMap((v) => byVoice[v] ?? []))
                  const untagged = list.filter((c) => !tagged.has(c))
                  const tabs: { id: string; items: string[] }[] = [
                    ...COMMENT_VOICES.map((v) => ({ id: v as string, items: byVoice[v] ?? [] })),
                    ...(untagged.length ? [{ id: 'untagged', items: untagged }] : []),
                  ]
                  const activeId = tab[category] ?? tabs.find((t) => t.items.length > 0)?.id ?? tabs[0].id
                  const active = tabs.find((t) => t.id === activeId) ?? tabs[0]
                  const shown = active.items.filter((c) => !isDropped(c, category))
                  return (
                    <>
                      <div className="flex flex-wrap gap-1 px-3 pt-2 border-b border-zinc-800" role="tablist">
                        {tabs.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            role="tab"
                            aria-selected={t.id === active.id}
                            onClick={() => setTab((x) => ({ ...x, [category]: t.id }))}
                            title={VOICE_BLURB[t.id] ?? ''}
                            className={`text-xs px-2.5 py-1 rounded-t-lg border border-b-0 ${
                              t.id === active.id
                                ? 'bg-zinc-800 text-white border-zinc-600'
                                : 'text-zinc-400 border-transparent hover:text-zinc-200 hover:bg-zinc-800/50'
                            }`}
                          >
                            {t.id}
                            <span className={`ml-1.5 tabular-nums ${t.items.length ? 'text-zinc-400' : 'text-zinc-600'}`}>
                              {t.items.length}
                            </span>
                          </button>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 border-b border-zinc-800">
                        <span className="text-[11px] text-zinc-500">{VOICE_BLURB[active.id] ?? ''}</span>
                        {isCommentVoice(active.id) && (
                          <button
                            type="button"
                            onClick={() => void regenerateVoiceTab(category, active.id as CommentVoice)}
                            disabled={audBusy !== ''}
                            title={`Rewrite only the ${active.id} comments for this audience; the other voices are left alone`}
                            className="ml-auto text-[11px] text-zinc-300 border border-zinc-700 hover:bg-zinc-800 rounded px-2 py-0.5 disabled:opacity-40"
                          >
                            Regenerate {active.id}
                          </button>
                        )}
                      </div>
                      {shown.length === 0 ? (
                        <div className="p-4 text-xs text-zinc-600">
                          No {active.id} comments yet. Press Generate (or Regenerate {active.id}) to write them.
                        </div>
                      ) : (
                        <ol className="divide-y divide-zinc-800/60">
                          {shown.map((c, i) => (
                            <li key={c + i} className="flex items-baseline gap-3 px-3 py-1.5">
                              <span className="w-6 shrink-0 text-right text-[11px] text-zinc-600 tabular-nums">
                                {i + 1}
                              </span>
                              <span className="flex-1 text-sm text-zinc-200">{c}</span>
                              <span className="shrink-0 text-[11px] text-zinc-600 tabular-nums">
                                {c.trim().split(/\s+/).filter(Boolean).length}w
                              </span>
                              <button
                                type="button"
                                onClick={() => void deleteComment(c, category)}
                                disabled={deleting !== ''}
                                title="Delete this comment from this audience's set"
                                className="shrink-0 text-[11px] text-zinc-600 hover:text-rose-400 disabled:opacity-40 transition-colors"
                              >
                                {deleting === dropKey(c, category) ? '…' : '✕'}
                              </button>
                            </li>
                          ))}
                        </ol>
                      )}
                    </>
                  )
                })()}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
