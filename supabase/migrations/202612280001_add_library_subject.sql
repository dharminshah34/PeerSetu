-- Reuse the existing authenticated catalog. Existing pending proposals remain private.
begin;
create or replace function public.add_library_subject(proposal text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  member uuid := auth.uid();
  label text := btrim(regexp_replace(proposal, '[[:space:]]+', ' ', 'g'));
  existing text;
begin
  if member is null or label is null or length(label) not between 2 and 60
     or label ~ '[[:cntrl:]<>|]' or lower(label)='all' then
    raise exception 'Invalid subject';
  end if;
  perform pg_advisory_xact_lock(hashtext(member::text));
  select coalesce(s.canonical,s.name) into existing
    from peersetu_review.subjects s
    where lower(s.name)=lower(label) and s.status in ('approved','merged');
  if found then return existing; end if;
  if (select count(*) from peersetu_review.subjects where proposer=member
      and submitted>now()-interval '24 hours')>=5 then
    raise exception 'Daily limit reached';
  end if;
  insert into peersetu_review.subjects as s(name,proposer,status)
    values(label,member,'approved')
    on conflict (lower(name)) where status <> 'rejected'
    do update set status='approved', proposer=member, submitted=now()
      where s.status='pending' and s.proposer=member
    returning name into existing;
  if existing is null then raise exception 'Subject already exists'; end if;
  return existing;
end;
$$;
revoke all on function public.add_library_subject(text) from public, anon;
grant execute on function public.add_library_subject(text) to authenticated;
notify pgrst, 'reload schema';
commit;
