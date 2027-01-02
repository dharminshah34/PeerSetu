-- Empty scratch database with anon and authenticated roles.
\set ON_ERROR_STOP on
create schema auth;
create function auth.uid() returns uuid language sql stable as
$$ select current_setting('test.viewer')::uuid $$;
create table public.profiles(id uuid, full_name text, avatar_url text);
create table public.member_controls(owner_id uuid,target_id uuid,kind text);
alter table public.profiles enable row level security;
alter table public.member_controls enable row level security;
\ir ../supabase/migrations/202701020006_blocked_search.sql
\set a '00000000-0000-0000-0000-000000000001'
\set b '00000000-0000-0000-0000-000000000002'
\set c '00000000-0000-0000-0000-000000000003'
insert into profiles values (:'a','A',null),(:'b','B','photo'),(:'c','C',null);
insert into member_controls values (:'a',:'b','block'),(:'a',:'c','mute');
do $$begin assert not has_function_privilege('anon','public.my_blocked_search()','execute'); end$$;
set role authenticated;
set test.viewer=:'a';
do $$begin
 assert (select count(*)=1 from my_blocked_search());
 assert (select full_name='B' and avatar_url='photo' from my_blocked_search());
 assert not has_table_privilege('profiles','select');
end$$;
set test.viewer=:'b';
do $$begin assert not exists(select from my_blocked_search()); end$$;
set test.viewer=:'c';
do $$begin assert not exists(select from my_blocked_search()); end$$;
reset role;
insert into member_controls values (:'b',:'a','block');
set role authenticated;
set test.viewer=:'a';
do $$begin assert not exists(select from my_blocked_search()); end$$;
set test.viewer=:'b';
do $$begin assert not exists(select from my_blocked_search()); end$$;
reset role;
\echo Blocked search checks passed
