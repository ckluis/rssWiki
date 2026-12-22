# Theme 5 — Images, hotlinked never hosted

## Rule

rssWiki stores image **URLs only** (`articles.cover_image`,
`article_images.url`). It never proxies, downloads, or hosts publisher bytes.
Every `<img>` renders `loading="lazy"` with inline `onerror="this.remove()"`
(no external JS), so blocked or hotlink-protected images degrade silently —
no broken-image icons.

## Pipeline (new articles only)

1. `extractImages(html, pageUrl)` in `app/utils/derive.ts` (pure,
   dependency-free): `og:image` (+ `twitter:image` fallback) → cover; top-3
   in-body `<img>` → rows. Relative URLs resolve against the page URL;
   `data:`/`blob:` URIs, tracking pixels, tiny (≤2px / ≤16px both dims) and
   hidden (`display:none`) images are skipped.
2. `saveImages()` in `app/data/ingest.ts` persists both on the two ingest
   paths that see raw HTML: `ingestBody` (feed bodies) and `ingestPage`
   (single-page / curated scripts). 
3. Wiki show page renders cover + up to 3 publisher thumbnails. Home recent
   cards deliberately show **no** thumbnails — that would cost extra queries
   (or a wider cached blob) for a cosmetic gain.

## Older articles

Only `body_text` is stored, not the page's HTML, so images can't be added to an
article after it was ingested.
