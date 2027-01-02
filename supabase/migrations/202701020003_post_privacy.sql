begin;
alter table public.posts add column audience text not null default 'everyone'
  check (audience in ('everyone','peers'));
grant select(audience) on public.posts to anon,authenticated;
grant insert(audience),update(audience) on public.posts to authenticated;

-- Keep the helper outside exposed API schemas. It returns only the caller's own peers.
create schema peersetu_audience;
revoke all on schema peersetu_audience from public;
grant usage on schema peersetu_audience to anon,authenticated;
create function peersetu_audience.my_peers() returns setof uuid
language sql stable security definer set search_path='' as $$
 select receiver_id from public.connections where requester_id=(select auth.uid()) and status='accepted'
 union all
 select requester_id from public.connections where receiver_id=(select auth.uid()) and status='accepted'
$$;
revoke all on function peersetu_audience.my_peers() from public;
grant execute on function peersetu_audience.my_peers() to anon,authenticated;
alter table public.posts enable row level security;
create policy audience_read on public.posts as restrictive for select using (
 audience='everyone' or author_id=(select auth.uid())
 or author_id in (select peersetu_audience.my_peers())
);

-- Do not expose replies by widening an existing private conversation.
create function peersetu_audience.protect_thread() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.id is distinct from old.id or new.author_id is distinct from old.author_id
    or (old.audience='peers' and new.audience<>'peers') then
   raise exception 'This discussion cannot be transferred or made public.';
 end if;
 return new;
end $$;
create trigger protect_thread before update on public.posts
 for each row execute function peersetu_audience.protect_thread();

-- Apply the same visibility to direct reads, embedded queries, counts and writes.
-- Existing owner, block, report and moderation policies still apply.
do $$
declare child text;
begin
 foreach child in array array['post_replies','post_reactions','post_upvotes','post_bookmarks',
   'post_reports','post_alerts','community_notes','fluff_flags','peer_reactions']
 loop
  execute format('alter table public.%I enable row level security',child);
  execute format('create policy visible_parent on public.%I as restrictive for all
   using (exists (select 1 from public.posts p where p.id=%I.post_id))
   with check (exists (select 1 from public.posts p where p.id=%I.post_id))',child,child,child);
 end loop;
end $$;
notify pgrst,'reload schema';
commit;
