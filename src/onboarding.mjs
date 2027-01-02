import {state, options, supabase} from './core.mjs';
import {esc, fileToBase64, toast} from './ui.mjs';
import {companyKey,companyLibrary,industries,industryCode,industryLabel,fillIndustries,possibleDuplicate} from './people.mjs';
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
      <p class="muted-sm">PeerSetu shares your ${upload?'CV or screenshot':'pasted text'} with Google Gemini AI to suggest profile details. You can review them before saving.</p>
      <p class="muted-sm">5 attempts per day. Resets at midnight IST.</p>
      <label><input type="checkbox" style="width:auto" id="import-consent"> I agree to share this content with Google Gemini AI.</label>
      <p role="status"></p>
      <div class="modal-actions"><button class="btn-ghost" data-back>Back</button>${skip}
        <button class="btn" id="generate-profile" disabled>Generate suggestions</button></div>`);
    root.querySelector('[data-back]').onclick=start;
    const button=byId('generate-profile'),input=byId(upload?'setup-file':'setup-text');
    const consent=byId('import-consent');
    consent.onchange=()=>{button.disabled=!consent.checked;};
    input.addEventListener('input',()=>{consent.checked=false;button.disabled=true;});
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
        consent.checked=false;
        button.disabled=true;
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
      if (!consent.checked || button.disabled) return;
      const file=input.files?.[0],text=upload?'':input.value.trim();
      if (upload && !file) return status.textContent='Select a file first.';
      if (!upload && (!text || /^https?:\/\/\S+$/i.test(text))) return status.textContent='Paste your profile details instead of a link.';
      const request=version;
      button.disabled=input.disabled=consent.disabled=true;
      status.textContent='Preparing suggestions…';
      try {
        const pdfBase64=await fileToBase64(await importDocument(file,text));
        if (version!==request || owner!==state.user?.id) return;
        const {data,error}=await supabase.functions.invoke('parse-cv',{body:{pdfBase64,consent:true}});
        if (version!==request || owner!==state.user?.id) return;
        if (error?.context?.status===429) return status.textContent='Daily limit reached. Try again after midnight India time or enter details without AI.';
        if (error || !data || data.error) throw Error();
        review(data);
      } catch {
        status.textContent='Could not read those details. Try a PDF under 5 MB or go back to enter details yourself.';
      } finally { input.disabled=consent.disabled=false; button.disabled=!consent.checked; }
    };
  }
  function review(data) {
    const p=data.profile || {}, suggested=suggestions(data);
    const existing=state.profile || {};
    const schools=educationRows(data);
    const imported=Object.keys(data).length>0;
    const field=(name,label,value)=>`<label class="fg">${label}<input name="${name}" value="${esc(clean(value))}"></label>`;
    screen('Review your profile',`
      <p class="muted-sm">You can skip this step. For each role, add a company, role and start year. Education needs a school and qualification. Saved details appear on your public profile.</p>
      <form id="setup-form">
      ${field('headline','Professional headline',existing.headline ?? suggested.headline)}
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
    const library=companyLibrary(state.experiences);
    function add(role,r={},group=null) {
      if(role && !group){
        const key=companyKey(clean(r.organization));
        group=document.createElement('section');
        group.className='setup-company';
        group.innerHTML=field('organization','Company',library.get(key)||r.organization).replace('<input ','<input list="company-options" ')+
          '<button class="act" type="button">+ Add role at this company</button>';
        group.lastElementChild.onclick=()=>add(true,{},group);
        byId('roles').append(group);
      }
      const item=document.createElement('div');
      item.className='cv-item';
      item.dataset.table=role?'profile_experiences':'profile_educations';
      item.innerHTML=`<div class="cv-item-top">${role?'Experience':'Education'}<button type="button" class="link-del">Remove</button></div>
        ${role?field('role_title','Role',r.role_title):
          field('institution','School or university',r.institution)+field('degree','Degree or qualification',r.degree)}
        ${buildPeriodPickerHTML('setup',clean(r.period),true).replace('Currently working here (Present)',role?'I currently work here':'I currently study here')}
        ${role?`<label class="fg">Responsibilities<textarea name="summary">${esc(clean(r.summary))}</textarea></label>`:''}`;
      wirePresentToggles(item,'setup');
      item.querySelector('button').onclick=()=>{
        item.remove();
        if(group && !group.querySelector('[data-table]'))group.remove();
      };
      if(group)group.lastElementChild.before(item);
      else byId('schools').append(item);
      return group;
    }
    const fresh=(list,keys)=>r=>!list.some(x=>x.profile_id===owner && keys.every(k=>clean(x[k]).toLowerCase()===clean(r[k]).toLowerCase()));
    const groups=new Map();
    const signature=r=>JSON.stringify([companyKey(clean(r.organization)),clean(r.role_title).toLowerCase(),clean(r.period).toLowerCase().replace(/[–—-]/g,'-').replace(/\s/g,'')]);
    const saved=state.experiences.filter(r=>r.profile_id===owner);
    const seen=new Set(saved.map(signature));
    for(const r of rows(data.experiences)){
      const key=companyKey(clean(r.organization));
      if(key && seen.has(signature(r)))continue;
      seen.add(signature(r));
      const insert=()=>{
        const group=add(true,r,groups.get(key)?.isConnected?groups.get(key):null);
        if(key)groups.set(key,group);
      };
      const match=saved.find(x=>possibleDuplicate(x,r));
      if(!match){insert();continue;}
      const warning=document.createElement('p');
      warning.textContent=`Possible duplicate. Keeping ${match.role_title} at ${match.organization} (${match.period}). Skipping ${r.role_title} at ${r.organization}. `;
      const keep=document.createElement('button');
      keep.type='button';
      keep.className='act';
      keep.textContent='Add as a separate role';
      keep.onclick=()=>{insert();warning.remove();};
      warning.append(keep);
      byId('roles').append(warning);
    }
    schools.filter(fresh(state.educations,['institution','degree'])).forEach(r=>add(false,r));
    byId('add-role').onclick=()=>add(true);
    byId('add-school').onclick=()=>add(false);
    form.onsubmit=async e=>{
      e.preventDefault();
      const uid=owner, request=version;
      if (uid!==state.user?.id || form.dataset.busy) return;
      form.querySelectorAll('[aria-invalid]').forEach(el=>el.removeAttribute('aria-invalid'));
      form.querySelectorAll('.setup-error').forEach(el=>el.remove());
      const fail=(input,message)=>{
        const note=document.createElement('small');
        note.className='setup-error';
        note.textContent=message;
        input.setAttribute('aria-invalid','true');
        input.after(note);
        status.textContent=message;
        input.focus();
        input.scrollIntoView({block:'center'});
      };
      const values=el=>Object.fromEntries([...el.querySelectorAll(':scope > label [name]')].map(i=>[i.name,i.value.trim()]));
      const profile=values(form);
      const industry=form.elements.industry_code;
      profile.industry_code=industryCode(industry.value);
      if (profile.industry_code===false) return fail(industry,'Enter a valid industry up to 60 characters.');
      if (profile.about.split(/\s+/).length>50) return fail(form.elements.about,'Please shorten About to 50 words.');
      const entries=[];
      for(const el of form.querySelectorAll('[data-table]')){
        const row={...values(el),period:readPeriodFromElement(el,'setup')};
        const company=el.closest('.setup-company')?.querySelector('[name=organization]');
        if(company)row.organization=company.value.trim();
        const started=el.querySelector('.setup-present')?.checked || [...el.querySelectorAll('select')].some(x=>x.value);
        if(!started && !Object.values(row).some(Boolean))continue;
        if(company && !row.organization)return fail(company,'Enter the company name.');
        if(company && !row.role_title)return fail(el.querySelector('[name=role_title]'),'Enter a role or remove this entry.');
        if(el.querySelector('.setup-to-month').value && !el.querySelector('.setup-to-year').value)
          return fail(el.querySelector('.setup-to-year'),'Choose an end year.');
        if((company || started) && !row.period)return fail(el.querySelector('.setup-from-year'),'Choose a start year.');
        if(!company && !row.institution)return fail(el.querySelector('[name=institution]'),'Enter the school or university.');
        if(!company && !row.degree)return fail(el.querySelector('[name=degree]'),'Enter the qualification.');
        entries.push({el,row});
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
          if(table==='profile_experiences') form.querySelectorAll('.setup-company').forEach(g=>{if(!g.querySelector('[data-table]'))g.remove();});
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
