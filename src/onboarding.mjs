import {state, options, supabase} from './core.mjs';
import {esc, fileToBase64, toast} from './ui.mjs';
import {industries,industryCode,industryLabel,fillIndustries} from './people.mjs';
import {subjects} from '../community.mjs?v=four';
import {rememberFeed} from './preferences.mjs';
import {buildPeriodPickerHTML,readPeriodFromElement,wirePresentToggles} from './dates.mjs';
import {importDocument} from './import-document.mjs';

const clean = value=>typeof value==='string'?value.trim():'';
const rows = value=>Array.isArray(value)?value.filter(x=>x && typeof x==='object'):[];
export function educationRows(data) {
  const p=data.profile || {};
  const list=[data.educations,data.education,p.educations,p.education].find(v=>rows(v).length);
  return rows(list).map(r=>({
    institution:clean(r.institution || r.university || r.school || r.college),
    degree:clean(r.degree || r.qualification || r.course),
    period:clean(r.period || r.dates) || [r.start_year,r.end_year].filter(Boolean).join(' – ')
  }));
}
export function suggestions(data) {
  const roles=rows(data.experiences);
  const current=roles.find(r=>/present|current|ongoing/i.test(r.period)) || roles[0] || {};
  const p=data.profile || {};
  const industry=clean(p.industry_code || p.industry || current.industry).toLowerCase();
  const code=Object.keys(industries).find(k=>k===industry || industries[k].toLowerCase()===industry);
  const evidence=clean(current.organization)+' '+clean(current.role_title);
  const inferred=[['health',/\b(hospital|healthcare|clinic)\b/i],['finance',/\b(bank|banking|insurance)\b/i],
    ['education',/\b(university|college|school)\b/i],['software',/\bsoftware\b/i],
    ['retail',/\bretail\b/i],['media',/\b(media|entertainment)\b/i]].filter(([,pattern])=>pattern.test(evidence));
  return {headline:clean(p.headline)||clean(p.profession)||clean(current.role_title),
    industry:code || (inferred.length===1?inferred[0][0]:'')};
}

export function createOnboarding({loadData,pickSubjects}) {
  const byId=id=>document.getElementById(id);
  const root=byId('onboarding'),modal=byId('auth-modal');
  let owner, pendingId, version=0;
  const key=id=>'peersetu:setup:'+id;
  function pending(id) {
    pendingId=id;
    try { localStorage.setItem(key(id),'yes'); } catch {}
  }
  function close() {
    version++;
    if (owner) modal.classList.remove('open');
    owner=null;
    root.hidden=true;
    root.ondrop=root.ondragover=root.onpaste=null;
    root.replaceChildren();
    byId('auth-mode-switch').style.display='flex';
    byId('auth-step-credentials').style.display='block';
  }
  function finish() {
    try { localStorage.removeItem(key(owner)); } catch {}
    pendingId=null;
    close();
    toast('You can return to Profile setup from your profile.');
  }
  function screen(title,html) {
    version++;
    root.ondrop=root.ondragover=root.onpaste=null;
    root.innerHTML=html;
    byId('auth-title').textContent=title;
    root.parentElement.scrollTop=0;
    root.querySelectorAll('[data-skip]').forEach(b=>b.onclick=finish);
  }
  const skip='<button class="btn-ghost" data-skip>Skip for now</button>';
  function reopen() {
    if (!state.user || owner) return;
    pendingId=state.user.id;
    resume(pendingId);
  }
  function resume(uid) {
    if (owner && owner!==uid) close();
    if (!uid || owner===uid) return;
    let requested=pendingId===uid;
    try { requested ||= localStorage.getItem(key(uid))==='yes'; } catch {}
    if (!requested) return;
    owner=uid;
    byId('auth-mode-switch').style.display='none';
    byId('auth-step-credentials').style.display='none';
    root.hidden=false;
    modal.classList.add('open');
    start();
  }
  function start() {
    screen('Build your profile',`
      <p class="muted-sm">Optional. Choose how to add your experience and education.</p>
      <div class="setup-options">
        <button class="act" data-import="file">Upload a CV or screenshot</button>
        <button class="act" data-import="text">Paste profile text</button>
        <button class="act" id="manual-profile">Enter details myself</button>
      </div>
      <div class="modal-actions">${skip}<button class="btn" id="topics-only">Choose topics only</button></div>`);
    root.querySelectorAll('[data-import]').forEach(b=>b.onclick=()=>source(b.dataset.import));
    byId('manual-profile').onclick=()=>review({});
    byId('topics-only').onclick=()=>topics('');
  }
  function source(mode) {
    const upload=mode==='file';
    screen(upload?'Add a CV or screenshot':'Paste profile text',`
      <div class="fg">${upload?`<label for="setup-file">CV, photo or screenshot of your experience</label>
        <input id="setup-file" type="file" accept="application/pdf,image/jpeg,image/png,image/webp">
        <small>Drop a PDF or image here, or paste a screenshot with Ctrl+V. PDF, JPG, PNG or WebP up to 5 MB.</small>`:
        '<label for="setup-text">Work experience, education or profile summary</label><textarea id="setup-text" rows="7" maxlength="6000"></textarea>'}</div>
      <p class="muted-sm">Generate suggestions sends this content to our AI service. Remove sensitive information first. You decide what goes on your profile.</p>
      <p role="status"></p>
      <div class="modal-actions"><button class="btn-ghost" data-back>Back</button>${skip}
        <button class="btn" id="generate-profile">Generate suggestions</button></div>`);
    root.querySelector('[data-back]').onclick=start;
    const button=byId('generate-profile'),input=byId(upload?'setup-file':'setup-text');
    const status=root.querySelector('[role=status]');
    if (upload) {
      const zone=input.parentElement;
      zone.classList.add('file-zone');
      const receive=e=>{
        e.preventDefault();
        if (input.disabled) return;
        const file=(e.clipboardData || e.dataTransfer)?.files?.[0];
        if (!file || !['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type) || file.size>5*1024*1024) {
          input.value='';
          status.textContent='Choose a PDF, JPG, PNG or WebP up to 5 MB.';
          return;
        }
        const transfer=new DataTransfer();
        transfer.items.add(file);
        input.files=transfer.files;
        status.textContent='Ready to review: '+file.name;
      };
      root.ondragover=e=>e.preventDefault();
      root.ondrop=receive;
      root.onpaste=receive;
      input.focus();
      input.onchange=()=>{status.textContent='';};
    }
    button.onclick=async ()=>{
      const file=input.files?.[0],text=upload?'':input.value.trim();
      if (upload && !file) return status.textContent='Select a file first.';
      if (!upload && (!text || /^https?:\/\/\S+$/i.test(text))) return status.textContent='Paste your profile details instead of a link.';
      const request=version;
      button.disabled=input.disabled=true;
      status.textContent='Preparing suggestions…';
      try {
        const pdfBase64=await fileToBase64(await importDocument(file,text));
        if (version!==request || owner!==state.user?.id) return;
        const {data,error}=await supabase.functions.invoke('parse-cv',{body:{pdfBase64}});
        if (version!==request || owner!==state.user?.id) return;
        if (error || !data || data.error) throw Error();
        review(data);
      } catch {
        status.textContent='Could not read those details. Try a PDF under 5 MB or go back to enter details yourself.';
      } finally { button.disabled=input.disabled=false; }
    };
  }
  function review(data) {
    const p=data.profile || {}, suggested=suggestions(data);
    const existing=state.profile || {};
    const schools=educationRows(data);
    const imported=Object.keys(data).length>0;
    const field=(name,label,value)=>`<label class="fg">${label}<input name="${name}" value="${esc(clean(value))}"></label>`;
    screen('Review your profile',`
      <p class="muted-sm">All fields are optional. Check any suggestions before saving. Saved details appear on your public profile.</p>
      <form id="setup-form">
      ${field('headline','Professional headline',existing.headline || suggested.headline)}
      <div class="fg"><label for="setup-industry">Industry</label><input id="setup-industry" autocomplete="off" maxlength="60" name="industry_code" placeholder="Search or type a new industry" value="${esc(industryLabel(existing.industry_code || suggested.industry || clean(p.industry)))}"></div>
      ${field('location','Location',existing.location || p.location)}${field('credentials','Qualifications',existing.credentials || p.credentials)}
      <label class="fg">About (up to 50 words)<textarea name="about">${esc(clean(existing.about || p.about))}</textarea></label>
      <div id="roles"></div><button class="act" type="button" id="add-role">+ Experience</button>
      <h4>Education</h4>
      ${imported && !schools.length?'<p class="muted-sm">No education details were returned. Add a school or qualification below.</p>':''}
      <div id="schools"></div><button class="act" type="button" id="add-school">+ Education</button>
      <p role="status"></p>
      <div class="modal-actions"><button type="button" class="btn-ghost" data-back>Back</button>
      <button type="button" class="btn-ghost" data-skip>Skip for now</button>
      <button class="btn">Save and continue</button></div></form>`);
    fillIndustries(byId('setup-form').elements.industry_code,state.profilesMap);
    const form=byId('setup-form'),status=form.querySelector('[role=status]');
    form.querySelector('[data-back]').onclick=start;
    function add(role,r={}) {
      const item=document.createElement('div');
      item.className='cv-item';
      item.dataset.table=role?'profile_experiences':'profile_educations';
      item.innerHTML=`<div class="cv-item-top">${role?'Experience':'Education'}<button type="button" class="link-del">Remove</button></div>
        ${role?field('organization','Company',r.organization)+field('role_title','Role',r.role_title):
          field('institution','School or university',r.institution)+field('degree','Degree or qualification',r.degree)}
        ${buildPeriodPickerHTML('setup',clean(r.period),true).replace('Currently working here (Present)',role?'I currently work here':'I currently study here')}
        ${role?`<label class="fg">Responsibilities<textarea name="summary">${esc(clean(r.summary))}</textarea></label>`:''}`;
      wirePresentToggles(item,'setup');
      item.querySelector('button').onclick=()=>item.remove();
      byId(role?'roles':'schools').append(item);
    }
    const fresh=(list,keys)=>r=>!list.some(x=>x.profile_id===owner && keys.every(k=>clean(x[k]).toLowerCase()===clean(r[k]).toLowerCase()));
    rows(data.experiences).filter(fresh(state.experiences,['organization','role_title','period'])).forEach(r=>add(true,r));
    schools.filter(fresh(state.educations,['institution','degree'])).forEach(r=>add(false,r));
    byId('add-role').onclick=()=>add(true);
    byId('add-school').onclick=()=>add(false);
    form.onsubmit=async e=>{
      e.preventDefault();
      const uid=owner, request=version;
      if (uid!==state.user?.id || form.dataset.busy) return;
      const values=el=>Object.fromEntries([...el.querySelectorAll(':scope > label [name]')].map(i=>[i.name,i.value.trim()]));
      const profile=values(form);
      profile.industry_code=industryCode(profile.industry_code);
      if (profile.industry_code===false) return status.textContent='Enter a valid industry up to 60 characters.';
      if (profile.about.split(/\s+/).length>50) return status.textContent='Please shorten About to 50 words.';
      const entries=[...form.querySelectorAll('[data-table]')].map(el=>({el,row:{...values(el),period:readPeriodFromElement(el,'setup')}}))
        .filter(x=>Object.values(x.row).some(Boolean));
      for (const {row} of entries) {
        if ('organization' in row && !(row.organization && row.role_title && row.period))
          return status.textContent='Add company, role and dates, or remove the incomplete experience.';
        if ('degree' in row && !(row.degree && row.institution))
          return status.textContent='Add a school and qualification, or remove the incomplete education.';
      }
      const evidence=[...Object.values(profile),...entries.flatMap(x=>Object.values(x.row))].join(' ');
      const update=Object.fromEntries(Object.entries(profile).filter(([key,value])=>value && value!==clean(existing[key])));
      form.dataset.busy='yes';
      const enabled=[...form.querySelectorAll('input:enabled,textarea:enabled,button:enabled,select:enabled')];
      enabled.forEach(b=>b.disabled=true);
      status.textContent='Saving…';
      try {
        if (Object.keys(update).length) {
          const {error,data}=await supabase.from('profiles').update(update).eq('id',uid).select('id').single();
          if (error || !data) throw Error();
        }
        for (const table of ['profile_experiences','profile_educations']) {
          if (version!==request || uid!==state.user?.id) return;
          const batch=entries.filter(x=>x.el.dataset.table===table);
          if (!batch.length) continue;
          const {error}=await supabase.from(table).insert(batch.map(x=>({...x.row,profile_id:uid})));
          if (error) throw Error();
          batch.forEach(x=>x.el.remove());
        }
        if (version===request && uid===state.user?.id) {
          await loadData();
          if (version===request && uid===state.user?.id) topics(evidence);
        }
      } catch {
        status.textContent='Some details may have saved. Review the remaining fields and try again.';
      } finally {
        delete form.dataset.busy;
        enabled.forEach(b=>b.disabled=false);
      }
    };
  }
  function topics(evidence) {
    const chosen=[...options.interests];
    const words=' '+evidence.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu,' ')+' ';
    const matches=subjects.filter(s=>words.includes(' '+s.toLowerCase()+' ')).slice(0,8);
    screen('What interests you?',`<p class="muted-sm">Choose topics to personalise Discover. These interests stay private on this browser.</p>
      <div id="topic-ideas"></div><div id="setup-topics"></div>
      <div class="modal-actions"><button class="btn-ghost" data-back>Back</button>${skip}<button class="btn" id="finish-setup">Save topics</button></div>`);
    root.querySelector('[data-back]').onclick=()=>review({});
    function draw() {
      const ideas=byId('topic-ideas');
      ideas.replaceChildren();
      for (const name of matches.filter(s=>!chosen.includes(s))) {
        const button=document.createElement('button');
        button.className='act';
        button.textContent='+ '+name;
        button.onclick=()=>{ chosen.push(name); draw(); };
        ideas.append(button);
      }
      pickSubjects('setup-topics',chosen,'Search topics',draw);
    }
    draw();
    byId('finish-setup').onclick=()=>{
      if (owner!==state.user?.id) return;
      options.interests=chosen;
      rememberFeed();
      finish();
      loadData();
    };
  }
  return {pending,resume,reopen,close,active:()=>!!owner};
}
