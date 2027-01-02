-- Empty local scratch database only, with anon and authenticated roles.
\set ON_ERROR_STOP on
create role service_role;
create schema auth;
create table auth.users(id uuid primary key);
insert into auth.users values (md5('a')::uuid),(md5('b')::uuid);
\ir ../supabase/migrations/202701020007_profile_import_limit.sql
do $$begin
 assert not has_function_privilege('anon','public.take_profile_import(uuid)','execute');
 assert not has_function_privilege('authenticated','public.take_profile_import(uuid)','execute');
end$$;
set role service_role;
do $$begin
 for i in 1..5 loop assert public.take_profile_import(md5('a')::uuid); end loop;
 assert not public.take_profile_import(md5('a')::uuid);
 assert public.take_profile_import(md5('b')::uuid);
end$$;
reset role;
update peersetu_imports.usage_counts set usage_day=usage_day-1;
do $$begin
 assert public.take_profile_import(md5('a')::uuid);
 assert (select attempts=1 from peersetu_imports.usage_counts where member_id=md5('a')::uuid);
end$$;
delete from auth.users;
do $$begin assert not exists(select from peersetu_imports.usage_counts); end$$;
\echo Import quota checks passed
