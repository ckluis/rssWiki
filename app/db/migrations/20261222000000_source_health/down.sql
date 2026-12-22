drop table page_blocks;
alter table ingest_queue drop column feed_text;
alter table ingest_queue drop column published_at;
alter table sources drop column last_error;
alter table sources drop column last_checked_at;
alter table sources drop column active;
