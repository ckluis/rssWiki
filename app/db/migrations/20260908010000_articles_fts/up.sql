-- FTS5 index over article headline + summary for sub-250ms cmd+k.
-- External-content table keyed on articles.rowid; triggers keep it in sync.
create virtual table articles_fts using fts5(headline, summary, content='articles', content_rowid='rowid');
insert into articles_fts(rowid, headline, summary)
  select rowid, headline, ifnull(summary, '') from articles;

create trigger articles_fts_ai after insert on articles begin
  insert into articles_fts(rowid, headline, summary)
    values (new.rowid, new.headline, ifnull(new.summary, ''));
end;

create trigger articles_fts_ad after delete on articles begin
  insert into articles_fts(articles_fts, rowid, headline, summary)
    values ('delete', old.rowid, old.headline, ifnull(old.summary, ''));
end;

create trigger articles_fts_au after update on articles begin
  insert into articles_fts(articles_fts, rowid, headline, summary)
    values ('delete', old.rowid, old.headline, ifnull(old.summary, ''));
  insert into articles_fts(rowid, headline, summary)
    values (new.rowid, new.headline, ifnull(new.summary, ''));
end;
