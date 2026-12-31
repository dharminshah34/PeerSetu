// Local Model A calculator. Supply eligible, distinct save participants
// only in tests. Private saver identities must stay on the server.
import { activeVotes, domains, questionStates, statusOf, subjects } from '../community.mjs?v=four';

const domainIndex = new Map();
for (const [domain, names] of Object.entries(domains)) {
  for (const name of names.split('|')) {
    if (!domainIndex.has(name)) domainIndex.set(name, []);
    domainIndex.get(name).push(domain);
  }
}

// Direct links only. An overlapping domain does not create a close link.
const related = new Map();
for (const [a,b] of [
  ['Financial reporting','Month-end close'], ['Financial reporting','IFRS'],
  ['Financial reporting','Ind AS'], ['Reconciliation','Month-end close'],
  ['Excel','Financial modelling'], ['GST','E-invoicing'],
  ['Artificial intelligence','Machine learning'], ['Artificial intelligence','Generative AI'],
  ['Generative AI','LLMs'], ['LLMs','RAG'], ['SQL','PostgreSQL'],
  ['JavaScript','TypeScript'], ['JavaScript','React']
]) {
  if (!domainIndex.has(a) || !domainIndex.has(b)) continue;
  for (const [from,to] of [[a,b],[b,a]]) {
    if (!related.has(from)) related.set(from, []);
    related.get(from).push(to);
  }
}

export function subjectMatcher(interests) {
  const exact = new Set(interests.filter(s=>subjects.includes(s)));
  const close = new Set([...exact].flatMap(s=>related.get(s) || []));
  const fields = new Set([...exact].flatMap(s=>domainIndex.get(s) || []));
  return post=>{
    if (!exact.size) return .5;
    if (!post.subjects?.length) return post.feed==='General' ? .25 : 0;
    let best = 0;
    for (const [index,name] of post.subjects.slice(0,3).entries()) {
      const match = exact.has(name) ? 1 : close.has(name) ? .7 :
        domainIndex.get(name)?.some(d=>fields.has(d)) ? .5 : 0;
      best = Math.max(best,match*(index===0 ? 1 : .75));
    }
    return best;
  };
}

export function rankDiscover(posts, interests, now=Date.now()) {
  const relevance = subjectMatcher(interests);
  return posts.map(post=>({
    post, score:discoverScore(post,relevance(post),post.participants ?? participantCount(post),now)
  })).sort((a,b)=>b.score-a.score ||
    Date.parse(b.post.created_at)-Date.parse(a.post.created_at) ||
    String(a.post.id).localeCompare(String(b.post.id))).map(x=>x.post);
}

export function participantCount(post, savers = []) {
  const members = new Set([...savers, ...activeVotes(post).map(v=>v.user_id),
    ...(post.post_replies || []).map(reply=>reply.author_id)]);
  members.delete(post.author_id);
  return [...members].filter(Boolean).length;
}

export function discoverScore(post, relevance, participants, now=Date.now()) {
  const hours = Math.max(0, now-Date.parse(post.created_at))/3600000;
  const days = Math.floor(hours/24);
  const freshness = post.feed === 'General' ? 1/(1+hours/48)
    : days<=7 ? 1 : days<=30 ? .8 : days<=90 ? .6 : days<=180 ? .4 : days<=365 ? .2 : 0;
  return 50*relevance + 30*participants/(participants+5) + 20*freshness;
}

export function rankQuestions(posts, interests) {
  const match = subjectMatcher(interests);
  return posts.map(post=>({post, relevance:match(post), priority:questionStates.indexOf(statusOf(post))}))
    .sort((a,b)=>Number(b.relevance>0)-Number(a.relevance>0) ||
      a.priority-b.priority || b.relevance-a.relevance ||
      Date.parse(a.post.created_at)-Date.parse(b.post.created_at) ||
      String(a.post.id).localeCompare(String(b.post.id))).map(x=>x.post);
}
