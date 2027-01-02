begin;
create function public.my_blocked_search()
returns table(target_id uuid, full_name text, avatar_url text)
language sql stable security definer set search_path='' as $$
 select b.target_id, p.full_name::text, p.avatar_url::text
 from public.member_controls b
 join public.profiles p on p.id=b.target_id
 where b.owner_id=(select auth.uid()) and b.kind='block'
 and not exists (
   select from public.member_controls reverse_block
   where reverse_block.owner_id=b.target_id and reverse_block.target_id=b.owner_id
   and reverse_block.kind='block'
 )
$$;
revoke all on function public.my_blocked_search() from public,anon;
grant execute on function public.my_blocked_search() to authenticated;
notify pgrst,'reload schema';
commit;
