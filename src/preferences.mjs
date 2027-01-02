import { toast } from './ui.mjs';
import { state, options, supabase } from './core.mjs';

import {createPreferenceStore,modes} from './preference-store.mjs';
const store=createPreferenceStore({db:supabase,storage:()=>localStorage,
  notify:(uid,message)=>{if(uid===state.user?.id)toast(message);}});
export const flushPreferences=store.flush;
export const personal={hidden:new Set(),dismissed:new Set(),reminders:false};
let owner,restoring;
export function rememberPersonal(name,uid){
  if(!uid||uid!==state.user?.id)return;
  return store.save(uid,{[name]:name==='reminders'?personal.reminders:[...personal[name]]});
}
function rememberFeed(field='interests') {
  return store.save(state.user?.id,field==='mode'?{mode:options.mode,worldwide:options.worldwide}:{interests:options.interests});
}
function restoreFeed() {
  const uid=state.user?.id;
  // Duplicate sign-in events and token refreshes must not reset a live picker.
  if(restoring && owner===uid)return restoring;
  owner=uid;
  restoring=loadFeed(uid);
  return restoring;
}
async function loadFeed(uid) {
  personal.hidden=new Set();
  personal.dismissed=new Set();
  personal.reminders=false;
  options.interests=[];
  options.peers.clear();
  const prefs=await store.load(uid);
  if(uid!==state.user?.id||owner!==uid)return;
  personal.hidden=new Set(prefs.hidden);
  personal.dismissed=new Set(prefs.dismissed);
  personal.reminders=!!prefs.reminders;
  options.mode = modes.includes(prefs?.mode) ? prefs.mode : 'Discover';
  options.interests = Array.isArray(prefs?.interests) ? prefs.interests : [];
  options.worldwide = !!prefs?.worldwide;
  options.filter = '';
  options.interestsOnly = false;
  options.peers.clear();
}
async function loadPeers(uid) {
  if (!uid) return;
  const [friends, follows, mutual] = await Promise.all([
    supabase.from('connections').select('requester_id,receiver_id,status')
      .or(`requester_id.eq.${uid},receiver_id.eq.${uid}`),
    supabase.from('follows').select('following_id').eq('follower_id',uid),
    supabase.rpc('peersetu_mutual_counts')
  ]);
  if (state.user?.id !== uid) return;
  const other = x=>x.requester_id===uid ? x.receiver_id : x.requester_id;
  options.network = friends.error || follows.error ? null :
    {owner:uid, mutual:new Map((mutual?.data || []).map(r=>[r.member_id,Number(r.shared_count)])), excluded:new Set((friends.data || []).map(other))};
  const ids = (friends.data || []).filter(x=>x.status==='accepted').map(other);
  options.peers = new Set([...ids,...(follows.data || []).map(x=>x.following_id)]);
  if (friends.error || follows.error) toast('Some connections could not be loaded.');
}

export { modes, rememberFeed, loadPeers, restoreFeed };
