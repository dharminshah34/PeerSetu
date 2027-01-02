begin;
create table public.reply_reports (
 reply_id uuid references public.post_replies(id) on delete cascade,
 reporter uuid default auth.uid(),
 reason text not null check(reason in ('Spam','Harassment','Misleading information','Other')),
 submitted timestamptz not null default now(),
 status text not null default 'pending' check(status in ('pending','dismissed','actioned')),
 reviewer uuid, note text, reviewed timestamptz,
 primary key(reply_id,reporter)
);
alter table public.reply_reports enable row level security;
revoke all on public.reply_reports from public,anon,authenticated;
grant insert(reply_id,reason) on public.reply_reports to authenticated;
create policy report_visible_reply on public.reply_reports for insert to authenticated
 with check(reporter=(select auth.uid()) and exists (
  select from public.post_replies r join public.posts p on p.id=r.post_id
  where r.id=reply_id and r.author_id<>(select auth.uid())
 ));

-- Keep reports private. A dismissed report stays hidden for its submitter only.
create function peersetu_audience.reply_visible(item uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select from public.reply_reports
 where reply_id=item and (reporter=auth.uid() or status='actioned'))
$$;
revoke all on function peersetu_audience.reply_visible(uuid) from public;
grant execute on function peersetu_audience.reply_visible(uuid) to anon,authenticated;
create policy visible_after_review on public.post_replies as restrictive for select
 using(peersetu_audience.reply_visible(id));

-- Show only reported text, without parent content, identities or discussion links.
create function public.reply_review_queue() returns table(id uuid,title text,detail text)
language sql stable security definer set search_path='' as $$
 select r.id,string_agg(distinct f.reason,', ' order by f.reason)||' · '||count(*)::text,r.body
 from public.reply_reports f join public.post_replies r on r.id=f.reply_id
 where auth.uid() is not null and public.can_review() and f.status='pending'
 and r.author_id<>auth.uid()
 and not exists(select from public.reply_reports mine where mine.reply_id=r.id
  and mine.reporter=auth.uid() and mine.status='pending')
 group by r.id,r.body order by min(f.submitted)
$$;

create function public.review_reply(item uuid,decision text,note text) returns void
language plpgsql security definer set search_path='' as $$
declare parent uuid;
begin
 if auth.uid() is null or public.can_review() is not true or decision is null
 or decision not in ('dismissed','actioned') or nullif(trim(note),'') is null or length(note)>500
 then raise exception 'Review not allowed'; end if;
 select post_id into parent from public.post_replies where id=item and author_id<>auth.uid();
 if parent is null then raise exception 'Reply unavailable'; end if;
 perform 1 from public.posts where id=parent for update;
 perform 1 from public.post_replies where id=item for update;
 if exists(select from public.reply_reports where reply_id=item and reporter=auth.uid() and status='pending')
 then raise exception 'Another reviewer is required'; end if;
 update public.reply_reports set status=decision,reviewer=auth.uid(),note=trim(review_reply.note),reviewed=now()
 where reply_id=item and status='pending';
 if not found then raise exception 'Report unavailable'; end if;
 if decision='actioned' then
  update public.posts set accepted_reply_id=null where id=parent and accepted_reply_id=item;
 end if;
end $$;

-- Also enforce visibility when acceptance is handled by an owner-rights function.
create function peersetu_audience.guard_solution() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if not peersetu_audience.reply_visible(new.accepted_reply_id) then
  raise exception 'Answer unavailable';
 end if;
 return new;
end $$;
create trigger guard_solution before update of accepted_reply_id on public.posts
 for each row when (new.accepted_reply_id is not null and old.accepted_reply_id is distinct from new.accepted_reply_id)
 execute function peersetu_audience.guard_solution();
revoke all on function peersetu_audience.guard_solution() from public,anon,authenticated;
revoke all on function public.reply_review_queue(), public.review_reply(uuid,text,text) from public,anon;
grant execute on function public.reply_review_queue(), public.review_reply(uuid,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
