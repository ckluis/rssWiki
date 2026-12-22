alter table articles add column body_text text;
alter table articles add column fetch_status text not null default 'pending';
create index articles_fetch_idx on articles (fetch_status);
