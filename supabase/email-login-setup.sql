-- Initial pilot only. Connect the hook separately. Enforce after a real sign-in test.
begin;
create table public.login_checks (
  id uuid primary key default gen_random_uuid(),
  member uuid references auth.users on delete cascade,
  email text,
  attempts integer not null default 0,
  expires timestamptz not null default now()+interval '5 minutes'
);
alter table public.login_checks enable row level security;
revoke all on public.login_checks from public,anon,authenticated;
grant select,insert,delete on public.login_checks to service_role;

create function public.take_login_attempt(ticket uuid) returns text
language sql security definer set search_path='' as $$
  update public.login_checks set attempts=attempts+1
    where id=ticket and member is not null and expires>now() and attempts<5
    returning email;
$$;
revoke all on function public.take_login_attempt(uuid) from public,anon,authenticated;
grant execute on function public.take_login_attempt(uuid) to service_role;

-- Single-use server proof, distinct from the browser's challenge ID.
create function public.check_login_origin(event jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  method text:=event->>'authentication_method';
  agent text;
begin
  if method in ('token_refresh','recovery','email/signup','email_change') then
    return jsonb_build_object('claims',event->'claims');
  end if;
  -- The edge runtime appends its version after a space.
  select split_part(user_agent,' ',1) into agent from auth.sessions
    where id=(event->'claims'->>'session_id')::uuid and user_id=(event->>'user_id')::uuid;
  if agent ~ '^PeerSetu/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    delete from public.login_checks
      where id=substr(agent,10)::uuid and expires>now() and email is null
        and ((method='password' and member is null) or
          (method in ('otp','magiclink') and member=(event->>'user_id')::uuid));
    if found then return jsonb_build_object('claims',event->'claims'); end if;
  end if;
  -- During testing leave existing clients working.
  return jsonb_build_object('claims',event->'claims');
end;
$$;
revoke all on function public.check_login_origin(jsonb) from public,anon,authenticated,service_role;
grant execute on function public.check_login_origin(jsonb) to supabase_auth_admin;
commit;
