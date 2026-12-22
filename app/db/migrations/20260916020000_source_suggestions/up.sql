-- Source suggestions: untrusted public submissions gated before they can
-- become subscriptions. Nothing here is fetched at submit time (no SSRF
-- surface on intake); evaluation happens in the owner/MCP loop via
-- source_evaluate, which approves (creates the source) or rejects with a
-- reason. Write-once decision: decided_at set exactly once.
create table source_suggestions (
  id integer primary key autoincrement,
  url text not null,
  name text,
  status text not null default 'pending',
  evaluation_json text,
  created_at integer not null,
  decided_at integer
);
