import { communityEnabled, supabase, recoveryLink, state } from './src/core.mjs';
import { createAccessCheck } from './src/post-access.mjs';
import { createEducation } from './src/education.mjs';
import { createFeed } from './src/feed.mjs';
import { initProfile } from './src/profile.mjs';
import { initAuth } from './src/auth.mjs?v=signup4';
import { createDataLoader } from './src/data.mjs';
import { initNavigation } from './src/navigation.mjs';
import { createNetwork } from './src/network.mjs';
import { initPosts } from './src/posts.mjs';
import { initInbox } from './src/inbox.mjs';
import { createSharing } from './src/share.mjs';
import { initSearch } from './src/search.mjs';
import { createMessenger } from './src/messenger.mjs';

// Connect features once. Deferred callbacks run only after startup completes.
const { recordPage, visitPost, setView, restorePage } = initNavigation({
  checkAccess: id => checkAccess(id),
  render: (...args) => render(...args)
});
const { mountConnections, hydrateNetworkButtons, refreshConnections } = createNetwork({
  reloadPosts: () => loadData(),
  disconnectPosts: id => discardPosts(new Set(state.posts
    .filter(p => p.author_id === id && p.audience === 'peers').map(p => String(p.id)))),
  getMessenger: () => messenger,
  setView,
  openAuthModal: (...args) => openAuthModal(...args),
  refreshAlerts: (...args) => refreshAlerts(...args)
});
const { syncInbox, refreshAlerts, showAlerts } = initInbox({
  visitPost,
  loadData:()=>loadData(),
  refreshConnections,
  hydrateNetworkButtons,
  getMessenger: () => messenger,
  setView
});
const messenger = createMessenger(supabase, {
  mountConnections,
  openAuthModal: (...args) => openAuthModal(...args),
  showAlerts,
  refreshAlerts,
  restorePage
});
const { loadData, discardPosts } = createDataLoader({
  updateAuthUI: (...args) => updateAuthUI(...args),
  render: (...args) => render(...args)
});
const checkAccess = createAccessCheck(state, supabase, ids => {
  discardPosts(ids);
  refreshAlerts();
});
const checkVisible = () => {
  if (!document.hidden && state.user) void checkAccess();
};
document.addEventListener('visibilitychange', checkVisible);
window.addEventListener('pageshow', e => { if (e.persisted) checkVisible(); });
window.setInterval(checkVisible, 60000);
const { loadLocalEducations, saveQualification, saveLocalEducations } = createEducation({
  loadData
});
const { requireAuth, updateAuthUI, openAuthModal, syncUser, reopenSetup, resetPassword } = initAuth({
  syncInbox,
  getMessenger: () => messenger,
  loadData,
  setView,
  pickSubjects: (...args)=>subjectPicker(...args)
});
const { openShare, sharePost } = createSharing({
  requireAuth,
  getMessenger: () => messenger
});
const { renderProfilePage } = initProfile({
  reopenSetup,
  pickSubjects: (...args)=>subjectPicker(...args),
  loadLocalEducations,
  mountConnections,
  openShare,
  loadData,
  saveQualification,
  recordPage,
  saveLocalEducations,
  hydrateNetworkButtons,
  requireAuth
});
const { render, subjectPicker } = createFeed({
  setView,
  requireAuth,
  recordPage,
  renderProfilePage,
  visitPost
});
initPosts({
  subjectPicker,
  requireAuth,
  loadData,
  setView,
  sharePost,
  recordPage
});
initSearch({
  visitPost,
  setView,
  requireAuth,
  getMessenger: () => messenger,
  refreshConnections,
  hydrateNetworkButtons,
  render
});

if (communityEnabled) {
  document.querySelector('[data-tab="Q&A"]').hidden = false;
  const option = document.querySelector('#in-feed option[value="Q&A"]');
  option.hidden = option.disabled = false;
}

const { data: { session } } = await supabase.auth.getSession();
if (recoveryLink) {
  history.replaceState(null,'',location.pathname);
  if (session) resetPassword();
  else openAuthModal('signin');
}
await syncUser(session);
await loadData();
if (location.hash) restorePage();
else recordPage(true);
window.addEventListener('hashchange', restorePage);

supabase.auth.onAuthStateChange((_event, newSession) => {
  // Run database reads after Supabase releases its sign-in lock.
  setTimeout(async () => {
    await syncUser(newSession);
    await loadData();
    // A guest's default feed URL must not replace the member's preferred view.
    if (_event==='SIGNED_IN' && newSession && state.view==='feed' &&
        /^#(?:technical|general|questions)\/discover$/.test(location.hash)) recordPage(true);
    restorePage();
  }, 0);
});
