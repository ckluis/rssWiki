# Theme 6 — Computed graph as architecture

No graph database. The "graph" (topic co-occurrence, per-tag coverage,
monthly volume, per-source volume) is a set of **materialized aggregates** in
the existing `stats_cache` table, computed with one raw SQL `GROUP BY` each
and served to readers as JSON blobs. SQLite wins to 100k+ articles; below is
why, with numbers.

## Why SQLite + materialized aggregates

Corpus today: 7,842 articles · 46,493 assignments · 37,789 claims ·
51,554 links · 602 tags · 40 sources — one 89 MB file, zero infra.

| Operation | Cost (measured) |
|---|---|
| Full `refreshGraphCache` (4 GROUP BYs: tag counts, co-occur self-join, monthly buckets, source counts) | **0.2 s** |
| `tag_counts` blob | 5.5 KB |
| `cooccur_top` blob (global top-200 pairs + top-40 neighbors × ~600 tags) | 115 KB |
| `monthly_histogram` blob (24 buckets) | < 1 KB |
| `source_counts` blob | < 1 KB |
| `a topic` (2,355 articles) before → after | 143 ms → **58–80 ms** |
| `/`, `/wiki`, `/api/search?q=agent` p95 | 3 ms / 10–13 ms / **7 ms** |

Scaling math: the expensive query is the co-occur self-join, which fans out
per article as O(k²) over that article's tag count k (median k ≈ 6, so
~36 pair-rows per article). At 100k articles / ~600k assignments that's
~3.6M pair-rows grouped in one pass — seconds, not minutes, on a single
file with no server to operate, back up, or keep in sync. Reads are pure
primary-key lookups on `stats_cache` plus small selective indexed queries;
they never aggregate (see audit below). A graph DB would add a second store,
a sync pipeline, and operational surface for queries that run in
milliseconds here.

## Key catalog (`stats_cache.key`)

| Key | Shape | Computed by |
|---|---|---|
| `tag_counts` | `{ tagId: count }` | 1 GROUP BY over `article_tags` |
| `cooccur_top` | `{ top: [[t1,t2,overlap]…≤200], byTag: { tagId: [[other,overlap]…≤40] } }` | 1 self-join GROUP BY over `article_tags` |
| `monthly_histogram` | `[{ month: 'YYYY-MM', count }]`, last 24 | 1 GROUP BY over `articles` |
| `source_counts` | `{ sourceId: count }` | 1 GROUP BY over `articles` |
| `home` | dashboard blob (owned by `homeStats`, Theme 1) | invalidated on refresh, rebuilt lazily |

Caps (`COOCCUR_GLOBAL_CAP=200`, `COOCCUR_PER_TAG_CAP=40`, `MONTH_CAP=24`,
`GRAPH_TTL_MS=15 min`) live in `app/data/graph-cache.ts`.

## Refresh discipline

- **Write paths refresh eagerly, once per run** — `ingestItems`,
  `ingestPage`, `deriveLinks`, `pruneOntology` each end with
  `maybeRefreshGraphCache()` (best-effort, never throws; a failed refresh
  must not fail an ingest).
- **Bulk scripts use the bulk pattern**: per-item calls pass
  `skipGraphRefresh: true`, the script does one final `refreshGraphCache()`
  (`seed-feeds`, ``, `backfill-archives`,
  `backfill-versions`, `rederive-entities`, `redecode`, `curate-topics`,
  `generate-definitions`). `--skip-graph-refresh` skips even the final
  refresh for orchestrated runs where the caller refreshes once at the end.
- **Stale-while-recompute**: readers always serve the last good blob; the
  `home` key is the exception — refresh *invalidates* it (DELETE) because it
  is expensive to recompute and cheap to rebuild on next read.
- **Read fallback**: if a key is missing/stale past TTL, the `get*` readers
  compute once + write-through (same pattern as `homeStats`). The `:memory:`
  JS-counted fallbacks exist for tests only.

## Read-path audit (no aggregation on reads)

Selective indexed lookups (allowed — capped, no GROUP BY, no full scan):
`getTopic` own-assignments (`where tag_id`), co-topic filter
(`where tag_id`), article fetch (chunked `inList`, ≤50 rendered),
`topTagsForArticle` (`where article_id`); `listArticlesWithTags`
(`inList`-capped); `sourceStats` (pure cache); `allTags`/`searchTopics`
(pure cache); `searchArticles` FTS fast path; `homeStats` (cache / TTL rebuild).

Unbounded `findMany(articleTags, {})` occurrences and why each is fine:
`graph-cache.ts` ×2 (`:memory:` test fallback — raw handle returns null only
there, unreachable on file DBs); `ingest.ts deriveLinks` (write path, once
per run); `rederive-entities.ts` (write path bulk preload). Full `tags` /
`sources` scans on read paths are ~600 / ~40 rows (ontology-sized, not
corpus-sized). Per-topic histogram/voices/timeline (Theme 4) stay computed
from the topic's own bounded article set — deliberately NOT cached: they are
O(topic size), already fast, and caching 600 histograms would bloat the
cache for no measurable gain.

## What would trigger reconsideration (explicit thresholds)

- **Refresh cost > 30 s** (i.e. corpus ≈ 10–20× today, pair-rows ≈ 50M+):
  shard refresh per-key on staggered schedules or incrementalize co-occur.
- **Write contention**: frequent concurrent writers blocking readers on the
  single SQLite file (WAL + busy-timeout first; a writer-disjoint store only
  if that fails).
- **Ad-hoc graph traversals** (multi-hop path queries, PageRank-style
  ranking) becoming product requirements rather than precomputed top-N lists.
- **Cache blob > 10 MB** (tag cardinality exploding past ~10k): move
  `byTag` adjacency to a real table instead of a JSON blob.

None of these hold at 8k articles; none are expected at 100k.
