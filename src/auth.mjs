import { initialsFrom, toast, fileToBase64, esc } from './ui.mjs';
import { state, communityEnabled, supabase, profileFields } from './core.mjs';
import { buildPeriodPickerHTML, wirePresentToggles } from './dates.mjs';
import { limitWords, collectOnboardRolesFromDOM, collectOnboardEducationsFromDOM } from './cv.mjs';
import { syncAdmin } from './admin.mjs';
import { restoreFeed } from './preferences.mjs';

export function initAuth({ syncInbox, getMessenger, loadData, setView, loadLocalEducations, saveLocalEducations }) {
  let onboardParsedCV = { profile: null, experiences: [], educations: [] };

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

  function showAuthStep(step) {
    const isCvStep = step === 'cv';
    document.getElementById('auth-mode-switch').style.display = isCvStep ? 'none' : 'flex';
    document.getElementById('auth-step-credentials').style.display = isCvStep ? 'none' : 'block';
    document.getElementById('auth-step-cv').style.display = isCvStep ? 'block' : 'none';
    document.getElementById('auth-title').textContent = isCvStep
      ? 'Step 2: Auto-Fill Profile from CV'
      : (state.authMode === 'signup' ? 'Join PeerSetu' : 'Sign in to PeerSetu');
  }

  function openAuthModal(mode = 'signin') {
    state.authMode = mode;
    showAuthStep('credentials');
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
      const headline = document.getElementById('auth-headline').value.trim() || 'Member • PeerSetu';
      if (!fullName) { btn.disabled = false; return toast('Please enter your full name.'); }

      const { data: authData, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName, headline } }
      });
      btn.disabled = false;
      if (error) return toast(error.message);

      if (authData?.session) {
        await syncUser(authData.session);
        await loadData();
      }
      document.getElementById('onboard-cv-file').value = '';
      document.getElementById('onboard-cv-status').textContent = '';
      document.getElementById('onboard-cv-preview').innerHTML = '';
      document.getElementById('btn-apply-onboard-cv').disabled = true;
      document.getElementById('auth-modal').classList.add('open');
      showAuthStep('cv');
      toast('Account created! Optionally upload your CV below.');
      return;
    }

  const { data: authData, error } = await supabase.auth.signInWithPassword({ email, password });
  btn.disabled = false;
  if (error) return toast(error.message);

  if (authData?.session) {
    await syncUser(authData.session);
    await loadData();
  }

  document.getElementById('auth-modal')?.classList.remove('open');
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

  document.getElementById('btn-skip-onboard-cv').onclick = () => {
    showAuthStep('credentials');
    document.getElementById('auth-modal').classList.remove('open');
    toast('Welcome to PeerSetu!');
  };

  document.getElementById('onboard-cv-file').onchange = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      return toast('Please upload a PDF file.');
    }
    if (file.size > 5 * 1024 * 1024) {
      return toast('PDF must be under 5 MB.');
    }

    const statusEl = document.getElementById('onboard-cv-status');
    const previewEl = document.getElementById('onboard-cv-preview');
    const saveBtn = document.getElementById('btn-apply-onboard-cv');
    statusEl.textContent = 'AI is analyzing your CV...';
    saveBtn.disabled = true;

    try {
      const pdfBase64 = await fileToBase64(file);
      const { data, error } = await supabase.functions.invoke('parse-cv', {
        body: { pdfBase64 }
      });
      if (error) throw new Error(error.message);
      if (data?.error) throw new Error(data.error);

      onboardParsedCV = {
        profile: data?.profile || {},
        experiences: Array.isArray(data?.experiences) ? data.experiences : [],
        educations: Array.isArray(data?.educations) ? data.educations : []
      };

      const p = onboardParsedCV.profile;
      previewEl.style.maxHeight = '380px';
      previewEl.style.overflowY = 'auto';
      previewEl.innerHTML = `
      <div class="cv-item">
        <div class="cv-item-top"><span>AI Extracted Profile Details</span></div>
        <div class="fg"><label>Headline</label><input id="ob-headline" value="${esc(p.headline || '')}" /></div>
        <div class="cv-grid">
          <div class="fg" style="margin-bottom:0;"><label>Location</label><input id="ob-location" value="${esc(p.location || '')}" /></div>
          <div class="fg" style="margin-bottom:0;"><label>Credentials / Qualifications</label><input id="ob-credentials" value="${esc(p.credentials || '')}" /></div>
        </div>
        <div class="fg" style="margin-top:8px;margin-bottom:0;"><label>About</label><textarea id="ob-about" rows="2">${esc(p.about || '', 50)}</textarea></div>
      </div>
      <div class="muted-xs" style="margin-top:8px;">
        Edit any extracted company, role, period, or summary below (${onboardParsedCV.experiences.length} role(s) found):
      </div>
      ${onboardParsedCV.experiences.map((exp, idx) => `
        <div class="cv-item ob-exp-item" style="margin-top:8px;">
          <div class="cv-item-top"><span>Role #${idx + 1}</span></div>
          <div class="cv-grid">
            <div class="fg" style="margin-bottom:0;">
              <label>Company / Organization</label>
              <input class="ob-exp-org" value="${esc(exp.organization || '')}" placeholder="e.g., Netflix" />
            </div>
            <div class="fg" style="margin-bottom:0;">
              <label>Profile / Role</label>
              <textarea class="ob-exp-role" rows="2" style="resize:vertical;min-height:42px;" placeholder="e.g., Senior Financial Accountant">${esc(exp.role_title || '')}</textarea>
            </div>
          </div>
          <div class="fg" style="margin-top:8px;margin-bottom:8px;">
            <label>Period</label>
            ${buildPeriodPickerHTML('ob-exp', exp.period || '', true)}
          </div>
          <div class="fg" style="margin-bottom:0;">
            <label>Summary (optional — drag bottom edge to expand)</label>
            <textarea class="ob-exp-summary" rows="3" style="resize:vertical;min-height:64px;" placeholder="Key responsibilities or highlights...">${esc(exp.summary || '')}</textarea>
          </div>
        </div>
      `).join('')}
      <div class="muted-xs" style="margin-top:10px;">School / University / Qualifications (optional):</div>
      <div class="cv-item ob-edu-item" style="margin-top:6px;">
        <div class="cv-grid">
          <div class="fg" style="margin-bottom:0;">
            <label>School / University</label>
            <input class="ob-edu-inst" value="${esc(onboardParsedCV.educations[0]?.institution || '')}" placeholder="e.g., ICAI / University of Mumbai" />
          </div>
          <div class="fg" style="margin-bottom:0;">
            <label>Degree / Qualification</label>
            <input class="ob-edu-deg" value="${esc(onboardParsedCV.educations[0]?.degree || '')}" placeholder="e.g., Chartered Accountant" />
          </div>
        </div>
        <div style="margin-top:8px;">${buildPeriodPickerHTML('ob-edu', onboardParsedCV.educations[0]?.period || '', false)}</div>
      </div>
    `;
      wirePresentToggles(previewEl, 'ob-exp');
      saveBtn.disabled = false;
      statusEl.textContent = 'Review or edit your AI-extracted details below and click Save CV to Profile.';
    } catch (err) {
      statusEl.textContent = 'Could not read CV automatically—you can skip and update from your Profile page.';
      toast('CV parse error: ' + err.message);
    }
  };

  document.getElementById('btn-apply-onboard-cv').onclick = async () => {
    if (!state.user) return toast('Please sign in first.');
    const btn = document.getElementById('btn-apply-onboard-cv');
    btn.disabled = true;

    const profileUpdate = {
      headline: document.getElementById('ob-headline')?.value.trim() || state.profile?.headline || 'Member • PeerSetu',
      location: document.getElementById('ob-location')?.value.trim() || state.profile?.location || '',
      credentials: document.getElementById('ob-credentials')?.value.trim() || state.profile?.credentials || '',
      about: limitWords(document.getElementById('ob-about')?.value.trim() || state.profile?.about || '', 50),
    };

    const { error: profErr } = await supabase
      .from('profiles')
      .update(profileUpdate)
      .eq('id', state.user.id);

    if (profErr) {
      btn.disabled = false;
      return toast(profErr.message);
    }

    const editedRoles = collectOnboardRolesFromDOM();
    const validRoles = (editedRoles.length ? editedRoles : (onboardParsedCV.experiences || []))
      .filter(r => r.organization && r.role_title && r.period);
    if (validRoles.length) {
      const { error: expErr } = await supabase
        .from('profile_experiences')
        .insert(validRoles.map(r => ({
          profile_id: state.user.id,
          organization: r.organization,
          role_title: r.role_title,
          period: r.period,
          summary: r.summary || ''
        })));
      if (expErr) {
        btn.disabled = false;
        return toast(expErr.message);
      }
    }

    const obEdus = collectOnboardEducationsFromDOM();
    let educationNotice = '';
    if (obEdus.length) {
      const { error: eduErr } = await supabase
        .from('profile_educations')
        .insert(obEdus.map(ed => ({ profile_id: state.user.id, ...ed })));
      if (eduErr) {
        educationNotice = 'Qualifications saved only in this browser. Open your profile to retry.';
        const existing = loadLocalEducations(state.user.id);
        saveLocalEducations(state.user.id, [...obEdus.map((ed, i) => ({ id: `${Date.now()}-${i}`, ...ed })), ...existing]);
      }
    }

    btn.disabled = false;
    showAuthStep('credentials');
    document.getElementById('auth-modal').classList.remove('open');
    toast(educationNotice || 'Profile and CV experience updated!');
    await loadData();
  };

  return { requireAuth, updateAuthUI, openAuthModal, syncUser };
}
