begin;
create table public.employer_domains(
 domain text primary key, employer text not null, reviewer uuid not null, reviewed timestamptz default now()
);
alter table public.employer_domains enable row level security;
revoke all on public.employer_domains from public,anon,authenticated;
alter table public.profile_badges add column employer text, add column designation text,
 add column expires_at timestamptz, add column work_state text check(work_state in ('pending','verified','declined'));
alter policy visible_badges on public.profile_badges using (
 expires_at>now() and ((work_state='verified' and exists(select 1 from public.profiles p where p.id=member_id))
 or member_id=auth.uid()));
create policy review_work on public.profile_badges for select to authenticated using(public.can_review());

-- Bind the code to a current job. Only the authenticated email function can call this.
alter function public.work_challenge(uuid,text,text,boolean) rename to check_work_pin;
revoke execute on function public.check_work_pin(uuid,text,text,boolean) from service_role;
create function public.work_challenge(uid uuid,mail text,proof text,send_new boolean,job text) returns text
language plpgsql security definer set search_path='' as $$
declare role_row public.profile_experiences; d text:=split_part(mail,'@',2); known text; outcome text;
begin
 select * into role_row from public.profile_experiences where id::text=job and profile_id=uid
 and period ~* '(present|current|now|till date|to date|ongoing)\s*$'
 and nullif(trim(organization),'') is not null and nullif(trim(role_title),'') is not null for share;
 if not found then return 'job'; end if;
 select employer into known from public.employer_domains where domain=d;
 if known is not null and lower(known)<>lower(trim(role_row.organization)) then return 'mismatch'; end if;
 if not public.check_work_pin(uid,mail,proof,send_new) then return 'failed'; end if;
 if send_new then return 'sent'; end if;
 outcome:=case when known is null then 'pending' else 'verified' end;
 update public.profile_badges set employer=trim(role_row.organization),designation=trim(role_row.role_title),
 expires_at=now()+interval '12 months',work_state=outcome,
 gold=gold and work_state='verified' and expires_at>now() and employer=known and designation=trim(role_row.role_title)
 where member_id=uid;
 return outcome;
end $$;
revoke all on function public.work_challenge(uuid,text,text,boolean,text) from public,anon,authenticated;
grant execute on function public.work_challenge(uuid,text,text,boolean,text) to service_role;

create function public.review_employer(person uuid,domain_name text,company text,approve boolean) returns void
language plpgsql security definer set search_path='' as $$
begin
 if public.can_review() is not true or auth.uid()=person or auth.uid() is null then raise exception 'Reviewer required'; end if;
 perform 1 from public.profile_badges where member_id=person and work_domain=domain_name and employer=company
 and work_state='pending' and expires_at>now() for update;
 if not found then raise exception 'Refresh requests'; end if;
 if approve then
  insert into public.employer_domains(domain,employer,reviewer) values(domain_name,company,auth.uid());
  update public.profile_badges set work_state='verified' where work_domain=domain_name
   and lower(employer)=lower(company) and work_state='pending' and expires_at>now();
 else
  update public.profile_badges set work_state='declined' where member_id=person;
 end if;
end $$;
revoke all on function public.review_employer(uuid,text,text,boolean) from public,anon;
grant execute on function public.review_employer(uuid,text,text,boolean) to authenticated;

alter table public.badge_applications alter column evidence drop not null, add column motivation text,
 add column applicant text,add column company text,add column position_title text,add column domain_name text;
revoke insert(member_id,evidence) on public.badge_applications from authenticated;
grant insert(member_id,motivation),select(motivation,applicant,company,position_title,domain_name) on public.badge_applications to authenticated;
-- A legacy link cannot stand in for identity review.
update public.badge_applications set status='revoked',reviewed=now(),reason='Work verification required'
 where status in ('pending','approved');
update public.profile_badges set gold=false where gold;
create function public.require_work() returns trigger language plpgsql security definer set search_path='' as $$
declare b public.profile_badges; n text;
begin
 if new.status not in ('pending','approved') then return new; end if;
 select full_name into n from public.profiles where id=new.member_id and nullif(trim(avatar_url),'') is not null
 and nullif(trim(full_name),'') is not null for share;
 select * into b from public.profile_badges where member_id=new.member_id and work_state='verified' and expires_at>now() for update;
 if n is null or not found or coalesce(length(trim(new.motivation)),0) not between 1 and 500
 then raise exception 'Complete your profile and verify your employer first'; end if;
 if tg_op='UPDATE' and (new.applicant,new.company,new.position_title,new.domain_name) is distinct from
 (n,b.employer,b.designation,b.work_domain) then raise exception 'Profile changed'; end if;
 new.applicant:=n; new.company:=b.employer; new.position_title:=b.designation; new.domain_name:=b.work_domain;
 return new;
end $$;
create trigger work_first before insert or update on public.badge_applications for each row execute function public.require_work();

create function public.reset_review() returns trigger language plpgsql security definer set search_path='' as $$
declare person uuid;
begin
 if tg_table_name='profiles' then
  if old.full_name is not distinct from new.full_name and old.avatar_url is not distinct from new.avatar_url then return new; end if;
  person:=old.id;
  update public.profile_badges set gold=false where member_id=person;
 elsif tg_table_name='profile_experiences' then
  if tg_op='UPDATE' and (old.organization,old.role_title,old.period,old.profile_id) is not distinct from
     (new.organization,new.role_title,new.period,new.profile_id) then return new; end if;
  person:=old.profile_id;
  update public.profile_badges set gold=false,work_state=null,expires_at=null,work_domain=null
   where member_id=person and employer=trim(old.organization) and designation=trim(old.role_title)
   and old.period ~* '(present|current|now|till date|to date|ongoing)\s*$';
  if not found then return null; end if;
 else
  if old.expires_at>now() and (old.work_domain,old.employer,old.designation) is not distinct from
    (new.work_domain,new.employer,new.designation) then return new; end if;
  person:=old.member_id;
  if new.gold then update public.profile_badges set gold=false where member_id=person; end if;
 end if;
 update public.badge_applications set status='revoked',reason='Profile or workplace changed',reviewed=now()
 where member_id=person and status in ('pending','approved');
 return null;
end $$;
create trigger review_identity after update of full_name,avatar_url on public.profiles for each row execute function public.reset_review();
create trigger review_job after update or delete on public.profile_experiences for each row execute function public.reset_review();
create trigger review_domain after update of work_domain,employer,designation on public.profile_badges for each row execute function public.reset_review();
revoke all on function public.require_work(),public.reset_review() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
