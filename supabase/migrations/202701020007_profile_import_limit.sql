begin;
create schema peersetu_imports;
revoke all on schema peersetu_imports from public,anon,authenticated;
create table peersetu_imports.usage_counts (
 member_id uuid primary key references auth.users(id) on delete cascade,
 usage_day date not null,
 attempts integer not null check(attempts between 1 and 5)
);
alter table peersetu_imports.usage_counts enable row level security;
create function public.take_profile_import(member uuid) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 insert into peersetu_imports.usage_counts as u values
 (member,(statement_timestamp() at time zone 'Asia/Kolkata')::date,1)
 on conflict(member_id) do update set
 attempts=case when u.usage_day<excluded.usage_day then 1 else u.attempts+1 end,
 usage_day=excluded.usage_day
 where u.usage_day<excluded.usage_day or (u.usage_day=excluded.usage_day and u.attempts<5);
 return found;
end $$;
revoke all on function public.take_profile_import(uuid) from public,anon,authenticated;
grant execute on function public.take_profile_import(uuid) to service_role;
notify pgrst,'reload schema';
commit;
