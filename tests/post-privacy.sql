-- Run with psql only in an empty scratch database with anon/authenticated roles.
\set ON_ERROR_STOP on
create schema auth;
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('test.viewer',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated;
create table public.connections(requester_id uuid,receiver_id uuid,status text);
create table public.posts(id int primary key,author_id uuid);
create policy baseline on public.posts for all using(true) with check(true);
grant select on public.posts to anon,authenticated;
grant update on public.posts to authenticated;
do $$
declare child text;
begin
 foreach child in array array['post_replies','post_reactions','post_upvotes','post_bookmarks',
   'post_reports','post_alerts','community_notes','fluff_flags','peer_reactions'] loop
   execute format('create table public.%I(post_id int references public.posts)',child);
   execute format('grant select,insert on public.%I to anon,authenticated',child);
   execute format('create policy baseline on public.%I using(true) with check(true)',child);
 end loop;
end $$;
insert into posts values(1,'00000000-0000-0000-0000-000000000001');
\ir ../supabase/migrations/202701020003_post_privacy.sql
insert into posts values(2,'00000000-0000-0000-0000-000000000001','peers');
insert into post_replies values(2);
insert into post_alerts values(2);
insert into connections values
 ('00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','pending');
set role anon;
do $$begin
 assert (select count(*)=1 from posts);
 assert not exists(select from post_replies);
end$$;
set role authenticated;
set test.viewer='00000000-0000-0000-0000-000000000002';
do $$begin
 assert not exists(select from posts where id=2);
 assert not exists(select from post_alerts);
 begin
  insert into post_replies values(2);
  raise exception 'Private reply write allowed';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
update connections set status='accepted';
set role authenticated;
do $$begin
 assert (select count(*)=2 from posts);
 assert exists(select from post_replies);
end$$;
reset role;
delete from connections;
set role authenticated;
do $$begin assert not exists(select from post_replies); end$$;
set test.viewer='00000000-0000-0000-0000-000000000001';
do $$begin
 assert (select count(*)=2 from posts);
 update posts set audience='peers' where id=1;
 begin
  update posts set audience='everyone' where id=2;
  raise exception 'Private replies made public';
 exception when raise_exception then
  if sqlerrm not like 'This discussion%' then raise; end if;
 end;
end$$;
reset role;
\echo Privacy checks passed
