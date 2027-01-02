begin;
-- Only display badges issued through these server-side checks.
create table public.profile_badges(
 member_id uuid primary key references public.profiles(id) on delete cascade,
 work_domain text, gold boolean not null default false
);
create table public.badge_applications(
 id uuid primary key default gen_random_uuid(),
 member_id uuid not null references public.profiles(id) on delete cascade,
 evidence text not null check (length(evidence)<=500 and evidence ~ '^https://[^[:space:]]+$'),
 status text not null default 'pending' check(status in ('approved','pending','rejected','revoked')),
 submitted timestamptz not null default now(), reviewer uuid, reason text, reviewed timestamptz
);
create unique index one_active_badge on public.badge_applications(member_id) where status in ('pending','approved');
create table public.work_challenges(
 member_id uuid primary key references public.profiles(id) on delete cascade,
 address text not null, digest text not null, sent timestamptz not null default now(),
 attempts int not null default 0, window_start timestamptz not null default now(), sends int not null default 1
);
alter table public.profile_badges enable row level security;
alter table public.badge_applications enable row level security;
alter table public.work_challenges enable row level security;
revoke all on public.profile_badges,public.badge_applications,public.work_challenges from public,anon,authenticated;
grant select on public.profile_badges to anon,authenticated;
create policy visible_badges on public.profile_badges for select using(exists(select 1 from public.profiles p where p.id=member_id));
grant select(id,member_id,evidence,status,submitted),insert(member_id,evidence) on public.badge_applications to authenticated;
create policy own_or_review on public.badge_applications for select to authenticated using(member_id=auth.uid() or public.can_review());
create policy apply_self on public.badge_applications for insert to authenticated with check(member_id=auth.uid());

create function public.decide_badge(item uuid,decision text,note text) returns void
language plpgsql security definer set search_path='' as $$
declare who uuid;
begin
 if auth.uid() is null or public.can_review() is not true or nullif(trim(note),'') is null or length(note)>500 then raise exception 'Review not allowed'; end if;
 update public.badge_applications set status=decision,reviewer=auth.uid(),reason=note,reviewed=now()
 where id=item and member_id<>auth.uid() and ((status='pending' and decision in ('approved','rejected')) or (status='approved' and decision='revoked'))
 returning member_id into who;
 if who is null then raise exception 'Cannot review this request'; end if;
 insert into public.profile_badges(member_id,gold) values(who,decision='approved')
 on conflict(member_id) do update set gold=excluded.gold;
end $$;
revoke all on function public.decide_badge(uuid,text,text) from public,anon;
grant execute on function public.decide_badge(uuid,text,text) to authenticated;

create function public.work_challenge(uid uuid,mail text,proof text,send_new boolean) returns boolean
language plpgsql security definer set search_path='' as $$
declare c public.work_challenges;
begin
 if send_new then
   insert into public.work_challenges as w(member_id,address,digest) values(uid,mail,proof)
   on conflict(member_id) do update set address=mail,digest=proof,sent=now(),attempts=0,
     sends=case when w.window_start<now()-interval '1 hour' then 1 else w.sends+1 end,
     window_start=case when w.window_start<now()-interval '1 hour' then now() else w.window_start end
   where w.sent<now()-interval '1 minute' and (w.sends<5 or w.window_start<now()-interval '1 hour');
   return found;
 end if;
 update public.work_challenges set attempts=attempts+1 where member_id=uid and address=mail and attempts<5
   and sent>now()-interval '10 minutes' returning * into c;
 if not found or c.digest is distinct from proof then return false; end if;
 update public.work_challenges set attempts=5,digest='',address='' where member_id=uid;
 insert into public.profile_badges(member_id,work_domain) values(uid,split_part(mail,'@',2))
 on conflict(member_id) do update set work_domain=excluded.work_domain;
 return true;
end $$;
revoke all on function public.work_challenge(uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.work_challenge(uuid,text,text,boolean) to service_role;
do $$
declare f regprocedure;
begin
 for f in select oid::regprocedure from pg_proc where pronamespace='public'::regnamespace and proname in ('request_work_verification','confirm_work_verification') loop
 execute format('revoke execute on function %s from public,anon,authenticated',f);
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
