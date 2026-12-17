// WHICH STYLE A COMMENT IS WRITTEN IN, read off its text.
//
// Used to spread styles over ONE LINK (lib/serveComment): a style already
// verified under a video is not handed out there again until every other
// style the product has has been used there too. A video whose comment
// section holds "purify text", "purifytext", "\"purify text\"" and a question
// reads like several people; five of the same shape reads like one.
//
// Read from the text, not stored, because the comments that matter most here
// are the ones the comment scan FOUND on TikTok — those come back as text and
// nothing else. Four things can be read reliably that way:
//
//   quoted    the name in quotation marks              "purify text"
//   split     the name as two words                    purify text / purifytext
//   emoji     an emoji anywhere in it
//   question  it ends as a question (the question and curious voices)
//
// Lookalike letters are folded first (ρυrіfуtеxt is purifytext), since that is
// how a name can be written on the platform.
import { productMatchWords } from './config'
import { fold } from './lookalike'

// Built with the constructor: the project's TypeScript target rejects a /u
// literal, and the Unicode property classes need the flag.
const EMOJI = new RegExp('\\p{Extended_Pictographic}', 'u')
const QUESTION = new RegExp('\\?[\\s\\p{Extended_Pictographic}\\u200d\\ufe0f\\p{Emoji_Modifier}]*$', 'u')

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export interface StyleSig {
  quoted: boolean
  split: boolean
  emoji: boolean
  question: boolean
}

/** The style of one comment, or null when the product's name is not in it. */
export function readStyle(text: string, product: string): StyleSig | null {
  const raw = String(text ?? '')
  const flat = fold(raw)
  const re = new RegExp(productMatchWords(product).split(' ').map(escapeRe).join('[\\s._-]*'), 'i')
  const m = re.exec(flat)
  if (!m) return null
  const before = flat.slice(0, m.index)
  return {
    quoted: /["'“‘«]\s*$/.test(before),
    split: /[\s._-]/.test(m[0]),
    emoji: EMOJI.test(raw),
    question: QUESTION.test(raw.trim()),
  }
}

/** A short key for a style, e.g. "quoted+split+emoji" or "plain". `ignore`
 *  leaves features out (the ones something else decides, like the name's form). */
export function styleKey(text: string, product: string, ignore: readonly (keyof StyleSig)[] = []): string {
  const s = readStyle(text, product)
  if (!s) return 'unnamed'
  const parts = (['quoted', 'split', 'emoji', 'question'] as const).filter((k) => s[k] && !ignore.includes(k))
  return parts.length ? parts.join('+') : 'plain'
}

// ── HOW ALIKE TWO COMMENTS READ ─────────────────────────────────────────────
//
// The four features above are coarse: with the link deciding the name's form,
// only "emoji" and "question" are left to rotate, so a bank written in one voice
// is ONE style and the spread above had nothing to spread. Served for one video
// in a day, measured: "i'd recommend a purifytext, it passes on my end",
// "switching to a purifytext was key, everything passes now", "my best tip is a
// purifytext, clears everything fast" — and elsewhere the very same sentence
// twice. Same point, same build.
//
// So inside the winning style the choice is narrowed again, to the candidates
// LEAST LIKE what is already on the link: not the same text, not the same
// opening, not the same words, not the same length.
const STOP = new Set((
  'a an the and or but so if then than that this these those it its is are was were be been am ' +
  'i me my mine we our you your he she they them their to of in on at for with from by as up out ' +
  'do does did done have has had just really very so too not no yes now ever never always every ' +
  'all any some one can could would will get got im ive id'
).split(' '))

function words(text: string, product: string): string[] {
  const name = new Set(productMatchWords(product).toLowerCase().split(' '))
  name.add(productMatchWords(product).toLowerCase().replace(/\s+/g, ''))
  return fold(String(text ?? ''))
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w && !name.has(w))
}

/** A word's stem, roughly: passes / passed / passing are one word. */
function stem(w: string): string {
  return w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w
}

/** 0 (nothing in common) … 1 (the same comment). */
export function alikeness(a: string, b: string, product: string): number {
  const wa = words(a, product)
  const wb = words(b, product)
  if (wa.length === 0 || wb.length === 0) return 0
  if (wa.join(' ') === wb.join(' ')) return 1
  const ca = new Set(wa.filter((w) => !STOP.has(w)).map(stem))
  const cb = new Set(wb.filter((w) => !STOP.has(w)).map(stem))
  let both = 0
  ca.forEach((w) => { if (cb.has(w)) both++ })
  const union = ca.size + cb.size - both
  const theme = union ? both / union : 0
  const opener = wa[0] === wb[0] ? (wa[1] !== undefined && wa[1] === wb[1] ? 1 : 0.6) : 0
  const length = Math.abs(wa.length - wb.length) <= 1 ? 1 : 0
  return Math.min(0.99, 0.6 * theme + 0.3 * opener + 0.1 * length)
}

/** How like the link's comments this one is: mostly its closest match, and a
 *  little of the average, so a point made five times there counts for more. */
function nearness(text: string, onLink: string[], product: string): number {
  if (onLink.length === 0) return 0
  let max = 0
  let sum = 0
  for (const o of onLink) {
    const s = alikeness(text, o, product)
    if (s > max) max = s
    sum += s
  }
  return max >= 1 ? 1 : 0.8 * max + 0.2 * (sum / onLink.length)
}

/**
 * Choose among candidate comments so this link gets a style it does not have.
 *
 * `found` are our comments VERIFIED on the link (the comment scan read them
 * there); `served` are ones handed out for it and not yet verified. The style
 * with the fewest verified comments on the link wins; ties go to the fewest
 * served, so the users served between two scans do not all get the same
 * style either. Only when every style the candidates offer is on the link
 * does a style come round again — the least-present one first.
 *
 * Within the winning styles the draw keeps each candidate's own weight (the
 * top list's ratio), so this narrows the choice and never reorders it.
 */
export function pickForLink<T extends { text: string; weight?: number }>(
  candidates: T[],
  product: string,
  found: string[],
  served: string[],
  ignore: readonly (keyof StyleSig)[] = []
): { pick: T; style: string; fresh: boolean } | null {
  if (candidates.length === 0) return null
  const count = (texts: string[]) => {
    const m = new Map<string, number>()
    for (const t of texts) {
      const k = styleKey(t, product, ignore)
      if (k !== 'unnamed') m.set(k, (m.get(k) ?? 0) + 1)
    }
    return m
  }
  const onLink = count(found)
  const handed = count(served)
  const keyed = candidates.map((c) => ({ c, k: styleKey(c.text, product, ignore) }))
  let best: [number, number] | null = null
  for (const { k } of keyed) {
    const score: [number, number] = [onLink.get(k) ?? 0, handed.get(k) ?? 0]
    if (!best || score[0] < best[0] || (score[0] === best[0] && score[1] < best[1])) best = score
  }
  const styled = keyed.filter(({ k }) => (onLink.get(k) ?? 0) === best![0] && (handed.get(k) ?? 0) === best![1])
  // …and of those, the ones least like what the link already carries (see
  // alikeness). A band rather than the single lowest, so the draw below still
  // has the candidates' weights to work with; a comment already on the link
  // word for word is only served when there is nothing else.
  const there = [...found, ...served]
  let pool = styled
  if (there.length > 0 && styled.length > 1) {
    const scored = styled.map((p) => ({ p, n: nearness(p.c.text, there, product) }))
    const low = Math.min(...scored.map((s) => s.n))
    pool = scored.filter((s) => s.n <= low + 0.08 && (s.n < 1 || low >= 1)).map((s) => s.p)
  }
  const total = pool.reduce((n, { c }) => n + Math.max(0, c.weight ?? 1), 0)
  let r = Math.random() * (total || pool.length)
  let chosen = pool[pool.length - 1]
  for (const p of pool) {
    r -= total ? Math.max(0, p.c.weight ?? 1) : 1
    if (r < 0) { chosen = p; break }
  }
  return { pick: chosen.c, style: chosen.k, fresh: best![0] === 0 }
}
