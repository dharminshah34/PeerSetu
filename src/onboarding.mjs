import {state, options, supabase} from './core.mjs';
import {esc, fileToBase64, toast} from './ui.mjs';
import {industries} from './people.mjs';
import {subjects} from '../community.mjs?v=four';
import {rememberFeed} from './preferences.mjs';
import {importDocument} from './import-document.mjs';

const clean = value=>typeof value==='string'?value.trim():'';
const rows = value=>Array.isArray(value)?value.filter(x=>x && typeof x==='object'):[];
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
  return {headline:clean(p.profession)||clean(p.headline)||clean(current.role_title),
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
    root.replaceChildren();
    byId('auth-mode-switch').style.display='flex';
    byId('auth-step-credentials').style.display='block';
  }
  function finish() {
    try { localStorage.removeItem(key(owner)); } catch {}
    pendingId=null;
    close();
    toast('Welcome to PeerSetu!');
  }
  function screen(title,html) {
    version++;
    root.innerHTML=html;
    byId('auth-title').textContent=title;
    root.parentElement.scrollTop=0;
    root.querySelectorAll('[data-skip]').forEach(b=>b.onclick=finish);
  }
  const skip='<button class="btn-ghost" data-skip>Skip for now</button>';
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
        <small>PDF, JPG, PNG or WebP, up to 5 MB</small>`:
        '<label for="setup-text">Work experience, education or profile summary</label><textarea id="setup-text" rows="7" maxlength="6000"></textarea>'}</div>
      <p class="muted-sm">Generate suggestions sends this content to our AI service. Remove sensitive information first. You decide what goes on your profile.</p>
      <p role="status"></p>
      <div class="modal-actions"><button class="btn-ghost" data-back>Back</button>${skip}
        <button class="btn" id="generate-profile">Generate suggestions</button></div>`);
    root.querySelector('[data-back]').onclick=start;
    const button=byId('generate-profile'),input=byId(upload?'setup-file':'setup-text');
    const status=root.querySelector('[role=status]');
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
    const field=(name,label,value)=>`<label class="fg">${label}<input name="${name}" value="${esc(clean(value))}"></label>`;
    screen('Review your profile',`
      <p class="muted-sm">All fields are optional. Check any suggestions before saving. Saved details appear on your public profile.</p>
      <form id="setup-form">
      ${field('headline','Profession or headline',suggested.headline)}
      <label class="fg">Industry<select name="industry_code"><option value="">Leave blank</option>
        ${Object.entries(industries).map(([k,label])=>`<option value="${k}" ${k===suggested.industry?'selected':''}>${label}</option>`).join('')}</select></label>
      ${field('location','Location',p.location)}${field('credentials','Qualifications',p.credentials)}
      <label class="fg">About (up to 50 words)<textarea name="about">${esc(clean(p.about))}</textarea></label>
      <div id="roles"></div><button class="act" type="button" id="add-role">+ Experience</button>
      <div id="schools"></div><button class="act" type="button" id="add-school">+ Education</button>
      <p role="status"></p>
      <div class="modal-actions"><button type="button" class="btn-ghost" data-back>Back</button>
      <button type="button" class="btn-ghost" data-skip>Skip for now</button>
      <button class="btn">Save and continue</button></div></form>`);
    const form=byId('setup-form'),status=form.querySelector('[role=status]');
    form.querySelector('[data-back]').onclick=start;
    function add(role,r={}) {
      const item=document.createElement('div');
      item.className='cv-item';
      item.dataset.table=role?'profile_experiences':'profile_educations';
      item.innerHTML=`<div class="cv-item-top">${role?'Experience':'Education'}<button type="button" class="link-del">Remove</button></div>
        ${role?field('organization','Company',r.organization)+field('role_title','Role',r.role_title):
          field('institution','School or university',r.institution)+field('degree','Degree or qualification',r.degree)}
        ${field('period','Dates',r.period)}
        ${role?`<label class="fg">Responsibilities<textarea name="summary">${esc(clean(r.summary))}</textarea></label>`:''}`;
      item.querySelector('button').onclick=()=>item.remove();
      byId(role?'roles':'schools').append(item);
    }
    rows(data.experiences).forEach(r=>add(true,r));
    rows(data.educations).forEach(r=>add(false,r));
    byId('add-role').onclick=()=>add(true);
    byId('add-school').onclick=()=>add(false);
    form.onsubmit=async e=>{
      e.preventDefault();
      const uid=owner, request=version;
      if (uid!==state.user?.id || form.dataset.busy) return;
      const values=el=>Object.fromEntries([...el.querySelectorAll(':scope > label [name]')].map(i=>[i.name,i.value.trim()]));
      const profile=values(form);
      if (profile.about.split(/\s+/).length>50) return status.textContent='Please shorten About to 50 words.';
      const entries=[...form.querySelectorAll('[data-table]')].map(el=>({el,row:values(el)}))
        .filter(x=>Object.values(x.row).some(Boolean));
      for (const {row} of entries) {
        if ('organization' in row && !(row.organization && row.role_title && row.period))
          return status.textContent='Add company, role and dates, or remove the incomplete experience.';
        if ('degree' in row && !(row.degree && row.institution))
          return status.textContent='Add a school and qualification, or remove the incomplete education.';
      }
      const evidence=[...Object.values(profile),...entries.flatMap(x=>Object.values(x.row))].join(' ');
      const update=Object.fromEntries(Object.entries(profile).filter(([,value])=>value));
      form.dataset.busy='yes';
      form.querySelectorAll('input,textarea,button,select').forEach(b=>b.disabled=true);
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
          topics(evidence);
          await loadData();
        }
      } catch {
        status.textContent='Some details may have saved. Review the remaining fields and try again.';
      } finally {
        delete form.dataset.busy;
        form.querySelectorAll('input,textarea,button,select').forEach(b=>b.disabled=false);
      }
    };
  }
  function topics(evidence) {
    const chosen=[...options.interests];
    const words=' '+evidence.toLowerCase().replace(/[^\p{L}\p{N}+#]+/gu,' ')+' ';
    const matches=subjects.filter(s=>words.includes(' '+s.toLowerCase()+' ')).slice(0,8);
    screen('What interests you?',`<p class="muted-sm">Choose topics to personalise Discover. These interests stay private on this browser.</p>
      <div id="topic-ideas"></div><div id="setup-topics"></div>
      <div class="modal-actions">${skip}<button class="btn" id="finish-setup">Save topics</button></div>`);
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
  return {pending,resume,close,active:()=>!!owner};
}
