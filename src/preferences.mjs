import { toast } from './ui.mjs';
import { state, options, supabase } from './core.mjs';

const modes = ['My Peers','Discover','Trending'];
const preferenceKey = () => 'peersetu:feed:' + (state.user?.id || 'guest');
function rememberFeed() {
  const {mode, interests, worldwide} = options;
  try { localStorage.setItem(preferenceKey(), JSON.stringify({mode, interests, worldwide})); }
  catch { toast('Preferences will last for this session only.'); }
}
function restoreFeed() {
  let prefs;
  try { prefs = JSON.parse(localStorage.getItem(preferenceKey())); } catch {}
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
