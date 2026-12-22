-- Search the full text, not only the headline and summary.
drop trigger articles_fts_ai;
drop trigger articles_fts_ad;
drop trigger articles_fts_au;
drop table articles_fts;

create virtual table articles_fts using fts5(headline, summary, body_text, content='articles', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');
insert into articles_fts(articles_fts) values ('rebuild');

create trigger articles_fts_ai after insert on articles begin
  insert into articles_fts(rowid, headline, summary, body_text)
    values (new.rowid, new.headline, new.summary, new.body_text);
end;

create trigger articles_fts_ad after delete on articles begin
  insert into articles_fts(articles_fts, rowid, headline, summary, body_text)
    values ('delete', old.rowid, old.headline, old.summary, old.body_text);
end;

create trigger articles_fts_au after update of headline, summary, body_text on articles begin
  insert into articles_fts(articles_fts, rowid, headline, summary, body_text)
    values ('delete', old.rowid, old.headline, old.summary, old.body_text);
  insert into articles_fts(rowid, headline, summary, body_text)
    values (new.rowid, new.headline, new.summary, new.body_text);
end;
