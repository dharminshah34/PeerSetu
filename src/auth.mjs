import {validPassword} from './password.mjs';
import { initialsFrom, toast } from './ui.mjs';
import { state, communityEnabled, supabase, profileFields } from './core.mjs';
import { createOnboarding } from './onboarding.mjs';
import { syncAdmin } from './admin.mjs';
import { restoreFeed,flushPreferences } from './preferences.mjs';
export function initAuth({ syncInbox, getMessenger, loadData, setView, pickSubjects }) {
  const setup = createOnboarding({loadData,pickSubjects});
  const code=document.getElementById('signup-code');
  const resend=document.getElementById('resend-code');
  let address='', generation=0;
  function clearVerification() {
    generation++;
    address='';
    code.value='';
    code.parentElement.hidden=resend.hidden=true;
  }
  function showVerification(email) {
    address=email;
    state.authMode='verify';
    for (const id of ['auth-pass','auth-email']) document.getElementById(id).parentElement.hidden=true;
    for (const id of ['auth-mode-switch','signup-fields']) document.getElementById(id).style.display='none';
    for (const id of ['forgot-password','password-rule']) document.getElementById(id).hidden=true;
    document.getElementById('auth-title').textContent='Verify your email';
    document.getElementById('auth-status').textContent='Enter the six-digit code sent to '+email+'. Already registered? Go back and sign in.';
    document.getElementById('btn-submit-auth').textContent='Verify email';
    document.getElementById('btn-close-auth').textContent='Back';
    code.parentElement.hidden=resend.hidden=false;
    code.focus();
  }
  resend.onclick=async()=>{
    if (!address || resend.disabled) return;
    const id=generation, status=document.getElementById('auth-status');
    resend.disabled=true;
    try {
      const {error}=await supabase.auth.resend({type:'signup',email:address});
      if(id===generation) status.textContent=error?'Wait a minute before requesting another code.':'Check your inbox for the latest code.';
    } catch { if(id===generation) status.textContent='Could not send the code. Try again.'; }
    finally {resend.disabled=false;}
  };

  async function syncUser(session) {
    if (state.user?.id !== session?.user?.id) {
      state.posts=[];
      state.editingPostId=null;
      document.getElementById('search-panel').close();
      document.getElementById('solution-connect')?.close();
      document.getElementById('report-profile')?.close();
      document.getElementById('post-modal').classList.remove('open');
      for(const id of ['posts','profile-content','search-results','interests','suggestions'])
        document.getElementById(id)?.replaceChildren();
      for(const id of ['in-title','in-body'])document.getElementById(id).value='';
    }
    state.user = session?.user ?? null;
    const viewer=state.user?.id;
    await Promise.all([syncAdmin(viewer,loadData),communityEnabled && restoreFeed()]);
    if(viewer!==state.user?.id)return;
    syncInbox(state.user?.id);
    getMessenger().sync(state.user?.id);
    state.profile = null;
    if (state.user) {
      const { data } = await supabase.from('profiles').select(profileFields).eq('id', state.user.id).single();
      if(viewer!==state.user?.id)return;
      state.profile = data;
    }
    updateAuthUI();
    if (!state.user || state.authMode!=='reset') setup.resume(state.user?.id);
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
    clearVerification();
    const pass=document.getElementById('auth-pass');
    const signIn=mode==='signin', reset=mode==='reset', forgot=mode==='forgot';
    pass.value='';
    pass.autocomplete=signIn?'current-password':'new-password';
    pass.placeholder=signIn?'Enter your password':'Choose a new password';
    pass.parentElement.hidden=forgot;
    document.getElementById('auth-email').parentElement.hidden=reset;
    document.getElementById('auth-status').textContent='';
    document.getElementById('forgot-password').hidden=!signIn;
    document.getElementById('password-rule').hidden=signIn || forgot;
    document.getElementById('btn-submit-auth').textContent=forgot?'Email reset link':reset?'Save password':'Continue';
    document.getElementById('btn-close-auth').textContent=forgot?'Back':'Cancel';
    state.authMode = mode;
    setup.close();
    document.getElementById('auth-mode-switch').style.display=reset || forgot?'none':'flex';
    document.getElementById('auth-title').textContent = reset?'Choose a new password':forgot?'Reset your password':mode==='signup'?'Join PeerSetu':'Sign in to PeerSetu';
    document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    document.getElementById('signup-fields').style.display = mode === 'signup' ? 'block' : 'none';
    document.getElementById('auth-modal').classList.add('open');
  }

  async function handleAuthSubmit() {
    const email = document.getElementById('auth-email').value.trim();
    const password = document.getElementById('auth-pass').value;
    const mode=state.authMode;
    const status=document.getElementById('auth-status');
    status.textContent='';
    const id=generation;
    if (mode==='verify') {
      const token=code.value.trim();
      if (!/^\d{6}$/.test(token)) return status.textContent='Enter the six digits from your email.';
      const submit=document.getElementById('btn-submit-auth');
      if (submit.disabled || !address) return;
      submit.disabled=true;
      try {
        const {data,error}=await supabase.auth.verifyOtp({email:address,token,type:'email'});
        if (id!==generation) return;
        if (error || !data?.session) return status.textContent='Invalid or expired code. Try again or request a new code.';
        clearVerification();
        setup.pending(data.session.user.id);
        state.authMode='signin';
        document.getElementById('auth-modal').classList.remove('open');
        await syncUser(data.session);
        await loadData();
      } catch { if(id===generation) status.textContent='Connection failed. Please try again.'; }
      finally {submit.disabled=false;}
      return;
    }
    if (mode!=='reset' && (!email || !document.getElementById('auth-email').checkValidity())) return status.textContent='Enter a valid email address.';
    if (mode==='signin' && !password) return status.textContent='Enter your password.';
    if ((mode==='signup'||mode==='reset') && !validPassword(password)) return status.textContent=document.getElementById('password-rule').textContent;

    const btn = document.getElementById('btn-submit-auth');
    btn.disabled = true;
    if (mode==='forgot' || mode==='reset') {
      try {
        if (mode==='forgot') {
          const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:location.origin+location.pathname});
          if (mode===state.authMode) status.textContent=error?'Unable to send the link. Try again later.':'If an account exists, check your email for a password reset link.';
        } else {
          const {error}=await supabase.auth.updateUser({password});
          if (error) return status.textContent=error.message;
          document.getElementById('auth-pass').value='';
          state.authMode='signin';
          document.getElementById('auth-modal').classList.remove('open');
          toast('Password updated.');
        }
      } catch { status.textContent='Connection failed. Please try again.'; }
      finally { btn.disabled=false; }
      return;
    }

    if (state.authMode === 'signup') {
      const fullName = document.getElementById('auth-name').value.trim();
      if (!fullName) { btn.disabled = false; return toast('Please enter your full name.'); }

      let authData;
      try {
        const result=await supabase.auth.signUp({email,password,options:{data:{full_name:fullName}}});
        if (generation!==id) return;
        if (result.error) return status.textContent=result.error.message;
        authData=result.data;
      } catch {return status.textContent='Connection failed. Please try again.';}
      finally {btn.disabled=false;}
      document.getElementById('auth-pass').value='';
      if (!authData?.session) return showVerification(email);
      document.getElementById('auth-modal').classList.remove('open');
      setup.pending(authData.session.user.id);
      await syncUser(authData.session);
      await loadData();
      return;
    }

    const { data: authData, error } = await supabase.auth.signInWithPassword({ email, password });
  btn.disabled = false;
  if (error?.code==='email_not_confirmed' && generation===id) {
    document.getElementById('auth-pass').value='';
    showVerification(email);
    document.getElementById('auth-status').textContent='Your registration is incomplete. Enter the code from your email or request a new one.';
    return;
  }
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
      await Promise.race([flushPreferences(),new Promise(resolve=>setTimeout(resolve,1500))]);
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

  document.getElementById('forgot-password').onclick=()=>openAuthModal('forgot');
  document.getElementById('btn-close-auth').onclick = async () => {
    if (state.authMode==='verify') return openAuthModal('signup');
    if (state.authMode==='forgot') return openAuthModal('signin');
    clearVerification();
    const reset=state.authMode==='reset';
    state.authMode='signin';
    document.getElementById('auth-pass').value='';
    document.getElementById('auth-modal').classList.remove('open');
    if (reset) await supabase.auth.signOut({scope:'local'});
  };
  document.getElementById('auth-step-credentials').onsubmit = event=>{
    event.preventDefault();
    if(!document.getElementById('btn-submit-auth').disabled) return handleAuthSubmit();
  };

  return { requireAuth, updateAuthUI, openAuthModal, syncUser, reopenSetup:setup.reopen, resetPassword:()=>openAuthModal('reset') };
}
