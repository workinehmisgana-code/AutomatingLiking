"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.canonicaliseMention = canonicaliseMention;
exports.fitsVoice = fitsVoice;
exports.sanitize = sanitize;
exports.settingsFor = settingsFor;
exports.regenerateCategoryProducts = regenerateCategoryProducts;
exports.appendToCategory = appendToCategory;
exports.callGroqForAudience = callGroqForAudience;
exports.generateVoice = generateVoice;
exports.regenerateCategory = regenerateCategory;
exports.agreeLinesFor = agreeLinesFor;
exports.getFreshCategoryComments = getFreshCategoryComments;
exports.restyleComment = restyleComment;
exports.commentInStyle = commentInStyle;
const config_1 = require("./config");
const llm_1 = require("./llm");
const prompts_1 = require("./prompts");
const comments_1 = require("./comments");
const config_2 = require("./config");
const prompts_2 = require("./prompts");
const db_1 = require("./db");
// How long a single regeneration is allowed to hold the lease before another
// request may take over (covers a crash mid-generation).
const LOCK_LEASE_MS = 2 * 60 * 1000;
// Emoji, variation selectors and ZWJ joiners. Written as explicit code-unit
// ranges rather than \p{Emoji} because Unicode property escapes need a /u flag
// this tsconfig target rejects. The surrogate-pair clause covers U+1F300-1FAFF,
// which is where the everyday emoji live.
const EMOJI = /[\u2190-\u21FF\u2300-\u27BF\u2B00-\u2BFF\u2600-\u26FF\uFE0F\u200D]|[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
// Upbeat only â€” the tone is "this worked out", never sarcasm or panic. Picked by
// position so a batch gets a spread instead of the same face on every line.
// Plain, friendly faces. The old set (raised hands, sparkles, 100, fire, clapping, flexed
// arm) is what promotional bot comments end on, and a batch of them reads as one.
const VIBES = ['\u{1F60A}', '\u{1F642}', '\u{1F60C}', '\u{1F44D}', '\u{1F605}', '\u{1F604}', '\u{1F917}', '\u{1F60E}'];
/** The text with every emoji removed and whitespace collapsed. */
/** Variation selectors and ZWJ are parts of an emoji, not emoji themselves. */
function isModifier(c) {
    return c === String.fromCharCode(0xfe0f) || c === String.fromCharCode(0x200d);
}
/** The least-used upbeat emoji so far, rotating on ties. */
function nextVibe(used, i) {
    let best = VIBES[i % VIBES.length];
    let bestN = Infinity;
    for (let k = 0; k < VIBES.length; k++) {
        const v = VIBES[(i + k) % VIBES.length];
        const n = used.get(v) ?? 0;
        if (n < bestN) {
            best = v;
            bestN = n;
        }
    }
    return best;
}
function stripEmoji(s) {
    return s.replace(EMOJI, '').replace(/\s+/g, ' ').trim();
}
function countEmoji(s) {
    return (s.match(EMOJI) || []).filter((c) => !isModifier(c)).length;
}
// Emoji never count towards the word band: a comment is judged on its words.
function wordCount(s) {
    return stripEmoji(s).split(/\s+/).filter(Boolean).length;
}
function escapeRe(s) {
    return s.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&');
}
/**
 * Rewrite however the model spelled the product into the one canonical form.
 *
 * Accepts purifytext / purify text / purify-text / \"Purify Text\" / #PurifyText
 * and returns the comment with exactly \"purify text\" in its place, lowercase and
 * unquoted. Returns null when the product is not mentioned at all, which is still
 * a rejection.
 *
 * AN INFLECTION SURVIVES, because only the name itself is replaced: \"purifytexted\"
 * matches on its first ten letters and comes back \"purify texted\", \"PurifyTexting\"
 * comes back \"purify texting\". That is the trick â€” the sentence keeps the grammar
 * the model wrote and the name stops looking like one.
 */
function canonicaliseMention(s, product, style) {
    // Matched on the SPLIT form so either spelling is recognised, emitted in
    // whichever form the admin chose. Matching and emitting are different jobs.
    const match = (0, config_1.productMatchWords)(product);
    const re = new RegExp(match.split(' ').map(escapeRe).join('[\\s._-]*'), 'i');
    const m = re.exec(s);
    if (!m)
        return null;
    // WHATEVER MADE IT LOOK LIKE A NAME COMES OFF: the quotes a model puts around
    // it, and the hash in front of it. Both announce a brand, which is the one
    // thing these comments cannot read as.
    const before = s
        .slice(0, m.index)
        .replace(/["'\u201C\u2018]$/, '')
        .replace(/#$/, '');
    const after = s.slice(m.index + m[0].length).replace(/^["'\u201D\u2019]/, '');
    if (style.quoteBrand) {
        // "Quote the brand": the quotes go round the whole word, an inflection
        // included \u2014 "purify texting", never "purify text"ing.
        const tail = /^[a-z]+/i.exec(after)?.[0] ?? '';
        const words = (0, config_1.productMention)(product, { ...style, quoteBrand: false });
        return before + `"${words}${tail.toLowerCase()}"` + after.slice(tail.length);
    }
    return before + (0, config_1.productMention)(product, style) + after;
}
// Keep only rewrites that obey the rules: mention the product, land inside the
// word-count band, and are unique. This is the safety net around the LLM.
// Target word counts for one batch, spread evenly across the band and shuffled.
//
// Asking the model for "3 to 8 words" produces a clump â€” it settles on one
// comfortable length and repeats it. Handing each line its OWN target is what
// actually yields a mix of short and long comments. Shuffled so the batch does
// not arrive sorted by length.
function targetLengths(count, band) {
    const span = band.max - band.min + 1;
    const out = [];
    for (let i = 0; i < count; i++)
        out.push(band.min + (i % span));
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
}
// Phrases the model reaches for when it is told "better than the rivals", which
// is how three audiences ended up sounding like one: "beats rivals", "totally
// beats the other", "beats them all easily", "simply unbeatable". A real person
// says WHY they switched; only an ad says it wins. Rejected outright, so the
// prompt's instruction is enforced rather than merely requested.
const CLICHES = /\b(beats?|beating|unbeatable|outperform\w*|outclass\w*|outrun\w*|wins?|winning|winner|rivals?|competitors?|competition|the\s+other\s+one|no\s+other\s+tool|number\s*one|hands\s+down|game\s*changer|superior)\b/i;
/** Blank line between the prompt's sections, so they read as separate rules. */
const SEP = '\n\n';
// Ad copy, as opposed to a recommendation.
//
// These are what the model produced when the prompt asked it to "hype it up":
// "acoustic text is my league forever", "humlexic takes the obvious #1 spot",
// "acoustictext is my secret bypass weapon". Every one is a tagline â€” it crowns
// the product without telling a reader anything they could act on, and a comment
// section full of them reads as paid promotion at a glance.
//
// Kept to phrasings that are ONLY ever advertising. Ordinary enthusiasm is not
// the problem and is deliberately left alone: "so good", "love it", "never had
// an issue" are all things people actually type.
const SLOGANS = /(#\s*1\b|\bno\.?\s*1\b|\bsecret\s+(\w+\s+)?weapon\b|\bholy\s+grail\b|\bthe\s+goat\b|\bgoated\b|\bundefeated\b|\bking\s+of\b|\bqueen\s+of\b|\bcrowned?\b|\breigns?\b|\bunmatched\b|\bunrivall?ed\b|\bflawless\b|\bmy\s+league\s+forever\b|\bchanged\s+my\s+life\b|\b10\s*\/\s*10\b|\bs-?tier\b|\bcheat\s+code\b|\bmagic\s+wand\b)/i;
// A comment that stops on a connective word reads broken: "stopped the flags for",
// "my essays pass with purifytext every". The model produces these when it
// trims a sentence to hit its exact word target, and they are already sitting in
// the stored sets, so they are rejected outright rather than posted.
const DANGLING = new RegExp('(^|\\s)(' + 'a|an|and|as|at|but|by|for|from|in|into|is|its|just|like|my|of|on|or|our|really|so|than|the|their|then|to|very|was|were|when|while|with|without|your|about|after|before|every|even|have|has|had|do|does|did|will|would|can|could|get|gets|got|be|been|am|are|always|still|today|anyway|constantly|easily|forever' + ')[.,!?\\s]*$', 'i');
// A question that puts OUR OWN product in doubt.
//
// Always rejected, under every voice. "does purify text actually work?" argues
// the case against us, under our own comment, in our own words â€” worse than
// saying nothing. The subject is a bounded gap rather than a fixed word, because
// the product name sits where "it" would: "is purify text any good" is the same
// question as "is it any good".
const SELF_DOUBT = new RegExp([
    String.raw `\b(is|are|was|were)\s+[\w .']{0,24}?\s*(any\s+good|legit|worth\s+it|real|safe|reliable|accurate)\b`,
    String.raw `\bdoes\s+(it|this|that)\s+(actually\s+|really\s+|even\s+)?work\b`,
    String.raw `\bhas\s+anyone\s+(tried|used|tested)\b`,
    String.raw `\bshould\s+i\s+(use|try|get)\b`,
    String.raw `\bworth\s+(it|trying|using)\b`,
].join('|'), 'i');
// A question that invites a comparison.
//
// WANTED under the question voice and banned under the curious one, which is
// why it is separate from SELF_DOUBT. Asking the creator to measure what they
// are showing against our product is the whole point of that voice â€” "how does
// this compare to purify text?" treats it as the benchmark without claiming
// anything, and nobody argues with a question. The curious voice is the
// opposite shape (the person is the subject, the product a passing aside), so a
// comparison there turns it back into an advert.
const COMPARISON = new RegExp([
    String.raw `\bwhich\s+(one|is)\s+(is\s+)?better\b`,
    String.raw `\bis\s+it\s+better\s+than\b`,
    String.raw `\b(any|other)\s+alternatives?\b`,
].join('|'), 'i');
// A line that endorses, compares, or speaks from personal experience.
//
// Only applied under the INFORMATIONAL voice, where the whole point is that the
// comment says what the tool is and stops. The model drifts back to praise
// within a batch or two â€” it is what almost every seed comment does â€” and a
// "recommendation with the adjectives removed" is still a recommendation.
const ENDORSING = new RegExp([
    // First person about one's own results.
    String.raw `\bi\s+(switched|tried|love|recommend|swear)\b`,
    String.raw `\bmy\s+(essay|essays|paper|papers|work|writing|thesis|assignment)\b`,
    String.raw `\bmine\s+(passes|passed|comes\s+back)\b`,
    String.raw `\bworks\s+for\s+me\b`,
    // Telling the reader what to do.
    String.raw `\byou\s+(should|need\s+to|have\s+to|gotta|must)\b`,
    String.raw `\b(try|use|get)\s+it\s+(now|today)\b`,
    // Superlatives and rankings.
    String.raw `\b(best|top|greatest|perfect|unbeatable|amazing|incredible|insane|goat)\b`,
    String.raw `\b(the\s+only\s+one|nothing\s+else|no\s+other)\b`,
    // Comparisons.
    String.raw `\bbetter\s+than\b`,
    String.raw `\bbeats?\s+(every|all|the)\b`,
].join('|'), 'i');
// ── WHAT SEPARATES THE VOICES ───────────────────────────────────────────────
//
// A voice is a different kind of sentence, not a different tone of one. The
// prompt asks for the difference; these make it a rule, because a model drifts
// back to its favourite build (a first-person verdict) whatever it is told, and
// a set whose voices all read alike was never mixed. A line that belongs to a
// different voice than the one asked for is dropped - there is always another
// line in the batch.
const FIRST_PERSON = /\b(i|i'm|im|i've|ive|i'd|id|i'll|my|mine|me|we|our|ours|myself)\b/i;
// An instruction to the reader. The tip voice STARTS with one; no other voice may.
const TIP_START = new RegExp('^(?:(?:try|use|run|paste|put|just|go\\s+(?:with|for)|stick\\s+(?:with|to)|start\\s+(?:with|by)|switch\\s+to|' +
    "make\\s+sure|before\\s+you|if\\s+you|when\\s+you|don'?t|always|never|you\\s+(?:can|could|just|should|gotta|need)|" +
    'pro\\s*tip)\\b|tip\\s*[:\\-])', 'i');
const ASKS_FOR = /\b(compar\w*|vs|versus|better|try|tried|trying|test|tested|testing|video|show|run|ever)\b/i;
// The generic way of recommending ("a lot of people use it", "a solid choice"). The
// recommendation voice is made of it, and the informational voice must not contain
// it: informational says what a thing IS, recommendation says it is a good pick.
const RECOMMENDING = /\b(a\s+lot\s+of\s+people|plenty\s+of\s+people|solid\s+(choice|pick|option)|dependable|go-?to|good\s+(choice|option|pick)|worth\s+knowing|recommend\w*)\b/i;
// Specifics: a number, a percentage, or a reported result/event. The generic voices
// (recommendation, informational) state what a thing is or is good for, never what
// happened to somebody or what a checker scored.
const SPECIFIC = /(\d|%|\b(passed|flagged|handed|said|says|swears?|got|scored|failed|caught|helped|raised|saved|submitted|fixed|cleared|worked|finished|earned|earns|grades?|deadline|minutes)\b)/i;
// Interest, not a verdict: "been looking into", "keeps coming up", "curious about".
const CURIOUS_MARKER = /\b(curious|been\s+(looking|meaning|reading|thinking)|keeps?\s+(coming|popping|showing)|heard\s+(good|about|a\s+lot)|saw\s+(people|others)|might\s+(try|give)|thinking\s+(about|of)|looking\s+into|interested|wondering|want\s+to\s+try)\b/i;
// The agree voice answers an earlier comment about the PRODUCT, not the video.
const ABOUT_THE_VIDEO = /\b(this\s+(video|vid|channel|clip)|the\s+(video|vid|channel)|your\s+(video|vid|channel)|(great|nice|good|love\s+this)\s+video|creator)\b/i;
const EXCLAIM_END = /!+\s*$/;
const REACT_OPEN = /^(wait|omg|ok\s+so|okay\s+so|no\s+way|not\s+me|bro|yo+|wow|hold\s+on|bruh|dude|hang\s+on|wtf)\b/i;
const AGREE_OPEN = /^(this|same|facts|exactly|100\s*%|yes|yep|true|agreed|seconding|so\s+true|literally|can\s+confirm|co-?sign|\^)/i;
const DOUBT_WORD = /\b(thought|figured|assumed|skeptical|sceptical|doubted|didn'?t\s+believe|wasn'?t\s+sure|not\s+sure|too\s+good|gimmick|scam|fake|hesitant|rolled\s+my\s+eyes)\b/i;
// A SCENE: an occasion (a day, an hour, a "while i was...") or another person doing
// something. This is what separates a story from a recommendation, which is also
// first person and past tense ("i switched to it and mine passes") but has no
// moment in it - it is a verdict, not an event.
const SCENE = new RegExp(String.raw `\b(last\s+\w+|yesterday|tonight|ago|that\s+(night|day|morning)|the\s+(night|day|morning)\s+before|` +
    String.raw `\d+\s*(am|pm|minutes?|mins?|hours?|days?|weeks?)|at\s+\d|while\s+i|when\s+i|sitting|all\s+(semester|year|week|term)|` +
    String.raw `(was|were)\s+\w+ing|had\s+\w+\s+(left|minutes|hours)|(my|our)\s+(roommate|sister|brother|friend|` +
    String.raw `teacher|prof|boss|mom|dad|group|client|class)\s+\w+)\b`, 'i');
/** Does this line belong to `voice`? false = it reads as some other voice. */
function fitsVoice(voice, line) {
    const t = stripEmoji(line).trim();
    const q = isQuestion(t);
    switch (voice) {
        case 'question':
            // The question voice ASKS FOR something from the creator - a comparison, a try, a
            // video. A question about them with none of that in it is the curious voice.
            return q && !FIRST_PERSON.test(t) && !TIP_START.test(t) && ASKS_FOR.test(t);
        case 'curious':
            // A statement of interest, written under somebody else's video.
            // No personal event, person, number or result: interest, not a report.
            return !q && CURIOUS_MARKER.test(t) && !TIP_START.test(t) && !EXCLAIM_END.test(t) && !SCENE.test(t) && !SPECIFIC.test(t);
        case 'informational':
            // Generic: no I, no you, no particular event or person.
            // Flat, generic, a light personal note allowed ("i use it to ...") but no scene,
            // person, number or result - and nothing that belongs to another voice.
            return (!q && !/\byou(r|'re|re)?\b/i.test(t) && !EXCLAIM_END.test(t) && !SCENE.test(t) &&
                !RECOMMENDING.test(t) && !SPECIFIC.test(t) && !CURIOUS_MARKER.test(t) && !DOUBT_WORD.test(t) &&
                !TIP_START.test(t) && !AGREE_OPEN.test(t) && !REACT_OPEN.test(t));
        case 'recommendation':
            // A GENERIC verdict: not personal (no I/my, no scene), not a question, an
            // order or a shout. Personal experience is the story and skeptic voices.
            return !q && !TIP_START.test(t) && !EXCLAIM_END.test(t) && !SCENE.test(t) && !SPECIFIC.test(t) && !DOUBT_WORD.test(t);
        case 'story':
            return !q && FIRST_PERSON.test(t) && SCENE.test(t) && !TIP_START.test(t) && !EXCLAIM_END.test(t);
        case 'tip':
            return !q && TIP_START.test(t) && !FIRST_PERSON.test(t) && !EXCLAIM_END.test(t);
        case 'reaction':
            return !q && (EXCLAIM_END.test(t) || REACT_OPEN.test(t)) && !TIP_START.test(t) && !SCENE.test(t) && !SPECIFIC.test(t);
        case 'agree':
            return !q && AGREE_OPEN.test(t) && !TIP_START.test(t) && !ABOUT_THE_VIDEO.test(t) && !SCENE.test(t) && !SPECIFIC.test(t);
        case 'skeptic':
            return !q && DOUBT_WORD.test(t) && !EXCLAIM_END.test(t);
        default:
            return true;
    }
}
// A comment written by the company rather than by a person.
//
// The writer is supposed to be an ordinary user who does not know the jargon.
// The model knows it perfectly well and drifts back into it â€” "bypasses every
// detector", "0% ai output", "this tool humanizes your content" â€” and a line
// like that is the single clearest tell that a comment was planted, because no
// classmate has ever described a website that way.
//
// Rejected, not rewritten: the vocabulary is the giveaway, and swapping words
// out of a sentence built around them leaves the same sentence.
//
// Deliberately NOT banned: turnitin, gptzero and the other product names, and
// "ai" on its own. Students say those every day â€” "turnitin didn't flag it" is
// exactly the register we want, and banning it would leave nothing concrete to
// say. What is banned is the register around them.
// NARROW ON PURPOSE. The first version of this banned "detector", "tool" and any
// percentage, and it rejected entire batches â€” a student saying "turnitin
// flagged it" or "it came back 0%" is exactly the register we want, and the
// ai_detector audience has almost nothing else to talk about. A filter that
// leaves nothing for the model to say produces "No valid rewrites returned",
// not better comments.
//
// So this catches only words no ordinary person reaches for. Shaping the rest
// is the prompt's job; this is the backstop for when it drifts.
// PER GENRE, because the giveaway words are. "humanize" is the tell for one
// product and irrelevant to a slide deck; "drag-and-drop" is the tell for a
// website builder and means nothing under an essay video. The company's own
// nouns for itself are shared â€” see SHARED_JARGON.
//
// Cached per product: this is called once per candidate comment, and compiling
// the same regex a few hundred times a batch is work for nothing.
const jargonCache = new Map();
function jargonFor(product) {
    let re = jargonCache.get(product);
    if (!re) {
        re = new RegExp([...(0, prompts_2.copyForProduct)(product).jargon, ...prompts_2.SHARED_JARGON].join('|'), 'i');
        jargonCache.set(product, re);
    }
    return re;
}
/** Does the line read as a question at all? */
function isQuestion(s) {
    return /\?\s*$/.test(stripEmoji(s).trim());
}
// Exported for the mimic path, which needs exactly this: a model's line is not
// a comment until it has been through the mention rule, the word band, the
// jargon filter and the cliche filter. A second implementation of those rules
// is how two comment paths end up with two different ideas of what is postable.
function sanitize(product, lines, band, opts = {}) {
    const style = opts.style ?? config_1.DEFAULT_COMMENT_STYLE;
    if (!Array.isArray(lines))
        return [];
    // MIXED SWITCHES (CommentStyle.mix): decided comment by comment, and
    // BALANCED — whichever way a feature has gone less often in this batch goes
    // next (ties by coin) — so a batch of 30 is about 15 and 15, not whatever a
    // run of coin tosses gave. Counted only for comments that are kept.
    const mixCount = new Map();
    const pickBalanced = (f) => {
        const c = mixCount.get(f) ?? { on: 0, off: 0 };
        return c.on === c.off ? Math.random() < 0.5 : c.on < c.off;
    };
    const seen = new Set();
    const out = [];
    // How many kept comments already end on each emoji, so no one face takes over.
    const used = new Map();
    const lineCount = Array.isArray(lines) ? lines.length : 0;
    const needle = product.toLowerCase();
    // The name however it is spelled ("co humanizer", "cohumanizer", inflected).
    const nameRe = new RegExp((0, config_1.productMatchWords)(product).split(' ').map(escapeRe).join('[\\s._-]*') + '\\w*', 'gi');
    for (const raw of lines) {
        if (typeof raw !== 'string')
            continue;
        let s = raw.trim().replace(/^["'\s]+|["'\s]+$/g, '');
        // Typographic characters a person on a phone does not type: non-breaking and
        // fancy hyphens ("go-to"), curly quotes, the ellipsis character, odd spaces.
        s = s
            .replace(/[\u2010-\u2015\u2212]/g, '-')
            .replace(/[\u2018\u2019]/g, "'")
            .replace(/[\u201C\u201D]/g, '"')
            .replace(/\u2026/g, '...')
            .replace(/[\u00A0\u2007\u202F]/g, ' ');
        if (!s)
            continue;
        // This comment's own style, with every mixed switch decided for it.
        const per = (0, config_1.resolveMix)(style, pickBalanced);
        // MUST mention the product; the name is normalised here rather than trusted
        // to the model, so nothing goes out announcing a brand however the model
        // chose to write it â€” split, lowercase, unquoted, un-hashed, with whatever
        // inflection the sentence needs left alone.
        const named = canonicaliseMention(s, product, per);
        if (named === null)
            continue;
        s = named;
        const n = wordCount(s);
        if (n < band.min || n > band.max)
            continue;
        // Question style is not decoration: the whole point is that the claim is
        // presupposed rather than asserted. A line that is not a question, or one
        // that questions the product instead of assuming it, is thrown away rather
        // than posted â€” there is always another line in the batch.
        //
        // Only when the product is SET to question style. With it off, a comment
        // ending in a question mark is just a comment, and DOUBTING would be
        // reading statements for a rule they were never written under.
        // Both question voices must actually be questions, and neither may argue
        // against the product. They differ in what the question is ABOUT, which is
        // the prompt's job; these two rules are the same for both.
        if (style.voice === 'question') {
            if (!isQuestion(s))
                continue;
            // Never allowed either way: our own product questioned.
            if (SELF_DOUBT.test(s))
                continue;
            // Comparisons are the POINT of the question voice and the ruin of the
            // curious one â€” see COMPARISON.
        }
        // Curious is a statement of interest, never a ranking.
        if (style.voice === 'curious' && COMPARISON.test(s))
            continue;
        // Informational means informational: a line that endorses, compares or
        // speaks in the first person is a recommendation wearing a flat tone.
        if (style.voice === 'informational' && ENDORSING.test(s))
            continue;
        // The voice asked for is the voice delivered: a line that reads as another
        // voice (a verdict in a story set, a question in a tip set) is dropped.
        if (!fitsVoice(style.voice, s))
            continue;
        if (opts.banCliches && CLICHES.test(s))
            continue;
        // Rejected everywhere, not behind a flag. The audience sets banned
        // comparison words but the MAIN set banned nothing, which is how the
        // taglines above reached the app.
        if (SLOGANS.test(s))
            continue;
        // Written by the company rather than by a person â€” see JARGON. Applies to
        // every voice: the informational one is the plainest, not the most
        // technical, and it drifts hardest because "state what it is" reads to the
        // model as an invitation to describe the product.
        // Tested with the product's OWN NAME taken out: "co humanizer" contains
        // "humanizer", which the humanizer genre bans as advert-speak â€” and every
        // one of its comments would be rejected for naming it.
        if (jargonFor(product).test(s.replace(nameRe, ' ')))
            continue;
        if (DANGLING.test(stripEmoji(s)))
            continue;
        // One or two upbeat emoji, appended when the model forgot and trimmed when
        // it got carried away. Doing it here rather than rejecting keeps a good
        // comment that simply missed one instruction.
        const n_emoji = countEmoji(s);
        if (!per.emoji) {
            // Emoji switched off: strip whatever the model produced anyway, rather
            // than rejecting the line over a rule it was never told about.
            if (n_emoji > 0)
                s = stripEmoji(s);
        }
        else if (n_emoji === 0)
            s = s + ' ' + nextVibe(used, out.length);
        else if (n_emoji > 2) {
            let kept = 0;
            s = s.replace(EMOJI, (c) => (c === '\uFE0F' || c === '\u200D' || ++kept <= 2 ? c : '')).trim();
        }
        // Spread them across the batch. Told to vary the emoji, the model still
        // lands on one face for most of a run, and a pool where every comment ends
        // the same way is exactly the pattern that reads as automated.
        const face = per.emoji ? (s.match(EMOJI) || []).find((c) => !isModifier(c)) : undefined;
        if (face) {
            const cap = Math.max(2, Math.ceil(lineCount / VIBES.length));
            if ((used.get(face) ?? 0) >= cap) {
                const swap = nextVibe(used, out.length);
                s = s.replace(face, swap);
                used.set(swap, (used.get(swap) ?? 0) + 1);
            }
            else {
                used.set(face, (used.get(face) ?? 0) + 1);
            }
        }
        const key = stripEmoji(s).toLowerCase();
        if (seen.has(key))
            continue;
        seen.add(key);
        out.push(s);
        for (const f of style.mix ?? []) {
            const c = mixCount.get(f) ?? { on: 0, off: 0 };
            if (per[f])
                c.on++;
            else
                c.off++;
            mixCount.set(f, c);
        }
    }
    return out;
}
async function settingsFor(product) {
    const dflt = { min: config_1.COMMENT_WORD_MIN, max: config_1.COMMENT_WORD_MAX };
    return (0, db_1.getProductCommentSettings)(product, dflt).catch(() => ({
        band: dflt,
        style: config_1.DEFAULT_COMMENT_STYLE,
        voiceBands: {},
    }));
}
/** Base "theme" comments for a product (the source of truth for meaning). */
function baseComments(product) {
    return comments_1.COMMENTS[product] ?? [];
}
// The most base comments we rewrite in one generation. The whole theme bank can
// be ~90 comments, which is too many tokens for a single free-tier request
// (8000 tokens/min). Rewriting a rotating sample keeps every request small AND
// gives day-to-day variety. Bump this if you move to a higher Groq tier.
const MAX_INPUT = 40;
// On Gemini: the WHOLE bank of base comments in one call (bigger banks are
// sampled), and an output budget to match. The small numbers above and below
// were set for Groq's free tier and stay for a Groq model.
const MAX_INPUT_BIG = 120;
const OUTPUT_BUDGET_BIG = 16000;
// Roughly how many completion tokens one rewrite costs: ~2 per word, plus the
// JSON quoting, comma and whitespace around it. Deliberately generous â€” the
// failure mode of guessing low is the model running out of room mid-array and
// Groq rejecting the whole response with json_validate_failed.
const tokensPerItem = (band) => band.max * 4 + 40;
// Keep one response comfortably inside a single completion. A wider word band
// costs more per line, so the BATCH shrinks rather than the token cap growing
// without limit â€” which is what broke when the band went from 3-8 to 6-16.
const OUTPUT_BUDGET = 4000;
function batchSize(band, big = false) {
    const cap = big ? MAX_INPUT_BIG : MAX_INPUT;
    const budget = big ? OUTPUT_BUDGET_BIG : OUTPUT_BUDGET;
    return Math.max(8, Math.min(cap, Math.floor(budget / tokensPerItem(band))));
}
// The cap sent to Groq: what this batch can actually need, plus room for the
// model's own preamble. Never below the old fixed value, never absurd.
/**
 * Completion budget for one batch.
 *
 * The JSON is the SMALL part. gpt-oss is a reasoning model: measured on a real
 * 38-item batch it spent 2,113-3,105 tokens thinking and about 560 on the
 * answer, and the thinking grows with the prompt. The old cap was sized for the
 * answer alone (600 + 104/item = 4,552 at full batch), which left roughly a
 * thousand tokens of headroom â€” so a longer prompt tipped it over and Groq
 * returned `json_validate_failed: max completion tokens reached before
 * generating a valid document`, with the whole batch lost.
 *
 * The reserve is therefore explicit and generous. It costs nothing when unused:
 * max_tokens is a ceiling, not a spend, and the measurements above show the
 * model uses FEWER tokens when given more room, not more.
 */
const REASONING_RESERVE = 4500;
function tokenCap(count, band) {
    // 32k, not 16k: a whole bank in one Gemini call needs the room (Groq batches stay small).
    return Math.min(32000, Math.max(6000, REASONING_RESERVE + count * tokensPerItem(band)));
}
// Pick up to n items at random (Fisherâ€“Yates on a copy). A fresh sample each
// run means the rewritten set shifts over time even beyond the model's own
// phrasing variety.
function sample(arr, n) {
    if (arr.length <= n)
        return arr.slice();
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a.slice(0, n);
}
/**
 * Generate + persist one product's comments for ONE AUDIENCE, replacing what is
 * stored. Every comment served is an audience comment â€” there is no
 * audience-neutral set any more â€” so this and appendToCategory are the only two
 * ways comments come into existence.
 */
async function regenerateCategoryProducts(products, categories = config_1.LINK_CATEGORIES, 
/** Stop starting new work after this time (ms since epoch); what is left is reported, not done. */
deadline = Infinity) {
    const out = {};
    // Sequential, not parallel: concurrent rewrites of the same product hit the
    // Groq tokens-per-minute limit and the later ones simply fail. One that gets
    // rate-limited anyway is left for the next run or the lazy 24h refresh.
    for (const p of products) {
        // Only the audiences this product's genre uses, intersected with whatever
        // the caller asked for. Generating a 'competitors' set for a slides product
        // is one Groq call per product spent on comments the server will never
        // reach â€” fallbackCategory sends those links to 'generic'.
        const wanted = (0, config_2.audiencesForProduct)(p);
        for (const c of categories.filter((x) => wanted.includes(x))) {
            const key = `${p}/${c}`;
            if (Date.now() >= deadline) {
                out[key] = { ok: false, error: 'not reached - out of time; run it again to carry on' };
                continue;
            }
            try {
                out[key] = { ok: true, count: await regenerateCategory(p, c, undefined, deadline) };
            }
            catch (e) {
                out[key] = { ok: false, error: String(e) };
            }
        }
    }
    return out;
}
/**
 * Generate another batch for one audience and ADD it to what is stored.
 *
 * Regenerating replaces the set, which is right when a voice is being tuned and
 * wrong when the aim is a MIX: a comment section where every line is the same
 * shape reads as one person with several accounts. This generates with whatever
 * voice is set right now and appends, so a set can be built up from two or three
 * voices by switching the voice and pressing Add again.
 *
 * Deduped against the stored set on the same key sanitize() uses within a batch â€”
 * text without emoji, lowercased â€” so running it twice on one voice does not
 * double the set, and a line the model happens to repeat is dropped rather than
 * stored twice.
 *
 * Returns how many were actually added, which is the number worth reporting: a
 * batch of 30 that adds 4 has told you the voice is exhausted.
 */
async function appendToCategory(product, category) {
    const base = baseComments(product);
    if (base.length === 0)
        return { added: 0, total: 0 };
    const { band: productBand, style, voiceBands } = await settingsFor(product);
    // This voice's own word range, if the admin set one.
    const band = (0, db_1.bandForVoice)(productBand, voiceBands, style.voice);
    const big = await (0, llm_1.llmTakesBigBatches)().catch(() => false);
    const fresh = await callGroqForAudience(product, category, sample(base, batchSize(band, big)), band, style);
    // Into the voice's own tab, de-duplicated against every other voice's lines.
    return (0, db_1.saveVoiceBatch)(product, category, style.voice, fresh, { mode: 'append' });
}
async function callGroqForAudience(product, category, base, band, style, 
/** False to ignore the admin's edited prompt — the control center's Comment
 *  tab asks for a style of its own, which only the built prompt can follow. */
useEdited = true) {
    // THE ADMIN'S OWN WORDING, when one is saved for this audience (Comments page
    // → Prompt for this audience → Edit). Read once here and passed down.
    const edited = useEdited === true ? await (0, db_1.getEditedPrompt)(product, category).catch(() => null) : null;
    if (edited)
        return callWithSystem(product, base, band, style, (0, prompts_1.fillEditedPrompt)(edited, product, band, style));
    // "NAME INSIDE THE SENTENCE" MIXED is an instruction to the model, not a
    // finishing touch, so it cannot be decided comment by comment afterwards:
    // the batch is written in two halves, one told to use it and one not.
    if ((0, config_1.isMixed)(style, 'inSentence') && base.length >= 2) {
        const rest = (style.mix ?? []).filter((f) => f !== 'inSentence');
        const half = Math.ceil(base.length / 2);
        const parts = await Promise.allSettled([
            callGroqForAudience(product, category, base.slice(0, half), band, { ...style, inSentence: true, mix: rest }, 'options'),
            callGroqForAudience(product, category, base.slice(half), band, { ...style, inSentence: false, mix: rest }, 'options'),
        ]);
        const got = parts.flatMap((p) => (p.status === 'fulfilled' ? p.value : []));
        if (got.length === 0) {
            const err = parts.find((p) => p.status === 'rejected');
            throw err?.reason ?? new Error('No valid rewrites returned');
        }
        // Interleaved, so a set read top to bottom is not one style then the other.
        const [a, b] = parts.map((p) => (p.status === 'fulfilled' ? p.value : []));
        const out = [];
        for (let i = 0; i < Math.max(a.length, b.length); i++) {
            if (a[i])
                out.push(a[i]);
            if (b[i])
                out.push(b[i]);
        }
        return out;
    }
    // The form the model is asked for. canonicaliseMention() normalises whatever
    // comes back anyway â€” including stripping quotes the model adds by itself,
    // which inside a JSON string is also an escaping hazard, and
    // json_validate_failed is how that used to show up.
    // The options' own wording, where the admin rewrote it — not for the control
    // center's Comment tab (useEdited false), which asks for a style of its own.
    const options = useEdited ? await (0, db_1.getOptionPrompts)(product).catch(() => ({})) : {};
    return callWithSystem(product, base, band, style, (0, prompts_1.buildAudiencePrompt)(product, category, band, style, options));
}
/** One model call with this system prompt, the batch's lines as the user turn. */
async function callWithSystem(product, base, band, style, system) {
    const targets = targetLengths(base.length, band);
    // A build per line as well as a length, so one voice is not one sentence
    // repeated (prompts.ts COMMENT_SHAPES).
    const shapes = (0, prompts_2.shapesFor)(style.voice, base.length);
    const items = base.map((text, i) => ({ text, words: targets[i], ...(shapes[i] ? { shape: shapes[i] } : {}) }));
    const user = (0, prompts_2.rewriteUser)(items);
    // llmChat tries each model in LLM_MODELS, falling back on a quota/429 error.
    // Free tier counts (input + output) tokens/minute, so keep the cap modest.
    const { content } = await (0, llm_1.llmChat)({
        temperature: 0.9,
        jsonObject: true,
        maxTokens: tokenCap(base.length, band),
        messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
        ],
    });
    let parsed;
    try {
        parsed = JSON.parse(content);
    }
    catch {
        throw new Error('Groq returned non-JSON content');
    }
    const arr = parsed?.comments;
    // banCliches applies here as well now. It used to be set only for the
    // audience sets, so "takes the obvious #1 spot" was filtered out of one
    // path and waved through the other â€” and the other is where most comments
    // come from.
    const clean = sanitize(product, arr, band, { style, banCliches: true });
    if (clean.length === 0)
        throw new Error('No valid rewrites returned');
    // A SECOND PASS, as an editor: the first pass bends sentences to hit lengths and
    // product placement, and a rule-checker cannot tell "i had minutes left purify
    // text saved" from a sentence a person would write. The editor fixes the ones that
    // can be fixed and drops the ones that cannot; whatever it returns goes back through
    // the same rules. If it fails, or leaves nothing, the first pass stands.
    const polished = await polishLines(product, clean, band, style).catch(() => null);
    if (polished && polished.length > 0)
        return polished;
    return clean;
}
/**
 * The editing pass (see callWithSystem). Returns the lines that read as a real
 * person's sentence, repaired where a small fix was enough, or null when the
 * editor could not be reached.
 */
async function polishLines(product, lines, band, style) {
    const mention = (0, config_1.productMatchWords)(product);
    const system = `You are the editor of a batch of short social-media comments, each written by a ` +
        `different ordinary person. For EACH comment decide: (a) it already reads like a ` +
        `real person typed it - complete grammatical sentence, natural word order, makes ` +
        `sense on its own - return it EXACTLY unchanged; (b) it has a grammar or word-order ` +
        `problem, a missing verb, a spliced-together fragment or an awkward phrase - fix it ` +
        `with the smallest change that makes it sound natural; (c) it cannot be made to sound ` +
        `natural - return null. Rules for every fix: keep the meaning, the voice and the ` +
        `tone (a statement stays a statement, ${style.voice === 'question' ? 'a question stays a question ending in "?", ' : 'never add a question mark, '}` +
        `a first-person line stays first person), keep the name "${mention}" written exactly ` +
        `like that and never at the very start, add no new facts, numbers or claims, keep it ` +
        `${band.min}-${band.max} words, keep it casual (lowercase is fine, contractions are ` +
        `fine), and leave any trailing emoji as it is. Never make it sound like an ad. ` +
        `Return strict JSON: {"comments": [...]} with exactly one entry per input, same order, ` +
        `each a string or null.`;
    const { content } = await (0, llm_1.llmChat)({
        temperature: 0.3,
        jsonObject: true,
        maxTokens: Math.max(1200, lines.length * 90),
        timeoutMs: 20000,
        messages: [
            { role: 'system', content: system },
            { role: 'user', content: JSON.stringify({ comments: lines }) },
        ],
    });
    const arr = JSON.parse(content)?.comments;
    if (!Array.isArray(arr) || arr.length !== lines.length)
        return null;
    const kept = arr.map((x) => (typeof x === 'string' && x.trim() ? x : null));
    return sanitize(product, kept.filter((x) => x !== null), band, { style, banCliches: true });
}
/**
 * One batch for one audience in one voice, retried once.
 *
 * Two attempts, each on a fresh sample. The cliche filter can reject most of a
 * batch when the model falls back into ad language, and a silent failure here
 * would leave the audience showing yesterday's comments with no sign anything
 * went wrong.
 */
async function batchForVoice(product, category, base, band, style, voice) {
    const styled = { ...style, voice };
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const out = await callGroqForAudience(product, category, sample(base, batchSize(band, await (0, llm_1.llmTakesBigBatches)().catch(() => false))), band, styled);
            if (out.length > 0)
                return out;
        }
        catch (e) {
            if (attempt === 1)
                throw e;
        }
    }
    return [];
}
/**
 * Generate ONE VOICE's batch for one audience and write it into that voice's tab,
 * replacing what that voice held. The other voices are untouched.
 *
 * The unit everything else is made of: Generate on the page calls it once per
 * voice (one short request each), and the daily plan works through it task by
 * task across runs, so no single request has to hold nine LLM calls.
 *
 * `pruneUntagged` is for the last voice of a complete pass: the lines that
 * predate voice tracking are dropped then, and only then.
 */
async function generateVoice(product, category, voice, opts = {}) {
    const base = baseComments(product);
    if (base.length === 0)
        return 0;
    const { band: productBand, style, voiceBands } = await settingsFor(product);
    // Each voice has its own word range when one is set (Comment length, per voice).
    const band = (0, db_1.bandForVoice)(productBand, voiceBands, voice);
    const batch = await batchForVoice(product, category, base, band, style, voice);
    if (batch.length === 0)
        return 0;
    const { added } = await (0, db_1.saveVoiceBatch)(product, category, voice, batch, {
        mode: 'replace',
        pruneUntagged: opts.pruneUntagged,
    });
    return added;
}
/**
 * Generate + persist one product's comments for one audience: EVERY voice, each
 * in its own tab.
 *
 * Generate and the daily plan both write all the voices (COMMENT_VOICES), so a
 * set always holds every kind of sentence and the page can show them side by
 * side. `override` limits it to those voices (the rest are left as they are).
 * A voice that fails is skipped and the others still land; it only throws when
 * nothing at all was written. Sequential: concurrent batches for one product
 * exhaust the tokens-per-minute budget and the later ones simply fail.
 */
async function regenerateCategory(product, category, override, 
/** Stop starting voices after this time (ms since epoch). */
deadline = Infinity) {
    if (baseComments(product).length === 0)
        return 0;
    const asked = (override ?? []).filter(config_1.isCommentVoice);
    const voices = asked.length ? asked : config_2.COMMENT_VOICES;
    let written = 0;
    let failed = 0;
    let lastError = null;
    for (let i = 0; i < voices.length; i++) {
        if (Date.now() >= deadline)
            break;
        try {
            written += await generateVoice(product, category, voices[i], {
                // A complete pass only: the older untagged lines go when the last voice lands.
                pruneUntagged: !asked.length && i === voices.length - 1 && failed === 0,
            });
        }
        catch (e) {
            failed++;
            lastError = e;
        }
    }
    if (written === 0 && lastError)
        throw lastError;
    return written;
}
/**
 * One product's comments for one audience, regenerating when stale.
 *
 * There is no audience-neutral set to fall back to any more. If this pair has
 * never been generated and generating it here fails, the answer is an empty
 * list, and the caller looks to another product for the same audience rather
 * than serving a comment written for nobody in particular.
 */
/**
 * The AGREE-voice lines of one audience's set. Those comments reply to an earlier
 * comment of ours about the product, so the serving path only hands them out under
 * a video that already carries one (see serveFromBank).
 */
async function agreeLinesFor(product, category) {
    const row = await (0, db_1.getCategoryComments)(product, category).catch(() => null);
    return new Set((row?.byVoice?.agree ?? []).map((c) => String(c).trim()));
}
async function getFreshCategoryComments(product, category) {
    if (!(0, config_1.isProduct)(product))
        return { comments: [], generatedAt: null };
    const current = await (0, db_1.getCategoryComments)(product, category).catch(() => null);
    const age = current?.generated_at ? Date.now() - new Date(current.generated_at).getTime() : Infinity;
    const stale = !current || current.comments.length === 0 || age > config_1.COMMENT_REFRESH_MS;
    if (stale) {
        const won = await (0, db_1.acquireCategoryLock)(product, category, LOCK_LEASE_MS);
        if (won) {
            try {
                // A person is waiting on this request, so it must not hold nine model calls:
                // an EMPTY set gets one batch in the product's own voice and the daily plan
                // fills in the rest; a stale set is left to the daily plan altogether.
                const own = (await settingsFor(product)).style.voice;
                if (!current || current.comments.length === 0 ? (await regenerateCategory(product, category, [own])) > 0 : false) {
                    const saved = await (0, db_1.getCategoryComments)(product, category);
                    if (saved && saved.comments.length > 0) {
                        return {
                            comments: saved.comments,
                            generatedAt: saved.generated_at ? new Date(saved.generated_at).toISOString() : null,
                        };
                    }
                }
            }
            catch {
                // fall through to whatever is already stored, even if it is stale
            }
            finally {
                await (0, db_1.releaseCategoryLock)(product, category).catch(() => { });
            }
        }
    }
    if (current && current.comments.length > 0) {
        return {
            comments: current.comments,
            generatedAt: current.generated_at ? new Date(current.generated_at).toISOString() : null,
        };
    }
    // Never generated, and generating it just now did not work either.
    return { comments: [], generatedAt: null };
}
const STYLED_TTL_MS = 30 * 60 * 1000;
const styledCache = new Map();
/** A stored comment re-dressed in the chosen style: the name's form and the emoji. */
function restyleComment(text, product, pick) {
    const style = { ...config_1.DEFAULT_COMMENT_STYLE, ...pick, mix: [], linkAware: false };
    let s = canonicaliseMention(text, product, style) ?? text;
    const n = countEmoji(s);
    if (!pick.emoji)
        s = n > 0 ? stripEmoji(s) : s;
    else if (n === 0)
        s = s + ' ' + VIBES[Math.floor(Math.random() * VIBES.length)];
    return s;
}
/**
 * One comment for this product and audience, written in the picked style.
 * `styled` is false when the model could not be reached and a stored comment was
 * re-dressed instead — right for the emoji and the name's form, but not written
 * with the name inside the sentence.
 */
async function commentInStyle(product, category, pick) {
    const key = [product, category, +pick.emoji, +pick.splitBrand, +pick.quoteBrand, +pick.inSentence].join('|');
    const take = (list) => list.splice(Math.floor(Math.random() * list.length), 1)[0];
    const hit = styledCache.get(key);
    if (hit && Date.now() - hit.at < STYLED_TTL_MS && hit.comments.length > 0) {
        return { comment: take(hit.comments), styled: true };
    }
    const base = baseComments(product);
    if (base.length > 0) {
        try {
            const { band, style } = await settingsFor(product);
            const want = { ...style, ...pick, mix: [], linkAware: false };
            const big = await (0, llm_1.llmTakesBigBatches)().catch(() => false);
            const fresh = await callGroqForAudience(product, category, sample(base, batchSize(band, big)), band, want, false);
            if (fresh.length > 0) {
                styledCache.set(key, { at: Date.now(), comments: fresh });
                return { comment: take(fresh), styled: true };
            }
        }
        catch {
            /* the stored set below */
        }
    }
    const { comments } = await getFreshCategoryComments(product, category).catch(() => ({ comments: [] }));
    const clean = comments.map((c) => String(c || '').trim()).filter(Boolean);
    if (clean.length === 0)
        return null;
    return { comment: restyleComment(clean[Math.floor(Math.random() * clean.length)], product, pick), styled: false };
}
