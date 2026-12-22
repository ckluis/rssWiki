# Theme 9 — Social/video, RSS-based only

No social SDKs, no API keys, no scrapers. Everything here is plain RSS/Atom
over HTTPS, ingested through the standard `ingestItems` path
(`ingest_mode = 'feeds'`), so videos/posts are ordinary articles: they render
on `/wiki`, `/topics/*`, and `/search` with no special-casing and land on the
shared medium tags `video` / `discussion` when no content rule fires (`sourceTopics` in the domain).

## Adding feeds

List them in the domain's `socialFeeds`:

- YouTube: `https://www.youtube.com/feeds/videos.xml?channel_id=<id>`, no key.
- Reddit: `https://www.reddit.com/r/<name>/new/.rss`, no login. Reddit may
  answer 404 or 429 to servers.

Reddit rate-limits aggressively: back-to-back requests returned HTTP 429 and
succeeded after 20–60 s pauses. The ingest script reads feeds one at a time
and tolerates per-feed FAILs (logged, run continues); re-running picks up
whatever was throttled. 

Run: `node --import remix/node-tsx app/scripts/ingest-social.ts [--limit 10] [--with-bodies]`

- Default is metadata-only (`--limit 10` per feed): feed title/summary become
  the article; no body fetch (YouTube watch pages are JS shells, Reddit post
  bodies add little over the `.rss` excerpt). `--with-bodies` opts into body
  fetch via the standard path.
- Canonical URL dedupe (`url_canonical` = video/post URL) makes re-runs
  no-ops. One `refreshGraphCache()` per run (bulk pattern, Theme 6).

## Parser notes (fixed while verifying, all covered by `app/data/social.test.ts`)

- `<link rel="alternate" href="…"/>` (YouTube) and `<link href="…"/>`
  (Reddit) both parse; `<published>`/`<updated>` dates parse.
- YouTube descriptions live in `<media:description>` — now a summary
  fallback (previously videos ingested with empty summaries).
- `stripHtml` now decodes entities *before* stripping tags, so escaped
  markup in Reddit `<content type="html">` (`&lt;div&gt;`, CDATA) no longer
  leaks literal tags into summaries.

## X/Twitter: no scraper, by decision

There is **no honest free path** to X content, so none was built:

- The free API tier is read-only-anemic and the usable tiers are paywalled
  ($$$/mo) — no key exists in this environment and buying one is out of scope.
- X publishes no RSS/Atom feeds (unlike YouTube/Reddit).
- Unofficial bridges (Nitter instances, public RSS mirrors, credentialed
  session-cookie scrapers) are unstable (instances die, endpoints break),
  violate X's ToS, and break without notice. Evaluated and rejected:
  Nitter-instance RSS, third-party tweet-embed scrapers, session-cookie
  fetchers, "free Twitter API" proxies (credential harvesting risk).

**Supported alternative: bookmark import.** A user exports their own X
bookmarks (the client owns the data; no ToS violation, no credentials in
our code) and imports the file:

`node --import remix/node-tsx app/scripts/ingest-bookmarks.ts --file <bookmarks.html|bookmarks.json>`

- Formats: Netscape bookmark HTML and generic bookmark JSON (array or
  `{bookmarks:[…]}` of `{url|href|link|expanded_url, title?, timestamp?}` —
  covers common X exporter tools; see `app/utils/bookmarks.ts`).
- Each URL goes through the EXISTING `ingestPage` path (fetch, extract,
  derive, `bookmark` force-tag) with canonical dedupe — re-runs are no-ops.
- Fixtures: `app/scripts/fixtures/bookmarks-sample.{html,json}` (sample data).
