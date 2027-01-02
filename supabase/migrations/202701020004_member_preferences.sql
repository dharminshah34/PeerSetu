begin;
create table public.member_preferences (
  member_id uuid primary key references auth.users(id) on delete cascade,
  settings jsonb not null default '{}' check (
    jsonb_typeof(settings)='object' and octet_length(settings::text)<=262144
    and (settings - array['mode','interests','worldwide','dismissed','hidden','reminders'])='{}'
    and (settings->>'mode' in ('Discover','My Peers','Trending') or not settings ? 'mode')
    and jsonb_typeof(settings->'interests')='array'
    and jsonb_typeof(settings->'hidden')='array'
    and jsonb_typeof(settings->'dismissed')='array'
    and jsonb_typeof(settings->'worldwide')='boolean'
    and jsonb_typeof(settings->'reminders')='boolean'
  )
);
alter table public.member_preferences enable row level security;
revoke all on public.member_preferences from public,anon,authenticated;
grant select,insert,update(settings) on public.member_preferences to authenticated;
create policy own_preferences on public.member_preferences for all to authenticated
  using (member_id=(select auth.uid())) with check (member_id=(select auth.uid()));

-- Local imports only fill missing fields. Explicit updates take precedence.
create function public.sync_feed_preferences(owner_id uuid, legacy jsonb, changes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
  if auth.uid() is null or owner_id is distinct from auth.uid()
     or jsonb_typeof(legacy) is distinct from 'object'
     or jsonb_typeof(changes) is distinct from 'object' then
    raise exception 'Invalid preference request';
  end if;
  if legacy='{}' and changes='{}' then
    select settings into result from public.member_preferences where member_id=owner_id;
  else
    insert into public.member_preferences as p(member_id,settings) values(owner_id,legacy || changes)
      on conflict(member_id) do update set settings=legacy || p.settings || changes
      returning settings into result;
  end if;
  return coalesce(result,'{}'::jsonb);
end $$;
revoke all on function public.sync_feed_preferences(uuid,jsonb,jsonb) from public,anon;
grant execute on function public.sync_feed_preferences(uuid,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
