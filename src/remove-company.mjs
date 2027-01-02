export async function removeCompany(db,owner,company,ask){
  const roles=company?.roles;
  if(!owner || !roles?.length || roles.some(r=>!r.id || r.profile_id!==owner))
    throw new Error('Invalid company selection');
  const count=roles.length;
  const warning=`Remove ${company.name} and ${count} ${count===1?'role':'roles'} from your profile?\n\n`+
    roles.map(r=>`• ${r.role_title} (${r.period})`).join('\n')+
    '\n\nThis cannot be undone. Removing a verified job also ends its verification.';
  if(!ask(warning))return;
  const {error,data}=await db.from('profile_experiences').delete()
    .eq('profile_id',owner).in('id',roles.map(r=>r.id)).select('id');
  if(error)throw error;
  return data?.length===count?'Company and roles removed from your profile.':'Some roles may have changed. Check your refreshed profile.';
}
