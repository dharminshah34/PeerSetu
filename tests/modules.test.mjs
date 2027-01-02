// Run from the project root with Node 24: node --test tests/modules.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { profileLink, postLink } from '../src/links.mjs';
import { reactionBar } from '../src/reactions.mjs';
import { recognition, statusOf, topPosts, orderedReplies } from '../community.mjs';
import { rankQuestions, participantCount, discoverScore, rankDiscover, subjectMatcher } from '../src/discover.mjs';

test('subject matching takes the strongest match and discounts secondary subjects once', ()=>{
  const match = subjectMatcher(['Financial reporting']);
  const score = (...subjects)=>match({feed:'Technical',subjects});
  assert.equal(score('Financial reporting','IFRS'),1);
  assert.equal(score('IFRS','Financial reporting'),.75);
  assert.equal(score('Month-end close'),.7);
  assert.ok(Math.abs(score('React','IFRS')-.525)<1e-10);
  assert.equal(score('Excel'),.5);
  assert.equal(score('React'),0);
  assert.equal(match({feed:'General'}),.25);
  assert.equal(subjectMatcher([])({feed:'General'}),.5);
  assert.equal(subjectMatcher(['Python'])({subjects:['JavaScript']}),.5);
});

test('Discover keeps unrelated posts and breaks ties by publication then ID', ()=>{
  const posts = ['React','IFRS','Financial reporting','IFRS'].map((s,i)=>({
    id:String(i),feed:'Technical',subjects:[s],created_at:'2026-01-0'+(i===0?2:1)+'T00:00:00Z'
  }));
  const order = interests=>rankDiscover(posts,interests,Date.parse('2026-01-03')).map(p=>p.id);
  assert.deepEqual(order(['Financial reporting']),['2','1','3','0']);
  assert.deepEqual(order([]),['0','1','2','3']);
});



test('reaction totals show each kind once, including for authors',()=>{
  const p={feed:'Technical',id:'p',author_id:'author',peer_reactions:[
    {user_id:'a',kind:'Educational'},{user_id:'b',kind:'Educational'},{user_id:'c',kind:'Practical'}]};
  const summary=reactionBar(p,'a').split('</summary>')[0];
  assert.equal(summary.match(/Educational/g).length,1);
  assert.match(summary,/Educational 2/);
  assert.match(summary,/Practical 1/);
  assert.match(summary,/mine/);
  assert.doesNotMatch(reactionBar(p,'author'),/button|mine/);
  assert.equal(reactionBar({...p,peer_reactions:[]},'author'),'');
});

test('long and multiline previews expand safely and shared posts show in full',async()=>{
  const {postBody}=await import('../src/preview.mjs');
  assert.doesNotMatch(postBody('Short'),/Read more/);
  const body='A'.repeat(500)+'<img src=x>';
  assert.match(postBody(body),/Read more/);
  assert.match(postBody('text\n'.repeat(8)),/Show less/);
  assert.doesNotMatch(postBody(body),/<img/);
  assert.doesNotMatch(postBody(body,true),/Read more/);
});

test('one participant across replies, reactions and saves, excluding the author', ()=>{
  const post = {feed:'Technical',author_id:'a',peer_reactions:[{user_id:'b',kind:'Interesting'}],
    post_replies:['a','b','b'].map(author_id=>({author_id}))};
  assert.equal(participantCount(post,['a','b']),1);
  post.peer_reactions=[];
  assert.equal(participantCount(post),1);
  post.post_replies=[];
  assert.equal(participantCount(post),0);
});

test('Discover handbook example and publication age boundaries', ()=>{
  const post={feed:'Technical',created_at:'2026-01-01T00:00:00Z'};
  const at=days=>Date.parse(post.created_at)+days*86400000;
  assert.equal(discoverScore(post,1,10,at(12)),86);
  assert.deepEqual([7,8,31,91,181,366].map(d=>discoverScore(post,0,0,at(d))),[20,16,12,8,4,0]);
  assert.equal(discoverScore({...post,feed:'General'},0,0,at(2)),10);
});

// Load the same modules as the browser, but never connect to a database.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'https://esm.sh/@supabase/supabase-js@2') {
      return { shortCircuit: true, url: 'data:text/javascript,export function createClient(){return {}}' };
    }
    return next(specifier, context);
  }
});
const { state, options, profileFields } = await import('../src/core.mjs');
test('sharing stops before opening a dialog for private or missing posts',async()=>{
  const {createSharing}=await import('../src/share.mjs');
  const previous=state.posts;
  try {
    state.posts=[{id:'private',audience:'peers'},{id:'unknown'}];
    const sharing=createSharing({});
    for(const id of ['private','unknown','missing'])sharing.sharePost(id);
  } finally {state.posts=previous;}
});
const { initNavigation } = await import('../src/navigation.mjs');

const {industryCode,industryLabel,suggestPeople} = await import('../src/people.mjs');
test('industry values preserve known codes and allow custom labels',()=>{
  assert.equal(industryCode('financial SERVICES'),'finance');
  assert.equal(industryCode('  Aerospace   Engineering '),'Aerospace Engineering');
  assert.equal(industryLabel('Aerospace'),'Aerospace');
  assert.equal(industryCode(' '),null);
  assert.equal(industryCode('<script>'),false);
});
const {educationRows,suggestions} = await import('../src/onboarding.mjs');
const {importDocument} = await import('../src/import-document.mjs');
const {initSearch}=await import('../src/search.mjs');
const {supabase:searchClient}=await import('../src/core.mjs');
hooks.deregister();

test('blocked results require a name search and offer only confirmed unblock',async t=>{
  const previous={...state};
  const elements={};
  const old={document:globalThis.document,confirm:globalThis.confirm,location:globalThis.location};
  t.after(()=>{
    Object.assign(state,previous);
    for(const [key,value] of Object.entries(old)) {
      if(value===undefined) delete globalThis[key]; else globalThis[key]=value;
    }
    delete searchClient.from;
    delete searchClient.rpc;
  });
  globalThis.document={getElementById:id=>elements[id]??={showModal(){this.open=true;},focus(){}}};
  Object.assign(state,{user:{id:'a'},profilesMap:{},posts:[]});
  let removed, refreshed=false;
  globalThis.location={reload(){refreshed=true;}};
  searchClient.rpc=async()=>({data:[{target_id:'b',full_name:'Jo Rao',avatar_url:'photo'}]});
  searchClient.from=table=>({
    select(){return this;},or(){return {data:[]};},eq(){return {data:[]};},
    delete(){assert.equal(table,'member_controls');return this;},
    match(pair){removed=pair;return {};}
  });
  initSearch({});
  await elements['search-launch'].onclick();
  const results=elements['search-results'];
  assert.doesNotMatch(results.innerHTML,/Jo Rao/);
  elements['search-query'].value='rao';
  elements['search-query'].oninput();
  assert.match(results.innerHTML,/Jo Rao<small>You blocked this member/);
  assert.match(results.innerHTML,/src="photo"/);
  assert.deepEqual(results.innerHTML.match(/data-find="[^"]+"/g),['data-find="unblock"']);
  const btn={dataset:{find:'unblock',key:'b'}};
  const click=()=>results.onclick({target:{closest:()=>btn}});
  globalThis.confirm=()=>false;
  await click();
  assert.equal(removed,undefined);
  globalThis.confirm=()=>true;
  await click();
  assert.deepEqual(removed,{owner_id:'a',target_id:'b',kind:'block'});
  assert.ok(refreshed);
});

test('CV review reads alternative education fields and missing education safely',()=>{
  assert.deepEqual(educationRows({profile:{education:[{university:'ABC',qualification:'BCom',start_year:2019,end_year:2022}]}}),
    [{institution:'ABC',degree:'BCom',period:'2019 – 2022'}]);
  assert.deepEqual(educationRows({experiences:[]}),[]);
  assert.deepEqual(educationRows({educations:[{institution:'ABC',degree:'MBA',period:'2023'}]}),
    [{institution:'ABC',degree:'MBA',period:'2023'}]);
});

test('onboarding uses the current role and leaves uncertain industry blank',()=>{
  assert.deepEqual(suggestions({experiences:[{role_title:'Clerk',period:'2019'},
    {role_title:'Analyst',organization:'Sample Bank',period:'2021 - Present'}]}),
    {headline:'Analyst',industry:'finance'});
  assert.equal(suggestions({profile:{headline:'Accountant'}}).industry,'');
});

test('image and text conversion produce PDF page references and valid offsets',async t=>{
  const oldDoc=globalThis.document, oldBitmap=globalThis.createImageBitmap;
  t.after(()=>{ globalThis.document=oldDoc;globalThis.createImageBitmap=oldBitmap; });
  globalThis.createImageBitmap=async()=>({width:1000,height:3000,close(){}});
  globalThis.document={createElement:()=>({
    getContext(){return {canvas:this,fillRect(){},drawImage(){},fillText(){},measureText(s){return {width:s.length*10}}};},
    toBlob(done){done(new Blob(['fixture']))}
  })};
  for (const [file,text,pages] of [[{type:'image/png'},'',2],[null,'Example role',1]]) {
    const pdf=await (await importDocument(file,text)).text();
    assert.ok(pdf.includes('/Count '+pages+' '));
    const offset=Number(pdf.split('startxref\n')[1].split('\n')[0]);
    assert.equal(pdf.slice(offset,offset+4),'xref');
    const refs=[...pdf.matchAll(/(\d{10}) 00000 n/g)];
    assert.equal(refs.length,pages*3+2);
    refs.forEach((ref,i)=>assert.ok(pdf.slice(Number(ref[1])).startsWith((i+1)+' 0 obj')));
  }
  await assert.rejects(importDocument({type:'application/pdf',size:6*1024*1024}),/5 MB/);
});

test('suggestions exclude peers, requests, self and dismissals and cap visible reasons',()=>{
  const ids=['a','b','c','d','e'];
  const data={user:{id:'a'},profilesMap:Object.fromEntries(ids.map(id=>[id,{id,full_name:id,credentials:'MBA'}])),
    experiences:ids.map(profile_id=>({profile_id,organization:'Sample',period:'Jan 2020 - Mar 2022'})),
    educations:[],posts:[{author_id:'e',subjects:['Excel']}]};
  const opts={interests:['Excel'],network:{excluded:new Set(['b'])},peers:new Set(['c'])};
  const result=()=>suggestPeople(data,opts,new Set(['d']));
  assert.deepEqual(result().map(x=>x.person.id),['e']);
  assert.equal(result()[0].score,24);
  assert.equal(result()[0].reasons.length,2);
  data.experiences[4].period='Jan 2023 - Present';
  assert.equal(result()[0].score,21);
  data.experiences[0].period='Jan 2024 - Present';
  assert.equal(result()[0].score,25);
  data.profilesMap.a.industry_code='media';
  data.profilesMap.e.industry_code='media';
  data.profilesMap.e.public_subjects=['Excel','Excel'];
  opts.network.mutual=new Map([['e',4]]);
  assert.equal(result()[0].score,65);
  assert.deepEqual(result()[0].reasons,['Shared interest: Excel','Same industry: Media & entertainment']);
  assert.equal(data.profilesMap.a.public_subjects,undefined);
});

test('public profile reads exclude private verification fields', () => {
  assert.ok(profileFields.split(',').includes('verified_domain'));
  assert.doesNotMatch(profileFields, /verified_work_email|work_verified_at|\*/);
  for (const feature of ['auth', 'data', 'network']) {
    const code = readFileSync(new URL('../src/' + feature + '.mjs', import.meta.url), 'utf8');
    assert.match(code, /select\(profileFields\)/);
    assert.doesNotMatch(code, /from\('profiles'\)\s*\.select\('\*'\)/);
  }
});

test('feed and profile history restore filters and canonical shared links', t => {
  const location = { origin: 'https://demo.invalid', pathname: '/app/', hash: '' };
  const elements = new Map();
  const document = {
    getElementById(id) {
      if (!elements.has(id)) elements.set(id, { style: {} });
      return elements.get(id);
    },
    querySelectorAll: () => []
  };
  const history = {
    pushState(data, title, hash) { this.state = data; location.hash = hash; }
  };
  Object.assign(globalThis, { location, history, document, window: { scrollTo() {} } });
  t.after(() => {
    for (const key of ['location','history','document','window']) delete globalThis[key];
  });
  const nav = initNavigation({ render() {} });
  state.tab = 'Technical';
  state.tag = 'Finance & Tax';
  options.mode = 'Trending';
  options.filter = 'Practical';
  nav.recordPage();
  const feed = location.hash;
  assert.match(feed, /^#technical\/trending\?/);
  nav.setView('profile', 'alice');
  assert.equal(profileLink('alice'), location.origin + location.pathname + location.hash);
  assert.notEqual(profileLink('alice'), profileLink('bob'));
  assert.equal(postLink('123'), 'https://demo.invalid/app/#post-123');
  location.hash = feed;
  state.tag = 'All';
  options.filter = '';
  nav.restorePage();
  assert.equal(state.view, 'feed');
  assert.equal(options.filter, 'Practical');
  assert.equal(state.tag, 'Finance & Tax');
});

test('legacy reaction appears under its current label and counts once', () => {
  const post = { id: 'p', author_id: 'a', feed: 'Technical', peer_reactions: [
    { user_id: 'b', kind: 'Expert Insight' },
    { user_id: 'c', kind: 'Interesting' },
    { user_id: 'a', kind: 'Practical' }
  ] };
  assert.deepEqual(recognition([post]), [['Insightful', 1]]);
  assert.match(reactionBar(post, 'b'), /Insightful 1/);
  assert.doesNotMatch(reactionBar(post, 'a'), /<button/);
});

test('conflicting test votes do not add recognition', () => {
  const post = {id:'p',author_id:'a',feed:'Technical',peer_reactions:[
    {user_id:'b',kind:'Practical'}, {user_id:'b',kind:'Educational'}
  ]};
  assert.deepEqual(recognition([post]), []);
  post.peer_reactions = [{user_id:'b',kind:'Educational'}];
  assert.equal(reactionBar(post,'b').match(/aria-pressed="true"/g).length, 1);
  assert.deepEqual(recognition([post]), [['Educational',1]]);
});

test('clarifications stay unanswered until another visible member replies', () => {
  const question = { author_id:'asker', post_replies: [] };
  assert.equal(statusOf(question), 'Unanswered');
  question.post_replies.push({id:'self',author_id:'asker'}, {id:'unknown'});
  assert.equal(statusOf(question), 'Unanswered');
  question.post_replies.push({ id: 'r', author_id:'helper' });
  assert.equal(statusOf(question), 'Awaiting Solution');
  question.post_replies.pop();
  assert.equal(statusOf(question), 'Unanswered');
  question.accepted_reply_id = 'r';
  assert.equal(statusOf(question), 'Solved');
});
test('recent lists enforce distinct reactors, age, and weight only on ties', ()=>{
  const now = Date.parse('2026-01-10');
  const post=(id,n,h,kind='Interesting',feed='Technical')=>({
    id,feed,audience:'everyone',author_id:'owner',created_at:new Date(now-h*3600000).toISOString(),
    peer_reactions:Array.from({length:n},(_,i)=>({user_id:String(i),kind}))
  });
  const few=post('few',2,1);
  few.peer_reactions.push(few.peer_reactions[0],{user_id:'owner',kind:'Interesting'});
  few.post_replies=[{author_id:'extra'}];
  const list=[few,post('a',3,1),post('b',3,167,'Practical'),post('c',4,4),post('old',8,168)];
  assert.deepEqual(topPosts(list,now).map(p=>p.id),['c','b','a']);
  for (const audience of ['peers','unknown',null,undefined,'']) {
    for (const feed of ['Technical','General']) {
      assert.deepEqual(topPosts([{...post('private',10,1,'Interesting',feed),audience}],now),[]);
    }
  }
  assert.deepEqual(topPosts([post('x',3,47,'Supportive','General'),
    post('y',5,48,'Interesting','General')],now).map(p=>p.id),['x']);
});

test('composer and post labels explain accepted connections and future access',()=>{
  assert.match(readFileSync('index.html','utf8'), /value="peers">Accepted connections only</);
  assert.match(readFileSync('src/posts.mjs','utf8'), /People who connect with you later will also see this post/);
  for (const file of ['feed','profile']) assert.match(readFileSync('src/'+file+'.mjs','utf8'), /Accepted connections only/);
});

test('questions prioritize relevant open requests and put accepted answers first', ()=>{
  const q=(id,day)=>({id,author_id:'asker',subjects:['Excel'],created_at:'2026-01-0'+day});
  const replies=[q('early',1),{...q('accepted',2),author_id:'helper'}];
  const solved={...q('s',1),post_replies:replies,accepted_reply_id:'accepted'};
  const open={...q('open',1),post_replies:replies};
  const list=[solved,open,{...q('new',3),post_replies:[replies[0]]},q('old',2),{...q('other',1),subjects:['React']}];
  assert.deepEqual(rankQuestions(list,['Excel']).map(p=>p.id),['old','new','open','s','other']);
  assert.deepEqual(orderedReplies(solved).map(p=>p.id),['accepted','early']);
  assert.equal(orderedReplies(open)[0].id,'early');
});

test('industry search includes custom entries and filters case-insensitively',async()=>{
  const {industryMatches}=await import('../src/people.mjs');
  const profiles={one:{industry_code:'finance'},two:{industry_code:'Aerospace'}};
  assert.deepEqual(industryMatches(profiles,' FINAN '),['Financial services']);
  assert.deepEqual(industryMatches(profiles,'space'),['Aerospace']);
  assert.deepEqual(industryMatches(profiles,'zzzz'),[]);
});

test('cleared headlines and placeholders stay blank even with current roles',async()=>{
  const {displayHeadline}=await import('../src/people.mjs');
  const role={profile_id:'a',role_title:'Lead',organization:'Studio',period:'May 2020 - Present'};
  assert.equal(displayHeadline({id:'a',headline:'Member • PeerSetu'},[role]),'');
  assert.equal(displayHeadline({id:'a',headline:''},[role]),'');
  assert.equal(displayHeadline({id:'b',headline:'PeerSetu Member'},[role]),'');
  assert.equal(displayHeadline({id:'a',headline:'Designer'},[role]),'Designer');
});
test('company tenure counts shared months once and excludes gaps',async()=>{
  const {groupRoles}=await import('../src/people.mjs');
  const roles=['Oct 2015 - Dec 2017','Aug 2014 - Sep 2015','Aug 2013 - Aug 2014','Aug 2010 - Aug 2013'].map((period,i)=>({period,organization:i?'Studio':' STUDIO '}));
  const [group]=groupRoles(roles);
  assert.equal(group.roles.length,4);
  assert.equal(group.duration,'7 yrs 5 mos');
  assert.equal(group.roles[0].duration,'2 yrs 3 mos');
  assert.equal(groupRoles([roles[0],roles[2]])[0].duration,'3 yrs 4 mos');
  assert.equal(groupRoles([{organization:'Studio',period:'2019'}])[0].duration,'');
});
test('incoming requests exclude sent, unrelated and already accepted connections',async()=>{
  const {connectionLists}=await import('../src/network.mjs');
  const pending=(requester_id,receiver_id)=>({requester_id,receiver_id,status:'pending'});
  const rows=[pending('a','me'),pending('me','b'),pending('c','d'),pending('e','me'),
    {...pending('me','e'),status:'accepted'}];
  const {accepted,incoming}=connectionLists(rows,'me');
  assert.deepEqual([...accepted],['e']);
  assert.deepEqual(incoming,[rows[0]]);
});

test('company library matches imported names without merging unrelated employers',async()=>{
  const {companyLibrary,companyKey,groupRoles,companyPoints,industryCode}=await import('../src/people.mjs');
  assert.equal(industryCode(undefined),null);
  const names=['S. R. Batliboi & Co. LLP','SR Batliboi and Co LLP','S R Batliboi & Co LLP','S.R. Batliboi & Co. LLP'];
  const roles=names.map((organization,i)=>({organization,role_title:['Assistant Manager','Executive','CSS','Intern'][i]}));
  assert.equal(companyLibrary(roles).size,1);
  assert.equal(groupRoles(roles)[0].roles.length,4);
  assert.equal(companyKey('Example Private Limited'),companyKey('Example Pvt. Ltd.'));
  assert.notEqual(companyKey('Example Services'),companyKey('Example Retail'));
  assert.equal(companyPoints({name:names[0],current:true},{name:names[1],current:true}),10);
});

test('short employer names with matching dates prompt review without merging promotions',async()=>{
  const {possibleDuplicate}=await import('../src/people.mjs');
  const a={organization:'Studio',role_title:'Finance',period:'Aug 2022 – Present'};
  const b={organization:'Studio Services India LLP, Mumbai',role_title:'Accountant',period:'Aug 2022 - Current'};
  assert.ok(possibleDuplicate(a,b)&&possibleDuplicate(b,a));
  assert.ok(!possibleDuplicate(a,{...b,period:'Aug 2021 - Present'}));
  assert.ok(!possibleDuplicate(a,{...a,role_title:'Director'}));
});

test('badges distinguish reviewed profiles from work email verification',async()=>{
  const {verifiedBadgeHTML}=await import('../src/ui.mjs');
  assert.equal(verifiedBadgeHTML(undefined),'');
  assert.doesNotMatch(verifiedBadgeHTML({work_domain:'example.org'}),/gold-badge/);
  const b={gold:true,employer:'A & B',work_state:'verified',expires_at:'2099-01-01'};
  assert.match(verifiedBadgeHTML(b),/gold-badge/);
  assert.match(verifiedBadgeHTML(b),/Verified at A &amp; B/);
  for(const invalid of [{gold:true},{...b,expires_at:'2020-01-01'},{...b,work_state:'pending'},{...b,work_state:'declined'}])
    assert.equal(verifiedBadgeHTML(invalid),'');
  assert.doesNotMatch(verifiedBadgeHTML({work_domain:'<script>'}),/<script>/);
});
