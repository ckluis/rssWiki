import { column as c, table } from 'remix/data-table'
import type { TableRow } from 'remix/data-table'

// Ontology: Source → Article → Claim, with topical-relevance tagging
// (tags + article_tags.relevance 0..1) as first-class signal for
// cmd+k ranking, personalization, and AIX/OKF export.
//
// NOTE: data-table uses the key as the literal SQL column name, so keys
// are snake_case to match db/migrations SQL.

export const sources = table({
  name: 'sources',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    name: c.text().notNull(),
    homepage: c.text().notNull(),
    feed_url: c.text(),
    // how the user added it: single page | whole site | specific feeds
    ingest_mode: c.text().notNull().default('feeds'),
    reliability: c.decimal(3, 2),
    created_at: c.integer().notNull(),
    // 0 = paused: kept with its articles, no longer checked
    active: c.integer().notNull().default(1),
    last_checked_at: c.integer().nullable(),
    last_error: c.text().nullable(),
  },
})

export const articles = table({
  name: 'articles',
  columns: {
    // stable kebab id — doubles as AIX `id`, survives file moves
    id: c.text().primaryKey(),
    source_id: c.integer().references('sources', 'id'),
    headline: c.text().notNull(),
    url_canonical: c.text().notNull().unique(),
    summary: c.text(),
    body_ref: c.text(),
    body_text: c.text(),
    fetch_status: c.text().notNull().default('pending'),
    published_at: c.integer(),
    fetched_at: c.integer().notNull(),
    content_hash: c.text().notNull(),
    confidence: c.text().notNull().default('low'),
    source_class: c.text().notNull().default('external'),
    status: c.text().notNull().default('stable'),
    // Theme 5: hotlinked cover URL (og:image / twitter:image). Never hosted.
    cover_image: c.text(),
  },
})

export const tags = table({
  name: 'tags',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    // SKOS prefLabel, unique
    pref_label: c.text().notNull().unique(),
    alt_labels: c.text(),
    iptc_id: c.text(),
    qid: c.text(),
    broader: c.text(),
    kind: c.text().notNull().default('topic'),
    definition: c.text(),
    definition_source: c.text().notNull().default('auto'),
  },
})

export const articleTags = table({
  name: 'article_tags',
  columns: {
    article_id: c.text().notNull().references('articles', 'id'),
    tag_id: c.integer().notNull().references('tags', 'id'),
    // topical relevance: 0..1, queryable + sortable
    relevance: c.decimal(3, 2).notNull().default('0.50'),
    origin: c.text().notNull().default('llm'),
  },
  primaryKey: ['article_id', 'tag_id'],
})

export const claims = table({
  name: 'claims',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    article_id: c.text().notNull().references('articles', 'id'),
    text: c.text().notNull(),
    stance: c.text().notNull().default('fact'),
    importance: c.decimal(3, 2),
    quote: c.text(),
  },
})
export const links = table({
  name: 'links',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    from_id: c.text().notNull().references('articles', 'id'),
    to_id: c.text().notNull(),
    rel: c.text().notNull().default('relates-to'),
    note: c.text(),
  },
})

// Theme 5: hotlinked in-body images (URLs only — never proxied, downloaded,
// or hosted). caption is reserved for key-gated vision captions (OFF by
// default; see app/data/IMAGES.md).
export const articleImages = table({
  name: 'article_images',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    article_id: c.text().notNull().references('articles', 'id'),
    url: c.text().notNull(),
    alt: c.text(),
    caption: c.text(),
    position: c.integer().notNull().default(0),
  },
})

export type Source = TableRow<typeof sources>
export type Article = TableRow<typeof articles>
export type Tag = TableRow<typeof tags>
export type Claim = TableRow<typeof claims>

// Materialized aggregates: JSON blobs keyed by name ('home', 'tag_counts', …),
// refreshed on write paths, read with a TTL. Hot pages never aggregate.
export const statsCache = table({
  name: 'stats_cache',
  columns: {
    key: c.text().notNull(),
    value: c.text().notNull(),
    updated_at: c.integer().notNull(),
  },
  primaryKey: ['key'],
})

// Work queue: checkFeeds puts new links here (cheap), processQueue reads them
// (fetch, entities, claims). Canonical dedupe at enqueue time.
export const ingestQueue = table({
  name: 'ingest_queue',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    url_canonical: c.text().notNull().unique(),
    source_id: c.integer().references('sources', 'id'),
    provider_slug: c.text().notNull().default(''),
    title: c.text(),
    status: c.text().notNull().default('pending'),
    attempts: c.integer().notNull().default(0),
    last_error: c.text(),
    discovered_at: c.integer().notNull(),
    processed_at: c.integer(),
    published_at: c.integer(),
    // the feed's own text, used when the page can't be read
    feed_text: c.text(),
  },
})

export const pageBlocks = table({
  name: 'page_blocks',
  columns: {
    source_id: c.integer().notNull().references('sources', 'id'),
    hash: c.text().notNull(),
    seen: c.integer().notNull().default(1),
  },
  primaryKey: ['source_id', 'hash'],
})

export const weekDigests = table({
  name: 'week_digests',
  columns: {
    week: c.text().primaryKey(),
    status: c.text().notNull().default('draft'),
    payload_json: c.text().notNull().default('{}'),
    themes_json: c.text().notNull().default('[]'),
    created_at: c.integer().notNull(),
    updated_at: c.integer().notNull(),
  },
  primaryKey: ['week'],
})

export const tagFirstSeen = table({
  name: 'tag_first_seen',
  columns: {
    tag_id: c.integer().primaryKey(),
    first_seen_at: c.integer().notNull(),
  },
  primaryKey: ['tag_id'],
})

export const sourceSuggestions = table({
  name: 'source_suggestions',
  columns: {
    id: c.integer().primaryKey().autoIncrement(),
    url: c.text().notNull(),
    name: c.text(),
    status: c.text().notNull().default('pending'),
    evaluation_json: c.text(),
    created_at: c.integer().notNull(),
    decided_at: c.integer(),
  },
})
