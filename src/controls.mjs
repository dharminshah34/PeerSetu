import {state,supabase} from './core.mjs';
import {esc,toast} from './ui.mjs';

export async function unblockMember(owner,member) {
  if (!owner || owner!==state.user?.id ||
      !confirm('Unblock this member? Existing connections, follows and conversations will become available again.')) return;
  try {
    const {error}=await supabase.from('member_controls').delete()
      .match({owner_id:owner,target_id:member,kind:'block'});
    if (owner!==state.user?.id) return;
    if (error) throw error;
    location.reload();
  } catch {
    toast('Could not unblock this member. Please try again.');
  }
}

export function mountControls(root,profile,reload) {
  const owner = state.user.id;
  const self = owner===profile.id;
  if (!state.controls) {
    root.textContent = 'Member controls unavailable. Refresh to retry.';
    return;
  }
  const button = (id,kind,remove,label)=>`<button class="btn-ghost btn-sm"
    data-member="${esc(id)}" data-kind="${kind}" data-remove="${remove}">${label}</button>`;
  if (self) {
    root.innerHTML = `
      ${state.controls.map(c=>`<div class="control-row"><span>${esc(c.label)}</span> ${button(c.target_id,c.kind,true,
        c.kind==='block'?'Unblock':'Unmute')}</div>`).join('') || '<small>No muted or blocked members.</small>'}
      `;
  } else {
    const muted = state.muted.has(profile.id);
    root.innerHTML = button(profile.id,'mute',muted,muted?'Unmute':'Mute') +
      button(profile.id,'block',false,'Block');
  }
  root.onclick = async event=>{
    const btn = event.target.closest('button[data-member]');
    if (!btn || owner!==state.user?.id || btn.disabled) return;
    const {member,kind,remove} = btn.dataset;
    const undo = remove==='true';
    if (kind==='block' && undo) {
      btn.disabled=true;
      try { return await unblockMember(owner,member); }
      finally { btn.disabled=false; }
    }
    if (kind==='block' && !confirm(
      'Block this member? While signed in, you will no longer see each other’s profiles, posts or messages. Existing relationships are paused until unblocked. Public pages can still be viewed signed out.')) return;
    root.querySelectorAll('button').forEach(b=>b.disabled=true);
    try {
      const table = supabase.from('member_controls');
      const pair = {target_id:member,kind};
      const {error} = await (undo ? table.delete().match({...pair,owner_id:owner}) :
        table.insert({...pair,label:(profile.full_name || 'Member').slice(0,150)}));
      if (owner!==state.user?.id) return;
      if (error && error.code!=='23505') return toast('Change could not be saved. Please try again.');
      if (kind==='block') {
        // Clear open chats, network lists and cached profile data together.
        if (!self) history.replaceState(null,'','#technical/discover');
        location.reload();
        return;
      }
      await reload();
      toast(undo?'Member unmuted.':'Posts hidden from feeds. Messages and connections are unchanged.');
    } finally {
      root.querySelectorAll('button').forEach(b=>b.disabled=false);
    }
  };
}
