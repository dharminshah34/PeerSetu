// The board lives beside the existing Jobs posts. Isolate its styles and form events.
export function createJobs(host, db, state, esc, timeAgo, requireAuth) {
 const root = host.attachShadow({mode:'open'});
 root.innerHTML = `<style>* { box-sizing: border-box; margin: 0; padding: 0; }
:host{display:block;color:var(--text);background:#f5f8fb;font-size:15px}:host([hidden]){display:none}
button,input,textarea,select{font:inherit;color:inherit}button{border:none;background:none;cursor:pointer;font-weight:600;font-size:14px}button:focus-visible,input:focus,select:focus,textarea:focus{outline:3px solid #7dd3fc;outline-offset:1px}
main{max-width:1120px;margin:auto;padding:27px 20px}h1,h2,h3{line-height:1.25;letter-spacing:-.025em}h1{font-size:30px}h2{font-size:23px}h3{font-size:16px;margin:21px 0 6px}p{color:#475569;line-height:1.65}small,.sub{font-size:13px;color:#576b81}
.row,.between,nav,footer{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.between{justify-content:space-between}
.btn,.ghost{padding:10px 17px;border-radius:9px;background:#037bb7;color:white}
.btn:hover{background:#075985}
.ghost{background:white;color:#0369a1;border:1px solid #b8d6e5}
.ghost:hover{background:#eefaff}
.pill{display:inline-block;padding:4px 10px;font-size:12px;font-weight:600;border-radius:6px;color:#075985;background:#e0f2fe}
.gold{background:#fff4dc;color:#965000}
.green{background:#dcfce7;color:#166534}
.gray{background:#edf2f7;color:#475569}nav{margin:17px 0 20px;gap:24px;border-bottom:1px solid var(--border)}nav button{padding:10px 0;border-bottom:3px solid transparent;color:#52647b}nav button[aria-pressed=true]{border-color:#0284c7;color:#0369a1}input,select,textarea{padding:11px;border:1px solid #cbd5e1;border-radius:8px;background:white;max-width:100%;width:100%;font-size:14px}textarea{min-height:110px;resize:vertical}label{display:block;font-weight:600;margin:14px 0 6px;font-size:14px}label>*{margin-top:5px;font-weight:400}input[type=checkbox]{width:auto;accent-color:#0284c7}
.filters{display:grid;grid-template-columns:2fr 1fr 1fr;gap:10px;margin-bottom:20px}
.cols{display:grid;grid-template-columns:38% 1fr;align-items:start;gap:20px}
.box,.job,dialog{background:white;border:1px solid #dbe4ee;border-radius:14px;box-shadow:0 2px 4px #33415505}
.box{padding:24px;margin-bottom:12px;overflow-wrap:anywhere}
.job{text-align:left;padding:17px;margin-bottom:10px;width:100%;display:block;font-size:15px;overflow-wrap:anywhere}
.job:hover{border-color:#7dd3fc}
.job[aria-pressed=true]{border-color:#0284c7;box-shadow:inset 3px 0 #0284c7;background:#f0f9ff}
.job .sub{display:block;font-weight:400}
.job .row{flex-wrap:nowrap}
.logo{display:grid;place-items:center;width:42px;height:42px;border-radius:11px;font-weight:800;flex-shrink:0;font-size:16px}
.job .between{margin-top:12px}
.tags{margin:18px 0;gap:7px}
.details{position:sticky;top:82px}
.desc{white-space:pre-line}
.line,footer{border-top:1px solid var(--border);padding-top:16px;margin-top:18px}footer{justify-content:flex-end}
.link{color:#0369a1}dialog{margin:auto;width:min(510px,94vw);max-height:90dvh;padding:23px;color:var(--text)}dialog::backdrop{background:#0f172a66}
#close{font-size:25px}
#note{position:fixed;bottom:18px;left:50%;transform:translateX(-50%);background:#0f2942;color:white;padding:12px 20px;border-radius:10px;z-index:80}
#note:empty{display:none}
#hint{margin:16px 0;color:#52647b;font-size:13px}
.mini{margin:14px 0;padding:13px;border-radius:10px;background:#f1f7fc}
.mini p{font-size:14px}
.count{margin:6px 0 12px;font-size:13px;color:#52647b}
.person select{width:auto}
.person{gap:9px}
.post{font-weight:600}
.job strong{font-size:16px}
.status{margin:10px 0}
.row>div{min-width:0}
@media(max-width:760px){main{padding:18px 12px}
.cols{display:block}
.details{position:static}
.filters{grid-template-columns:1fr 1fr}
.filters input{grid-column:1/-1}nav{gap:12px}nav button{font-size:13px}
.box{padding:17px}
.nav{padding:10px 12px}
.btn,.ghost{padding:9px 12px}
.nav small{display:none}
.job{margin:0 0 8px}
.job strong{font-size:15px}
#jobs{max-height:33vh;overflow:auto;margin-bottom:12px}
.brand{font-size:18px}
.details{scroll-margin-top:76px}}

 #error {color:#b91c1c;margin-top:12px}
 .mini input {margin-top:8px} .row > .ghost {margin-top:6px}
 .job .row>span:last-child{min-width:0} .box h2{overflow-wrap:anywhere}
 </style><main><div class="between"><h1>Jobs</h1><button class="btn" data-act="post">＋ Post a job</button></div>
<div id="invite"></div><nav id="tabs"></nav><div id="filters" class="filters"><input type="search" id="q" aria-label="Search jobs" placeholder="Search by role, skill or company"><select id="xp" aria-label="Experience"></select><select id="rec" aria-label="Recommendations"><option value="">All recommendation options</option><option value="yes">Recommendations requested</option><option value="no">No recommendations</option></select></div>
<section id="content"></section></main>
<dialog id="modal"><div class="between"><h2 id="title"></h2><button id="close" aria-label="Close">×</button></div><form id="form"></form></dialog><div role="status" id="note"></div>`;
 const $ = id => root.getElementById(id);
 const stages = ['Submitted','Under review','Shortlisted','Interview','Hired','Not selected'];
 const codes = ['submitted','under_review','shortlisted','interview','hired','not_selected'];
 const years = ['Any','0–2 years','2–5 years','5–8 years','8+ years'];
 let view=0, selected, employer, timer, jobs=[], apps=[], owner, token=0, busy=false;
 const job=id=>jobs.find(j=>j.id===id), mine=id=>apps.find(a=>a.job===id&&a.own);
 const name=id=>state.profilesMap[id]?.full_name || 'Member';
 const current=id=>!!id && owner===id && state.user?.id===id;
 const auth=()=>requireAuth() && current(owner);
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 function requestId(){
   const id=location.hash.slice(1).split('=');
   return id[0]==='recommend' && uuid.test(id[1]) ? id[1] : '';
 }
 async function all(table,fields,session) {
   const rows=[];
   for(let n=0; ; n+=250){
     const {data,error}=await db.from(table).select(fields).order('created_at',{ascending:false}).order('id').range(n,n+249);
     if(error || session!==token) throw new Error('Could not load the jobs board.');
     rows.push(...data);
     if(data.length<250)return rows;
   }
 }
 function clearAccount(id){
   token++;
   owner=id;
   jobs=[];apps=[];view=0;selected=employer=null;
   reset();
   $('modal').close();$('form').replaceChildren();$('note').textContent='';
   $('content').replaceChildren();$('invite').replaceChildren();$('tabs').replaceChildren();
 }
 async function load() {
   const session=++token;
   if(!owner){render();return}
   $('content').innerHTML='<div class="box">Loading jobs…</div>';
   try{
     const [openings,entries,refs]=await Promise.all([
       all('jobs','id,poster_id,title,company,designation,years_experience,description,require_recommendations,created_at',session),
       all('job_applications','id,job_id,applicant_id,cv_url,cover_note,status,created_at,status_updated_at',session),
       all('job_recommendations','job_id,applicant_id,recommender_id,note,created_at,id',session)
     ]);
     if(session!==token||!current(owner))return;
     jobs=openings.map(j=>{
       const text=j.description||'';
       const locationLine=text.match(/^Location: ([^\n]*)\n/);
       return {id:j.id,role:j.designation||j.title,company:j.company,xp:j.years_experience,
         rec:j.require_recommendations,mine:j.poster_id===owner,age:timeAgo(j.created_at),
         place:locationLine?.[1]||'Location not specified',desc:text.slice(locationLine?.[0].length||0)};
     });
     apps=entries.map(a=>({...a,job:a.job_id,own:a.applicant_id===owner,
       refs:refs.filter(r=>r.job_id===a.job_id&&r.applicant_id===a.applicant_id)
     })).filter(a=>job(a.job)&&(a.own||job(a.job).mine));
     render();
   }catch{
     if(session===token)$('content').innerHTML='<div class="box">Could not load jobs. '+button('retry','Try again')+'</div>';
   }
 }
 function show(visible){
   if(owner!==state.user?.id) clearAccount(state.user?.id);
   const entering=visible && host.hidden;
   host.hidden=!visible;
   if(!visible){ $('modal').close();return }
   if(entering || !$('content').firstChild)load();
 }
const options=(values,current)=>values.map(x=>'<option '+(x===current?'selected':'')+'>'+esc(x)+'</option>').join('');
const button=(action,text,id='',cls='ghost')=>`<button class="${cls}" data-act="${action}" data-id="${id}">${esc(text)}</button>`;
const pill=(text,cls='')=>`<span class="pill ${cls}">${esc(text)}</span>`;
function logo(j){const color=['#075985','#0e766c','#984309','#6042a8'][j.id.charCodeAt(0)%4];return `<span class="logo" style="background:${color}14;color:${color}">${esc(j.company.split(/\s+/).map(w=>w[0]).slice(0,2).join('').toUpperCase())}</span>`}
function notify(text){$('note').textContent=text;clearTimeout(timer);timer=setTimeout(()=>$('note').textContent='',3600)}

function render(){
 $('invite').innerHTML=requestId()?'<div class="mini"><strong>Recommendation request</strong> '+button('recommend','Review request')+'</div>':'';
 $('tabs').innerHTML=['Find jobs','My applications','Employer dashboard'].map((v,i)=>`<button data-act="tab" data-id="${i}" aria-pressed="${view===i}">${v}</button>`).join('')+button('retry','Refresh','','link');
 $('filters').style.display=view===0&&owner?'grid':'none';
 if (!owner){$('content').innerHTML='<div class="box">Sign in to browse openings, apply or post a job. '+button('signin','Sign in')+'</div>';return}
 if(view===0) browse();else if(view===1) applications();else dashboard();
}
function browse(){
 if(!jobs.length){$('content').innerHTML='<div class="box"><h2>No openings yet</h2><p>Post a job to start accepting applications. Community posts are below.</p></div>';return}
 const q=$('q').value.trim().toLowerCase(),xp=$('xp').value,r=$('rec').value;
 const results=jobs.filter(j=>[j.role,j.company,j.place,j.desc].join(' ').toLowerCase().includes(q)&&(!xp||j.xp===xp)&&(!r||j.rec===(r==='yes')));
 if(!results.length){$('content').innerHTML='<div class="box">No jobs match this search. '+button('reset','Clear filters','','link')+'</div>';return}
 const j=results.find(x=>x.id===selected)||results[0];selected=j.id;
 const cards=results.map(x=>`<button class="job" data-act="job" data-id="${x.id}" aria-pressed="${x.id===selected}"><span class="row">${logo(x)}<span><strong>${esc(x.role)}</strong><span class="sub">${esc(x.company)}</span></span></span><span class="between"><span class="sub">${esc(x.place)}</span>${x.mine?pill('Your job'):mine(x.id)?pill('Applied','green'):'<small>'+x.age+'</small>'}</span></button>`).join('');
 $('content').innerHTML=`<div class="count">${results.length} ${results.length===1?'opening':'openings'}</div><div class="cols"><div id="jobs">${cards}</div><article class="box details"><div class="row">${logo(j)}<div><h2>${esc(j.role)}</h2><p>${esc(j.company)}</p></div></div>
 <div class="row tags">${pill(j.place,'gray')}${pill(j.xp==='Any'?'Any experience':j.xp)}${j.rec?pill('Recommendations requested','gold'):''}</div>
 <p class="desc">${esc(j.desc)}</p>
 ${j.rec?'<div class="mini"><strong>Professional recommendations</strong><p>Apply first, then request up to three recommendations for this role.</p></div>':''}
 <div class="between line"><small>Posted ${j.age}</small>${j.mine?button('manage','View applicants',j.id):mine(j.id)?button('tab','View application',1):button('apply','Apply now',j.id,'btn')}</div></article></div>`;
}

function applications(){
 $('content').innerHTML=apps.filter(a=>a.own).map(a=>{
   const j=job(a.job);
   return `<article class="box"><div class="between"><div><h2>${esc(j.role)}</h2><p>${esc(j.company)}</p></div>
   ${pill(stages[codes.indexOf(a.status)]||'Submitted',a.status==='not_selected'?'gray':'green')}</div>
   <small>Updated ${timeAgo(a.status_updated_at||a.created_at)}</small>
   <div class="row line">${button('job','View job',j.id)}${button('cv','Download my CV',a.id)}</div>
   ${j.rec?'<h3>Recommendations · '+a.refs.length+' of 3</h3><div class="row">'+
     (a.refs.length?button('refs','View recommendations',a.id,'link'):'')+
     (a.refs.length<3?button('share','Get recommendation link',a.id):'')+'</div>':''}</article>`;
 }).join('')||'<div class="box">You haven’t applied for any jobs yet. '+button('tab','Find jobs','0','link')+'</div>';
}
function dashboard(){
 const posted=jobs.filter(j=>j.mine);
 if(!posted.length){$('content').innerHTML='<div class="box">Your job postings and applicants will appear here. '+button('post','Post a job','','link')+'</div>';return}
 if(!posted.some(j=>j.id===employer))employer=posted[0].id;
 const rows=apps.filter(a=>a.job===employer);
 $('content').innerHTML=`<div class="box"><h2>My job postings</h2><label>Choose a posting<select id="posting">${posted.map(j=>`<option value="${j.id}" ${j.id===employer?'selected':''}>${esc(j.role+' · '+j.company)}</option>`).join('')}</select></label>
 <h3>${rows.length} ${rows.length===1?'applicant':'applicants'}</h3>
 ${rows.map(a=>`<div class="line"><div class="between person"><strong>${esc(name(a.applicant_id))}</strong>
 <select data-stage="${a.id}" aria-label="Application status for ${esc(name(a.applicant_id))}" ${a.own?'disabled':''}>${options(stages,stages[codes.indexOf(a.status)])}</select></div>
 <small>Applied ${timeAgo(a.created_at)}</small><p class="desc">${esc(a.cover_note)}</p>
 <div class="row">${button('cv','Download CV',a.id,'link')}${job(employer).rec?button('refs',a.refs.length+' recommendations',a.id,'link'):''}</div></div>`).join('')||'<p>No applications yet.</p>'}</div>`;
 $('posting').onchange=e=>{employer=e.target.value;dashboard()};
 $('content').querySelectorAll('[data-stage]').forEach(el=>el.onchange=async()=>{
   const a=apps.find(a=>a.id===el.dataset.stage), next=codes[el.selectedIndex],self=owner;
   el.selectedIndex=codes.indexOf(a.status);
   if(!current(self)||!confirm('Change status to “'+stages[codes.indexOf(next)]+'”? The applicant will see this.'))return;
   el.disabled=true;
   const {data,error}=await db.from('job_applications').update({status:next}).eq('id',a.id).eq('status',a.status).select('status').single();
   if(!current(self))return;
   notify(error||data?.status!==next?'Update not confirmed. Check the latest status.':'Application status updated.');
   load();
 });
}
function modal(title,html,submit,save){
 $('title').textContent=title;
 $('form').innerHTML=html+'<p role="alert" id="error"></p><footer><button type="button" class="ghost" id="cancel">'+(submit?'Cancel':'Close')+'</button>'+(submit?'<button class="btn" id="submit">'+submit+'</button>':'')+'</footer>';
 $('cancel').onclick=()=>$('modal').close();
 $('form').onsubmit=async e=>{
   e.preventDefault();
   if(busy||!auth()||!save)return;
   const self=owner, data=new FormData(e.target), submitBtn=$('submit');
   busy=true;submitBtn.disabled=true;$('cancel').disabled=$('close').disabled=true;
   submitBtn.textContent='Saving…';$('error').textContent='';
   try{
     const message=await save(data,self);
     if(current(self)){ $('modal').close();notify(message);load(); }
   }catch(err){
     if(current(self))$('error').textContent=err.message||'Could not save. Try again.';
   }finally{
     busy=false;submitBtn.disabled=false;submitBtn.textContent=submit;
     if($('cancel'))$('cancel').disabled=false;
     $('close').disabled=false;
   }
 };
 $('modal').showModal();
}
function post(){
 modal('Post a job',`<label>Designation *<input required maxlength="100" name="role" placeholder="e.g. Audit Manager"></label>
 <label>Company *<input required maxlength="100" name="company"></label>
 <label>Experience *<select name="xp" required><option value="">Choose experience</option>${options(years)}</select></label>
 <label>Location and work arrangement<input name="place" placeholder="Mumbai · Hybrid" maxlength="80"></label>
 <label>Job description<textarea name="desc" maxlength="10000" placeholder="Responsibilities, skills and qualifications"></textarea></label>
 <label><input type="checkbox" name="rec"> Request professional recommendations</label>
 <small>Signed-in members can see this job. Only you and each applicant can access their application.</small>`,'Post job',async(d,self)=>{
   const role=d.get('role').trim(),company=d.get('company').trim(),place=d.get('place').trim();
   if(!role||!company||!d.get('xp'))throw Error('Enter a designation, company and experience level.');
   const {data,error}=await db.from('jobs').insert({poster_id:self,title:role,designation:role,company,
     years_experience:d.get('xp'),require_recommendations:d.has('rec'),
     description:'Location: '+(place||'Location not specified')+'\n'+d.get('desc').trim()}).select('id').single();
   if(error||!data)throw Error('Posting could not be confirmed. Refresh before retrying.');
   if(current(self)){reset();view=0;employer=selected=data.id}
   return 'Job posted.';
 });
}
async function validPdf(file){
 if(!file||file.size<5||file.size>5242880||!file.name.toLowerCase().endsWith('.pdf')||
   (file.type&&file.type!=='application/pdf')||await file.slice(0,5).text()!=='%PDF-')
   throw Error('Choose a PDF file up to 5 MB.');
}
function apply(j){
 if(!j||j.mine||mine(j.id))return;
 let uploaded,previous;
 modal('Apply now',`<p>${esc(j.role)} · ${esc(j.company)}</p>
 <label>CV * · PDF up to 5 MB<input type="file" name="cv" accept="application/pdf,.pdf" required></label>
 <small>Your CV will be stored privately. Once submitted, the job poster can also download it.</small>
 <label>Cover note (optional)<textarea name="note" maxlength="4000" placeholder="What makes you a good fit?"></textarea></label>`,'Submit application',async(d,self)=>{
   const file=d.get('cv');
   await validPdf(file);
   if(!current(self))throw Error('Sign in again.');
   if(!uploaded||previous!==file){
     const path=self+'/'+j.id+'/'+crypto.randomUUID()+'.pdf';
     const {error}=await db.storage.from('job-cvs').upload(path,file,{contentType:'application/pdf',upsert:false});
     if(error)throw Error('CV upload failed. Check your file and try again.');
     uploaded=path;previous=file;
   }
   if(!current(self))throw Error('Sign in again.');
   const {error}=await db.from('job_applications').insert({applicant_id:self,job_id:j.id,cv_url:uploaded,cover_note:d.get('note').trim()}).select('id').single();
   if(error&&error.code!=='23505')throw Error('CV uploaded privately. Submission not confirmed. Check My applications before retrying.');
   if(current(self))view=1;
   return error?'You already applied for this role.':'Application submitted.';
 });
}
async function download(a){
 const self=owner;
 if(!a||!current(self))return;
 const {data,error}=await db.storage.from('job-cvs').download(a.cv_url);
 if(!current(self))return;
 if(error||!data)return notify('CV unavailable. Refresh and try again.');
 const link=document.createElement('a');
 link.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
 link.download='CV-'+a.id.slice(0,8)+'.pdf';link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
function recommend(){
 const id=requestId();
 if(!id)return;
 modal('Recommend an applicant',`<p>Confirm the job and applicant with the person who sent this link. Only use a link you trust.</p>
 <p class="mini">The applicant and employer can see your name and note. Your recommendation cannot be edited after submission.</p>
 <label>Recommendation note<textarea name="note" maxlength="2000" placeholder="How have you worked together?"></textarea></label>
 <label><input type="checkbox" required> I know who this request is for.</label>`,'Submit recommendation',async d=>{
   const {error}=await db.rpc('peersetu_recommend',{p_application_id:id,p_note:d.get('note').trim()});
   if(error)throw Error(error.code==='P0001'?error.message:'Could not submit this recommendation. Check the link or whether you have already recommended this person.');
   history.replaceState(null,'',location.pathname+location.search);
   return 'Recommendation submitted.';
 });
}
function reset(){for(const k of ['xp','rec','q'])$(k).value=''}
function act(key,id){
 if(key==='retry')return load();
 if(!auth())return;
 const a=apps.find(x=>x.id===id);
 if(key==='tab'){view=Number(id);render()}
 if(key==='reset'){reset();browse()}
 if(key==='job'){
   const scroll=$('jobs')?.scrollTop||0;
   if(view!==0)reset();
   view=0;selected=id;render();
   if($('jobs'))$('jobs').scrollTop=scroll;
   if(innerWidth<=760)root.querySelector('.details')?.scrollIntoView({block:'nearest'});
 }
 if(key==='manage'){view=2;employer=id;render()}
 if(key==='post')post();
 if(key==='apply')apply(job(id));
 if(key==='cv')download(a);
 if(key==='recommend')recommend();
 if(key==='refs'&&a)modal('Recommendations',a.refs.map(r=>'<div class="mini"><strong>'+esc(name(r.recommender_id))+'</strong><p class="desc">'+esc(r.note||'Recommended for this role.')+'</p></div>').join('')||'<p>No recommendations yet.</p>');
 if(key==='share'&&a?.own&&job(a.job).rec){
   const link=location.origin+location.pathname+'#recommend='+a.id;
   modal('Request a recommendation','<p>Send this link privately with your name, company and job title. Anyone signed in with this link can recommend you. It does not give access to your CV.</p><label>Recommendation link<input id="share" readonly></label><button type="button" id="copy" class="btn">Copy link</button>');
   $('share').value=link;
   $('copy').onclick=async()=>{try{await navigator.clipboard.writeText(link);$('copy').textContent='Copied'}catch{$('share').select();$('error').textContent='Select and copy the link above.'}};
 }
}
$('xp').innerHTML='<option value="">All experience levels</option>'+options(years);
$('q').oninput=browse;$('xp').onchange=browse;$('rec').onchange=browse;
$('close').onclick=()=>$('modal').close();
$('modal').oncancel=e=>{if(busy)e.preventDefault()};
$('modal').onclose=()=>{$('form').replaceChildren()};
root.addEventListener('click',e=>{const b=e.target.closest('[data-act]');if(b)act(b.dataset.act,b.dataset.id)});
return {show,requestId,clearAccount};
}
