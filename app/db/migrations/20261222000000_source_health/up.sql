-- Feed health and pausing, plus what the feed itself said about an article,
-- so the ingest can use it when the page can't be read.
alter table sources add column active integer not null default 1;
alter table sources add column last_checked_at integer;
alter table sources add column last_error text;
alter table ingest_queue add column published_at integer;
alter table ingest_queue add column feed_text text;

-- How often a paragraph turned up on a source's pages. One that keeps coming
-- back is part of the site, not of the article.
create table page_blocks (
  source_id integer not null references sources(id),
  hash text not null,
  seen integer not null default 1,
  primary key (source_id, hash)
) without rowid;
