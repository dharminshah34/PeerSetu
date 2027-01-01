begin;
alter table public.profiles drop constraint profiles_industry_code_check,
  add constraint profiles_industry_code_check check (
    industry_code is null or (length(btrim(industry_code)) between 1 and 60
      and industry_code !~ '[[:cntrl:]<>]'));

-- Separate post events keep connection, follow and message uniqueness unchanged.
create table public.post_alerts (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references auth.users on delete cascade,
  actor_id uuid not null references auth.users on delete cascade,
  post_id uuid not null references public.posts on delete cascade,
  reply_id uuid unique references public.post_replies on delete cascade,
  kind text not null check (kind in ('reaction','reply')),
  created_at timestamptz not null default now(),
  is_read boolean not null default false,
  check (recipient_id<>actor_id),
  check ((kind='reply')=(reply_id is not null))
);
create unique index post_alert_reaction on public.post_alerts(post_id,actor_id) where kind='reaction';
create index post_alert_inbox on public.post_alerts(recipient_id,created_at desc);
alter table public.post_alerts enable row level security;
revoke all on public.post_alerts from public,anon,authenticated;
grant select,update(is_read) on public.post_alerts to authenticated;
create policy read_my_post_alerts on public.post_alerts for select to authenticated
  using (recipient_id=(select auth.uid()) and exists (
    select 1 from public.posts p where p.id=post_id and p.author_id=(select auth.uid())
  ) and not exists (
    select 1 from public.member_controls c where c.owner_id=(select auth.uid()) and c.target_id=actor_id
  ));
create policy mark_my_post_alerts on public.post_alerts for update to authenticated
  using (recipient_id=(select auth.uid())) with check (recipient_id=(select auth.uid()) and is_read);

create function public.record_post_activity() returns trigger language plpgsql
security definer set search_path='' as $$
declare
  actor uuid;
  recipient uuid;
  reply uuid;
begin
  if tg_op='DELETE' then
    delete from public.post_alerts where post_id=old.post_id and actor_id=old.user_id and kind='reaction';
    return old;
  end if;
  if tg_table_name='post_replies' then
    actor:=new.author_id;
    reply:=new.id;
  else
    actor:=new.user_id;
    if tg_op='UPDATE' and new.kind is not distinct from old.kind then return new; end if;
  end if;
  select author_id into recipient from public.posts where id=new.post_id;
  if recipient is null or actor=recipient or exists (
    select 1 from public.member_controls c where (c.owner_id=recipient and c.target_id=actor)
      or (c.owner_id=actor and c.target_id=recipient and c.kind='block')
  ) then return new; end if;
  insert into public.post_alerts(recipient_id,actor_id,post_id,reply_id,kind)
  values (recipient,actor,new.post_id,reply,case when reply is null then 'reaction' else 'reply' end)
  on conflict (post_id,actor_id) where kind='reaction'
    do update set created_at=now(),is_read=false;
  return new;
end;
$$;
revoke execute on function public.record_post_activity() from public,anon,authenticated;
create trigger post_reaction_alert after insert or update of kind or delete on public.post_reactions
  for each row execute function public.record_post_activity();
create trigger post_reply_alert after insert on public.post_replies
  for each row execute function public.record_post_activity();
alter publication supabase_realtime add table public.post_alerts;
notify pgrst,'reload schema';
commit;
