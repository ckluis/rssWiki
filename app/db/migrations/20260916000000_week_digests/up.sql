-- Week digests: permanent weekly artifacts ("This Week in AI").
-- payload_json is the frozen computed digest (articles, releases, models,
-- claims, scores, citations) snapshotted at generate time so published
-- weeks never drift as new data lands. themes_json holds human-curated
-- theme blurbs. Drafts are viewable for review but noindex and excluded
-- from sitemaps; only published weeks are public artifacts.
create table week_digests (
  week text primary key,
  status text not null default 'draft',
  payload_json text not null default '{}',
  themes_json text not null default '[]',
  created_at integer not null,
  updated_at integer not null
);
