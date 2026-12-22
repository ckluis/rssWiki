// Source evaluation: the trust gate between a stranger's URL and a
// permanent subscription. Used by the MCP source_evaluate tool (the fresh
// session loop) and the owner review buttons — never at public-submit time
// (intake stores the URL unfetched: no SSRF surface on suggest).
//
// Fetches go through fetch.ts, which refuses private addresses. Generic on purpose — this scores feed health, not topic fit; the
// agent/owner judges relevance.
import type { Database } from 'remix/data-table'

import { extractReadable } from '../utils/derive.ts'
import { fetchValidated, validateUrl } from './fetch.ts'
import { feedLinksFromHtml } from './discover.ts'
import { ensureSource, parseFeed, stripHtml } from './ingest.ts'
import { sources, sourceSuggestions } from './schema.ts'

export interface SourceVerdict {
  decision: 'approve' | 'reject'
  mode: 'feeds' | 'site' | null
  reason: string
  feedUrl: string | null
  homepage: string
  name: string | null
  items: number
  samples: string[]
}

const FEED_PATHS = ['/feed', '/rss.xml', '/rss', '/atom.xml', '/feed.xml']

export async function evaluateSource(rawUrl: string, opts: { allowPrivate?: boolean } = {}): Promise<SourceVerdict> {
  let valid = validateUrl(rawUrl)
  if ('error' in valid) return { decision: 'reject', mode: null, reason: valid.error, feedUrl: null, homepage: rawUrl.slice(0, 200), name: null, items: 0, samples: [] }
  let first = await fetchValidated(valid.url, opts)
  if (!first.ok) return { decision: 'reject', mode: null, reason: `fetch failed (HTTP ${first.status || 'ERR'})`, feedUrl: null, homepage: valid.url, name: null, items: 0, samples: [] }
  let homepage = new URL(first.url).origin + '/'
  let name: string | null =
    first.text.match(/<meta[^>]*property="og:site_name"[^>]*content="([^"]+)"/i)?.[1] ??
    first.text.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/\s+/g, ' ').trim().slice(0, 80) ??
    null

  // The submitted URL itself may be the feed.
  let candidates = [first]
  if (!/xml|rss|atom|feed/i.test(first.contentType) && !/<(rss|feed)[\s>]/i.test(first.text.slice(0, 2000))) {
    for (let link of [...feedLinksFromHtml(first.text, first.url), ...FEED_PATHS.map((p) => new URL(p, first.url).toString())]) {
      let probe = await fetchValidated(link, opts)
      if (probe.ok && (/<(rss|feed)[\s>]/i.test(probe.text.slice(0, 2000)) || /xml|rss|atom/i.test(probe.contentType))) {
        candidates.push(probe)
        break
      }
    }
  }
  for (let c of candidates) {
    let items = parseFeed(c.text).filter((i) => i.title && i.url)
    if (items.length >= 3) {
      return {
        decision: 'approve',
        mode: 'feeds',
        reason: `${items.length} feed items with titles+links`,
        feedUrl: c.url,
        homepage,
        name,
        items: items.length,
        samples: items.slice(0, 3).map((i) => i.title),
      }
    }
  }
  // No feed: a substantive page still qualifies as a site source.
  let { text, status } = extractReadable(first.text)
  if (status === 'ok' && stripHtml(text).length >= 500) {
    return { decision: 'approve', mode: 'site', reason: 'no feed found; page extract is substantive', feedUrl: null, homepage, name, items: 0, samples: [] }
  }
  return { decision: 'reject', mode: null, reason: 'no usable feed and page text too thin', feedUrl: null, homepage, name, items: 0, samples: [] }
}

// Shared approve path: evaluate, then enact on pass. Used by the owner
// review button AND the MCP source_evaluate tool (same gate, headless).
export async function evaluateAndEnact(db: Database, suggestionId: number): Promise<{ approved: boolean; reason: string; sourceId: number | null }> {
  let row = (await db.findOne(sourceSuggestions, { where: { id: suggestionId } })) as {
    id: number
    url: string
    name: string | null
    status: string
  } | null
  if (!row) return { approved: false, reason: 'suggestion not found', sourceId: null }
  if (row.status !== 'pending') return { approved: false, reason: `already ${row.status}`, sourceId: null }
  let verdict = await evaluateSource(row.url)
  let now = Date.now()
  if (verdict.decision === 'reject' || !verdict.mode) {
    await db
      .query(sourceSuggestions)
      .where({ id: suggestionId })
      .update({ status: 'rejected', evaluation_json: JSON.stringify(verdict), decided_at: now })
    return { approved: false, reason: verdict.reason, sourceId: null }
  }
  // Duplicate guard at enact time (a sibling approval may have won the race).
  let existing = (await db.findMany(sources, {})) as Array<{ id: number; homepage: string; feed_url: string | null }>
  // One site can have several feeds, so only the same feed (or a feedless site) counts.
  let dupe = existing.find((e) => (verdict.feedUrl ? e.feed_url === verdict.feedUrl : e.homepage === verdict.homepage))
  if (dupe) {
    await db
      .query(sourceSuggestions)
      .where({ id: suggestionId })
      .update({ status: 'rejected', evaluation_json: JSON.stringify({ ...verdict, decision: 'reject', reason: `duplicate of #${dupe.id}` }), decided_at: now })
    return { approved: false, reason: `duplicate of source #${dupe.id}`, sourceId: dupe.id }
  }
  let sourceId = await ensureSource(db, {
    slug: `suggested-${suggestionId}`,
    name: row.name || verdict.name || new URL(verdict.homepage).hostname,
    homepage: verdict.homepage,
    feedUrl: verdict.feedUrl ?? undefined,
    mode: verdict.mode,
  })
  await db
    .query(sourceSuggestions)
    .where({ id: suggestionId })
    .update({ status: 'approved', evaluation_json: JSON.stringify(verdict), decided_at: now })
  return { approved: true, reason: verdict.reason, sourceId }
}
