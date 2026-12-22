# Ingest queue: find first, read later

Finding links is cheap and reading pages is slow, so they are two steps with a
table in between.

- `app/data/update.ts`: `checkFeeds` fetches every active feed and queues new
  links. `update` does that, reads the queue, retries earlier failures and tidies
  topics.
- `app/data/queue.ts`: `enqueueUrls` (skips links already read or queued),
  `processQueue` (fetches each page and hands it to `ingestPage`), `queueStats`.
- `ingest_queue` table: one row per link, `status` is `pending`, `processing`,
  `done`, `failed` or `skipped`. It keeps the feed's date and text.

## When it runs

`app/updater.ts` starts an update when the server starts and then every
`RSSWIKI_UPDATE_MINUTES` (60 unless set, 0 for never). It runs in its own process,
so pages stay fast while articles are read. Adding a source or pressing "Check
now" starts one right away. `npm run update` runs one by hand and exits, which is
what to use if you'd rather schedule it yourself.

Agents see the queue through the MCP tools `queue_status` and `queue_process`;
people see it on `/queue`.

## What happens to a link

- The page is read: `done`.
- The page is blocked (401, 403, 429) or needs JavaScript: the feed's own text is
  used if it has any. With `RSSWIKI_READER_FALLBACK=1` a reader service is tried
  too. Otherwise `failed`.
- Any other error: `failed`, with the reason. Failures are tried three times.
- Nothing worth keeping, or already read: `skipped`, and never tried again.

A feed that can't be read keeps its error in `sources.last_error`, shown on
`/sources`. The other feeds carry on.
