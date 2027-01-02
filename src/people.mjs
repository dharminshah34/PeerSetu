import { MONTHS } from './core.mjs';
import { parsePeriodString } from './dates.mjs';

export const industries = {
  agriculture:'Agriculture', construction:'Construction & real estate', education:'Education',
  energy:'Energy & utilities', finance:'Financial services', government:'Government',
  health:'Healthcare', hospitality:'Hospitality & travel', manufacturing:'Manufacturing',
  media:'Media & entertainment', nonprofit:'Nonprofit', services:'Professional services',
  retail:'Retail & commerce', software:'Software & technology', telecom:'Telecommunications',
  transport:'Transport & logistics'
};

export const industryLabel = code => Object.hasOwn(industries,code)?industries[code]:code || '';
export function industryCode(text = "") {
  const value=text.normalize('NFKC').trim().replace(/\s+/g,' ');
  if (!value) return null;
  if (value.length>60 || /[<>\p{Cc}]/u.test(value) || !/[\p{L}\p{N}]/u.test(value)) return false;
  return Object.keys(industries).find(k=>[k,industries[k].toLowerCase()].includes(value.toLowerCase())) || value;
}
export function industryMatches(profiles,query) {
  const choices=new Set([...Object.values(industries),...Object.values(profiles).map(p=>industryLabel(p.industry_code)).filter(Boolean)]);
  return [...choices].filter(label=>norm(label).includes(norm(query))).sort();
}
export function fillIndustries(input,profiles) {
  const list=document.createElement('div');
  list.className='industry-menu';
  list.id=(input.id || 'setup-industry')+'-options';
  list.setAttribute('role','listbox');
  list.setAttribute('aria-label','Industries');
  input.setAttribute('role','combobox');
  input.setAttribute('aria-autocomplete','list');
  input.setAttribute('aria-controls',list.id);
  input.nextElementSibling?.classList.contains('industry-menu') && input.nextElementSibling.remove();
  input.after(list);
  let active=-1;
  function close(){
    list.hidden=true;
    active=-1;
    input.setAttribute('aria-expanded','false');
    input.removeAttribute('aria-activedescendant');
  }
  function show(){
    close();
    const values=industryMatches(profiles,input.value);
    const custom=industryCode(input.value);
    if(custom && !values.some(v=>norm(v)===norm(input.value))) values.unshift(input.value.trim());
    list.replaceChildren(...values.map((value,i)=>{
      const option=document.createElement('div');
      option.id=list.id+'-'+i;
      option.setAttribute('role','option');
      option.textContent=value;
      option.onmousedown=e=>e.preventDefault();
      option.onclick=()=>{
        input.value=value;
        close();
        input.dispatchEvent(new Event('change',{bubbles:true}));
      };
      return option;
    }));
    if(values.length){
      list.hidden=false;
      list.scrollTop=0;
      input.setAttribute('aria-expanded','true');
    }
  }
  close();
  input.onfocus=input.oninput=show;
  input.onclick=()=>{if(list.hidden)show();};
  input.onblur=close;
  input.onkeydown=e=>{
    if(e.key==='Escape' && !list.hidden){e.stopPropagation();e.preventDefault();close();return;}
    if(e.key==='Enter' && active>=0){e.preventDefault();list.children[active].click();return;}
    if(!['ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    if(list.hidden)show();
    if(list.hidden)return;
    const n=list.children.length;
    list.children[active]?.setAttribute('aria-selected','false');
    active=e.key==='ArrowDown'?(active+1)%n:active<=0?n-1:active-1;
    const opt=list.children[active];
    opt.setAttribute('aria-selected','true');
    input.setAttribute('aria-activedescendant',opt.id);
    opt.scrollIntoView({block:'nearest'});
  };
}
const norm = s=>(s||'').trim().replace(/\s+/g,' ').toLowerCase();
function employment(row) {
  const d = parsePeriodString(row.period);
  const month = (year,name)=>year && name ? Number(year)*12+MONTHS.indexOf(name) : NaN;
  return {name:row.organization, current:d.isPresent,
    from:month(d.fromYear,d.fromMonth),to:month(d.toYear,d.toMonth)};
}
export function companyKey(name){
  if(typeof name!=='string')return '';
  return norm(name).normalize('NFKC').replace(/\./g,'').replace(/&/g,' and ')
    .replace(/\bprivate\b/g,'pvt').replace(/\blimited\b/g,'ltd')
    .replace(/\b([a-z])\s+(?=[a-z]\b)/g,'$1').replace(/[,\s]+/g,' ').trim();
}
export function companyLibrary(roles){
  const names=new Map();
  for(const {organization} of roles){
    const key=companyKey(organization);
    if(key && !names.has(key)) names.set(key,organization.trim());
  }
  return names;
}
export function companyPoints(a,b) {
  if (!companyKey(a.name) || companyKey(a.name)!==companyKey(b.name)) return 0;
  if (a.current && b.current) return 10;
  if (a.current || b.current) return 6;
  if (!Number.isFinite(a.to) || !Number.isFinite(b.to)) return 0;
  return Math.max(a.from,b.from)<=Math.min(a.to,b.to) ? 9 : 7;
}

export function suggestPeople(state,options,hidden) {
  const uid = state.user.id;
  const members = new Map();
  for (const person of Object.values(state.profilesMap)) {
    if (person.id!==uid && (!person.full_name || hidden.has(person.id) || state.muted?.has(person.id) ||
        options.network.excluded.has(person.id) || options.peers.has(person.id))) continue;
    members.set(person.id,{person, jobs:[], degrees:[person.credentials], schools:[]});
  }
  const me = members.get(uid);
  if (!me) return [];
  for (const row of state.experiences) members.get(row.profile_id)?.jobs.push(employment(row));
  for (const row of state.educations) {
    const member = members.get(row.profile_id);
    member?.degrees.push(row.degree);
    member?.schools.push(row.institution);
  }
  const interests = new Set(options.interests);
  for (const post of state.posts) {
    const author = members.get(post.author_id);
    if (author) author.topic ??= post.subjects?.find(s=>interests.has(s));
    if (!post.accepted_reply_id) continue;
    const helper = post.post_replies?.find(r=>r.id===post.accepted_reply_id)?.author_id;
    const other = helper===uid ? author : post.author_id===uid && members.get(helper);
    if (other) other.exchange = helper===uid ? 'Accepted your answer' : 'Answered your question';
  }
  const results = [];
  for (const member of members.values()) {
    if (member===me) continue;
    const signals = [];
    const shared = member.person.public_subjects?.find(s=>interests.has(s) || me.person.public_subjects?.includes(s));
    if (shared) signals.push([25,'Shared interest: '+shared]);
    else if (member.topic) signals.push([5,'Posted about '+member.topic]);
    const industry = member.person.industry_code;
    if (industry && norm(industry)===norm(me.person.industry_code))
      signals.push([15,'Same industry: '+industryLabel(industry)]);
    const count = options.network.mutual?.get(member.person.id);
    if (count>0) signals.push([5,count+' mutual connection'+(count===1?'':'s')]);
    if (member.exchange) signals.push([20,member.exchange]);
    for (const [field,points,label] of [['degrees',10,'Shared qualification'],['schools',5,'Studied at']]) {
      const match = member[field].find(s=>norm(s) && me[field].some(t=>norm(t)===norm(s)));
      if (match) signals.push([points,label+' · '+match]);
    }
    let best = 0, company;
    for (const a of me.jobs) for (const b of member.jobs) {
      const points = companyPoints(a,b);
      if (points>best) { best=points; company=b.name; }
    }
    if (best) signals.push([best,'Shared employer · '+company]);
    if (!signals.length) continue;
    signals.sort((a,b)=>b[0]-a[0]);
    results.push({person:member.person,score:signals.reduce((n,s)=>n+s[0],0),
      reasons:signals.slice(0,2).map(s=>s[1])});
  }
  return results.sort((a,b)=>b.score-a.score || a.person.id.localeCompare(b.person.id)).slice(0,3);
}

export function possibleDuplicate(a,b){
  const dates=s=>String(s||'').toLowerCase().replace(/current|ongoing|till date|to date|now/g,'present')
    .replace(/[–—-]/g,'-').replace(/\s/g,'');
  const period=dates(a.period);
  if(!/\d{4}/.test(period)||period!==dates(b.period))return false;
  const x=companyKey(a.organization),y=companyKey(b.organization);
  if(!x||!y)return false;
  if(x===y)return norm(a.role_title||'')===norm(b.role_title||'');
  const [short,long]=x.length<y.length?[x,y]:[y,x];
  return short.length>=3 && long.startsWith(short+' ');
}

export function displayHeadline(profile) {
  const headline=(profile?.headline || '').trim();
  if(headline && !/^(?:peersetu[ ·•|\-]*member|member(?:[ ·•|\-]*peersetu)?)$/i.test(headline)) return headline;
  return '';
}

export function groupRoles(sorted,now=new Date()){
  const companies=new Map();
  for(const role of sorted){
    const key=companyKey(role.organization) || role.id;
    if(!companies.has(key)) companies.set(key,{name:role.organization,roles:[],months:new Set(),complete:true});
    const company=companies.get(key);
    const {from,to,current}=employment(role);
    const end=current?now.getFullYear()*12+now.getMonth():to;
    const valid=Number.isFinite(from)&&Number.isFinite(end)&&end>=from;
    if(valid) for(let i=from;i<=end;i++) company.months.add(i);
    else company.complete=false;
    company.roles.push({...role,duration:valid?duration(end-from+1):''});
  }
  return [...companies.values()].map(c=>({name:c.name,roles:c.roles,duration:c.complete?duration(c.months.size):''}));
}
function duration(n){
  const years=Math.floor(n/12),months=n%12;
  return [years && years+(years===1?' yr':' yrs'),months && months+(months===1?' mo':' mos')].filter(Boolean).join(' ');
}
