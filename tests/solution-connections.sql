-- Empty scratch database with anon and authenticated roles.
\set ON_ERROR_STOP on
create schema auth;
create schema peersetu_audience;
create function auth.uid() returns uuid language sql stable as
$$ select md5(current_setting('test.viewer'))::uuid $$;
grant usage on schema auth to authenticated;
create table connections(requester_id uuid,receiver_id uuid,status text);
create table member_controls(owner_id uuid,target_id uuid,kind text);
create table posts(id uuid,author_id uuid,accepted_reply_id uuid,feed text,audience text);
create table post_replies(id uuid,author_id uuid,post_id uuid);
create table post_alerts(post_id uuid,actor_id uuid,recipient_id uuid,
 kind text check(kind in ('reaction','reply')),reply_id uuid unique,
 check((kind='reply')=(reply_id is not null)));
alter table post_alerts enable row level security;
grant select on post_alerts to authenticated;
\ir ../supabase/migrations/202701020008_solution_connections.sql
insert into posts values(md5('q')::uuid,md5('a')::uuid,null,'Q&A','everyone');
insert into post_replies values(md5('r')::uuid,md5('b')::uuid,md5('q')::uuid);
update posts set accepted_reply_id=md5('r')::uuid;
set role authenticated;
set test.viewer='a';
do $$begin
 assert not exists(select from post_alerts);
 assert (select member_id=md5('b')::uuid from solution_invites(array[md5('q')::uuid]));
end$$;
set test.viewer='b';
do $$begin
 assert (select count(*)=1 from post_alerts where kind='solution');
 assert (select member_id=md5('a')::uuid from solution_invites(array[md5('q')::uuid]));
end$$;
set test.viewer='c';
do $$begin
 assert not exists(select from post_alerts);
 assert not exists(select from solution_invites(array[md5('q')::uuid]));
end$$;
reset role;
set test.viewer='a';
do $$
declare a uuid:=md5('a')::uuid; b uuid:=md5('b')::uuid; k text; x uuid; y uuid;
begin
 assert not has_function_privilege('anon','public.solution_invites(uuid[])','execute');
 assert not peersetu_audience.can_suggest(a,a);
 foreach x in array array[a,b] loop
  y:=case when x=a then b else a end;
  foreach k in array array['pending','accepted','mute','block'] loop
   if k in ('pending','accepted') then insert into connections values(x,y,k);
   else insert into member_controls values(x,y,k); end if;
   assert not peersetu_audience.can_suggest(a,b);
   update posts set accepted_reply_id=null;
   update posts set accepted_reply_id=md5('r')::uuid;
   assert not exists(select from post_alerts);
   delete from connections;
   delete from member_controls;
  end loop;
 end loop;
end$$;
\echo Solution connection checks passed
