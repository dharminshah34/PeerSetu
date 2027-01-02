begin;
-- Keep reply_id reserved for the existing unique reply notification.
alter table public.post_alerts drop constraint post_alerts_kind_check,
 add constraint post_alerts_kind_check check(kind in ('reaction','reply','solution'));
create unique index post_alert_solution on public.post_alerts(post_id) where kind='solution';

create function peersetu_audience.can_suggest(a uuid,b uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select a<>b and not exists (
  select from public.connections where (requester_id=a and receiver_id=b)
    or (requester_id=b and receiver_id=a)
 ) and not exists (
  select from public.member_controls where (owner_id=a and target_id=b)
    or (owner_id=b and target_id=a)
 )
$$;
revoke all on function peersetu_audience.can_suggest(uuid,uuid) from public,anon,authenticated;

create function peersetu_audience.solution_alert() returns trigger
language plpgsql security definer set search_path='' as $$
declare helper uuid;
begin
 delete from public.post_alerts where post_id=new.id and kind='solution';
 if new.accepted_reply_id is null or new.feed<>'Q&A' or new.audience<>'everyone' then return new; end if;
 select author_id into helper from public.post_replies
 where id=new.accepted_reply_id and post_id=new.id;
 if helper is not null and peersetu_audience.can_suggest(new.author_id,helper) then
  insert into public.post_alerts(recipient_id,actor_id,post_id,kind)
  values(helper,new.author_id,new.id,'solution');
 end if;
 return new;
end $$;
revoke all on function peersetu_audience.solution_alert() from public,anon,authenticated;
create trigger solution_alert after update of accepted_reply_id,audience on public.posts
 for each row when (old.accepted_reply_id is distinct from new.accepted_reply_id
 or old.audience is distinct from new.audience)
 execute function peersetu_audience.solution_alert();

-- Only reveal eligibility for the caller's own existing acceptance events.
create function public.solution_invites(questions uuid[]) returns table(question_id uuid,member_id uuid)
language sql stable security definer set search_path='' as $$
 select a.post_id,case when a.actor_id=auth.uid() then a.recipient_id else a.actor_id end
 from public.post_alerts a
 where a.kind='solution' and a.post_id=any(questions)
 and auth.uid() in (a.actor_id,a.recipient_id)
 and peersetu_audience.can_suggest(a.actor_id,a.recipient_id)
$$;
revoke all on function public.solution_invites(uuid[]) from public,anon;
grant execute on function public.solution_invites(uuid[]) to authenticated;
create policy read_solution_alert on public.post_alerts for select to authenticated
 using(kind='solution' and recipient_id=(select auth.uid()) and exists (
  select from public.solution_invites(array[post_id])
 ));
notify pgrst,'reload schema';
commit;
