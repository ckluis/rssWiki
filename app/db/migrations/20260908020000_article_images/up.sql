-- Theme 5: hotlinked images, never hosted. No publisher bytes are stored —
-- only URLs. See app/data/IMAGES.md (esp. the no-backfill note: raw HTML is
-- not stored, so pre-existing articles cannot be retrofitted without refetch).
alter table articles add column cover_image text;

create table article_images (
  id integer primary key autoincrement,
  article_id text not null references articles(id) on delete cascade,
  url text not null,
  alt text,
  -- reserved for key-gated vision captions (OFF by default, needs
  -- ANTHROPIC_API_KEY; schema only, no working pipeline — see IMAGES.md)
  caption text,
  position integer not null default 0
);
create index article_images_article_idx on article_images(article_id);
