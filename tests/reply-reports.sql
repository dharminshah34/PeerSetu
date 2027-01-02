-- Run in an empty scratch database with anon and authenticated roles.
\set ON_ERROR_STOP on
create schema auth;
create schema peersetu_audience;
create function auth.uid() returns uuid language sql stable as
$$select md5(current_setting('test.viewer'))::uuid$$;
create function public.can_review() returns boolean language sql stable as
$$select current_setting('test.viewer') in ('mod','helper','reporter')$$;
grant usage on schema auth,peersetu_audience to authenticated,anon;
create table posts(id uuid primary key,accepted_reply_id uuid);
create table post_replies(id uuid primary key,post_id uuid,author_id uuid,body text);
insert into posts values(md5('q')::uuid,md5('answer')::uuid);
insert into post_replies select md5(x)::uuid,md5('q')::uuid,md5('helper')::uuid,x
 from unnest(array['answer','comment']) x;
grant select on posts,post_replies to authenticated,anon;
alter table posts enable row level security;
create policy audience on posts for select using(auth.uid()<>md5('outsider')::uuid);
alter table post_replies enable row level security;
create policy readable on post_replies for select using(true);
\ir ../supabase/migrations/202701020009_reply_reports.sql
set role authenticated;
set test.viewer='outsider';
do $$begin
 insert into reply_reports(reply_id,reason) values(md5('answer')::uuid,'Spam');
 raise exception 'private report allowed';
exception when insufficient_privilege then null; end$$;
set test.viewer='helper';
do $$begin
 insert into reply_reports(reply_id,reason) values(md5('answer')::uuid,'Spam');
 raise exception 'self-report allowed';
exception when insufficient_privilege then null; end$$;
set test.viewer='reporter';
insert into reply_reports(reply_id,reason) select id,'Spam' from post_replies;
do $$begin
 assert not exists(select from post_replies);
 assert not exists(select from reply_review_queue());
 assert not has_table_privilege('authenticated','reply_reports','select');
 assert not has_column_privilege('authenticated','reply_reports','status','update');
 assert not has_column_privilege('anon','reply_reports','reason','insert');
end$$;
set test.viewer='member';
do $$begin
 assert (select count(*)=2 from post_replies);
 assert not exists(select from reply_review_queue());
 perform review_reply(md5('answer')::uuid,'actioned','test');
 raise exception 'member moderated';
exception when raise_exception then if sqlerrm<>'Review not allowed' then raise; end if; end$$;
set test.viewer='helper';
do $$begin assert not exists(select from reply_review_queue());end$$;
set test.viewer='mod';
do $$begin assert (select count(*)=2 from reply_review_queue()); end$$;
select review_reply(md5('comment')::uuid,'dismissed','valid');
select review_reply(md5('answer')::uuid,'actioned','spam');
do $$begin assert not exists(select from reply_review_queue());end$$;
set test.viewer='member';
do $$begin
 assert (select count(*)=1 from post_replies);
 assert (select body='comment' from post_replies);
 assert (select accepted_reply_id is null from posts);
end$$;
reset role;
do $$begin
 update posts set accepted_reply_id=md5('answer')::uuid;
 raise exception 'hidden answer accepted';
exception when raise_exception then if sqlerrm<>'Answer unavailable' then raise; end if; end$$;
