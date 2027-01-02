begin;
create table public.profile_reports(
 id uuid primary key default gen_random_uuid(),
 target_id uuid not null references public.profiles(id) on delete cascade,
 reporter uuid not null default auth.uid() check(reporter<>target_id),
 reason text not null check(reason in ('Impersonation','Spam or scam','Harassment','False credentials','Other')),
 details text not null default '' check(length(details)<=500),
 submitted timestamptz not null default now(),
 status text not null default 'pending' check(status in ('pending','follow_up','resolved','dismissed')),
 flagged_by uuid, flag_note text, flagged_at timestamptz,
 reviewed_by uuid, decision_note text, reviewed_at timestamptz
);
create unique index one_active_profile_report on public.profile_reports(reporter,target_id)
 where status in ('pending','follow_up');
alter table public.profile_reports enable row level security;
revoke all on public.profile_reports from public,anon,authenticated;
grant insert(target_id,reason,details) on public.profile_reports to authenticated;
create policy report_visible_profile on public.profile_reports for insert to authenticated
 with check(reporter=(select auth.uid()) and target_id<>reporter and
  exists(select from public.profiles p where p.id=target_id));

create function public.profile_review_queue()
returns table(id uuid,member_id uuid,applicant text,title text,detail text,status text)
language sql stable security definer set search_path='' as $$
 select f.id,p.id,p.full_name::text,concat_ws(' · ',p.full_name,f.reason,
   case when f.status='follow_up' then 'Follow-up' end),
   concat_ws(' · ',nullif(f.details,''),'Reviewer note: '||f.flag_note),f.status
 from public.profile_reports f join public.profiles p on p.id=f.target_id
 where public.can_review() and auth.uid() not in (f.reporter,f.target_id)
 and f.status in ('pending','follow_up') order by f.submitted
$$;
create function public.review_profile_report(item uuid,decision text,note text,expected text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.can_review() is not true or nullif(trim(note),'') is null
 or length(note)>500 then raise exception 'Review not allowed'; end if;
 if decision='follow_up' and expected='pending' then
  update public.profile_reports set status=decision,flagged_by=auth.uid(),flag_note=trim(note),flagged_at=now()
   where id=item and status=expected and auth.uid() not in (target_id,reporter);
 elsif decision in ('dismissed','resolved') and expected in ('pending','follow_up') then
  update public.profile_reports set status=decision,reviewed_by=auth.uid(),decision_note=trim(note),reviewed_at=now()
   where id=item and status=expected and auth.uid() not in (target_id,reporter);
 else raise exception 'Invalid decision'; end if;
 if not found then raise exception 'Report unavailable'; end if;
end $$;
revoke all on function public.profile_review_queue(),public.review_profile_report(uuid,text,text,text) from public,anon;
grant execute on function public.profile_review_queue(),public.review_profile_report(uuid,text,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
