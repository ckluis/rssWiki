alter table tags add column kind text not null default 'topic';
alter table tags add column definition text;
