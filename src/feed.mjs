import {postBody} from './preview.mjs';
import {libraryName, keyOf} from './catalog.mjs';
import { toast, esc, avatarHTML, timeAgo, verifiedBadgeHTML } from './ui.mjs';
import { subjects, searchSubjects, kinds, topPosts, orderedReplies, questionStates, statusOf, activeVotes } from '../community.mjs?v=four';
import { state, options, DESC, communityEnabled, TAGS, supabase } from './core.mjs';
import { modes, rememberFeed, loadPeers } from './preferences.mjs';
import { reactionBar } from './reactions.mjs';
import { rankDiscover, rankQuestions } from './discover.mjs';

import { displayHeadline, suggestPeople } from './people.mjs';

export function createFeed({ requireAuth, recordPage, renderProfilePage, visitPost, setView }) {
  const dismissed = new Map();
  const hiddenQuestions = new Map();
  function drawSuggestions() {
    const box = document.getElementById('suggestions');
    const uid = state.user?.id;
    box.hidden = true;
    box.replaceChildren();
    if (!uid || options.network?.owner!==uid) return;
    const key = 'peersetu:dismissed:'+uid;
    if (!dismissed.has(uid)) {
      try { dismissed.set(uid,new Set(JSON.parse(localStorage.getItem(key) || '[]'))); }
      catch { dismissed.set(uid,new Set()); }
    }
    const hidden = dismissed.get(uid);
    const people = suggestPeople(state,options,hidden);
    if (!people.length) return;
    box.innerHTML = '<h3>People you may know</h3>'+people.map(({person,reasons})=>
      `<article><button data-profile="${esc(person.id)}">${esc(person.full_name)}</button>
      <small>${esc(reasons.join(' · '))}</small>
      <button data-dismiss="${esc(person.id)}">Dismiss</button></article>`).join('');
    box.hidden = false;
    box.onclick = e=>{
      const {profile,dismiss} = e.target.dataset;
      if (profile) setView('profile',profile);
      if (!dismiss) return;
      hidden.add(dismiss);
      try { localStorage.setItem(key,JSON.stringify([...hidden])); }
      catch { toast('Dismissed for this session only.'); }
      drawSuggestions();
    };
  }
  function subjectPicker(id, selected, label, save, available = null, suggestions = []) {
    const el = document.getElementById(id);
    el.hidden = available?.size === 0;
    if (el.hidden) return;
    el.innerHTML = '<div class="label-sm">'+label+'</div><div class="chosen"></div><input type="search" aria-label="'+label+'" placeholder="Search subjects"><div class="matches"></div>';
    const input = el.querySelector('input');
    if (id === 'post-subjects') input.placeholder = 'Search all subjects';
    const choices = el.querySelector('.matches');
    const draw = () => {
      const term = input.value.trim();
      const visible = s => !available || available.has(s);
      el.querySelector('.chosen').innerHTML = selected.filter(visible).map(s=>`<button type="button" class="act on" data-topic="${esc(s)}">${esc(s)} ×</button>`).join('');
      const list = term ? searchSubjects(term).filter(s=>visible(s) && !selected.includes(s)).slice(0,8)
        : suggestions.filter(s=>!selected.includes(s));
      choices.innerHTML = list.map(s=>`<button type="button" data-topic="${esc(s)}">+ ${esc(s)}</button>`).join('') ||
        (term ? (available ? '<small>No other matching subjects with posts in this feed.</small>' :
          '<small>No other matching subjects.</small>') : '');
      if (!available && term && state.user) {
        const name=libraryName(term,subjects);
        if (!name || subjects.includes(name) || selected.some(s=>keyOf(s)===keyOf(name))) return;
        const similar=document.createElement('button');
        similar.type='button';
        similar.textContent='Find similar topics with AI';
        similar.onclick=async ()=>{
          const owner=state.user.id;
          similar.disabled=true;
          similar.textContent='Checking the library…';
          try {
            const {data,error}=await supabase.functions.invoke('topic-match',{body:{name}});
            if (owner!==state.user?.id || !similar.isConnected) return;
            if (error || !Array.isArray(data?.matches)) throw Error();
            const matches=[...new Set(data.matches)].filter(s=>subjects.includes(s) && !selected.includes(s) && !list.includes(s)).slice(0,3);
            similar.textContent=matches.length?'Similar topics':'No other close matches';
            for (const s of matches) {
              const option=document.createElement('button');
              option.type='button';
              option.dataset.topic=s;
              option.textContent='+ '+s;
              choices.insertBefore(option,add);
            }
          } catch {
            similar.textContent='Matching unavailable. You can still add this topic.';
          }
        };
        choices.append(similar);
        const add=document.createElement('button');
        add.type='button';
        add.textContent='+ Add “'+name+'” to the shared library';
        add.onclick=async ()=>{
          if (id==='post-subjects' && selected.length>=3) return toast('Choose up to three subjects.');
          if (id==='ed-subjects' && selected.length>=5) return toast('Choose up to five public topics.');
          add.disabled=true;
          const owner=state.user.id;
          const {data,error}=await supabase.rpc('add_library_subject',{proposal:name});
          if (owner!==state.user?.id || !add.isConnected) return;
          if (error || !data) {
            add.disabled=false;
            return toast('Could not add this topic. Check the name or try again later.');
          }
          if (!subjects.includes(data)) subjects.push(data);
          if ((id==='post-subjects' && selected.length>=3) || (id==='ed-subjects' && selected.length>=5)) {
            draw();
            return toast('Topic added to the library. Remove another selection to use it.');
          }
          if (!selected.includes(data)) selected.push(data);
          input.value='';
          draw();
          save?.();
        };
        choices.append(add);
      }
    };
    input.oninput = draw;
    el.onclick = e => {
      const s = e.target.closest('[data-topic]')?.dataset.topic;
      if (!s) return;
      if (selected.includes(s)) selected.splice(selected.indexOf(s),1);
      else if (id==='ed-subjects' && selected.length>=5) return toast('Choose up to five public topics.');
      else if (id==='post-subjects' && selected.length>=3) return toast('Choose up to three subjects.');
      else selected.push(s);
      input.value = '';
      draw();
      save?.();
    };
    draw();
  }

  function feedOptions(hasTop) {
    const el = document.getElementById('feed-options');
    el.hidden = false;
    const filters = kinds[state.tab] || questionStates;
    const topLabel = state.tab==='Technical' ? 'Top This Week' : 'Top in 48 Hours';
    el.innerHTML = modes.filter(m=>m!=='Trending'||hasTop).map(m=>`<button data-mode="${m}" aria-pressed="${options.mode===m}">${m==='Trending'?topLabel:m}</button>`).join('')+
      '<select aria-label="Content filter"><option value="">'+(kinds[state.tab]?'All reactions':'All questions')+'</option>'+
      filters.map(k=>`<option ${options.filter===k?'selected':''}>${k}</option>`).join('')+'</select>';
    el.onclick = async e => {
      const mode = e.target.dataset.mode;
      if (!mode || (mode==='My Peers' && !requireAuth())) return;
      options.mode = mode;
      options.interestsOnly = false;
      rememberFeed();
      recordPage();
      if (mode==='My Peers') await loadPeers(state.user?.id);
      render();
    };
    el.onchange = e => {
      options.filter = e.target.value;
      rememberFeed();
      recordPage();
      render();
    };
  }

  function render(linkedPost = null) {
    if (state.view === 'profile') {
      renderProfilePage();
      return;
    }

    drawSuggestions();
    const visible = state.posts.filter(p=>p===linkedPost || !state.muted?.has(p.author_id));
    Object.keys(DESC).forEach(t => {
      document.getElementById(`cnt-${t}`).textContent = visible.filter(p => p.feed === t).length;
    });

    const reader = document.getElementById('reader');
    reader.hidden = !state.user;
    if (state.user) {
      reader.innerHTML = avatarHTML(state.profile || {}, 'avatar') +
        '<div><strong>'+esc(state.profile?.full_name || 'Member')+'</strong><small>'+esc(displayHeadline(state.profile,state.experiences))+'</small><button class="read-alert">View profile →</button></div>';
      reader.querySelector('button').onclick = () => document.getElementById('user-pill').click();
    }
    document.getElementById('allowance').hidden = !state.user || state.tab!=='Technical';
    const questions = state.tab === 'Q&A';
    document.getElementById('feed-title').textContent = questions ? 'Community Q&A' : `${state.tab} Feed`;
    document.getElementById('btn-new-post').textContent = questions ? '+ Ask question' : '+ New Post';
    const feedback = document.getElementById('feed-sub');
    feedback.replaceChildren();

    document.getElementById('q-used').textContent = state.techUsedThisWeek;
    const bar = document.getElementById('q-bar');
    bar.style.width = `${Math.min(100, (state.techUsedThisWeek / 2) * 100)}%`;
    bar.classList.toggle('full', state.techUsedThisWeek >= 2);
    document.getElementById('q-note').textContent = 'Questions and replies are unlimited.';

    let feedPosts = visible.filter(p => p.feed === state.tab);
    let changeQuestion;
    if (questions && state.user) {
      const key = 'peersetu:hidden-questions:'+state.user.id;
      const reminderKey = 'peersetu:unanswered:'+state.user.id;
      const unanswered = feedPosts.filter(p=>p.author_id===state.user.id && statusOf(p)==='Unanswered');
      const reminders = document.createElement('div');
      reminders.innerHTML = '<label class="qa-reminder"><input type="checkbox"> Show my unanswered questions here</label><div></div>';
      const check = reminders.querySelector('input');
      try { check.checked = localStorage.getItem(reminderKey)==='yes'; } catch {}
      const showReminders = ()=>{
        reminders.lastElementChild.innerHTML = check.checked && unanswered.length
          ? `<details><summary>Waiting for an answer (${unanswered.length})</summary>`+
            unanswered.map(p=>`<div><a href="#post-${esc(p.id)}">${esc(p.title)}</a></div>`).join('')+'</details>' : '';
      };
      check.onchange = ()=>{
        try { localStorage.setItem(reminderKey,check.checked?'yes':'no'); }
        catch { toast('Reminder preference could not be saved on this browser.'); }
        showReminders();
      };
      showReminders();
      if (unanswered.length) feedback.append(reminders);
      if (!hiddenQuestions.has(key)) {
        try { hiddenQuestions.set(key,new Set(JSON.parse(localStorage.getItem(key) || '[]'))); }
        catch { hiddenQuestions.set(key,new Set()); }
      }
      const hidden = hiddenQuestions.get(key);
      const change = id=>{
        if (hidden.has(id)) hidden.delete(id);
        else hidden.add(id);
        try { localStorage.setItem(key,JSON.stringify([...hidden])); }
        catch { toast('This preference will last for this session only.'); }
        render();
      };
      const skipped = feedPosts.filter(p=>hidden.has(String(p.id)));
      if (skipped.length) {
        const menu = document.createElement('details');
        menu.innerHTML = `<summary>Hidden questions (${skipped.length})</summary>` +
          skipped.map(p=>`<div>${esc(p.title)} <button class="read-alert" data-restore="${esc(p.id)}">Restore</button></div>`).join('');
        menu.onclick = e=>{ if (e.target.dataset.restore) change(e.target.dataset.restore); };
        feedback.append(menu);
      }
      feedPosts = feedPosts.filter(p=>p===linkedPost || !hidden.has(String(p.id)));
      changeQuestion = change;
    }
    document.getElementById('feed-options').hidden = !feedPosts.length;
    if (communityEnabled) {
      const top = questions ? [] : topPosts(feedPosts.filter(p=>p.audience==='everyone'));
      if (!top.length && options.mode==='Trending') {
        options.mode='Discover';
        recordPage(true);
      }
      if (feedPosts.length) feedOptions(top.length>0);
      const available = new Set(state.tab==='General'?[]:feedPosts.flatMap(p=>p.subjects || []));
      subjectPicker('interests',options.interests,'My interests',()=>{
        state.tag = 'All';
        if (!options.interests.some(s=>available.has(s))) options.interestsOnly = false;
        rememberFeed();
        recordPage(true);
        render();
      },available);
      const active = options.interests.filter(s=>available.has(s));

      if (active.length) {
        const toggle = document.createElement('button');
        toggle.className = 'act' + (options.interestsOnly ? ' on' : '');
        toggle.setAttribute('aria-pressed',String(!!options.interestsOnly));
        toggle.textContent = options.interestsOnly ? 'Show all subjects' : 'Only my interests';
        toggle.onclick = ()=>{
          options.interestsOnly = !options.interestsOnly;
          state.tag = 'All';
          recordPage();
          render();
        };
        document.getElementById('interests').append(toggle);
      }
      const candidates = options.mode==='My Peers'
        ? feedPosts.filter(p=>options.peers.has(p.author_id)) : feedPosts;
      const ordered = questions ? rankQuestions(candidates,options.interests)
        : options.mode==='Trending' ? top
        : options.mode==='My Peers' ? candidates : rankDiscover(candidates,options.interests);
      feedPosts = ordered.filter(p=>
        (state.tab==='General' || p === linkedPost || !options.interestsOnly || active.some(s=>p.subjects?.includes(s))) &&
        (!options.filter || (p.feed==='Q&A' ? statusOf(p)===options.filter :
          activeVotes(p).some(v=>v.kind===options.filter))));
    }
    if (state.tab==='General' || !feedPosts.some(p=>p.tag===state.tag)) state.tag = 'All';
    document.getElementById('tags').innerHTML = [...new Set([...TAGS,...feedPosts.map(p=>p.tag).filter(Boolean)])].map(g => {
      const count = feedPosts.filter(p => g === 'All' || p.tag === g).length;
      if (!count && g !== 'All') return '';
      return `<button class="tag-btn ${state.tag === g ? 'active' : ''}" data-tag="${esc(g)}">
      <span>${esc(g)}</span><span>${count}</span>
    </button>`;
    }).join('');

    document.getElementById('domains').hidden = state.tab==='General' || new Set(feedPosts.map(p=>p.tag)).size < 2;
    const list = feedPosts.filter(p => state.tag === 'All' || p.tag === state.tag);
    const container = document.getElementById('posts');

    if (!list.length) {
      if (communityEnabled) {
        if (!state.posts.some(p=>p.feed===state.tab)) {
          const technical = state.tab==='Technical';
          const title = questions ? 'Ask the first question' : technical ? 'Share a lesson from your work' : 'Start a conversation';
          const hint = questions ? 'Describe what you’re working on and where you got stuck.' : technical ?
            'Walk your peers through a problem you solved, a tool you use or a shortcut you discovered.' :
            'Share a career update or a moment that changed how you work.';
          const other = visible.find(p=>p.feed!==state.tab);
          container.innerHTML = `<div class="card feed-welcome">
          <svg viewBox="0 0 320 138" aria-hidden="true">
            <circle cx="206" cy="52" r="42" fill="#ffbd52"/>
            <path fill="#cee3d7" d="M4 102Q60 12 131 75T248 69Q292 39 316 102Z"/>
            <path fill="#80b5a2" d="M0 102L48 76Q88 54 142 92L222 79Q265 48 320 102Z"/>
            <path fill="#083f38" fill-rule="evenodd" d="M22 103V91Q160 24 298 91V103H22M52 103a32 25 0 0 1 64 0ZM125 103a35 36 0 0 1 70 0ZM204 103a32 25 0 0 1 64 0Z"/>
            <path stroke="#075549" stroke-width="3" fill="none" d="M22 84Q160 17 298 84M91 24q7 0 10 6q4-6 10-6M118 13q5 0 8 4q3-4 8-4"/>
            <path stroke="#80b5a2" stroke-width="3" stroke-linecap="round" d="M12 104H308M56 112H116M132 112H245M101 121H179M198 121H223M150 129H187"/>
          </svg>
          <h3>${title}</h3><p>${hint}</p>
          <button class="btn">${questions?'Ask a question':'Write a post'}</button></div>
          ${other ? `<a class="card elsewhere" href="#post-${esc(other.id)}"><div class="label-sm">Latest in ${esc(other.feed)}</div><strong>${esc(other.title)} →</strong><div class="muted-sm">${esc(other.author?.full_name || 'Member')} · ${timeAgo(other.created_at)}</div></a>` : ''}`;
          const elsewhere = container.querySelector('.elsewhere');
          if (elsewhere) elsewhere.onclick = event => {
            if (elsewhere.hash === location.hash) {
              event.preventDefault();
              visitPost();
            }
          };
          container.querySelector('.btn').onclick = () => document.getElementById('btn-new-post').click();
          return;
        }
        if (!visible.some(p=>p.feed===state.tab)) {
          container.innerHTML = '<div class="card">Posts in this section are muted. <button class="read-alert">Manage muted members</button></div>';
          container.querySelector('button').onclick = ()=>setView('profile',state.user.id);
          return;
        }
        container.innerHTML = '<div class="card">No matching posts yet. <button class="read-alert">Browse Discover</button></div>';
        container.querySelector('button').onclick = () => {
          state.tag='All'; options.filter=''; options.interestsOnly=false; options.mode='Discover'; rememberFeed(); recordPage(); render();
        };
        return;
      }
      container.innerHTML = `<div class="card muted-center">No posts in <strong>${esc(state.tab)}</strong> yet. Click <strong>+ New Post</strong> to publish the first one!</div>`;
      return;
    }

    const uid = state.user?.id;
    container.innerHTML = list.map(p => {
      const upvotes = p.post_upvotes || [];
      const replies = orderedReplies(p);
      const upOn = uid && upvotes.some(v => v.user_id === uid);
      const isOwner = uid && p.author_id === uid;

      return `
      <article class="post" id="post-${esc(p.id)}">
        <div class="post-top">
          <div class="author" data-action="open-profile" data-uid="${p.author_id}">
            ${avatarHTML(p.author, 'avatar')}
            <div>
              <div class="author-name">
                <span>${esc(p.author?.full_name || 'Peer Member')}</span>
                ${verifiedBadgeHTML(state.badges?.get(p.author_id))}
              </div>
              <div class="author-meta">${displayHeadline(p.author,state.experiences) ? esc(displayHeadline(p.author,state.experiences))+' • ' : ''}${timeAgo(p.created_at)}${p.audience==='peers'?' • Peers only':''}</div>
            </div>
          </div>
          <div class="pills">
            ${p.moved_from_tech ? '<span class="pill moved">Moved from Technical</span>' : ''}
            ${p.feed==='General'?'':'<span class="pill">'+esc(p.tag)+'</span>'}
          </div>
        </div>
        ${p.feed==='Q&A' ? '<span class="pill">'+statusOf(p)+'</span>' : ''}
        <h3><a style="color:inherit" href="#post-${esc(p.id)}">${esc(p.title)}</a></h3>
        ${postBody(p.body,p===linkedPost)}
        ${(p.feed==='General'?[]:p.subjects||[]).map(s=>`<span class="pill">${esc(s)}</span>`).join(' ')}
        ${communityEnabled && kinds[p.feed] ? reactionBar(p,uid) : ''}


        ${replies.length ? `
          <div class="replies-box">
            ${replies.map(r => `
              <div class="reply-item">
                <div class="reply-hdr">
                  <span><strong>${esc(r.author?.full_name || 'Peer')}</strong> ${verifiedBadgeHTML(state.badges?.get(r.author_id))} • ${timeAgo(r.created_at)}</span>
                  ${uid && r.author_id === uid ? `<button class="link-del" data-action="del-reply" data-id="${r.id}">Delete</button>` : ''}
                </div>
                <div>${esc(r.body)}</div>
                ${p.feed!=='Q&A' ? '' : r.id===p.accepted_reply_id ? '<strong>✓ Accepted solution</strong>' :
                    isOwner && uid!==r.author_id && !p.accepted_reply_id ?
                      `<button class="read-alert" data-action="accept" data-id="${p.id}" data-answer="${r.id}">Accept solution</button>` : ''}
                ${p.feed==='Q&A' && r.id===p.accepted_reply_id && isOwner && r.author_id!==uid &&
                  options.network?.owner===uid && !options.network.excluded.has(r.author_id) && !options.peers.has(r.author_id)
                  ? `<button class="read-alert" data-action="open-profile" data-uid="${esc(r.author_id)}">View profile to connect or follow</button>` : ''}
              </div>`).join('')}
          </div>` : ''}

        <div class="actions">
          ${communityEnabled ? '' : `<button class="act ${upOn ? 'on' : ''}" data-action="upvote" data-id="${p.id}">▲ ${upvotes.length}</button>`}
          <button class="act" data-action="toggle-reply" data-id="${p.id}">💬 ${p.feed==='Q&A'?'Answer':'Reply'} (${replies.length})</button>
          <button class="act" data-action="bookmark" data-id="${esc(p.id)}" aria-pressed="${!!uid && p.savedBy===uid}">${uid && p.savedBy===uid?'Saved':'Save'}</button>
          ${p.audience==='everyone' ? `<button class="act" data-action="share" data-id="${p.id}">↗ Share</button>` : ''}
          ${changeQuestion && !isOwner && p!==linkedPost ? `<button class="act" data-hide-question="${esc(p.id)}">Not interested</button>` : ''}
          ${!isOwner ? `<button class="act" data-action="report" data-id="${esc(p.id)}">Report</button>` : ''}
          ${isOwner ? `
            <button class="act" data-action="edit-post" data-id="${p.id}">Edit</button>
            <button class="act" data-action="del-post" data-id="${p.id}">Delete</button>` : ''}
        </div>

        <div class="composer" id="cmp-reply-${p.id}">
          <textarea id="ri-${p.id}" rows="2" placeholder="Write a thoughtful reply or follow-up question..."></textarea>
          <div style="text-align:right;"><button class="btn btn-sm" data-action="save-reply" data-id="${p.id}">Post Reply</button></div>
        </div>

      </article>`;
    }).join('');
    container.querySelectorAll('[data-hide-question]').forEach(button=>{
      button.onclick = ()=>changeQuestion(button.dataset.hideQuestion);
    });
  }

  return { render, subjectPicker };
}
