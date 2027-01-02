import { esc, timeAgo, avatarHTML, verifiedBadgeHTML, toast, fileToDataUrl, initialsFrom } from './ui.mjs';
import { activeVotes } from '../community.mjs?v=four';
import { supabase, state } from './core.mjs';
import { buildPeriodPickerHTML, wirePresentToggles, readPeriodFromElement, parsePeriodString } from './dates.mjs';
import {verifiedWork} from './ui.mjs';
import { sortExperiencesByPeriod, limitWords } from './cv.mjs';
import { mountControls } from './controls.mjs';
import {displayHeadline,groupRoles,industryCode,industryLabel,fillIndustries,possibleDuplicate} from './people.mjs';
import { profileLink } from './links.mjs';
import {removeCompany} from './remove-company.mjs';

export function initProfile({ reopenSetup, pickSubjects, loadLocalEducations, mountConnections, openShare, loadData, saveQualification, recordPage, saveLocalEducations, hydrateNetworkButtons, requireAuth }) {
  let publicTopics = [];
  const photo=document.getElementById('photo-editor');
  const fileInput=document.getElementById('ed-avatar-file');
  const preview=document.getElementById('photo-preview');
  const remove=document.getElementById('remove-photo');
  const save=document.getElementById('save-photo');
  const notice=photo.querySelector('[role=status]');
  let editing,removing;
  function showPhoto(prof){
    editing=prof;
    removing=false;
    fileInput.value='';
    notice.textContent='';
    remove.hidden=!(prof.avatar_url || localStorage.getItem('peersetu_avatar_'+prof.id));
    remove.textContent='Remove photo';
    preview.innerHTML=avatarHTML(prof,'photo-circle');
    photo.showModal();
  }
  document.getElementById('cancel-photo').onclick=()=>photo.close();
  remove.onclick=()=>{
    removing=!removing;
    fileInput.value='';
    notice.textContent='';
    remove.textContent=removing?'Undo removal':'Remove photo';
    preview.innerHTML=avatarHTML(removing?{full_name:editing.full_name}:editing,'photo-circle');
  };
  const types={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'};
  fileInput.onchange=async()=>{
    const file=fileInput.files[0];
    if(!file)return;
    removing=false;
    remove.textContent='Remove photo';
    notice.textContent='';
    preview.innerHTML=avatarHTML(editing,'photo-circle');
    if(!Object.hasOwn(types,file.type)||file.size>2097152){
      fileInput.value='';
      notice.textContent='Choose a JPG, PNG or WebP up to 2 MB.';
      return;
    }
    const url=await fileToDataUrl(file);
    if(fileInput.files[0]===file)preview.innerHTML=avatarHTML({avatar_url:url},'photo-circle');
  };
  photo.oncancel=e=>{if(save.disabled)e.preventDefault();};
  save.onclick=async()=>{
    const id=editing.id,file=fileInput.files[0];
    if(state.user?.id!==id)return;
    if(!file&&!removing)return notice.textContent='Choose a photo first.';
    save.disabled=remove.disabled=fileInput.disabled=document.getElementById('cancel-photo').disabled=true;
    notice.textContent='Saving…';
    try{
      let avatar_url=null;
      if(file){
        const path=id+'/avatar-'+Date.now()+'.'+types[file.type];
        const bucket=supabase.storage.from('avatars');
        const {error}=await bucket.upload(path,file);
        if(error)throw error;
        avatar_url=bucket.getPublicUrl(path).data.publicUrl;
      }
      const {error}=await supabase.from('profiles').update({avatar_url}).eq('id',id).select('id').single();
      if(error)throw error;
      localStorage.removeItem('peersetu_avatar_'+id);
      photo.close();
      await loadData();
    }catch{notice.textContent='Could not save your photo. Please try again.';}
    finally{save.disabled=remove.disabled=fileInput.disabled=document.getElementById('cancel-photo').disabled=false;}
  };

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
    const companies=groupRoles(exps);
    const headline=displayHeadline(prof);
    const badge=state.badges?.get(prof.id);
    const verified=verifiedWork(badge);
    const jobs=exps.filter(e=>parsePeriodString(e.period).isPresent);
    const edus = state.user ? state.educations.filter(e => e.profile_id === prof.id) : [];
    const drafts = isSelf ? loadLocalEducations(prof.id) : [];

    if (!isSelf && state.profileTab==='saved') state.profileTab='posts';
    const savedPosts = isSelf ? state.posts.filter(p=>p.savedBy===prof.id)
      .sort((a,b)=>Date.parse(b.post_bookmarks[0].saved_at)-Date.parse(a.post_bookmarks[0].saved_at)) : [];
    const ownPosts = state.profileTab==='posts';
    const saved = state.profileTab==='saved';
    const previousFilter = container.querySelector('.activity-filter');
    const activityGroups = {posts:userPosts, saved:savedPosts, upvoted:upvotedPosts};
    const empty = ownPosts ? 'No posts published yet.' : saved ? 'Use Save on a post to find it here later.' : 'No reactions yet.';
    const previewSize = 2;
    function activityRow(p) {
      const detail = ownPosts ? (p.feed==='General' ? '' : p.tag) : p.author?.full_name || 'Peer';
      return `<a class="activity-row" href="#post-${esc(p.id)}">
        <span class="activity-meta"><b>${esc(p.feed)}</b>
          ${p.audience==='peers'?'<strong>Accepted connections only</strong>':''}
          <span>${esc(detail || '')}</span><time>${timeAgo(p.created_at)}</time>
        </span>
        <strong class="activity-title">${esc(p.title)}</strong>
        <span class="activity-excerpt">${esc((p.body || '').replace(/\s+/g,' ').trim().slice(0,300))}</span>
      </a>`;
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
  ${verified&&!badge.gold?'<button class="btn-ghost btn-sm" id="apply-badge">Apply for gold badge</button>':''}
  <button class="btn-ghost btn-sm" id="btn-open-verify">${verified?'Renew work verification':badge?.work_state==='pending'?'Employer review pending':badge?.work_state==='declined'?'Domain declined · Retry':'Verify work email for gold eligibility'}</button>
  <button class="btn btn-sm" id="btn-open-edit-profile">Edit Profile</button>` : `
  <span id="profile-net-actions" data-target-id="${esc(prof.id)}" data-target-name="${esc(prof.full_name || 'Member')}" style="display:inline-flex;gap:6px;align-items:center;">
    <button class="btn btn-sm" id="btn-connect-user" disabled>Loading...</button>
    <button class="btn-ghost btn-sm" id="btn-follow-user" disabled>Follow</button>
    <button class="btn-ghost btn-sm" id="btn-msg-user" data-id="${esc(prof.id)}" data-name="${esc(prof.full_name || 'Member')}">Message</button>
  </span>`}
  ${isSelf ? '' : '<div data-member-controls></div>'}
  ${state.user && !isSelf ? '<button class="btn-ghost btn-sm" data-report-profile>Report profile</button>' : ''}
</div>
        </div>
        <div class="profile-name">
          <span>${esc(prof.full_name)}</span>
          ${verifiedBadgeHTML(state.badges?.get(prof.id))}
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

    <div class="sec-card profile-activity">
      <div class="sec-hdr"><h3>Activity</h3>
        <select class="activity-filter" data-profile="${esc(prof.id)}" aria-label="Filter activity by section">
          <option value="">All sections</option>
          <option>Technical</option><option>Q&amp;A</option><option>General</option>
        </select>
      </div>
      <div class="subtabs">
        <button class="subtab ${state.profileTab === 'posts' ? 'active' : ''}" data-ptab="posts">Posts (${userPosts.length})</button>
        ${isSelf ? `<button class="subtab ${state.profileTab==='saved'?'active':''}" data-ptab="saved">Saved Posts (${savedPosts.length})</button>` : ''}
        <button class="subtab ${state.profileTab === 'upvoted' ? 'active' : ''}" data-ptab="upvoted">Reacted to (${upvotedPosts.length})</button>
      </div>
      <div id="activity-list" aria-live="polite"></div>
      <button class="activity-toggle" aria-controls="activity-list" aria-expanded="false" hidden>More activity</button>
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
      ${exps.length ? companies.map((company,index) => `
        <section class="company-history">
          <div class="company-heading"><div><strong>${esc(company.name)}</strong>
            ${company.roles.length>1 && company.duration ? '<div class="exp-period">'+company.duration+'</div>':''}</div>
            ${isSelf ? `<div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
              <button class="read-alert" data-add-role="${esc(company.name)}">+ Add role here</button>
              <button type="button" class="link-del" data-remove-company="${index}">Remove company</button>
            </div>`:''}
          </div>
          <div class="role-history">
          ${company.roles.map(e => `
        <div class="exp-item">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <div class="exp-role">${esc(e.role_title)}</div>
              ${isSelf&&exps.some(x=>x.id!==e.id&&possibleDuplicate(x,e))?'<small>Possible duplicate · Compare both roles before removing one.</small>':''}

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
      const report = container.querySelector('[data-report-profile]');
      if (report) report.onclick = () => {
        if (viewer!==state.user?.id) return;
        const dialog = document.getElementById('report-profile');
        const form = dialog.querySelector('form');
        const submit = form.querySelector('[type=submit]');
        const status = form.querySelector('[role=status]');
        form.reset();
        status.textContent='';
        form.querySelector('h3').textContent='Report '+(prof.full_name || 'profile');
        form.querySelector('[type=button]').onclick=()=>dialog.close();
        dialog.onclose=()=>{form.reset();form.onsubmit=null;};
        form.onsubmit=async function send(event) {
          event.preventDefault();
          if (submit.disabled || viewer!==state.user?.id) return;
          submit.disabled=true;
          try {
            const {error}=await supabase.from('profile_reports').insert({
              target_id:prof.id,reason:form.elements.reason.value,details:form.elements.details.value.trim()
            });
            if (viewer!==state.user?.id || form.onsubmit!==send || !dialog.open) return;
            if (error && error.code!=='23505') {
              status.textContent='Could not submit this report. Please try again.';
              return;
            }
            dialog.close();
            toast(error?'A report from you is already under review.':'Profile reported for review.');
          } finally {submit.disabled=false;}
        };
        dialog.showModal();
      };
      const summary = container.querySelector('[data-recognition]');
      supabase.from('community_recognition').select('supporters,practical,educational,insightful,solutions')
        .eq('member_id',prof.id).then(({data,error})=>{
          if (error || !data?.length || !summary.isConnected || state.user?.id!==viewer) return;
          const row = data[0];
          const supporters = Number(row.supporters);
          const solutions = Number(row.solutions);
          if (!supporters && !solutions) return;
          const totals = ['Practical','Educational','Insightful'].map(kind=>{
            const count = Number(row[kind.toLowerCase()]);
            return count ? `<span>${kind} <b>${count}</b></span>` : '';
          }).join('');
          summary.innerHTML = `<h3>Community recognition</h3>
            <div class="recognition-stats">
              ${supporters ? `<div><strong>${supporters}</strong><div>Unique supporter${supporters===1?'':'s'}<small>Technical posts</small></div></div>` : ''}
              ${solutions ? `<div><strong>${solutions}</strong><div>Accepted solution${solutions===1?'':'s'}<small>Community Q&amp;A</small></div></div>` : ''}
            </div>
            ${supporters && totals ? '<div class="recognition-counts">'+totals+'</div>' : ''}`;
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
        document.getElementById('profile-edit-modal').classList.add('open');
      };
  }
      document.getElementById('share-profile').onclick = () => openShare(profileLink(targetId,prof.full_name), 'Profile');
      const avatarWrap = document.getElementById('profile-avatar-click');
      if (isSelf && avatarWrap) {
        avatarWrap.setAttribute('role','button');
        avatarWrap.tabIndex=0;
        avatarWrap.setAttribute('aria-label','Edit profile photo');
        avatarWrap.onclick=()=>showPhoto(prof);
        avatarWrap.onkeydown=e=>{
          if (e.key==='Enter' || e.key===' ') { e.preventDefault(); avatarWrap.click(); }
        };
      }
    const bindClick = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };
    if (isSelf) bindClick('resume-setup', reopenSetup);

    if(isSelf) container.querySelectorAll('[data-remove-company]').forEach(button=>{
      button.onclick=async()=>{
        if(state.user?.id!==prof.id || button.disabled)return;
        button.disabled=true;
        try {
          const message=await removeCompany(supabase,prof.id,companies[button.dataset.removeCompany],text=>confirm(text));
          if(message && state.user?.id===prof.id){
            toast(message);
            await loadData();
          }
        } catch {toast('Could not confirm removal. Refresh your profile to check.');}
        finally {button.disabled=false;}
      };
    });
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

    bindClick('apply-badge',async()=>{
      const dialog=document.getElementById('badge-editor'),form=document.getElementById('badge-form');
      const status=form.querySelector('[role=status]');
      form.reset();
      const button=form.querySelector('.btn'),reason=form.querySelector('textarea');
      const summary=document.getElementById('badge-summary');
      summary.textContent=[prof.full_name,badge.designation,badge.employer].join(' · ');
      button.disabled=reason.disabled=true;
      status.textContent='';
      dialog.showModal();
      document.getElementById('badge-close').onclick=()=>dialog.close();
      if(!prof.full_name?.trim()||!prof.avatar_url?.trim()){
        status.textContent='Add your full name and profile photo before applying.';
        return;
      }
      status.textContent='Checking application status…';
      const {data,error:lookup}=await supabase.from('badge_applications').select('status').eq('member_id',prof.id).order('submitted',{ascending:false}).limit(1);
      if(!dialog.open||state.user?.id!==prof.id)return;
      const last=data?.[0]?.status;
      if(lookup||last==='pending'||last==='approved'){
        status.textContent=lookup?'Could not check status. Try again.':last==='pending'?'Your application is awaiting review.':'Approved. Refresh to see your badge.';
        return;
      }
      status.textContent=last==='rejected'?'Previous application declined. You can apply again.':last==='revoked'?'Verification ended. You can apply again.':'';
      button.disabled=reason.disabled=false;
      form.onsubmit=async event=>{
        event.preventDefault();
        const motivation=reason.value.trim();
        if(button.disabled||state.user?.id!==prof.id)return;
        if(!motivation)return status.textContent='Enter a reason for applying.';
        button.disabled=true;
        const {error}=await supabase.from('badge_applications').insert({member_id:prof.id,motivation});
        button.disabled=reason.disabled=!error||error.code==='23505';
        status.textContent=!error?'Application sent for review.':error.code==='23505'?'You already have an active application.':'Could not submit your application. Please try again later.';
      };
    });
    bindClick('btn-open-verify', () => {
      if(!jobs.length)return toast('Add a role in Experience and mark it as your current job first.');
      document.getElementById('ver-job').replaceChildren(...jobs.map(j=>new Option(j.role_title+' · '+j.organization,j.id)));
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

    const toggle = container.querySelector('.activity-toggle');
    const filter = container.querySelector('.activity-filter');
    const list = container.querySelector('#activity-list');
    if (previousFilter?.dataset.profile===prof.id) filter.value=previousFilter.value;
    function renderActivity(expand=false) {
      const section = filter.value;
      const selectPosts = posts => section ? posts.filter(p=>p.feed===section) : posts;
      container.querySelectorAll('[data-ptab]').forEach(btn=>{
        const count=selectPosts(activityGroups[btn.dataset.ptab]).length;
        btn.textContent=btn.textContent.replace(/\(\d+\)$/, '('+count+')');
      });
      const items = selectPosts(activityGroups[state.profileTab] || []);
      const message = section ? 'No activity in '+section+' for this tab.' : empty;
      list.innerHTML = items.length ? (expand ? items : items.slice(0,previewSize)).map(activityRow).join('')
        : '<div class="muted-sm">'+esc(message)+'</div>';
      toggle.hidden = items.length<=previewSize;
      toggle.setAttribute('aria-expanded', String(expand));
      toggle.textContent = expand ? 'Show less' : 'More activity';
    }
    filter.onchange = () => renderActivity();
    renderActivity();
    toggle.onclick = () => {
      const expand = toggle.getAttribute('aria-expanded')==='false';
      renderActivity(expand);
      if (expand) list.children[previewSize].focus({preventScroll:true});
      else toggle.scrollIntoView({block:'nearest'});
    };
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
  document.getElementById('btn-close-profile-edit').onclick = () => document.getElementById('profile-edit-modal').classList.remove('open');
  document.getElementById('btn-save-profile').onclick = async () => {
    if (!requireAuth()) return;
    const full_name = document.getElementById('ed-name').value.trim();
    if (!full_name) return toast('Name cannot be empty.');
    const industry_code=industryCode(document.getElementById('ed-industry').value);
    if (industry_code===false) return toast('Enter a valid industry up to 60 characters.');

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
    const {error}=await supabase.from('profiles').update(updatePayload).eq('id',state.user.id);
    if(error)return toast(error.message);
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
  const send=document.getElementById('btn-send-code'),confirmCode=document.getElementById('btn-confirm-code');
  const email=document.getElementById('ver-email'),code=document.getElementById('ver-code'),hint=document.getElementById('ver-code-hint');
  email.oninput=()=>{code.value='';hint.style.display='none';};
  async function workEmail(sending){
    if(!requireAuth())return;
    hint.style.display='block';
    if(!email.value.trim()||!email.checkValidity())return hint.textContent='Enter a valid work email.';
    const job=document.getElementById('ver-job');
    const body={email:email.value.trim(),job:job.value};
    if(sending)code.value='';
    else body.code=code.value.trim();
    job.disabled=send.disabled=confirmCode.disabled=email.disabled=true;
    hint.textContent=sending?'Sending…':'Checking…';
    try{
      const {data,error}=await supabase.functions.invoke('work-email',{body});
      if(error)throw error;
      hint.textContent=data.message;
      if(data.ok && sending)code.focus();
      if(data.ok && !sending){
        code.value='';
        document.getElementById('verify-modal').classList.remove('open');
        toast(data.message);
        await loadData();
      }
    }catch{hint.textContent='Work email verification is currently unavailable.';}
    finally{job.disabled=send.disabled=confirmCode.disabled=email.disabled=false;}
  }
  send.onclick=()=>workEmail(true);
  confirmCode.onclick=()=>workEmail(false);

  return { renderProfilePage };
}
