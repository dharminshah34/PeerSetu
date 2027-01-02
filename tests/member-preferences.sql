-- Only in an empty local test database with anon and authenticated roles.
\set ON_ERROR_STOP on
create schema auth;
create table auth.users(id uuid primary key);
insert into auth.users values ('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');
create function auth.uid() returns uuid language sql stable as
$$ select current_setting('test.viewer')::uuid $$;
grant usage on schema auth to authenticated;
\ir ../supabase/migrations/202701020004_member_preferences.sql
set role authenticated;
set test.viewer='00000000-0000-0000-0000-000000000001';
do $$
begin
 assert not has_table_privilege('anon','public.member_preferences','select');
 assert not has_function_privilege('anon','public.sync_feed_preferences(uuid,jsonb,jsonb)','execute');
 assert public.sync_feed_preferences(auth.uid(),'{"interests":["Excel"]}','{}')->'interests'='["Excel"]'::jsonb;
 assert public.sync_feed_preferences(auth.uid(),'{"interests":["Other"]}','{"reminders":true}')='{"interests":["Excel"],"reminders":true}'::jsonb;
 assert public.sync_feed_preferences(auth.uid(),'{}','{"interests":[]}')->'interests'='[]'::jsonb;
end $$;
set test.viewer='00000000-0000-0000-0000-000000000002';
do $$
begin
 assert not exists(select from public.member_preferences);
 update public.member_preferences set settings='{}';
 assert not found;
 begin
  perform public.sync_feed_preferences('00000000-0000-0000-0000-000000000001','{}','{"mode":"Trending"}');
  raise exception 'Cross-account update permitted';
 exception when raise_exception then
  if sqlerrm<>'Invalid preference request' then raise; end if;
 end;
end $$;
reset role;
\echo Preference checks passed
