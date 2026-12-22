# LLM-wiki SOTA — verified summary (Sept 2026)

## 1. Karpathy canonical (all April 2026 — there is no 2024 crawl proposal)

- **X thread Apr 3 2026** `https://x.com/karpathy/status/2039805659525644595`: "using LLMs to build personal knowledge bases", "large fraction of my recent token throughput is going less into manipulating code, and more into manipulating knowledge."
- **Gist `llm-wiki.md` Apr 4 2026** `https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f` (verified live, 5000+ stars/forks): the spec everyone clones.
  - Key quotes: "Instead of just retrieving from raw documents at query time, the LLM incrementally builds and maintains a persistent wiki", "The knowledge is compiled once and then kept current, not re-derived on every query", "The wiki is a persistent, compounding artifact. The cross-references are already there. The contradictions have already been flagged.", "Obsidian is the IDE; the LLM is the programmer; the wiki is the codebase.", "You never (or rarely) write the wiki yourself — the LLM writes and maintains all of it."
  - 3 layers: `raw/` (you write, LLM reads, immutable) / `wiki/` (`sources/ entities/ concepts/ analyses/ index.md log.md overview.md`, LLM writes, you read) / schema `CLAUDE.md`/`AGENTS.md` (co-evolved prompt).
  - 3 ops: **Ingest** (1 source touches 10-15 pages) / **Query** (read `index.md` → drill → synthesize with citations → optionally file back) / **Lint** (contradictions, stale, orphans, missing links, gaps fillable by search).
  - Explicit non-goal: no vectors needed at <100 sources; `index.md` fits in context. Scale path: `qmd` `https://github.com/tobi/qmd` (local hybrid BM25+vector+rerank, CLI+MCP).
  - Tips: Obsidian Web Clipper, download images locally to `raw/assets/`, graph view, Marp, Dataview, git repo.
  - Why it works: LLMs remove maintenance burden (cross-refs, consistency). Human curates/asks, LLM does bookkeeping. Explicit Memex (1945) lineage.
- **Correction to crawl-first idea:** Karpathy never proposed autonomous crawl-the-web. Curation is human. Crawl only for gap-fill during lint. Your RSS concept is a natural extension: RSS = `raw/` feeder with human triage.

## 2. What shipped since

- **DeepWiki (Cognition, May 2025)** `deepwiki.com`: only wiki-generator with PMF pre-Karpathy. Paste `github→deepwiki` URL, auto architecture + diagrams + Q&A, MCP at `mcp.deepwiki.com`. Pattern: cluster code → plan pages → generate grounded.
- **NotebookLM → Gemini Notebook (renamed July 16 2026)**: 30M+ users. Grounded Q&A + citations, Audio/Video Overviews, mind maps. Limits 50/300 sources, notebooks isolated, no persistent editable wiki. Lesson: dynamic synthesis ≠ compiled artifact.
- **Perplexity Spaces/Projects**: per-space prompt + files + shared threads. Best citations, but no hierarchy/versioning/wikilinks — not a wiki.
- **Rewind→Limitless (acquired Meta Dec 2025, pendant killed)**: lesson — hardware memory layer is fragile, export via API/MCP, poll vendor-independent.
- **MyMind ("organize nothing", auto-tag visual) vs Fabric (Memory Engine, 50+ integrations, multiplayer)**: auto-tag + implicit interest modeling works; explicit inspectable wiki (Karpathy) beats black-box memory.
- **Arc Search "Browse for Me" / Deta Surf**: ephemeral synthesized pages without persistence = no compounding. File-back loop fixes it.
- **Parser layer**: Jina Reader `https://r.jina.ai/<URL>` (cheapest single-URL md) vs Firecrawl `firecrawl.dev` (Scrape/Crawl/Map/Extract, schema JSON). Both ~33% on protected sites; need unblocker for Cloudflare/DataDome.
- **Clones (Apr-May 2026 explosion)**: `atomicstrata/llm-wiki-compiler` (typed pages, MCP, OKF exchange — closest to our storage need), `Asun28/llm-wiki-flywheel` (28 MCP tools, hybrid BM25+vector+PageRank, trust/lint), `Turi-Labs/wiki-builder`, `cooperacode/wiki-wonka` (`[!contradiction]` callouts), `hikarukl/OmegaWiki` (23 skills, `/daily-arxiv` Action — model for RSS cron), `frankchu91/mindbase-llm-wiki` (`npx mindbase-app`, approve-before-write trust fix), `gavischneider/awesome-llm-wiki` (curated list).
- **Foundations**: Microsoft GraphRAG (chunk→entities→Leiden→summaries; Global/Local/DRIFT queries; high index cost, now maintenance), Zep/Graphiti (bi-temporal KG `valid_at/invalid_at`, hybrid RRF, sub-200ms — borrow validity windows without running Neo4j), Mem0 (lowest commitment facts), Letta/MemGPT (OS metaphor, self-paging).

## 3. Architecture pattern that won

```
fetch (RSS/Atom + readability) → normalize → dedup → extract → canonicalize → link → compile pages → query → file back → lint
```

1. Compile upfront into typed markdown; index-first retrieval beats per-query RAG under ~400k words (~95% token saving).
2. Vector = "find like this", graph = multi-hop/temporal, wiki = inspectable synthesis. Hybrid only when index overflows.
3. Start learned ontology, harden to prescribed after 30-50 sources.
4. Provenance chain mandatory: `raw/` hash + `sources/<id>.md` + claim citations + append-only `log.md` (`## [2026-04-02] ingest | Title`).

## 4. Open problems for rssWiki to solve

Freshness (RSS poll + `stale_after` + `refresh --stale`), hallucinations (cited claims + adversarial review), copyright (Britannica/MW v Perplexity Sept 2025, DJ/NYP v Perplexity Oct 2024, Britannica v OpenAI Mar 2026; USCO May 2025: RAG summarization "less likely transformative" — keep full text private, publish synthesis+links), multimodal (download-local + transcribe + separate vision pass), ontology drift (dedup + orphan detection + schema evolution).
