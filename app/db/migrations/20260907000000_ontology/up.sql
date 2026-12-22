-- rssWiki initial ontology: sources, articles, topical-relevance tags
create table sources (
  id integer primary key autoincrement,
  name text not null,
  homepage text not null,
  feed_url text,
  ingest_mode text not null default 'feeds',
  reliability numeric,
  created_at integer not null
);

create table articles (
  id text primary key,
  source_id integer references sources(id),
  headline text not null,
  url_canonical text not null unique,
  summary text,
  body_ref text,
  published_at integer,
  fetched_at integer not null,
  content_hash text not null,
  confidence text not null default 'low',
  source_class text not null default 'external',
  status text not null default 'stable'
);
create index articles_source_idx on articles (source_id);
create index articles_fetched_idx on articles (fetched_at desc);

create table tags (
  id integer primary key autoincrement,
  pref_label text not null unique,
  alt_labels text,
  iptc_id text,
  qid text,
  broader text
);

create table article_tags (
  article_id text not null references articles(id) on delete cascade,
  tag_id integer not null references tags(id) on delete cascade,
  relevance numeric not null default 0.50,
  origin text not null default 'llm',
  primary key (article_id, tag_id)
);
create index article_tags_tag_idx on article_tags (tag_id, relevance desc);

create table claims (
  id integer primary key autoincrement,
  article_id text not null references articles(id) on delete cascade,
  text text not null,
  stance text not null default 'fact',
  importance numeric,
  quote text
);

create table links (
  id integer primary key autoincrement,
  from_id text not null references articles(id) on delete cascade,
  to_id text not null,
  rel text not null default 'relates-to',
  note text
);
