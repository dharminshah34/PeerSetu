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
export function industryCode(text) {
  const value=text.normalize('NFKC').trim().replace(/\s+/g,' ');
  if (!value) return null;
  if (value.length>60 || /[<>\p{Cc}]/u.test(value) || !/[\p{L}\p{N}]/u.test(value)) return false;
  return Object.keys(industries).find(k=>[k,industries[k].toLowerCase()].includes(value.toLowerCase())) || value;
}
export function fillIndustries(list,profiles) {
  const choices=new Set([...Object.values(industries),...Object.values(profiles).map(p=>industryLabel(p.industry_code)).filter(Boolean)]);
  list.replaceChildren(...[...choices].sort().map(label=>new Option(label,label)));
}
const norm = s=>(s||'').trim().replace(/\s+/g,' ').toLowerCase();
function employment(row) {
  const d = parsePeriodString(row.period);
  const month = (year,name)=>year && name ? Number(year)*12+MONTHS.indexOf(name) : NaN;
  return {name:row.organization, current:d.isPresent,
    from:month(d.fromYear,d.fromMonth),to:month(d.toYear,d.toMonth)};
}
function companyPoints(a,b) {
  if (!norm(a.name) || norm(a.name)!==norm(b.name)) return 0;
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
