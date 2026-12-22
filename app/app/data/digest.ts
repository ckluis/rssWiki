// Weekly digest computation: everything on the weekly page is derived
// from immutable facts (published/fetched dates, recorded_at snapshots),
// then FROZEN into week_digests.payload_json at generate time so published
// weeks never drift as new data lands. Human themes live in themes_json.
import type { Database } from 'remix/data-table'

import { domainData } from '../domain/data.ts'
import type { TagRow } from '../domain/types.ts'
import { articleTags, articles, claims, links, sources, tags, weekDigests } from './schema.ts'

export interface WeekClaim {
  text: string
  importance: number
  articleId: string
  headline: string
}

export interface WeekCited {
  id: string
  headline: string
  cites: number
}

export interface WeekTopic {
  label: string
  kind: string
  count: number
}

export interface WeekStory {
  id: string
  headline: string
  source: string
  day: string
}

export interface WeekEpisode {
  week: string
  status: string
  startDay: string
  endDay: string
  articleCount: number
  notes: string[]
  themes: string[]
}

export interface WeekTheme {
  title: string
  body: string
  articleIds: string[]
}

export interface WeekDigest {
  week: string
  startDay: string
  endDay: string
  generatedAt: number
  articleCount: number
  sourceCount: number
  articleIds: string[]
  topClaims: WeekClaim[]
  cited: WeekCited[]
  topics: WeekTopic[]
  stories: WeekStory[]
  // The active domain adds its own fields (see DomainData.digest).
  [extra: string]: unknown
}

const DAY = 86400000

export function dayStamp(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

// ISO week id ("2026-W38"): Monday-start, Thursday determines the year.
export function weekIdFor(ms: number): string {
  let d = new Date(ms)
  let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  let dow = new Date(t).getUTCDay()
  let thursday = t + ((4 - (dow === 0 ? 7 : dow)) * DAY)
  let year = new Date(thursday).getUTCFullYear()
  let jan4 = Date.UTC(year, 0, 4)
  let jan4dow = new Date(jan4).getUTCDay()
  let week1monday = jan4 - (((jan4dow === 0 ? 7 : jan4dow) - 1) * DAY)
  let week = Math.floor((thursday - week1monday) / (7 * DAY)) + 1
  return `${year}-W${String(week).padStart(2, '0')}`
}

// Monday 00:00 UTC of an ISO week id → [start, end) in ms.
export function weekBounds(weekId: string): [number, number] {
  let m = weekId.match(/^(\d\d\d\d)-W(\d\d)$/)
  if (!m) throw new Error(`bad week id: ${weekId}`)
  let year = Number(m[1])
  let week = Number(m[2])
  let jan4 = Date.UTC(year, 0, 4)
  let jan4dow = new Date(jan4).getUTCDay()
  let week1monday = jan4 - (((jan4dow === 0 ? 7 : jan4dow) - 1) * DAY)
  let start = week1monday + ((week - 1) * 7 * DAY)
  return [start, start + 7 * DAY]
}

export function currentWeekId(now = Date.now()): string {
  return weekIdFor(now)
}

interface ArticleRow {
  id: string
  source_id: number | null
  headline: string
  summary: string | null
  published_at: number | null
  fetched_at: number
}

const articleDay = (a: ArticleRow): number => a.published_at ?? a.fetched_at

export async function digestForWeek(db: Database, weekId: string): Promise<WeekDigest> {
  let [start, end] = weekBounds(weekId)
  let artRows = (await db.findMany(articles, {})) as unknown as ArticleRow[]
  let weekArts = artRows.filter((a) => {
    let t = articleDay(a)
    return t >= start && t < end
  })
  let weekIds = new Set(weekArts.map((a) => a.id))
  let byId = new Map(weekArts.map((a) => [a.id, a]))
  let srcRows = (await db.findMany(sources, {})) as Array<{ id: number; name: string }>
  let srcById = new Map(srcRows.map((s) => [s.id, s.name]))
  let tagRows = (await db.findMany(tags, {})) as Array<{ id: number; pref_label: string; kind: string }>
  let tagById = new Map(tagRows.map((t) => [t.id, t]))
  let relRows = (await db.findMany(articleTags, {})) as Array<{ article_id: string; tag_id: number; relevance: string | number }>

  // Top claims from the week's articles by importance.
  let claimRows = (await db.findMany(claims, {})) as Array<{ article_id: string; text: string; importance: string | number | null }>
  let topClaims = claimRows
    .filter((c) => weekIds.has(c.article_id) && c.importance != null)
    .sort((a, b) => Number(b.importance) - Number(a.importance))
    .slice(0, 12)
    .map((c) => ({
      text: c.text,
      importance: Number(c.importance),
      articleId: c.article_id,
      headline: byId.get(c.article_id)?.headline ?? c.article_id,
    }))

  // Most-cited stories inside the week's reading.
  let linkRows = (await db.findMany(links, {})) as Array<{ from_id: string; to_id: string }>
  let citeCounts = new Map<string, number>()
  for (let l of linkRows) {
    if (!weekIds.has(l.from_id)) continue
    citeCounts.set(l.to_id, (citeCounts.get(l.to_id) ?? 0) + 1)
  }
  let allById = new Map(artRows.map((a) => [a.id, a.headline]))
  let cited: WeekCited[] = [...citeCounts.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([id, cites]) => ({ id, headline: allById.get(id) ?? id, cites }))

  let sourceIds = new Set(weekArts.map((a) => a.source_id).filter((s): s is number => s != null))

  // Top topics: tags by week assignment volume (the week's conversation).
  let weekCounts = new Map<number, number>()
  for (let r of relRows) {
    if (weekIds.has(r.article_id)) weekCounts.set(r.tag_id, (weekCounts.get(r.tag_id) ?? 0) + 1)
  }
  let topics: WeekTopic[] = [...weekCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([tagId, count]) => {
      let t = tagById.get(tagId)
      return { label: t?.pref_label ?? `?${tagId}`, kind: t?.kind ?? 'topic', count }
    })

  // All stories: every article this week, newest first (the link hub).
  let stories: WeekStory[] = [...weekArts]
    .sort((a, b) => (b.published_at ?? b.fetched_at) - (a.published_at ?? a.fetched_at))
    .slice(0, 100)
    .map((a) => ({
      id: a.id,
      headline: a.headline,
      source: (a.source_id != null && srcById.get(a.source_id)) || 'unknown',
      day: dayStamp(articleDay(a)),
    }))

  let extra =
    (await domainData.digest?.(db, {
      start,
      end,
      weekIds,
      articles: artRows,
      sourceNames: srcById,
      tags: tagRows as TagRow[],
      assignments: relRows,
    })) ?? {}

  return {
    week: weekId,
    startDay: dayStamp(start),
    endDay: dayStamp(end - 1),
    generatedAt: Date.now(),
    articleCount: weekArts.length,
    sourceCount: sourceIds.size,
    articleIds: weekArts.map((a) => a.id),
    topClaims,
    cited,
    topics,
    stories,
    ...extra,
  }
}

// Homepage episodes: this week (computed live, memoized) + the latest
// published week (cheap row read). Summarized — the pages carry the detail.
let episodesMemo: { at: number; current: string; value: { current: WeekEpisode; last: WeekEpisode | null } } | null = null
const EPISODES_TTL_MS = 60_000

function summarize(week: string, status: string, payload: WeekDigest, themes: WeekTheme[]): WeekEpisode {
  return {
    week,
    status,
    startDay: payload.startDay,
    endDay: payload.endDay,
    articleCount: payload.articleCount,
    notes: domainData.digestNotes?.(payload).home ?? [],
    themes: themes.map((t) => t.title),
  }
}

export async function weekEpisodes(db: Database): Promise<{ current: WeekEpisode; last: WeekEpisode | null }> {
  let week = currentWeekId()
  if (episodesMemo && Date.now() - episodesMemo.at < EPISODES_TTL_MS && episodesMemo.current === week) return episodesMemo.value
  let current = summarize(week, 'live', await digestForWeek(db, week), [])
  let last: WeekEpisode | null = null
  try {
    let rows = ((await db.findMany(weekDigests, {})) as Array<{ week: string; status: string; payload_json: string; themes_json: string }>)
      .filter((r) => r.status === 'published' && r.week < week)
      .sort((a, b) => b.week.localeCompare(a.week))
    let row = rows[0]
    if (row) {
      let payload = JSON.parse(row.payload_json) as WeekDigest
      let themes: WeekTheme[] = []
      try {
        let raw = JSON.parse(row.themes_json) as unknown
        if (Array.isArray(raw)) themes = raw as WeekTheme[]
      } catch {
        themes = []
      }
      last = summarize(row.week, row.status, payload, themes)
    }
  } catch {
    last = null
  }
  let value = { current, last }
  episodesMemo = { at: Date.now(), current: week, value }
  return value
}
