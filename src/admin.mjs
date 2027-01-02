import { supabase, state } from './core.mjs';
import { esc } from './ui.mjs';
import {profilePath} from './links.mjs';
import { subjects, syncSubjects } from '../community.mjs?v=four';

let session = 0;
export async function syncAdmin(uid,loadData) {
  const generation = ++session;
  const open = document.getElementById('admin-open');
  const panel = document.getElementById('admin-panel');
  const list = panel.querySelector('#admin-items');
  const status = panel.querySelector('[role=status]');
  open.hidden = true;
  panel.close();
  list.replaceChildren();
  status.textContent = '';
  const current = ()=>generation===session && state.user?.id===uid;
  async function catalog() {
    const {data} = await supabase.rpc('subject_catalog');
    if (current() && Array.isArray(data)) syncSubjects(data);
  }
  const [access] = await Promise.all([uid ? supabase.rpc('can_review') : {}, catalog()]);
  if (!current() || access.data!==true) return;
  open.hidden = false;
  let version = 0;
  async function show(queue,notice='') {
    if (!current()) return;
    const request = ++version;
    const replies = queue==='replies', reports = queue==='reports',badges=queue==='badges';
    const profiles = queue==='profiles';
    panel.querySelectorAll('[data-queue]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.queue===queue)));
    status.textContent = 'Loading...';
    list.replaceChildren();
    if(queue==='employers'){
      const {data,error}=await supabase.from('profile_badges').select('member_id,work_domain,employer').eq('work_state','pending').gt('expires_at',new Date().toISOString());
      if(!current()||request!==version||!panel.open)return;
      status.textContent=error?'Could not load requests.':data.length?'Check the official company domain independently. Approval applies to all matching employees.':'No new domains.';
      for(const row of data||[]){
        const card=document.createElement('article');
        card.textContent=row.employer+' · '+row.work_domain+' ';
        if(row.member_id===uid)card.append('Another reviewer must check this request.');
        else for(const approve of [true,false]){
          const action=document.createElement('button');
          action.className='act';
          action.textContent=approve?'Approve domain':'Decline request';
          action.onclick=async()=>{
            if(!current()||!confirm(action.textContent+' for '+row.employer+' · '+row.work_domain+'?'))return;
            action.disabled=true;
            const result=await supabase.rpc('review_employer',{person:row.member_id,domain_name:row.work_domain,company:row.employer,approve});
            if(current()&&request===version&&panel.open)await show(queue,result.error?'Review failed. ':'Decision saved. ');
          };
          card.append(action);
        }
        list.append(card);
      }
      status.textContent=notice+status.textContent;
      return;
    }
    const {data,error}=badges?await supabase.from('badge_applications')
      .select('id,member_id,motivation,applicant,company,position_title,domain_name,status,submitted').in('status',['pending','approved']).order('submitted')
      :profiles ? await supabase.rpc('profile_review_queue')
      :replies ? await supabase.rpc('reply_review_queue') : await supabase.rpc('review_queue',{queue});
    if (!current() || request!==version || !panel.open) return;
    if (error || !Array.isArray(data)) {
      status.textContent = 'Could not load this queue. Check your access and retry.';
      return;
    }
    status.textContent = notice+(data.length?'':'Nothing waiting for review.');
    for (const row of data) {
      if(badges){
        row.title=row.applicant+' · '+row.status;
        row.detail=[row.position_title,row.company,row.domain_name,row.motivation].join(' · ');
      }
      const card = document.createElement('article');
      card.innerHTML = `<h3>${esc(row.title)}</h3><p>${esc(row.detail || '')}</p>
        <form><select required name="decision" aria-label="Decision">
          <option value="">Choose action</option>
          ${profiles ? (row.status==='pending'?'<option value="follow_up">Flag for follow-up</option>':'')+
            '<option value="resolved">Mark resolved</option><option value="dismissed">Dismiss report</option>' :
          badges ? (row.status==='approved'?'<option value="revoked">Revoke badge</option>':'<option value="approved">Approve gold badge</option><option value="rejected">Decline</option>') : reports || replies ? `<option value="dismissed">Dismiss reports</option><option value="actioned">Hide ${replies?'reply':'post'}</option>` :
            '<option value="approved">Approve subject</option><option value="merged">Merge into existing subject</option><option value="rejected">Reject suggestion</option>'}
        </select>
        <select hidden name="target" aria-label="Merge into"><option value="">Choose existing subject</option></select>
        <input name="reason" aria-label="Reason" placeholder="Reason for decision" maxlength="500" required>
        <button class="btn">Save decision</button></form>`;
      const form = card.querySelector('form');
      if(badges || profiles){
        const link=document.createElement('a');
        link.href=profilePath(row.member_id,row.applicant);
        link.textContent='View profile';
        link.onclick=()=>panel.close();
        card.insertBefore(link,form);
      }
      const {decision,target,reason} = form.elements;
      if(badges && row.member_id===uid)form.replaceWith('Another reviewer must review your application.');
      decision.onchange = ()=>{
        target.hidden = decision.value!=='merged';
        target.required = !target.hidden;
        if (!target.hidden && target.length===1)
          for (const name of subjects) target.add(new Option(name,name));
      };
      form.onsubmit = async event=>{
        event.preventDefault();
        if (!current() || !reason.value.trim()) return;
        if(badges&&decision.value==='approved'&&!confirm('Have you independently confirmed this person’s identity and position?'))return;
        if (decision.value==='actioned' && !confirm(replies?'Hide this reply for all readers? If accepted, the question will reopen.':'Hide this post for all readers?')) return;
        const button = form.querySelector('button');
        button.disabled = true;
        const result = profiles ? await supabase.rpc('review_profile_report',{item:row.id,decision:decision.value,note:reason.value.trim(),expected:row.status}) :
          replies ? await supabase.rpc('review_reply',{item:row.id,decision:decision.value,note:reason.value.trim()}) :
          badges?await supabase.rpc('decide_badge',{item:row.id,decision:decision.value,note:reason.value.trim()}):await supabase.rpc('review_decision',{queue,item:row.id,decision:decision.value,
          reason:reason.value.trim(),merge_into:target.hidden?null:target.value});
        if (!current()) return;
        if (!result.error && queue==='subjects') await catalog();
        if (!result.error && replies && decision.value==='actioned') {
          await loadData();
        }
        if (!result.error && reports && decision.value==='actioned') {
          state.posts = state.posts.filter(post=>post.id!==row.id);
          document.getElementById('post-'+row.id)?.remove();
        }
        if (request!==version) return;
        if (result.error) {
          button.disabled = false;
          status.textContent = 'Decision not saved. Refresh this queue and check the selection.';
        } else await show(queue,'Decision saved. ');
      };
      list.append(card);
    }
  }
  open.onclick = ()=>{ panel.showModal(); show('reports'); };
  panel.querySelector('#admin-close').onclick = ()=>panel.close();
  panel.onclose = ()=>{ version++; list.replaceChildren(); };
  panel.querySelectorAll('[data-queue]').forEach(b=>b.onclick=()=>show(b.dataset.queue));
}
