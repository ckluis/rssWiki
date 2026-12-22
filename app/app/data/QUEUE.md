# Ingest queue: find on a schedule, process on demand

The split pipeline: cheap discovery fills the queue, expensive analysis
drains it. Machine time finds; agent/human time processes.

## Components

- `db/migrations/20260909000000_ingest_queue/` — `ingest_queue` table:
  `url_canonical UNIQUE, source_id, provider_slug, title, status
  (pending|processing|done|failed|skipped), attempts, last_error,
  discovered_at, processed_at` + status index.
- `app/data/queue.ts` — `enqueueUrls` (dedupes against `articles` AND the
  queue via canonical URL), `listPending`, `processQueue` (drains through
  the standard `ingestPage` path: bodies, entities, claims, images),
  `queueStats`. One `refreshGraphCache` per drain (Theme 6 discipline).
- `app/scripts/poll-feeds.ts` — discovery only, no bodies. All `PROVIDERS`
  + `SOCIAL_PROVIDERS` feed URLs. `+0 queued` re-runs are the norm.
- `app/scripts/process-queue.ts` — drain. `--limit 25` default,
  `--retry-failed` re-attempts `failed` rows with attempts < 3.
- MCP tools (agent surface): `queue_status` (counts + oldest pending),
  `queue_process {limit, retryFailed}`.
- `/queue` page (human surface): status counts, next 50 pending with ages,
  failed with errors, "Process next 5" and "Retry failed" buttons
  (bounded synchronous drains). Linked from Sources with live pending count.

## Drain semantics

- Pre-fetch in the drain (not inside `ingestPage`) so outcomes separate:
  - `401/403/429` → `fetchViareader` reader fallback; success lands a full
    article. Reader failure → `failed`, retryable.
  - Other fetch errors → `failed` with `HTTP <status>`.
  - Fetched but junk/empty gated → `skipped` (terminal, never retried).
  - Already ingested by a parallel path → `skipped`.

## Timers

`poll-hourly.sh` finds and `drain-hourly.sh` ingests. On a Mac, run them from
LaunchAgents; on a server, use the units in `deploy/`. Both rebuild a plain-JS
bundle first, because the `remix/node-tsx` loader hangs under launchd.

macOS blocks background jobs from reading `~/Desktop`, `~/Documents` and
`~/Downloads`, so keep the repository outside those folders.

To run by hand: `./poll-hourly.sh`, then `./drain-hourly.sh` (or MCP
`queue_process`).
