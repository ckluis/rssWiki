-- Split ingest pipeline: cheap scheduled polls discover URLs into this
-- queue; the expensive body-fetch + entity pass drains it later (via
-- app/scripts/process-queue.ts or the MCP queue_process tool).
-- status: pending | processing | done | failed | skipped
create table ingest_queue (
  id integer primary key autoincrement,
  url_canonical text not null unique,
  source_id integer references sources(id),
  provider_slug text not null default '',
  title text,
  status text not null default 'pending',
  attempts integer not null default 0,
  last_error text,
  discovered_at integer not null,
  processed_at integer
);
create index ingest_queue_status_idx on ingest_queue (status, discovered_at);
