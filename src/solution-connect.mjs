import {state,supabase} from './core.mjs';
import {toast} from './ui.mjs';
import {loadPeers} from './preferences.mjs';

async function eligible(owner,question,member) {
  if (!owner || owner!==state.user?.id || !member || owner===member) return false;
  const {data,error}=await supabase.rpc('solution_invites',{questions:[question]});
  return owner===state.user?.id && !error && data?.some(r=>r.member_id===member);
}

export async function connectAfterSolution(owner,question,member) {
  if (!await eligible(owner,question,member)) return toast('This invitation is no longer available.');
  const {error}=await supabase.from('connections').insert({
    requester_id:owner,receiver_id:member,status:'pending'
  });
  if (owner!==state.user?.id) return;
  toast(error?'Could not send a request. Check your network.':'Connection request sent.');
  if (!error) await loadPeers(owner);
}

export async function offerConnection(owner,question,answer) {
  const post=state.posts.find(p=>p.id===question && p.author_id===owner && p.accepted_reply_id===answer);
  const member=post?.post_replies?.find(r=>r.id===answer)?.author_id;
  if (!await eligible(owner,question,member)) return;
  const name=state.profilesMap[member]?.full_name;
  if (!name || document.querySelector('dialog[open]')) return;
  const dialog=document.getElementById('solution-connect');
  dialog.querySelector('h3').textContent='Connect with '+name+'?';
  dialog.querySelector('[data-send]').onclick=async()=>{
    dialog.close();
    await connectAfterSolution(owner,question,member);
  };
  dialog.showModal();
}
