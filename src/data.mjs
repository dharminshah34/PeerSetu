import {companyLibrary} from './people.mjs';
import { toast, weekStartISO } from './ui.mjs';
import { state, supabase, communityEnabled, DESC, profileFields } from './core.mjs';
import { loadPeers } from './preferences.mjs';

export function createDataLoader({ updateAuthUI, render }) {
  let generation = 0;
  async function loadData() {
    const request = ++generation;
    const ownerId = state.user?.id;
    const [postsRes, profilesRes, expRes, eduRes, participation, controls, badges] = await Promise.all([
      supabase
        .from('posts')
        .select(`
        id, author_id, audience, feed, tag, title, body, moved_from_tech, created_at,
        ${communityEnabled ? 'subjects, accepted_reply_id, peer_reactions:post_reactions(user_id,kind),' : ''}
        author:profiles!posts_author_id_fkey(id, full_name, headline, avatar_initials, verified_domain),
        post_upvotes(user_id),
        post_reports(post_id),
        post_bookmarks(saved_at),
        post_replies(
          id, body, author_id, created_at,
          author:profiles!post_replies_author_id_fkey(id, full_name, verified_domain)
        )
      `)
        .in('feed', Object.keys(DESC))
        .order('created_at', { ascending: false }),
      supabase.from('profiles').select(profileFields),
      supabase.from('profile_experiences').select('*').order('created_at', { ascending: false }),
      state.user ? supabase.from('profile_educations').select('id,profile_id,institution,degree,period')
        .order('created_at', { ascending: false }) : { data: [] },
      ownerId ? supabase.from('discover_participation').select('post_id,participants') : { data: [] },
      ownerId ? supabase.from('member_controls').select('target_id,kind,label').eq('owner_id',ownerId) : {data:[]},
      supabase.from('profile_badges').select('member_id,gold,work_domain,work_state,employer,designation,expires_at'),
      communityEnabled && loadPeers(ownerId)
    ]);
    if (request !== generation || ownerId !== state.user?.id) return;

    if (postsRes.error) {
      state.posts=[];
      render();
      toast('Database error: ' + postsRes.error.message);
      return;
    }

    state.badges=new Map((badges.data||[]).map(b=>[b.member_id,b]));
    state.controls = controls.error ? null : controls.data || [];
    state.muted = new Set((state.controls || []).filter(c=>c.kind==='mute').map(c=>c.target_id));
    if (controls.error) toast('Could not load muted and blocked members. Refresh to try again.');
    const counts = new Map((participation.data || []).map(r=>[r.post_id,Number(r.participants)]));
    state.posts = (postsRes.data || []).filter(p=>!p.post_reports?.length).map(p=>({
      ...p, participants:counts.get(p.id), savedBy:p.post_bookmarks?.length ? ownerId : null
    }));
    state.profilesMap = Object.fromEntries((profilesRes.data || []).map(p => [p.id, p]));
    if (state.user && state.profilesMap[state.user.id]) {
      state.profile = state.profilesMap[state.user.id];
      updateAuthUI();
    }
    state.experiences = expRes.data || [];

    const library=document.getElementById('company-options');
    library?.replaceChildren(...[...companyLibrary(state.experiences).values()].sort().map(name=>new Option(name,name)));
    state.educationError = Boolean(eduRes.error);
    state.educations = state.user ? (eduRes.data || []) : [];

    if (state.user) {
      const monday = weekStartISO();
      state.techUsedThisWeek = state.posts.filter(
        p => p.author_id === state.user.id && (p.feed === 'Technical' || p.moved_from_tech) && p.created_at >= monday
      ).length;
    } else {
      state.techUsedThisWeek = 0;
    }

    render();
  }

  function discardPosts(ids) {
    ++generation;
    state.posts = state.posts.filter(p => !ids.has(String(p.id)));
    document.getElementById('search-panel')?.close();
    document.querySelectorAll('#alerts-list .alert-title').forEach(el => el.remove());
    for (const id of ['posts','profile-content','search-results'])
      document.getElementById(id)?.replaceChildren();
    render();
  }
  return { loadData, discardPosts };
}
