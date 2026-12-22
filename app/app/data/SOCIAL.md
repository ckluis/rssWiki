# Social and video, through feeds only

No social SDKs, no API keys, no scrapers. Everything here is plain RSS/Atom
over HTTPS, read like any other source, so videos and posts are ordinary
articles.

## Adding feeds

List them in the domain's `socialFeeds`:

- YouTube: `https://www.youtube.com/feeds/videos.xml?channel_id=<id>`, no key.
- Reddit: `https://www.reddit.com/r/<name>/new/.rss`, no login. Reddit may
  answer 404 or 429 to servers.

They are checked with all the other feeds. YouTube pages need JavaScript and Reddit
often blocks servers, so the text in the feed becomes the article. When a feed
answers 429, it is tried once more after ten seconds and then again at the next
update.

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
