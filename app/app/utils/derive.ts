// Pure derivation: feed item → summary, claims, entities, topics.
// No fetch, no DB, no router — testable in isolation. Called by ingest.

import { dedupeTopics } from './topics.ts'
import { decodeEntities } from './html.ts'
import { domain } from '../domain/index.ts'
import type { TagKind } from '../domain/types.ts'

export type { TagKind }

const { vocabulary } = domain

// --- junk filter (kills version-only / scraper-garbage items) ---

const JUNK_TITLE = /^(content|description|untitled|readme|index|home|v?\d+(\.\d+)*(-[\w.]+)?)$/i

export function isJunkItem(title: string, summary: string): boolean {
  let t = title.trim()
  if (t.length < 8 || JUNK_TITLE.test(t)) return true
  if (summary.trim().length === 0 && t.split(/\s+/).length < 4) return true
  return false
}

// --- publish-date extraction (sitemap lastmod is unreliable; parse the page) ---

export function extractDate(html: string): number | null {
  let candidates: string[] = []
  for (let m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    let body = m[1]
    candidates.push(body.match(/"datePublished"\s*:\s*"([^"]+)"/)?.[1] ?? '')
    candidates.push(body.match(/"dateModified"\s*:\s*"([^"]+)"/)?.[1] ?? '')
  }
  let t = html.match(/<time[^>]*datetime="([^"]+)"/i)?.[1]
  if (t) candidates.push(t)
  candidates.push(html.match(/<meta[^>]*property="article:published_time"[^>]*content="([^"]+)"/i)?.[1] ?? '')
  for (let c of candidates) {
    if (!c) continue
    let ms = Date.parse(c)
    if (!Number.isNaN(ms)) return ms
  }
  return null
}

// --- readable-text extraction (dependency-free readability-lite) ---

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
}

export function extractReadable(html: string): { text: string; status: 'ok' | 'empty' } {
  let doc = html
    .replace(/<script[\s>][\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s>][\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s>][\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(nav|header|footer|aside|form|figure|figcaption|menu|dialog)[\s>][\s\S]*?<\/\1>/gi, ' ')
  let scope: string | null = null
  for (let tag of ['article', 'main']) {
    let m = doc.match(new RegExp(`<${tag}[\\s>]([\\s\\S]*?)<\\/${tag}>`, 'i'))
    if (m && stripTags(m[1]).length > 400) {
      scope = m[1]
      break
    }
  }
  let blocks: string[] = []
  let hay = scope ?? doc
  for (let m of hay.matchAll(/<(p|h1|h2|h3|li|blockquote)[^>]*>([\s\S]*?)<\/\1>/gi)) {
    let t = stripTags(m[2])
    if (t.length > 40) blocks.push(t)
  }
  // Pages tend to end in a list of other headlines.
  while (blocks.length > 3 && blocks.at(-1)!.length < 200 && !/[.!?:。！？…]['"”’»)\]]*$/.test(blocks.at(-1)!)) blocks.pop()
  let text = blocks.join('\n\n').slice(0, 12000)
  if (text.length >= 200) return { text, status: 'ok' }
  // Fallback: non-HTML bodies (reader proxies return markdown) or pages
  // without paragraph markup — use cleaned text when substantial.
  let plain = stripTags(hay).slice(0, 12000)
  if (plain.length >= 500) return { text: plain, status: 'ok' }
  return { text: '', status: 'empty' }
}

// --- image extraction (Theme 5: hotlinked, never hosted) ---

export interface ExtractedImage {
  url: string
  alt: string | null
}

export interface ExtractedImages {
  cover: string | null
  images: ExtractedImage[]
}

function resolveImageUrl(src: string, pageUrl: string): string | null {
  let s = src.trim()
  if (!s || s.startsWith('data:') || s.startsWith('blob:')) return null
  try {
    let u = new URL(s, pageUrl)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return u.href
  } catch {
    return null
  }
}

function attrOf(tag: string, name: string): string | null {
  // Handles name="v", name='v', and unquoted name=v.
  let m = tag.match(new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i'))
    ?? tag.match(new RegExp(`\\b${name}\\s*=\\s*'([^']*)'`, 'i'))
    ?? tag.match(new RegExp(`\\b${name}\\s*=\\s*([^\\s>]+)`, 'i'))
  return m ? m[1] : null
}

function dimOf(tag: string, name: 'width' | 'height'): number | null {
  let raw = attrOf(tag, name)
  if (!raw) return null
  let n = parseInt(raw, 10)
  return Number.isFinite(n) && n >= 0 ? n : null
}

// Tracking-pixel / spacer filenames that sneak past dimension checks.
const PIXEL_RE = /(?:pixel|spacer|transparent|beacon|1x1|clear\.gif)/i

/**
 * Extract og:image (+ twitter:image fallback) as cover and the top-3
 * in-body <img> URLs. Relative URLs resolve against pageUrl; data:/blob:
 * URIs, tracking pixels, tiny or hidden images are skipped. Pure and
 * dependency-free like the rest of this module.
 */
export function extractImages(html: string, pageUrl: string): ExtractedImages {
  let cover: string | null = null
  for (let m of html.matchAll(/<meta\b[^>]*>/gi)) {
    let tag = m[0]
    let key = (attrOf(tag, 'property') ?? attrOf(tag, 'name') ?? '').toLowerCase()
    if (key !== 'og:image' && key !== 'twitter:image') continue
    let content = attrOf(tag, 'content')
    if (!content) continue
    let url = resolveImageUrl(content, pageUrl)
    if (!url) continue
    if (key === 'og:image') {
      cover = url
      break
    }
    if (!cover) cover = url
  }
  let images: ExtractedImage[] = []
  let seen = new Set<string>(cover ? [cover] : [])
  for (let m of html.matchAll(/<img\b[^>]*>/gi)) {
    if (images.length >= 3) break
    let tag = m[0]
    let src = attrOf(tag, 'src') ?? attrOf(tag, 'data-src')
    if (!src) continue
    let url = resolveImageUrl(src, pageUrl)
    if (!url || seen.has(url)) continue
    if (PIXEL_RE.test(url)) continue
    let w = dimOf(tag, 'width')
    let h = dimOf(tag, 'height')
    // Tracking pixels + hidden images by declared dimensions / inline style.
    if ((w !== null && w <= 2) || (h !== null && h <= 2)) continue
    if (w !== null && h !== null && w <= 16 && h <= 16) continue
    let style = (attrOf(tag, 'style') ?? '').toLowerCase()
    if (/display\s*:\s*none|visibility\s*:\s*hidden/.test(style)) continue
    seen.add(url)
    images.push({ url, alt: (attrOf(tag, 'alt') ?? '').slice(0, 200) || null })
  }
  return { cover, images }
}

// --- sentences / summary / claims ---

// Page furniture that survives extraction: share bars, sign-ups, cookie notes.
const BOILERPLATE = /\b(copy link|share this|subscribe (to|now)|sign up|newsletter|cookie|all rights reserved|advertisement|affiliate|follow us|read more|click here|join the conversation|terms of (use|service)|privacy policy|opens in a new window)\b/i

export function splitSentences(text: string): string[] {
  return text
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?]["”’»)]?)\s+(?=[\p{Lu}\p{N}"“«¿¡])|(?<=[。！？])/u)
    .map((s) => s.trim())
    // A character of Chinese or Japanese says about as much as three letters.
    .filter((s) => s.length >= (/[。！？]$/.test(s) ? 14 : 40) && s.length <= 400 && !BOILERPLATE.test(s))
}

export function deriveSummary(text: string, maxLen = 280): string {
  let out = ''
  for (let s of splitSentences(text)) {
    if ((out + ' ' + s).trim().length > maxLen) break
    out = (out + ' ' + s).trim()
  }
  return out || text.replace(/\s+/g, ' ').trim().slice(0, maxLen)
}

export type Stance = 'fact' | 'opinion' | 'prediction'

export interface DerivedClaim {
  text: string
  stance: Stance
  importance: number
  quote: string
}

const CLAIM_SIGNALS = [
  /\d+%|\$\d+|\d+x\b/i,
  /\b(announc|introduc|releas|launch|unveil|outperform|state-of-the-art|SOTA|record|first)\b/i,
  /\b(achiev|improv|reduc|increas|cut|doubl|tripl|scale)\b/i,
  /\b(researchers?|study|paper|benchmark|evaluation)\b/i,
]

const PREDICT_RE = /\b(will|expect|predict|forecast|future|roadmap|coming soon)\b/i
const OPINION_RE = /\b(believe|think|should|must|important|believe|argue|view)\b/i

export function deriveClaims(text: string, maxClaims = 5): DerivedClaim[] {
  let scored = splitSentences(text).filter((s) => /[.!?。！？]["'”’»)\]]*$/.test(s)).map((s) => {
    let signals = CLAIM_SIGNALS.filter((re) => re.test(s)).length
    let stance: Stance = PREDICT_RE.test(s) ? 'prediction' : OPINION_RE.test(s) ? 'opinion' : 'fact'
    return { text: s, stance, importance: Math.min(0.95, 0.45 + signals * 0.12), quote: s }
  })
  let seen = new Set<string>()
  return scored
    .sort((a, b) => b.importance - a.importance)
    .filter((c) => {
      let key = c.text.toLowerCase().slice(0, 60)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .slice(0, maxClaims)
}

// --- entities: domain gazetteer + capitalized-phrase mining (labels only, no fake QIDs) ---

// Bumped whenever the gazetteer/alias set changes so rederive-entities.ts
// knows which articles were processed with stale rules.
export const GAZETTEER_VERSION = vocabulary.version

/** Read-only view of the gazetteer for scripts (rekindling, reports). */
export function gazetteerEntries(): Array<{ label: string; kind: TagKind }> {
  let seen = new Set<string>()
  let out: Array<{ label: string; kind: TagKind }> = []
  for (let [, label, kind] of vocabulary.gazetteer) {
    if (seen.has(label)) continue
    seen.add(label)
    out.push({ label, kind })
  }
  return out
}


// Explicit parent links from the domain. Merged with the
// computed containment hierarchy.
export const PARENT_LINKS = vocabulary.parents

// Owner names resolvable through PARENT_LINKS. providerFor() walks a tag's
// parents and returns the first owner.
export const LAB_PROVIDERS = new Set(vocabulary.owners)

export function providerFor(label: string): string | null {
  for (let p of PARENT_LINKS[label] ?? []) {
    if (LAB_PROVIDERS.has(p)) return p
  }
  // Versions inherit the tier's lab ("Leaf 4.6" → Leaf → its maker).
  let tier = label.replace(/\s+\d+(\.\d+)*\s*$/, '')
  if (tier !== label) {
    for (let p of PARENT_LINKS[tier] ?? []) {
      if (LAB_PROVIDERS.has(p)) return p
    }
  }
  return null
}

// Families that carry versions ("<family> 5.1").
// Exported so tag gardening can tell real versions from trailing numbers.
export const VERSIONED_FAMILIES = vocabulary.versionedFamilies

export interface VersionHit {
  label: string
  family: string
  relevance: number
  kind: TagKind
}

/** Extract versioned sub-tags: "Leaf 5.1", "Node-24" —
 *  children of the family tag. An optional trailing param size (1b, 70b)
 *  joins the label so open-weight sizes resolve to size tags.
 *
 *  Substance rule (same as families/variants): a single body mention is
 *  nav/footer boilerplate — 2026-09 found a 2023 PaLM 2 article tagged
 *  "Leaf 5.5" from one sidebar headline. Keep the label only on headline
 *  evidence or repeated discussion. */
export function deriveVersions(text: string, headline = ''): VersionHit[] {
  text = text.replace(/\p{Pd}/gu, '-')
  headline = headline.replace(/\p{Pd}/gu, '-')
  // Headline feeds the candidate pool too: a headline-only mention (common
  // for launch posts with thin bodies) still mints the tag.
  let pool = headline !== '' ? `${text}\n${headline}` : text
  let out = new Map<string, VersionHit>()
  for (let family of VERSIONED_FAMILIES) {
    let re = new RegExp(`\\b${family}\\s*-?\\s*v?(\\d+(?:\\.\\d+)*)(\\s+\\d+[Bb])?\\b`, 'g')
    for (let m of pool.matchAll(re)) {
      let size = (m[2] ?? '').trim().toUpperCase()
      let label = `${family} ${m[1]}${size ? ` ${size}` : ''}`
      let prior = out.get(label)
      let relevance = Math.min(0.9, 0.65 + 0.05 * (prior ? 2 : 1))
      out.set(label, { label, family, relevance, kind: 'version' })
    }
  }
  // Drop boilerplate-only labels before returning. The counter mirrors the
  // extractor (spaces ~ hyphen/runs, optional v) and refuses prefix hits
  // ("Leaf 5" inside "Leaf 5.1" must not count toward "Leaf 5").
  for (let [label, hit] of out) {
    let parts = label.split(/\s+/)
    let core = parts
      .map((p) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('[\\s-]*v?')
    let pat = `\\b${core}(?!\\.\\d)`
    let inHeadline = headline !== '' && new RegExp(pat, 'i').test(headline)
    if (inHeadline) continue
    let n = (text.match(new RegExp(pat, 'gi')) ?? []).length
    if (n < 2) out.delete(label)
    else hit.relevance = Math.min(0.9, 0.7 + 0.05 * n)
  }
  return [...out.values()].sort((a, b) => b.relevance - a.relevance)
}

const PHRASE_STOP = new Set(
  'Despite Unlike Like Besides Beyond Within Without Against Amid Per Via Using Explore Introducing Meanwhile Towards Toward According Given Following Based Starting Brief Dear Former Several Recent Recently Currently Previously Originally Imagine Consider Ask Asked Compared A An I He She It We They You My Me Him Us Them Who Whom Whose Is Are Was Were Be Been Has Have Had Do Does Did Not No Yes Can Could Would Should Will May Might Must All Any Both Each Every Some Same Other Another One Two Three Four Five Six Seven Eight Nine Ten So Then Than Now Yet Too Very Here However Although Though Because Since Until Unless Whether Either Neither Instead Indeed Perhaps Maybe Meanwhile Finally Overall Additionally Moreover Furthermore Therefore Thus Hence Click Sign Subscribe Copy Email Comments Comment Follow Join Learn View Download Advertisement Newsletter Cookie Cookies Privacy Terms Login Menu Home About Contact Search Section Figure Table Chapter Part Step Example Note Update Updated Published Posted Written Photo Image Source Sources Editor Mr Mrs Ms Dr Prof Jan Feb Mar Apr Jun Jul Aug Sep Sept Oct Nov Dec Mon Tue Wed Thu Fri Sat Sun AM PM ET PT UTC GMT USD OK FAQ TL DR PDF URL HTML KB MB GB TB GiB MiB ID OS TV PR FOR AND THE CEO CTO CFO COO The This That These Those With From Into During After Before While When Where Which Their There Here Hereby More Most Less Many Much Such Only Also Just Even Still Across Among Between Through Over Under Again Further Once Their Ours Yours Hers His Its Our Your New High Low Big Small Large Next Last First Second Third Monday Tuesday Wednesday Thursday Friday Saturday Sunday January February March April May June July August September October November December Today Yesterday Tomorrow If Give Get Makes Make Made Take Takes Took Use Uses Used Using Build Builds Built Help Helps Meet See Sees Saw How What Why For And But Or Nor As At By In Into Onto On Of Off Out To Up Down Let Lets Say Says Said Need Needs Want Wants Keep Keeps Turn Turns Bring Brings Put Sets Set Run Runs Went Come Comes Know Knows Think Thinks Ensure Ensures Enable Enables Allow Allows Support Supports Provide Provides Offer Offers Include Includes Including Ensure Introduces Announce Announces Shares Share Look Looks Read Reads Watch Try Tries Start Starts Stop Stops Work Works Unlock Unlocks Bring Brings Power Powers Enable'.split(
    ' ',
  ),
)

export interface DerivedEntity {
  label: string
  relevance: number
  kind: TagKind
}

/** Canonical identity for a tag: case/space-insensitive. */
export function normLabel(label: string): string {
  return label.trim().toLowerCase().replace(/\s+/g, ' ')
}

// Alias → canonical prefLabel. Applied at tag resolution so duplicates
// never form ("DeepMind" always resolves to "Google DeepMind").

export function canonicalLabel(label: string): string {
  return vocabulary.aliases[normLabel(label)] ?? label.trim()
}

// --- tag gardening: near-duplicate detection (pure, tested) ---

/** Classic Levenshtein edit distance over already-normalized labels. */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let cur = [i]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    }
    prev = cur
  }
  return prev[b.length]
}

/**
 * True for real version labels ("Leaf 4.5"): a known family
 * followed by a number. Trailing numbers alone ("Hall B1", "Tensor G4")
 * are mined-phrase noise, never versions.
 */
export function isVersionedLabel(label: string): boolean {
  let m = label.trim().match(/^(.+?)\s+v?(\d+(?:\.\d+)*)$/)
  if (!m) return false
  return VERSIONED_FAMILIES.some((f) => f.toLowerCase() === m![1].toLowerCase())
}

/** Norm form ignoring punctuation and spacing ("swe bench" vs "swe-bench"). */
export function stripPunctLabel(label: string): string {
  return normLabel(label).replace(/[^a-z0-9]/g, '')
}

/**
 * Unambiguous-merge test for a near-duplicate pair: identical normalized
 * forms (case/whitespace), punctuation-only differences, or plural-only
 * differences. Version siblings and acronym collisions (aix vs xAI) stay
 * non-mergeable — they need a human alias, never an edit-distance guess.
 * Version labels only merge on plural differences ("Tensor Cores" vs
 * "Tensor Core"): punctuation changes version meaning ("3.0" ≠ "30"), so
 * dotted/undotted version pairs stay review-only.
 */
export function isUnambiguousMerge(a: string, b: string): boolean {
  let na = normLabel(a)
  let nb = normLabel(b)
  if (na === nb) return true
  let versioned = isVersionedLabel(a) || isVersionedLabel(b)
  let [short, long] = na.length <= nb.length ? [na, nb] : [nb, na]
  let plural = long === `${short}s` || long === `${short}es`
  if (plural) return true
  if (versioned) return false
  if (stripPunctLabel(a) === stripPunctLabel(b)) return true
  return false
}

export interface NearDupPair {
  a: string
  b: string
  dist: number
  /** Version siblings (Leaf 4 vs Leaf 5) are never merge candidates. */
  mergeable: boolean
}

/**
 * Near-duplicate pairs over tag labels: normalized Levenshtein ≤ maxDist.
 * `mergeable` is true only for unambiguous pairs (identical modulo
 * case/punctuation/plural per isUnambiguousMerge). Version siblings and
 * acronym collisions are reported but flagged non-mergeable.
 */
export function nearDuplicatePairs(labels: string[], maxDist = 2): NearDupPair[] {
  let out: NearDupPair[] = []
  let norms = labels.map(normLabel)
  for (let i = 0; i < labels.length; i++) {
    for (let j = i + 1; j < labels.length; j++) {
      if (Math.abs(norms[i].length - norms[j].length) > maxDist) continue
      let dist = levenshtein(norms[i], norms[j])
      if (dist > maxDist) continue
      out.push({ a: labels[i], b: labels[j], dist, mergeable: isUnambiguousMerge(labels[i], labels[j]) })
    }
  }
  return out.sort((x, y) => x.dist - y.dist || x.a.localeCompare(y.a))
}

// Substance rule: names listed in vocabulary.substance attach only on
// headline evidence or repeated body discussion. A single body mention is
// usually nav, footer, or comparison-table boilerplate. When an entry has a
// bare form ("Leaf 5 Pro prices ... Pro drops"), follow-on references
// without the full qualifier count as discussion too.

function countMatches(text: string, re: RegExp): number {
  let flags = `g${re.flags.includes('i') ? 'i' : ''}`
  return (text.match(new RegExp(re.source, flags)) ?? []).length
}

function hasSubstance(text: string, headline: string, re: RegExp, bare?: RegExp): boolean {
  let flag = re.flags.includes('i') ? 'i' : ''
  if (headline && new RegExp(re.source, flag).test(headline)) return true
  let total = countMatches(text, re)
  if (bare) {
    // Blank qualified spans first: the bare token inside "Leaf 5 Pro"
    // must not count as an anaphoric follow-on.
    let redacted = text.replace(new RegExp(re.source, `g${flag}`), (m) => ' '.repeat(m.length))
    total += countMatches(redacted, bare)
  }
  return total >= 2
}

const NAME_WORD = "\\p{Lu}[\\p{L}\\p{N}]*(?:[&.+-][\\p{Lu}\\p{N}][\\p{L}\\p{N}]*|['’]\\p{Lu}\\p{Ll}+|\\.\\p{Ll}{2,3}(?![\\p{L}\\p{N}]))*"
const NEW_PLACES = new Set(['York', 'Zealand', 'Jersey', 'Delhi', 'Orleans', 'Hampshire', 'Mexico', 'England'])
const NAME_RUN = new RegExp(`${NAME_WORD}(?: (?:(?:of|de|van|von|der|la|du) (?:the )?)?${NAME_WORD}){0,3}`, 'gu')

// Articles and prepositions that open a sentence and are no part of the name
// after them. Only dropped there: "Las Vegas" mid-sentence stays whole.
const OPENERS = new Set(
  'El La Los Las Un Una Unos Unas En De Del Al Con Para Por Según Le Les Des Du Une Aux Chez Dans Selon Pour Avec Der Die Das Dem Den Ein Eine Einen Im Beim Zum Zur Nach Von Vom Mit Bei Für Het Een Volgens Van Met Voor Il Lo Gli Nel Nella Della Secondo Con Per O Os As Um Uma Em No Na Nos Nas Do Da Segundo Ett Och Ifølge Enligt'.split(' '),
)

// Capitalized words that name nothing on their own. "American Airlines" and
// "Gemini API" are still names.
const NOT_ALONE = new Set(
  'True False None Null Opens Expand Close Loading Speech Black White Green Red Blue Internet Web Online American Chinese European French German British English Indian Japanese Korean Russian Ukrainian Canadian Italian Spanish Portuguese Dutch Swedish Norwegian Danish Finnish Polish Turkish Greek Irish Scottish Welsh Swiss Austrian Belgian Israeli Iranian Arab African Asian Australian Brazilian Mexican Western Eastern Northern Southern Republican Republicans Democrat Democrats Democratic Christian Muslim Jewish Christmas Easter API APIs HTTP HTTPS IP UI UX CLI SDK VM JSON CSS SQL CSV RSS QR ETA FYI DIY USA EST PST CET CEST GDP HR IT GET POST PUT PATCH DELETE Reacted Subscribe Sponsored Advertisement'.split(' '),
)

const BIO_ROLE = /\b(?:reporter|editor|journalist|writer|correspondent|columnist|contributor|blogger|covers|writes about|has written for|is the author of)\b/i

/** Who wrote it, from the byline or the "about the author" line. They are no topic. */
export function isWriter(name: string, text: string, author = ''): boolean {
  if (author && author.toLowerCase().includes(name.toLowerCase())) return true
  if (!/^\S+ \S+/.test(name)) return false
  let safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (new RegExp(`(?:^|\\n)\\s*(?:by|von|par|por|door|di) ${safe}\\b`, 'iu').test(text)) return true
  // The bio opens with the name: "Ana Ruiz is a senior reporter at …"
  let bio = text.match(new RegExp(`(?:^|\\n|[.!?]\\s+)(?:\\p{Lu}[\\p{L}.]* ){0,2}${safe}(?:,? | is | was )[^.!?\\n]{0,160}`, 'u'))?.[0]
  return bio !== undefined && BIO_ROLE.test(bio) && /\b(?:is|was|covers|writes|has)\b/.test(bio.slice(0, name.length + 40))
}

// German capitalizes every noun. A noun gives itself away by the article or
// adjective in front of it; a name mostly stands alone ("von Siemens").
const GERMAN = /(?<!\p{L})(?:der|die|das|und|nicht|ist|mit|auf|eine?|wird|sind)(?!\p{L})/gu
const GERMAN_NOUN_LEAD =
  /(?<!\p{L})(?:am|im|zum|zur|vom|beim|ins|zwei|drei|vier|kein|ein|sein|ihr|mehr|viel|(?!(?:über|unter|hinter|neben|gegen|zwischen|wegen|sagte|sagten|lieferte|liefert|aber|oder)\s)\p{L}+(?:e|en|er|es|em)|der|die|das|dem|den|des) $/iu

function looksGerman(text: string): boolean {
  let words = text.match(/\p{L}+/gu)?.length ?? 0
  return words > 20 && (text.match(GERMAN)?.length ?? 0) / words > 0.06
}

/**
 * Counts the proper names in a text: runs of capitalized words. A capital at
 * the start of a sentence proves nothing, so a single word must also appear
 * capitalized mid-sentence and never in lowercase.
 */
export function countNames(text: string): Map<string, number> {
  let count = new Map<string, number>()
  let opened = new Map<string, string>()
  let starts = new Map<string, number>()
  let nounLed = new Map<string, number>()
  let german = looksGerman(text)
  let lower = new Set(text.match(/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{N}]*/gu) ?? [])
  // Short lines without an ending are headings and lists of other stories.
  // The first line is the headline.
  let lines = text.split(/\n+/).filter((l, i) => i === 0 || /[.!?:;。！？…]["'”’»)\]]*\s*$/.test(l) || l.length > 250)
  for (let sentence of lines.flatMap((l) => l.split(/(?<=[.!?:;]["”’)]?)\s+/))) {
    let words = sentence.trim().split(/\s+/)
    // Title Case lines (headings, link lists) capitalize everything.
    if (words.length >= 4 && words.filter((w) => /^\p{Lu}/u.test(w)).length / words.length > 0.6) continue
    let start = sentence.search(/[\p{L}\p{N}]/u)
    for (let m of sentence.matchAll(NAME_RUN)) {
      let parts = m[0].split(' ')
      // "New" is an ordinary word except in place names.
      let place = parts.findIndex((w, i) => w === 'New' && NEW_PLACES.has(parts[i + 1]))
      if (place >= 0) parts.splice(place, 2, `New ${parts[place + 1]}`)
      if (/^\p{Lu}{2,5}s$/u.test(parts.at(-1)!)) parts.push(parts.pop()!.slice(0, -1)) // LLMs → LLM
      let atStart = m.index === start
      let opener = ''
      if (atStart && parts.length > 1 && OPENERS.has(parts[0])) opener = `${parts.shift()} `
      while (parts.length > 0 && (PHRASE_STOP.has(parts[0]) || /^\p{Ll}/u.test(parts[0]))) {
        parts.shift()
        atStart = false
      }
      while (parts.length > 0 && (PHRASE_STOP.has(parts.at(-1)!) || /^\p{Ll}/u.test(parts.at(-1)!))) parts.pop()
      // "Yesterday Acme" style openers: drop a first word used in lowercase elsewhere.
      if (atStart && !opener && parts.length > 1 && lower.has(parts[0].toLowerCase())) {
        parts.shift()
        while (/^\p{Ll}/u.test(parts[0] ?? '')) parts.shift()
      }
      else if (atStart && !opener && parts.length === 1) {
        starts.set(parts[0], (starts.get(parts[0]) ?? 0) + 1)
        continue
      }
      if (parts.length === 0 || parts.some((w) => PHRASE_STOP.has(w))) continue
      let name = parts.join(' ').replace(/^(?:\p{Lu}\.)+\p{Lu}$/u, (m) => m.replaceAll('.', '')) // U.S → US
      let acronym = /^\p{Lu}{2,6}$/u.test(name)
      if (NOT_ALONE.has(name)) continue
      if (parts.length === 1 && (name.length < 3 || lower.has(name.toLowerCase())) && !acronym) continue
      if (opener) opened.set(name, opener + name)
      if (german && parts.length === 1 && !acronym && (opener || GERMAN_NOUN_LEAD.test(sentence.slice(0, m.index)))) nounLed.set(name, (nounLed.get(name) ?? 0) + 1)
      count.set(name, (count.get(name) ?? 0) + 1)
    }
  }
  // "Batterie von Siemens", "fleet of Tern Ferries": when the tail is a name of
  // its own and the whole phrase was a one-off, the mention belongs to the tail.
  for (let [name, n] of [...count]) {
    let tail = name.match(/ (?:of|de|van|von|der|la|du) (?:the )?(\p{Lu}.*)$/u)?.[1]
    if (n > 1 || !tail || !(count.has(tail) || starts.has(tail))) continue
    count.set(tail, (count.get(tail) ?? 0) + n)
    count.delete(name)
  }
  // Opening a sentence counts once the name is known from the middle of one.
  for (let [name, n] of starts) if (count.has(name)) count.set(name, count.get(name)! + n)
  for (let [name, n] of nounLed) if (n / count.get(name)! > 0.3) count.delete(name)
  // "El Salvador" also seen mid-sentence: the opener belongs to the name.
  for (let [name, whole] of opened) {
    if (!count.has(name) || !count.has(whole)) continue
    count.set(whole, count.get(whole)! + count.get(name)!)
    count.delete(name)
  }
  // A surname on its own counts toward the full name ("Curie" → "Marie Curie").
  for (let full of [...count.keys()].filter((n) => /^\S+ \S+$/.test(n))) {
    let last = full.split(' ')[1]
    if ((count.get(last) ?? 0) > 0 && !count.has(full.split(' ')[0])) {
      count.set(full, count.get(full)! + count.get(last)!)
      count.delete(last)
    }
  }
  return count
}

/** Names an article is about: they recur in it. Returns name → mentions. */
export function mineNames(text: string, headline = ''): Map<string, number> {
  let count = countNames(text)
  let head = headline.toLowerCase()
  for (let [name, n] of count) {
    let inHeadline = head.includes(name.toLowerCase())
    if (n < (inHeadline || name.includes(' ') ? 2 : 3)) count.delete(name)
  }
  return count
}

export function deriveEntities(text: string, maxEntities = 8, headline = ''): DerivedEntity[] {
  let found = new Map<string, { relevance: number; kind: TagKind }>()
  // Normalize unicode dashes first: headlines like "Leaf‑5 Pro" (U+2011)
  // otherwise miss every hyphen-class pattern below and in the expansion.
  text = text.replace(/\p{Pd}/gu, '-')
  headline = headline.replace(/\p{Pd}/gu, '-')
  // Longest-pattern-first with span blanking: "Leaf-5 Pro" must match
  // before bare "Leaf" blanks its prefix. Pattern length (not label length)
  // decides — compound patterns are more specific by construction.
  let ordered = vocabulary.gazetteer.slice().sort((a, b) => b[0].source.length - a[0].source.length || b[1].length - a[1].length)
  let redacted = text
  for (let [re, label, kind] of ordered) {
    // Preserve the entry's case-insensitive flag (sources with /i match
    // lowercase technique/topic spellings); global flag for counting.
    let flags = `g${re.flags.includes('i') ? 'i' : ''}`
    let n = (redacted.match(new RegExp(re.source, flags)) ?? []).length
    if (n > 0) {
      found.set(label, { relevance: Math.min(0.9, 0.6 + 0.1 * n), kind })
      redacted = redacted.replace(new RegExp(re.source, flags), (m) => ' '.repeat(m.length))
    }
  }
  // Drop insubstantial family hits (span blanking above is kept as-is).
  for (let [re, bare, label] of vocabulary.substance) {
    if (found.has(label) && !hasSubstance(text, headline, re, bare)) found.delete(label)
  }
  for (let [phrase, n] of mineNames(redacted, headline)) {
    if (!found.has(phrase)) found.set(phrase, { relevance: Math.min(0.85, 0.45 + 0.1 * n), kind: 'other' })
  }
  return [...found.entries()]
    .map(([label, v]) => ({ label, relevance: Math.round(v.relevance * 100) / 100, kind: v.kind }))
    .sort((a, b) => b.relevance - a.relevance)
    .slice(0, maxEntities)
}

// Named-variant expansion: the gazetteer's longest-match-wins rule emits
// ONE label per span (the family: "Leaf-5 Pro" → Pro), so distinct variants
// would never earn their own article tags. This pass attaches the qualified
// variant tag alongside the family — Owner → Family → Variant, enforced at
// extraction. Ordered longest-first so "Leaf-4 mini" beats "Leaf-4".
// Runs at every entity-attach site (ingest feeds/pages, rederive); callers
// append these AFTER deriveEntities (past its maxEntities cap — explicit
// mentions are high-precision by construction).

export function deriveVariantTags(text: string, headline = ''): DerivedEntity[] {
  text = text.replace(/\p{Pd}/gu, '-')
  headline = headline.replace(/\p{Pd}/gu, '-')
  let out: DerivedEntity[] = []
  // Longest-first with span blanking (mirrors deriveEntities): "Leaf-4
  // mini" mints the Mini tag without also minting the base "Leaf 4" tag.
  let ordered = vocabulary.variants.slice().sort((a, b) => b[0].source.length - a[0].source.length)
  let redacted = text
  for (let [re, label] of ordered) {
    // Same substance rule as families: headline evidence or repeated
    // discussion (bare anaphora counts for the four families). Single
    // boilerplate mentions must not mint variant tags.
    if (!hasSubstance(redacted, headline, re, vocabulary.bareForms[label])) continue
    let flags = `g${re.flags.includes('i') ? 'i' : ''}`
    let n = (redacted.match(new RegExp(re.source, flags)) ?? []).length
    if (n > 0) {
      out.push({ label, relevance: Math.min(0.9, 0.7 + 0.1 * n), kind: vocabulary.variantKind })
      redacted = redacted.replace(new RegExp(re.source, flags), (m) => ' '.repeat(m.length))
    }
  }
  return out
}

// --- topic hierarchy from label containment (SKOS broader/narrower, computed) ---

export interface TopicRelations {
  broader: string[]
  narrower: string[]
}

function containsWord(hay: string, needle: string): boolean {
  return hay === needle || hay.startsWith(needle + ' ') || hay.endsWith(' ' + needle) || hay.includes(' ' + needle + ' ')
}

export function topicRelations(label: string, allLabels: string[]): TopicRelations {
  let mine = normLabel(label)
  let broader: string[] = []
  let narrower: string[] = []
  for (let other of allLabels) {
    if (other === label) continue
    let theirs = normLabel(other)
    if (mine === theirs) continue
    if (containsWord(mine, theirs)) broader.push(other)
    else if (containsWord(theirs, mine)) narrower.push(other)
  }
  return {
    broader: broader.sort(),
    narrower: narrower.sort().slice(0, 12),
  }
}

// --- topics: rules + provider priors (origin 'rss' until LLM pass) ---



export interface TopicHit {
  label: string
  relevance: number
}

export function tagTopics(title: string, summary: string, providerSlug = ''): TopicHit[] {
  let text = `${title} ${summary}`
  let found = vocabulary.topicRules.filter(([re]) => re.test(text)).map(([, label, relevance]) => ({
    prefLabel: label,
    relevance,
    origin: 'rss' as const,
  }))
  let deduped = dedupeTopics(found).slice(0, 4)
  let prior = vocabulary.sourceTopics[providerSlug] ?? (vocabulary.defaultTopic ? { label: vocabulary.defaultTopic, relevance: 0.5 } : null)
  if (deduped.length === 0 && prior) {
    deduped = [{ prefLabel: prior.label, relevance: prior.relevance, origin: 'rss' as const }]
  }
  return deduped.map((t) => ({ label: t.prefLabel, relevance: t.relevance }))
}
