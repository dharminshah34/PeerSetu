-- Empty scratch database with authenticated and anon roles.
\set ON_ERROR_STOP on
create schema auth;
create function auth.uid() returns uuid language sql stable as
$$select md5(current_setting('test.viewer'))::uuid$$;
grant usage on schema auth to authenticated;
create function public.can_review() returns boolean language sql stable as
$$select current_setting('test.viewer') in ('mod','subject','reporter')$$;
create table profiles(id uuid primary key,full_name text);
insert into profiles select md5(n)::uuid,n from unnest(array['subject','reporter','hidden']) n;
alter table profiles enable row level security;
grant select on profiles to authenticated;
create policy visible on profiles for select using(full_name<>'hidden');
\ir ../supabase/migrations/202701020010_profile_reports.sql
set role authenticated;
set test.viewer='reporter';
do $$declare n text;begin
 assert not has_any_column_privilege('anon','profile_reports','insert,select');
 assert not has_any_column_privilege('authenticated','profile_reports','select,update');
 assert not has_column_privilege('authenticated','profile_reports','reporter','insert');
 foreach n in array array['reporter','hidden'] loop
  begin
   insert into profile_reports(target_id,reason) values(md5(n)::uuid,'Spam or scam');
   raise exception 'Invalid target allowed';
  exception when insufficient_privilege then null;end;
 end loop;
 insert into profile_reports(target_id,reason,details) values(md5('subject')::uuid,'Impersonation','test');
 begin
  insert into profile_reports(target_id,reason) values(md5('subject')::uuid,'Other');
  raise exception 'Duplicate report allowed';
 exception when unique_violation then null;end;
 assert not exists(select from profile_review_queue());
end$$;
reset role;
select set_config('test.item',id::text,false) from profile_reports;
set role authenticated;
do $$declare n text;item uuid:=current_setting('test.item')::uuid;begin
 foreach n in array array['reporter','subject','member'] loop
  perform set_config('test.viewer',n,false);
  assert not exists(select from profile_review_queue());
  begin
   perform review_profile_report(item,'dismissed','test','pending');
   raise exception 'Invalid reviewer allowed';
  exception when raise_exception then
   if sqlerrm not in ('Review not allowed','Report unavailable') then raise; end if;
  end;
 end loop;
 perform set_config('test.viewer','mod',false);
 assert (select count(*)=1 from profile_review_queue());
 perform review_profile_report(item,'follow_up','check identity','pending');
 assert (select status='follow_up' from profile_review_queue());
 begin
  perform review_profile_report(item,'dismissed','stale','pending');
  raise exception 'Stale decision allowed';
 exception when raise_exception then if sqlerrm<>'Report unavailable' then raise; end if;end;
 perform review_profile_report(item,'resolved','checked','follow_up');
 assert not exists(select from profile_review_queue());
end$$;
reset role;
do $$begin assert (select flag_note='check identity' and decision_note='checked' from profile_reports);end$$;
