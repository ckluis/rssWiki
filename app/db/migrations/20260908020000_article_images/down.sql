-- Irreversible here: article_images rows drop, cover_image column stays
-- (follows the definition_source migration pattern).
drop table if exists article_images;
select 1;
