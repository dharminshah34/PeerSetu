import { supabase, state } from './core.mjs';
import { esc } from './ui.mjs';
import { subjects, syncSubjects } from '../community.mjs?v=four';

let session = 0;
export async function syncAdmin(uid) {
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
    const reports = queue==='reports',badges=queue==='badges';
    panel.querySelectorAll('[data-queue]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.queue===queue)));
    status.textContent = 'Loading...';
    list.replaceChildren();
    const {data,error}=badges?await supabase.from('badge_applications')
      .select('id,member_id,evidence,status,submitted,profiles(full_name)').in('status',['pending','approved']).order('submitted')
      :await supabase.rpc('review_queue',{queue});
    if (!current() || request!==version || !panel.open) return;
    if (error || !Array.isArray(data)) {
      status.textContent = 'Could not load this queue. Check your access and retry.';
      return;
    }
    status.textContent = notice+(data.length?'':'Nothing waiting for review.');
    for (const row of data) {
      if(badges){
        row.title=(row.profiles?.full_name||'Member')+' · '+row.status;
        row.detail=row.evidence;
      }
      const card = document.createElement('article');
      card.innerHTML = `<h3>${esc(row.title)}</h3><p>${esc(row.detail || '')}</p>
        <form><select required name="decision" aria-label="Decision">
          <option value="">Choose action</option>
          ${badges ? (row.status==='approved'?'<option value="revoked">Revoke badge</option>':'<option value="approved">Approve gold badge</option><option value="rejected">Decline</option>') : reports ? '<option value="dismissed">Dismiss report</option><option value="actioned">Hide post</option>' :
            '<option value="approved">Approve subject</option><option value="merged">Merge into existing subject</option><option value="rejected">Reject suggestion</option>'}
        </select>
        <select hidden name="target" aria-label="Merge into"><option value="">Choose existing subject</option></select>
        <input name="reason" aria-label="Reason" placeholder="Reason for decision" maxlength="500" required>
        <button class="btn">Save decision</button></form>`;
      const form = card.querySelector('form');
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
        if (decision.value==='actioned' && !confirm('Hide this post for all readers?')) return;
        const button = form.querySelector('button');
        button.disabled = true;
        const result = badges?await supabase.rpc('decide_badge',{item:row.id,decision:decision.value,note:reason.value.trim()}):await supabase.rpc('review_decision',{queue,item:row.id,decision:decision.value,
          reason:reason.value.trim(),merge_into:target.hidden?null:target.value});
        if (!current()) return;
        if (!result.error && !reports && !badges) await catalog();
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
