import { esc, timeAgo, avatarHTML, verifiedBadgeHTML, toast, fileToDataUrl, initialsFrom } from './ui.mjs';
import { activeVotes } from '../community.mjs?v=four';
import { supabase, state } from './core.mjs';
import { buildPeriodPickerHTML, wirePresentToggles, readPeriodFromElement } from './dates.mjs';
import { sortExperiencesByPeriod, limitWords } from './cv.mjs';
import { reactionIcons } from './reactions.mjs';
import { mountControls } from './controls.mjs';
import {postBody} from './preview.mjs';
import {displayHeadline,groupRoles,industryCode,industryLabel,fillIndustries} from './people.mjs';
import { profileLink } from './links.mjs';

export function initProfile({ reopenSetup, pickSubjects, loadLocalEducations, mountConnections, openShare, loadData, saveQualification, recordPage, saveLocalEducations, hydrateNetworkButtons, requireAuth }) {
  let publicTopics = [];
  let pendingAvatarDataUrl = '';
  let pendingAvatarFile = null;
  let removePhoto=false;
  const removeButton=document.getElementById('remove-photo');
  const hasPhoto=()=>Boolean(state.profile?.avatar_url || localStorage.getItem('peersetu_avatar_'+state.user?.id));
  removeButton.onclick=()=>{
    removePhoto=!removePhoto;
    document.getElementById('ed-avatar-file').value='';
    pendingAvatarFile=null;
    pendingAvatarDataUrl='';
    removeButton.textContent=removePhoto?'Undo photo removal':'Remove photo';
  };

  async function uploadAvatarIfNeeded(userId) {
    if (!pendingAvatarFile && !pendingAvatarDataUrl) return null;
    if (pendingAvatarFile) {
      const ext = (pendingAvatarFile.name.split('.').pop() || 'jpg').toLowerCase();
      const path = `${userId}/avatar-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from('avatars').upload(path, pendingAvatarFile, { upsert: true });
      if (!error) {
        const { data } = supabase.storage.from('avatars').getPublicUrl(path);
        if (data?.publicUrl) {
          localStorage.setItem(`peersetu_avatar_${userId}`, data.publicUrl);
          return data.publicUrl;
        }
      }
    }
    if (pendingAvatarDataUrl) {
      localStorage.setItem(`peersetu_avatar_${userId}`, pendingAvatarDataUrl);
    }
    return null;
  }

  function renderProfilePage() {
    const targetId = state.profileUserId || state.user?.id;
    const prof = state.profilesMap[targetId];
    const container = document.getElementById('profile-content');

    if (!prof) {
      container.innerHTML = `<div class="sec-card muted-center">Sign in or select a member to view a profile.</div>`;
      return;
    }

    const isSelf = state.user && state.user.id === prof.id;
    const userPosts = state.posts.filter(p => p.author_id === prof.id);
    const upvotedPosts = state.posts.filter(p => (p.post_upvotes || []).some(v => v.user_id === prof.id) ||
      activeVotes(p).some(v=>v.user_id===prof.id));
    const exps = sortExperiencesByPeriod(state.experiences.filter(e => e.profile_id === prof.id));
    const headline=displayHeadline(prof,exps);
    const edus = state.user ? state.educations.filter(e => e.profile_id === prof.id) : [];
    const drafts = isSelf ? loadLocalEducations(prof.id) : [];

    if (!isSelf && state.profileTab==='saved') state.profileTab='posts';
    const savedPosts = isSelf ? state.posts.filter(p=>p.savedBy===prof.id)
      .sort((a,b)=>Date.parse(b.post_bookmarks[0].saved_at)-Date.parse(a.post_bookmarks[0].saved_at)) : [];
    let activityHTML = '';
    if (state.profileTab === 'posts') {
      activityHTML = userPosts.length
        ? userPosts.map(p => `
          <div class="exp-item">
            <div class="exp-period">${esc(p.feed)}${p.feed==='General'?'':' • '+esc(p.tag)} • ${timeAgo(p.created_at)}</div>
            <div class="exp-role"><a style="color:inherit" href="#post-${esc(p.id)}">${esc(p.title)}</a></div>
            ${postBody(p.body)}
          </div>`).join('')
        : `<div class="muted-sm">No posts published yet.</div>`;
    } else {
      const saved = state.profileTab==='saved';
      const items = saved ? savedPosts : upvotedPosts;
      activityHTML = items.length
        ? items.map(p => `
          <div class="exp-item">
            <div class="exp-period">${esc(p.feed)} • ${esc(p.author?.full_name || 'Peer')}</div>
            <div class="exp-role"><a style="color:inherit" href="#post-${esc(p.id)}">${esc(p.title)}</a></div>
          </div>`).join('')
        : `<div class="muted-sm">${saved ? 'Use Save on a post to find it here later.' : 'No reactions yet.'}</div>`;
    }

    container.innerHTML = `
    <div class="profile-card">
      <div class="profile-banner"></div>
      <div class="profile-body">
        <div class="profile-header-row">
          <div id="profile-avatar-click" style="position:relative;display:inline-block;${isSelf ? 'cursor:pointer;' : ''}" ${isSelf ? 'title="Click to change photo"' : ''}>
            ${avatarHTML(prof, 'profile-avatar-lg')}
            ${isSelf ? `
              <span style="position:absolute;bottom:4px;right:4px;background:#0f172a;color:#fff;font-size:11px;padding:3px 6px;border-radius:999px;border:2px solid #fff;">✎</span>
            ` : ''}
          </div>
       <div class="profile-cta-row">
  <button class="btn-ghost btn-sm" id="share-profile">Share profile</button>
${isSelf ? `
  <button class="btn-ghost btn-sm" id="resume-setup">Profile setup & CV</button>
  <button class="btn-ghost btn-sm" id="btn-open-verify">${prof.verified_domain ? 'Update Work Domain' : 'Verify Work Domain'}</button>
  <button class="btn btn-sm" id="btn-open-edit-profile">Edit Profile</button>` : `
  <span id="profile-net-actions" data-target-id="${esc(prof.id)}" data-target-name="${esc(prof.full_name || 'Member')}" style="display:inline-flex;gap:6px;align-items:center;">
    <button class="btn btn-sm" id="btn-connect-user" disabled>Loading...</button>
    <button class="btn-ghost btn-sm" id="btn-follow-user" disabled>Follow</button>
    <button class="btn-ghost btn-sm" id="btn-msg-user" data-id="${esc(prof.id)}" data-name="${esc(prof.full_name || 'Member')}">Message</button>
  </span>`}
  ${isSelf ? '' : '<div data-member-controls></div>'}
</div>
        </div>
        <div class="profile-name">
          <span>${esc(prof.full_name)}</span>
          ${verifiedBadgeHTML(prof.verified_domain)}
        </div>
        ${headline ? `<div class="profile-headline">${esc(headline)}</div>` : ''}
        <div class="profile-meta">
          ${prof.location ? `<span>📍 ${esc(prof.location)}</span>` : ''}
          ${prof.credentials ? `<span>🎓 ${esc(prof.credentials)}</span>` : ''}
          ${prof.industry_code ? '<span>'+esc(industryLabel(prof.industry_code))+'</span>' : ''}
          <span>${userPosts.length} Posts</span>
        </div>
        ${(prof.public_subjects || []).map(s=>'<span class="pill">'+esc(s)+'</span>').join(' ')}
        <div data-recognition hidden></div>
        <div data-solvers hidden></div>
        ${prof.about ? `<div class="profile-about">${esc(prof.about)}</div>` : ''}
      </div>
    </div>

    <div class="sec-card">
      <div class="sec-hdr"><h3>Activity</h3></div>
      <div class="subtabs">
        <button class="subtab ${state.profileTab === 'posts' ? 'active' : ''}" data-ptab="posts">Posts (${userPosts.length})</button>
        ${isSelf ? `<button class="subtab ${state.profileTab==='saved'?'active':''}" data-ptab="saved">Saved Posts (${savedPosts.length})</button>` : ''}
        <button class="subtab ${state.profileTab === 'upvoted' ? 'active' : ''}" data-ptab="upvoted">Reacted to (${upvotedPosts.length})</button>
      </div>
      <div>${activityHTML}</div>
    </div>

    ${state.user ? '<section id="my-connections" class="sec-card"></section>' : ''}
    <div class="sec-card">
      <div class="sec-hdr">
        <h3>Experience & Roles</h3>
        ${isSelf ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">

            <button class="btn-ghost btn-sm" id="btn-open-exp">+ Add Role</button>
          </div>` : ''}
      </div>
      ${exps.length ? groupRoles(exps).map(company => `
        <section class="company-history">
          <div class="company-heading"><div><strong>${esc(company.name)}</strong>
            ${company.roles.length>1 && company.duration ? '<div class="exp-period">'+company.duration+'</div>':''}</div>
            ${isSelf ? '<button class="read-alert" data-add-role="'+esc(company.name)+'">+ Add role here</button>':''}
          </div>
          <div class="role-history">
          ${company.roles.map(e => `
        <div class="exp-item">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <div class="exp-role">${esc(e.role_title)}</div>

              <div class="exp-period">${esc(e.period)}${e.duration ? " · "+e.duration : ""}</div>
            </div>
            ${isSelf ? `
              <div style="display:flex;gap:10px;align-items:center;">
                <button class="link-del" data-action="edit-exp" data-id="${e.id}">Edit</button>
                <button class="link-del" data-action="del-exp" data-id="${e.id}">Remove</button>
              </div>` : ''}
          </div>
          ${e.summary ? `<div class="exp-sum">${esc(e.summary)}</div>` : ''}
        </div>`).join('')}</div></section>`).join('') : `<div class="muted-sm">${isSelf ? 'Add roles here or import experience and education in Profile setup.' : 'No experience entries added yet.'}</div>`}
    </div>

    <div class="sec-card">
      <div class="sec-hdr">
        <h3>Qualifications & Education</h3>
        ${isSelf ? `<button class="btn-ghost btn-sm" id="btn-add-edu">+ Add School / University</button>` : ''}
      </div>
      ${isSelf ? `
        <div id="edu-form-box" style="display:none;padding:10px;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:10px;background:#f8fafc;">
          <div class="cv-grid">
            <div class="fg" style="margin-bottom:0;">
              <label>School / University / Institute</label>
              <input id="edu-inst" placeholder="e.g., ICAI / University of Mumbai" />
            </div>
            <div class="fg" style="margin-bottom:0;">
              <label>Qualification / Degree</label>
              <input id="edu-deg" placeholder="e.g., Chartered Accountant, B.Com" />
            </div>
          </div>
          <div id="edu-dates" style="margin-top:8px;">${buildPeriodPickerHTML('edu', '', false)}</div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
            <button class="btn-ghost btn-sm" type="button" id="btn-cancel-edu">Cancel</button>
            <button class="btn btn-sm" type="button" id="btn-save-edu">Save Qualification</button>
          </div>
        </div>` : ''}
      ${drafts.map((draft, i) => `
        <div class="exp-item">
          <div class="exp-role">${esc(draft.degree)}</div>
          <div class="exp-org">${esc(draft.institution)} ${esc(draft.period || '')}</div>
          <p class="muted-sm">Browser copy · Saving to your profile makes this visible to signed-in members.</p>
          <button class="btn btn-sm" data-save-draft="${i}">Save to profile</button>
          <button class="link-del" data-discard-draft="${i}">Discard browser copy</button>
        </div>`).join('')}
      ${!state.user ? '<div class="muted-sm">Sign in to see qualifications.</div>'
          : state.educationError ? '<div class="muted-sm">Could not load qualifications. Please refresh.</div>'
          : edus.length ? edus.map(ed => `
        <div class="exp-item">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <div class="exp-role">${esc(ed.degree)}</div>
              <div class="exp-org">${esc(ed.institution)}</div>
              ${ed.period ? `<div class="exp-period">${esc(ed.period)}</div>` : ''}
            </div>
            ${isSelf ? `<div style="display:flex;gap:12px">
              <button class="read-alert" data-edit-edu="${esc(ed.id)}">Edit</button>
              <button class="link-del" data-action="del-edu" data-id="${esc(ed.id)}">Remove</button>
            </div>` : ''}
          </div>
        </div>`).join('') : `<div class="muted-sm">${isSelf ? 'Add your university, school, or professional qualifications.' : 'No qualifications listed yet.'}</div>`}
    </div>

  `;

    if (state.user) {
      const viewer = state.user.id;
      mountConnections(container.querySelector('#my-connections'), viewer, null, prof.id);
      mountControls(container.querySelector('[data-member-controls]'),prof,loadData);
      const summary = container.querySelector('[data-recognition]');
      supabase.from('community_recognition').select('supporters,practical,educational,insightful,solutions')
        .eq('member_id',prof.id).then(({data,error})=>{
          if (error || !data?.length || !summary.isConnected || state.user?.id!==viewer) return;
          const row = data[0];
          const supporters = Number(row.supporters);
          const solutions = Number(row.solutions);
          const totals = ['Practical','Educational','Insightful'].map(kind=>{
            const count = Number(row[kind.toLowerCase()]);
            return count ? `<span class="pill">${reactionIcons[kind]} ${kind} ${count}</span>` : '';
          }).join('');
          summary.innerHTML = `<strong>Community recognition</strong>
            ${supporters ? `<div>${supporters} unique supporter${supporters===1?'':'s'} on Technical posts</div>${totals}` : ''}
            ${solutions ? `<div>${solutions} accepted solution${solutions===1?'':'s'} in Q&amp;A</div>` : ''}`;
          summary.hidden = false;
        });
      const badges = container.querySelector('[data-solvers]');
      supabase.from('problem_solver_badges').select('subject').eq('member_id',prof.id)
        .order('subject').then(({data,error})=>{
          if (error || !data?.length || !badges.isConnected || state.user?.id!==viewer) return;
          badges.innerHTML = data.map(row=>`<span class="pill">Problem Solver · ${esc(row.subject)}</span>`).join(' ') +
            '<small>Answers accepted by at least 10 different people per subject.</small>';
          badges.hidden = false;
        });
    }
   if (isSelf) {
      document.getElementById('btn-open-edit-profile').onclick = () => {
        removePhoto=false;
        removeButton.hidden=!hasPhoto();
        removeButton.textContent='Remove photo';
        pendingAvatarFile = null;
        pendingAvatarDataUrl = '';
        document.getElementById('ed-name').value = prof.full_name || '';
        document.getElementById('ed-headline').value = displayHeadline(prof);
        document.getElementById('ed-location').value = prof.location || '';
        document.getElementById('ed-credentials').value = prof.credentials || '';
        document.getElementById('ed-about').value = prof.about || '';
        const industry = document.getElementById('ed-industry');
        fillIndustries(industry,state.profilesMap);
        industry.value=industryLabel(prof.industry_code);
        publicTopics = [...(prof.public_subjects || [])];
        pickSubjects('ed-subjects',publicTopics,'Public topics (optional, up to 5)');
        const photoInput = document.getElementById('ed-avatar-file');
        if (photoInput) photoInput.value = '';
        document.getElementById('profile-edit-modal').classList.add('open');
      };
  }
      document.getElementById('share-profile').onclick = () => openShare(profileLink(targetId,prof.full_name), 'Profile');
      const avatarWrap = document.getElementById('profile-avatar-click');
      if (isSelf && avatarWrap) {
        avatarWrap.setAttribute('role','button');
        avatarWrap.tabIndex=0;
        avatarWrap.setAttribute('aria-label','Edit profile photo');
        avatarWrap.onclick=()=>document.getElementById('btn-open-edit-profile').click();
        avatarWrap.onkeydown=e=>{
          if (e.key==='Enter' || e.key===' ') { e.preventDefault(); avatarWrap.click(); }
        };
      }
    const bindClick = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    if (isSelf) bindClick('resume-setup', reopenSetup);

    if(isSelf) container.querySelectorAll('[data-add-role]').forEach(button=>{
      button.onclick=()=>{
        document.getElementById('btn-open-exp').click();
        document.getElementById('exp-org').value=button.dataset.addRole;
        document.getElementById('exp-title').focus();
      };
    });
    bindClick('btn-open-exp', () => {
      state.editingExpId = null;
      document.getElementById('exp-title').value = '';
      document.getElementById('exp-org').value = '';
      document.getElementById('exp-period').value = '';
      document.getElementById('exp-summary').value = '';
      const mount = document.getElementById('exp-period-picker-mount');
      if (mount) {
        mount.innerHTML = buildPeriodPickerHTML('exp-edit', '', true);
        wirePresentToggles(mount, 'exp-edit');
      }
      document.getElementById('exp-modal').classList.add('open');
    });

    if (isSelf) {
      bindClick('resume-setup', reopenSetup);
      bindClick('remove-photo', async () => {
        if (state.user?.id!==prof.id || !confirm('Remove your profile photo and show initials instead?')) return;
        const {error}=await supabase.from('profiles').update({avatar_url:null}).eq('id',prof.id).select('id').single();
        if (error) return toast('Could not remove your photo.');
        localStorage.removeItem('peersetu_avatar_'+prof.id);
        pendingAvatarFile=null;
        pendingAvatarDataUrl='';
        await loadData();
      });
    }

    bindClick('btn-open-verify', () => {
      document.getElementById('ver-email').value = '';
      document.getElementById('ver-code').value = '';
      document.getElementById('ver-code-hint').style.display = 'none';
      document.getElementById('verify-modal').classList.add('open');
    });
    const eduBox = document.getElementById('edu-form-box');
    const btnAddEdu = document.getElementById('btn-add-edu');
    const btnSaveEdu = document.getElementById('btn-save-edu');
    let editingEducation = null;
    let initialDates = '';
    function openEducationForm(row) {
      if (btnSaveEdu.disabled) return;
      editingEducation = row;
      const institution = document.getElementById('edu-inst');
      institution.value = row?.institution || '';
      document.getElementById('edu-deg').value = row?.degree || '';
      document.getElementById('edu-dates').innerHTML = buildPeriodPickerHTML('edu', row?.period || '', false);
      initialDates = readPeriodFromElement(eduBox, 'edu');
      btnSaveEdu.textContent = row ? 'Save changes' : 'Save Qualification';
      eduBox.style.display = 'block';
      institution.focus();
      eduBox.scrollIntoView({ block: 'center' });
    }
    container.querySelectorAll('[data-edit-edu]').forEach(btn => {
      btn.onclick = () => {
        const row = edus.find(ed => ed.id === btn.dataset.editEdu);
        if (row && state.user?.id === prof.id) openEducationForm(row);
      };
    });
    if (btnAddEdu && eduBox) {
      btnAddEdu.onclick = () => openEducationForm(null);
    }

    const btnCancelEdu = document.getElementById('btn-cancel-edu');
    if (btnCancelEdu && eduBox) {
      btnCancelEdu.onclick = () => {
        eduBox.style.display = 'none';
      };
    }

    if (btnSaveEdu && eduBox) {
      btnSaveEdu.onclick = async () => {
        const institution = document.getElementById('edu-inst')?.value.trim() || '';
        const degree = document.getElementById('edu-deg')?.value.trim() || '';
        const dates = readPeriodFromElement(eduBox, 'edu');
        const period = editingEducation && dates === initialDates ? editingEducation.period : dates;
        if (!institution || !degree) return toast('Enter school/university and qualification.');

        await saveQualification(btnSaveEdu, prof.id, { institution, degree, period }, false, editingEducation?.id);
      };
    }

    container.querySelectorAll('[data-ptab]').forEach(btn => {
      btn.onclick = () => { state.profileTab = btn.dataset.ptab; recordPage(); renderProfilePage(); };
    });

  document.querySelectorAll('[data-action="edit-exp"]').forEach(btn => {
      btn.onclick = () => {
        const exp = exps.find(item => String(item.id) === String(btn.dataset.id));
        if (!exp) return;
        state.editingExpId = exp.id;
        document.getElementById('exp-title').value = exp.role_title || '';
        document.getElementById('exp-org').value = exp.organization || '';
        document.getElementById('exp-period').value = exp.period || '';
        document.getElementById('exp-summary').value = exp.summary || '';
        const mount = document.getElementById('exp-period-picker-mount');
        if (mount) {
          mount.innerHTML = buildPeriodPickerHTML('exp-edit', exp.period || '', true);
          wirePresentToggles(mount, 'exp-edit');
        }
        document.getElementById('exp-modal').classList.add('open');
      };
    });

    document.querySelectorAll('[data-action="del-exp"]').forEach(btn => {
      btn.onclick = async () => {
        await supabase.from('profile_experiences').delete().eq('id', btn.dataset.id);
        toast('Role removed.');
        await loadData();
      };
    });

    container.querySelectorAll('[data-save-draft]').forEach(btn => {
      btn.onclick = () => saveQualification(btn, prof.id, drafts[btn.dataset.saveDraft], true);
    });
    container.querySelectorAll('[data-discard-draft]').forEach(btn => {
      btn.onclick = () => {
        if (state.user?.id !== prof.id || !confirm('Discard this browser copy? This cannot be undone.')) return;
        const draft = drafts[btn.dataset.discardDraft];
        saveLocalEducations(prof.id, loadLocalEducations(prof.id).filter(d => d.id !== draft.id));
        renderProfilePage();
      };
    });
    document.querySelectorAll('[data-action="del-edu"]').forEach(btn => {
      btn.onclick = async () => {
        if (state.user?.id !== prof.id || !confirm('Remove this qualification from your profile?')) return;
        btn.disabled = true;
        const { data, error } = await supabase.from('profile_educations').delete()
          .eq('id', btn.dataset.id).eq('profile_id', prof.id).select('id');
        btn.disabled = false;
        if (error || !data?.length) return toast('Removal could not be confirmed. Please refresh.');
        toast('Qualification removed.');
        await loadData();
      };
    });
    hydrateNetworkButtons();
  }

  // Profile Edit, Photo Upload, Experience, CV & Domain Verification Events
  document.getElementById('ed-avatar-file')?.addEventListener('change', async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return toast('Photo must be under 2 MB.');
    removePhoto=false;
    removeButton.textContent='Remove photo';
    pendingAvatarFile = file;
    const preview = await fileToDataUrl(file);
    if (file===pendingAvatarFile) pendingAvatarDataUrl=preview;
  });

  document.getElementById('btn-close-profile-edit').onclick = () => document.getElementById('profile-edit-modal').classList.remove('open');
  document.getElementById('btn-save-profile').onclick = async () => {
    if (!requireAuth()) return;
    const full_name = document.getElementById('ed-name').value.trim();
    if (!full_name) return toast('Name cannot be empty.');
    const industry_code=industryCode(document.getElementById('ed-industry').value);
    if (industry_code===false) return toast('Enter a valid industry up to 60 characters.');
    const avatarUrl = await uploadAvatarIfNeeded(state.user.id);
    const updatePayload = {
      full_name,
      avatar_initials: initialsFrom(full_name),
      headline: document.getElementById('ed-headline').value.trim(),
      location: document.getElementById('ed-location').value.trim(),
      industry_code,
      public_subjects: publicTopics,
      credentials: document.getElementById('ed-credentials').value.trim(),
      about: limitWords(document.getElementById('ed-about').value.trim(), 50),
    };
    if (removePhoto) updatePayload.avatar_url=null;
    else if (avatarUrl) updatePayload.avatar_url = avatarUrl;

    const { error } = await supabase
      .from('profiles')
      .update(updatePayload)
      .eq('id', state.user.id);
    if (error && avatarUrl) {
      delete updatePayload.avatar_url;
      const retry = await supabase.from('profiles').update(updatePayload).eq('id', state.user.id);
      if (retry.error) return toast(retry.error.message);
    } else if (error) {
      return toast(error.message);
    }
    if (removePhoto) localStorage.removeItem('peersetu_avatar_'+state.user.id);
    pendingAvatarFile = null;
    pendingAvatarDataUrl = '';
    document.getElementById('profile-edit-modal').classList.remove('open');
    toast('Profile saved.');
    await loadData();
  };

  document.getElementById('btn-close-exp').onclick = () => {
    state.editingExpId = null;
    document.getElementById('exp-modal').classList.remove('open');
  };
  document.getElementById('btn-save-exp').onclick = async () => {
    if (!requireAuth()) return;
    const role_title = document.getElementById('exp-title').value.trim();
    const organization = document.getElementById('exp-org').value.trim();
    const mount = document.getElementById('exp-period-picker-mount');
    const period = (mount ? readPeriodFromElement(mount, 'exp-edit') : '') || document.getElementById('exp-period').value.trim();
    const summary = document.getElementById('exp-summary').value.trim();
    if (!role_title || !organization || !period) return toast('Enter role, organization, and period.');

    if (state.editingExpId) {
      const { error } = await supabase
        .from('profile_experiences')
        .update({ role_title, organization, period, summary })
        .eq('id', state.editingExpId)
        .eq('profile_id', state.user.id);
      if (error) return toast(error.message);
      state.editingExpId = null;
      document.getElementById('exp-modal').classList.remove('open');
      toast('Experience updated.');
      await loadData();
      return;
    }

    const { error } = await supabase
      .from('profile_experiences')
      .insert({ profile_id: state.user.id, role_title, organization, period, summary });
    if (error) return toast(error.message);
    document.getElementById('exp-modal').classList.remove('open');
    toast('Experience added.');
    await loadData();
  };

  document.getElementById('btn-close-verify').onclick = () => document.getElementById('verify-modal').classList.remove('open');
  document.getElementById('btn-send-code').onclick = async () => {
    if (!requireAuth()) return;
    const email = document.getElementById('ver-email').value.trim();
    if (!email.includes('@')) return toast('Enter a valid work email.');
    const { data, error } = await supabase.rpc('request_work_verification', { p_work_email: email });
    if (error) return toast(error.message);
    const hint = document.getElementById('ver-code-hint');
    hint.textContent = `Verification code generated: ${data} (enter below within 20 minutes)`;
    hint.style.display = 'block';
    document.getElementById('ver-code').value = data;
  };
  document.getElementById('btn-confirm-code').onclick = async () => {
    if (!requireAuth()) return;
    const code = document.getElementById('ver-code').value.trim();
    const { data: domain, error } = await supabase.rpc('confirm_work_verification', { p_code: code });
    if (error) return toast(error.message);
    document.getElementById('verify-modal').classList.remove('open');
    toast(`Domain @${domain} verified!`);
    await loadData();
  };


  return { renderProfilePage };
}
