import { initialsFrom, toast } from './ui.mjs';
import { state, communityEnabled, supabase, profileFields } from './core.mjs';
import { createOnboarding } from './onboarding.mjs';
import { syncAdmin } from './admin.mjs';
import { restoreFeed } from './preferences.mjs';

export function initAuth({ syncInbox, getMessenger, loadData, setView, pickSubjects }) {
  const setup = createOnboarding({loadData,pickSubjects});

  async function syncUser(session) {
    if (state.user?.id !== session?.user?.id) document.getElementById('search-panel').close();
    if (state.user?.id !== session?.user?.id) document.getElementById('my-connections')?.remove();
    state.user = session?.user ?? null;
    await syncAdmin(state.user?.id);
    if (communityEnabled) restoreFeed();
    syncInbox(state.user?.id);
    getMessenger().sync(state.user?.id);
    state.profile = null;
    if (state.user) {
      const { data } = await supabase.from('profiles').select(profileFields).eq('id', state.user.id).single();
      state.profile = data;
    }
    updateAuthUI();
    setup.resume(state.user?.id);
  }

  function updateAuthUI() {
    const pill = document.getElementById('user-pill');
    const btn = document.getElementById('btn-auth');
    if (state.user) {
      const name = state.profile?.full_name || state.user.email;
      pill.textContent = initialsFrom(name).slice(0,2);
      pill.setAttribute("aria-label", "View profile for " + name);
      pill.style.display = 'inline-block';
      btn.textContent = 'Sign Out';
    } else {
      pill.style.display = 'none';
      btn.textContent = 'Sign In';
    }
  }

  function requireAuth() {
    if (state.user) return true;
    openAuthModal('signin');
    toast('Please sign in first.');
    return false;
  }

  function openAuthModal(mode = 'signin') {
    state.authMode = mode;
    setup.close();
    document.getElementById('auth-title').textContent = mode==='signup' ? 'Join PeerSetu' : 'Sign in to PeerSetu';
    document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    document.getElementById('signup-fields').style.display = mode === 'signup' ? 'block' : 'none';
    document.getElementById('auth-modal').classList.add('open');
  }

  async function handleAuthSubmit() {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-pass').value;
    if (!email || password.length < 6) return toast('Enter a valid email and 6+ character password.');

    const btn = document.getElementById('btn-submit-auth');
    btn.disabled = true;

    if (state.authMode === 'signup') {
      const fullName = document.getElementById('auth-name').value.trim();
      if (!fullName) { btn.disabled = false; return toast('Please enter your full name.'); }

      const { data: authData, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName } }
      });
      btn.disabled = false;
      if (error) return toast(error.message);

      document.getElementById('auth-pass').value = '';
      document.getElementById('auth-modal').classList.remove('open');
      if (!authData?.session) {
        if (authData?.user?.id) setup.pending(authData.user.id);
        toast('Check your email to confirm your account, then sign in.');
        return;
      }
      setup.pending(authData.session.user.id);
      await syncUser(authData.session);
      await loadData();
      return;
    }

    const { data: authData, error } = await supabase.auth.signInWithPassword({ email, password });
  btn.disabled = false;
  if (error) return toast(error.message);

  if (authData?.session) {
    await syncUser(authData.session);
    await loadData();
  }

  document.getElementById('auth-pass').value = '';
  if (!setup.active()) document.getElementById('auth-modal').classList.remove('open');
    }

  document.getElementById('btn-auth').onclick = async () => {
    if (state.user) {
      await supabase.auth.signOut();
      setView('feed');
      toast('Signed out.');
    } else {
      openAuthModal('signin');
    }
  };

  document.querySelectorAll('.auth-tab').forEach(btn => {
    btn.onclick = () => openAuthModal(btn.dataset.mode);
  });

  document.getElementById('btn-close-auth').onclick = () => document.getElementById('auth-modal').classList.remove('open');
  document.getElementById('btn-submit-auth').onclick = handleAuthSubmit;

  return { requireAuth, updateAuthUI, openAuthModal, syncUser };
}
