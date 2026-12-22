-- Home/topic aggregate cache: JSON blobs refreshed on write paths, read with a TTL.
create table stats_cache (
  key text primary key,
  value text not null,
  updated_at integer not null
);
