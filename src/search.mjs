import {displayHeadline,industryLabel} from './people.mjs';
import { esc, avatarHTML } from './ui.mjs';
import { searchSubjects } from '../community.mjs?v=four';
import { communityEnabled, state, supabase, options } from './core.mjs';
import { unblockMember } from './controls.mjs';

export function initSearch({ visitPost, setView, requireAuth, getMessenger, refreshConnections, hydrateNetworkButtons, render }) {
  function mountSearch() {
    const panel = document.getElementById('search-panel');
    const query = document.getElementById('search-query');
    const tabs = document.getElementById('search-tabs');
    const results = document.getElementById('search-results');
    const groups = communityEnabled ? ['All','People','Posts','Questions','Subjects'] : ['All','People','Posts'];
    const clean = s => String(s ?? '').normalize('NFKC').trim().toLowerCase();
    let group, uid, relations, following, version = 0, limit;
    let blocked = new Map();
    const button = (action,id,label,disabled=false) =>
      `<button class="btn-ghost btn-sm" data-find="${action}" data-key="${esc(id)}" ${disabled?'disabled':''}>${esc(label)}</button>`;
    function person(p) {
      if (blocked.has(p.id)) {
        const {full_name,avatar_url}=blocked.get(p.id);
        return `<div class="result-row">${avatarHTML({full_name,avatar_url})}
          <span class="result-title">${esc(full_name || 'Member')}<small>You blocked this member</small></span>
          ${button('unblock',p.id,'Unblock')}</div>`;
      }
      const relation = relations?.get(p.id);
      const connected = relation==='accepted';
      const followed = following?.has(p.id);
      const connect = connected ? button('message',p.id,'Message') :
        relation==='incoming' ? button('profile',p.id,'Respond') :
        button('connect',p.id,relation?'Requested':'Connect',!!relation || !relations);
      return `<div class="result-row">${avatarHTML(p)}
      <button class="result-title" data-find="profile" data-key="${esc(p.id)}">
        ${esc(p.full_name || 'Member')}<small>${esc([displayHeadline(p,state.experiences),connected?'Connected':''].filter(Boolean).join(' · '))}</small>
      </button>${button('follow',p.id,followed?'Unfollow':'Follow',!following)}${connect}</div>`;
    }
    function draw() {
      const term = clean(query.value);
      const words = term.split(/\s+/);
      const matches = text => words.every(w=>clean(text).includes(w));
      const people = Object.values(state.profilesMap).filter(p=>p.id!==uid && !blocked.has(p.id) &&
        matches([p.full_name,p.headline,p.location,p.credentials,industryLabel(p.industry_code)].join(' ')))
        .concat(term ? [...blocked].filter(([,p])=>matches(p.full_name)).map(([id,p])=>({id,full_name:p.full_name})) : [])
        .sort((a,b)=>Number(clean(b.full_name).startsWith(term))-Number(clean(a.full_name).startsWith(term)));
      const subjects = new Set(state.posts.flatMap(p=>p.subjects||[]));
      const topics = searchSubjects(term).filter(s=>subjects.has(s));
      const posts = state.posts.filter(p=>matches([p.title,p.body,p.tag,p.author?.full_name,...(p.subjects||[])].join(' ')) ||
        p.subjects?.some(s=>topics.includes(s)));
      const lists = {People:people,Posts:posts.filter(p=>p.feed!=='Q&A'),Questions:posts.filter(p=>p.feed==='Q&A'),Subjects:topics};
      tabs.innerHTML = groups.map(g=>`<button class="${group===g?'btn':'btn-ghost'} btn-sm" data-group="${g}" aria-pressed="${g===group}">${g}</button>`).join('');
      const sections = group==='All' ? (term?groups.slice(1):['People']) : [group];
      results.innerHTML = sections.map(g=>{
        const rows = lists[g];
        if (!rows.length) return '';
        const max = group==='All'?4:limit;
        const html = rows.slice(0,max).map(x=>{
          if (g==='People') return person(x);
          if (g==='Subjects') return button('topic',x,x);
          return `<div class="result-row"><button class="result-title" data-find="post" data-key="${esc(x.id)}">${esc(x.title)}
          <small>${esc(x.feed)} · ${esc(x.author?.full_name || 'Member')}</small></button></div>`;
        }).join('');
        return `<h3>${g} · ${rows.length}</h3>${html}`+(rows.length>max?button('more',g,'Show more'):'');
      }).join('') || '<p>No matches found. Try a shorter name or another subject.</p>';
    }
    document.getElementById('search-launch').onclick = async () => {
      const token = ++version;
      uid = state.user?.id;
      blocked = new Map();
      relations = uid ? null : new Map();
      following = uid ? null : new Set();
      group='All'; limit=15; query.value='';
      draw();
      panel.showModal();
      query.focus();
      if (!uid) return;
      const [friends, follows, hidden] = await Promise.all([
        supabase.from('connections').select('requester_id,receiver_id,status').or(`requester_id.eq.${uid},receiver_id.eq.${uid}`),
        supabase.from('follows').select('following_id').eq('follower_id',uid),
        supabase.rpc('my_blocked_search')
      ]);
      if (token!==version || !panel.open || uid!==state.user?.id) return;
      if (!hidden.error) blocked=new Map(hidden.data.map(p=>[p.target_id,p]));
      if (!friends.error) {
        relations = new Map();
        for (const row of friends.data) {
          const out = row.requester_id===uid;
          const id = out ? row.receiver_id : row.requester_id;
          if (relations.get(id)!=='accepted') relations.set(id,row.status==='accepted'?'accepted':out?'requested':'incoming');
        }
      }
      if (!follows.error) following = new Set(follows.data.map(x=>x.following_id));
      draw();
      if (hidden.error) results.insertAdjacentHTML('afterbegin','<p>Blocked members are unavailable in search. Use Muted &amp; blocked on your profile.</p>');
      if (friends.error || follows.error) results.insertAdjacentHTML('afterbegin','<p>Some actions are unavailable. Reopen search to retry.</p>');
    };
    query.oninput = () => { limit=15; results.scrollTop=0; draw(); };
    query.onkeydown = e => { if(e.key==='Enter') e.preventDefault(); };
    tabs.onclick = e => {
      if (!e.target.dataset.group) return;
      group=e.target.dataset.group; limit=15; results.scrollTop=0; draw();
    };
    results.onclick = async e => {
      const btn = e.target.closest('[data-find]');
      if (!btn) return;
      const {find,key} = btn.dataset;
      if (find==='unblock') {
        if (btn.disabled || !blocked.has(key)) return;
        btn.disabled=true;
        try { return await unblockMember(uid,key); }
        finally { btn.disabled=false; }
      }
      if (find==='more') { limit=group==='All'?15:limit+15; group=key; return draw(); }
      if (find==='topic') { query.value=key; group='All'; limit=15; draw(); return; }
      if (find==='post') {
        panel.close();
        if (location.hash==='#post-'+key) visitPost();
        else location.hash='post-'+key;
        return;
      }
      if (find==='profile') { panel.close(); state.profileTab='posts'; return setView('profile',key); }
      if (!uid || uid!==state.user?.id) { panel.close(); return requireAuth(); }
      if (find==='message') { panel.close(); return getMessenger().open(key,true); }
      btn.disabled=true;
      const token=version;
      const unfollow=find==='follow' && following.has(key);
      const pair={follower_id:uid,following_id:key};
      const request = find==='follow'
        ? (unfollow ? supabase.from('follows').delete().match(pair) : supabase.from('follows').insert(pair)).select('following_id')
        : supabase.from('connections').insert({requester_id:uid,receiver_id:key,status:'pending'}).select('requester_id');
      const {data,error} = await request;
      if (token!==version || uid!==state.user?.id) return;
      if (error || !data?.length) {
        btn.disabled=false;
        results.insertAdjacentHTML('afterbegin','<p role="alert">Could not confirm this action. Check the member’s profile.</p>');
        return;
      }
      if (unfollow) {
        following.delete(key);
        if (relations?.get(key)!=='accepted') options.peers.delete(key);
      } else if (find==='follow') { following.add(key); options.peers.add(key); }
      else relations.set(key,'requested');
      draw();
      refreshConnections();
      if (state.view==='profile') hydrateNetworkButtons();
      else if (communityEnabled && options.mode==='My Peers') render();
    };
  }
  mountSearch();
  document.getElementById('find-peers').onclick = () => {
    document.getElementById('search-launch').click();
    document.querySelector('#search-tabs [data-group="People"]').click();
    document.getElementById('search-query').focus();
  };
}
