-- Tag first-seen: the earliest evidence timestamp per tag. Snapshots are
-- re-recorded on every --replace ingest (recorded_at = run time), which
-- would make every model look newborn weekly. This table is write-once
-- (set when absent, never updated) so "new this week" stays meaningful.
create table tag_first_seen (
  tag_id integer primary key,
  first_seen_at integer not null
);
