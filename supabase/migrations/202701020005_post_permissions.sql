begin;
set local lock_timeout='5s';

revoke truncate, references, trigger on
 public.profile_experiences, public.note_votes, public.work_verifications,
 public.posts, public.profiles, public.post_replies, public.post_upvotes,
 public.community_notes, public.follows, public.fluff_flags, public.profile_educations
 from public, anon, authenticated;

-- Retired feature. Keep historical records intact.
revoke all privileges on public.note_votes from public, anon, authenticated;
create policy retired_votes on public.note_votes as restrictive for all
 using (false) with check (false);

-- Server defaults own timestamps. Only the guarded answer routine and
-- reply cleanup trigger may set or clear accepted_reply_id for members.
revoke insert, update on public.posts from public, anon, authenticated;
grant insert(author_id, audience, feed, tag, title, body, subjects),
      update(audience, tag, title, body, subjects) on public.posts to authenticated;

-- Serialize submissions before the existing weekly quota trigger runs.
create function peersetu_audience.serialize_technical() returns trigger
language plpgsql set search_path='' as $$
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.author_id::text, 83));
 return new;
end $$;
revoke execute on function peersetu_audience.serialize_technical() from public,anon,authenticated;
create trigger before_technical_quota before insert on public.posts
 for each row when (new.feed='Technical')
 execute function peersetu_audience.serialize_technical();

do $$
declare r text;
begin
 foreach r in array array['anon','authenticated'] loop
  if exists(select from pg_class where relnamespace='public'::regnamespace
    and relkind='r' and has_table_privilege(r,oid,'truncate'))
   or has_any_column_privilege(r,'public.note_votes','select,insert,update')
   or has_column_privilege(r,'public.posts','created_at','insert,update')
   or has_column_privilege(r,'public.posts','accepted_reply_id','insert,update')
   or has_column_privilege(r,'public.posts','moved_from_tech','insert,update')
   or has_column_privilege(r,'public.posts','author_id','update')
   or has_column_privilege(r,'public.posts','feed','update') then
   raise exception 'Unexpected inherited permissions for %',r;
  end if;
 end loop;
 if not exists(select from pg_trigger where tgrelid='public.posts'::regclass
    and tgname='check_tech_quota_before_insert' and tgenabled in ('O','A')) then
  raise exception 'Weekly quota trigger missing';
 end if;
end $$;
notify pgrst,'reload schema';
commit;
