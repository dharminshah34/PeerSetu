import {profilePath,resolveMember} from './links.mjs';
import { toast } from './ui.mjs';
import { kinds, questionStates } from '../community.mjs?v=four';
import { options, state, DESC, TAGS } from './core.mjs';

export function initNavigation({ render, checkAccess }) {
  const feedPaths = new Map([['Technical','technical'],['Q&A','qa'],['General','general']]);
  const profilePaths = new Map([['posts','posts'],['upvoted','reactions'],['saved','saved']]);
  const modePaths = new Map([['Discover','discover'],['My Peers','peers'],['Trending','trending']]);
  function fromPath(paths, value, fallback) {
    return [...paths].find(([,path])=>path===value)?.[0] ?? fallback;
  }
  function feedHash() {
    const params = new URLSearchParams();
    if (options.mode==='Trending' && options.worldwide) params.set('scope','global');
    if (options.interestsOnly) params.set('interests','only');
    if (options.filter) params.set('filter',options.filter);
    if (state.tag!=='All') params.set('tag',state.tag);
    return '#' + feedPaths.get(state.tab) + '/' + modePaths.get(options.mode) +
      (params.size ? '?' + params : '');
  }
  function recordPage(replace=false) {
    const hash = state.view==='profile'
      ? profilePath(state.profileUserId,state.profilesMap[state.profileUserId]?.full_name,profilePaths.get(state.profileTab))
      : feedHash();
    if (hash!==location.hash) history[replace?'replaceState':'pushState']({feed:feedHash()},'',hash);
  }
  function restorePage() {
    if (location.hash.startsWith('#post-')) return visitPost();
    const [path,query] = location.hash.slice(1).split('?');
    let [section,id,tab] = path.split('/');
    if (section==='people') {
      section='profile';
      id=resolveMember(id,state.profilesMap) || 'unavailable';
    }
    const profile = section==='profile' && /^[\w-]+$/.test(id||'');
    const previous = profile ? history.state?.feed : null;
    const [feed,mode] = previous ? previous.slice(1).split('?')[0].split('/') : [section,id];
    const params = new URLSearchParams(previous ? previous.split('?')[1] : query);
    state.tab = fromPath(feedPaths,feed,'Technical');
    if (!(state.tab in DESC)) state.tab = 'Technical';
    options.mode = fromPath(modePaths,mode,'Discover');
    if (!state.user && options.mode==='My Peers') options.mode='Discover';
    options.interestsOnly = params.get('interests')==='only' && options.interests.length>0;
    options.worldwide = params.get('scope')==='global';
    const filters = kinds[state.tab] || questionStates;
    if (state.tab==='Q&A' && params.get('filter')==='Active') params.set('filter','Awaiting Solution');
    options.filter = filters.includes(params.get('filter')) ? params.get('filter') : '';
    state.tag = (TAGS.includes(params.get('tag')) || state.posts.some(p=>p.tag && p.tag===params.get('tag'))) ? params.get('tag') : 'All';
    state.profileTab = fromPath(profilePaths,tab,'posts');
    setView(profile?'profile':'feed',profile?id:null,null,true);
  }

  function setView(view, targetUserId = null, linkedPost = null, restoring = false) {
    if (view==='profile' && !restoring) state.profileTab='posts';
    state.view = view;
    if (targetUserId) state.profileUserId = targetUserId;
    document.getElementById('feed-view').style.display = view === 'feed' ? 'grid' : 'none';
    document.getElementById('profile-view').style.display = view === 'profile' ? 'block' : 'none';
    document.getElementById('feed-tabs').style.display = view === 'feed' ? 'flex' : 'none';
    document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===state.tab));
    if (!restoring && !linkedPost) recordPage();
    document.title = (view==='profile' ? state.profilesMap[targetUserId]?.full_name || 'Profile' : state.tab) + ' · PeerSetu';
    render(linkedPost);
    if (!restoring && !linkedPost) window.scrollTo(0,0);
  }

  // Header & Navigation Events
  document.getElementById('brand-home').onclick = () => {
    options.filter = '';
    options.interestsOnly = false;
    state.tag = 'All';
    state.tab = 'Technical';
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === 'Technical'));
    setView('feed');
  };



  document.getElementById('user-pill').onclick = () => {
    if (!state.user) return;
    state.profileTab = 'posts';
    setView('profile', state.user.id);
  };

  document.querySelectorAll('.tab').forEach(btn => {
    btn.onclick = () => {
      state.tab = btn.dataset.tab;
      options.filter = '';
      options.interestsOnly = false;
      state.tag = 'All';
      document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      setView('feed');
    };
  });

  document.getElementById('tags').onclick = e => {
    const btn = e.target.closest('.tag-btn');
    if (!btn) return;
    state.tag = btn.dataset.tag;
    recordPage();
    render();
  };

  async function visitPost() {
    if (!location.hash.startsWith('#post-')) return;
    const hash = location.hash;
    const viewer = state.user?.id;
    await checkAccess(hash.slice(6));
    if (hash !== location.hash || viewer !== state.user?.id) return;
    const post = state.posts.find(p => String(p.id) === location.hash.slice(6));
    if (!post) return toast('This post is unavailable. You may need to sign in.');
    options.mode = 'Discover';
    state.tag = 'All';
    // A direct link must still open when the post is outside the reader's interests.
    options.filter = '';
    options.interestsOnly = false;
    state.tab = post.feed;
    document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===post.feed));
    setView('feed',null,post);
    const article = document.getElementById('post-' + post.id);
    article?.classList.add('shared');
    article?.scrollIntoView({block:'center'});
  }

  return { recordPage, visitPost, setView, restorePage };
}
