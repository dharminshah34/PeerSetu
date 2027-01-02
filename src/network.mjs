import { displayHeadline } from './people.mjs';
import { esc, avatarHTML, toast } from './ui.mjs';
import { state, supabase, profileFields } from './core.mjs';
import { loadPeers } from './preferences.mjs';

export function connectionLists(rows,ownerId) {
  const accepted=new Set(),incoming=[];
  for(const row of rows) {
    if(row.requester_id!==ownerId && row.receiver_id!==ownerId) continue;
    const other=row.requester_id===ownerId?row.receiver_id:row.requester_id;
    if(other===ownerId)continue;
    if(row.status==='accepted')accepted.add(other);
    else if(row.status==='pending' && row.receiver_id===ownerId)incoming.push(row);
  }
  return {accepted,incoming:incoming.filter(row=>!accepted.has(row.requester_id))};
}

export function createNetwork({ getMessenger, setView, openAuthModal, refreshAlerts, reloadPosts, disconnectPosts }) {
  function mountVisibility(panel, id) {
    panel.innerHTML = `<label>Who can see my full list?
    <select disabled>
      <option value="">Loading…</option>
      <option value="everyone">All signed-in members</option>
      <option value="connections">My connections</option>
      <option value="only_me">Only me</option>
    </select></label>
    <p class="muted-sm">Signed-in members can always see your connection count and the connections you share.</p>
    <div role="status"></div>`;
    const select = panel.querySelector('select');
    const status = panel.querySelector('[role=status]');
    const active = () => panel.isConnected && state.user?.id === id;
    let saved, exists;
    async function load() {
      const { data, error } = await supabase.from('connection_preferences')
        .select('visibility').eq('member_id', id).maybeSingle();
      if (!active()) return;
      if (error) {
        select.options[0].textContent = 'Unavailable';
        status.textContent = 'Could not load privacy settings. Refresh to retry.';
        return;
      }
      exists = !!data;
      saved = data?.visibility ?? 'connections';
      select.options[0].hidden = true;
      select.value = saved;
      select.disabled = false;
    }
    select.onchange = async () => {
      if (!active() || !saved || select.disabled) return;
      const visibility = select.value;
      select.disabled = true;
      status.textContent = 'Saving…';
      const table = supabase.from('connection_preferences');
      const action = exists ? table.update({ visibility }).eq('member_id', id)
        : table.insert({ member_id: id, visibility });
      const { data, error } = await action.select('visibility').single();
      if (!active()) return;
      if (error || data?.visibility !== visibility) {
        select.value = saved;
        status.textContent = 'Change not confirmed. Check the setting and try again.';
        await load();
        return;
      }
      saved = visibility;
      exists = true;
      select.disabled = false;
      status.textContent = 'Privacy setting saved.';
    };
    load();
  }

  async function visibleNetwork(member, current) {
    const ids = new Set();
    let summary;
    for (let offset = 0; ; offset += 50) {
      const { data, error } = await supabase.rpc('peersetu_connection_page', {
        p_member: member, p_mutual_only: false, p_offset: offset
      });
      if (!current()) return;
      if (error || !Array.isArray(data?.member_ids)) throw new Error('Network unavailable');
      if (summary && summary.can_view_list !== data.can_view_list) throw new Error('Visibility changed');
      summary = data;
      data.member_ids.forEach(id => ids.add(id));
      if (data.member_ids.length < 50 || offset + 50 >= (data.can_view_list ? data.total : data.mutual_count)) break;
    }
    return { ids, ...summary };
  }

  function mountConnections(root, ownerId, chat = null, member = ownerId) {
    const visiting = member !== ownerId;
    const active = () => root.isConnected && state.user?.id === ownerId;
    root.innerHTML = `
    <div class="sec-hdr" ${chat ? 'hidden' : ''}>
      <h3>Peers <span class="badge"></span></h3>
      ${visiting ? '<button class="read-alert" data-mutual hidden></button>' : ''}
    </div>
    ${chat ? '' : visiting ? '<p class="muted-sm" data-access></p>' : '<div class="peer-privacy"></div>'}
    <input type="search" aria-label="Search connections" placeholder="Search by name or headline" hidden>
    <div class="peers-grid" aria-live="polite">Loading connections…</div>
    <button type="button" class="read-alert" data-expand hidden></button>`;
    const search = chat?.search || root.querySelector('input');
    const grid = root.querySelector('.peers-grid');
    const total = root.querySelector('.badge');
    const more = root.querySelector('[data-expand]');
    const mutual = root.querySelector('[data-mutual]');
    const access = root.querySelector('[data-access]');
    let requests, count;
    if (!chat && !visiting) {
      const header = root.querySelector('.sec-hdr');
      const panel = document.createElement('div');
      panel.id = 'connection-list';
      while (header.nextElementSibling) panel.append(header.nextElementSibling);
      header.className = 'subtabs';
      header.innerHTML = `<button class="subtab active" aria-controls="connection-list" aria-pressed="true">Peers </button>
        <button class="subtab" aria-controls="connection-requests" aria-pressed="false">Requests <span class="badge"></span></button>
        <button class="subtab" aria-controls="member-settings" aria-pressed="false">Muted &amp; blocked</button>`;
      header.firstElementChild.append(total);
      const settings = document.createElement('div');
      settings.id = 'member-settings';
      settings.dataset.memberControls = '';
      settings.hidden = true;
      requests=document.createElement('div');
      requests.id='connection-requests';
      requests.hidden=true;
      requests.setAttribute('aria-live','polite');
      requests.textContent='Loading requests…';
      count=header.querySelector('[aria-controls="connection-requests"] .badge');
      root.append(panel,requests,settings);
      requests.onclick=async event=>{
        const button=event.target.closest('button');
        if(!button || !active()) return;
        if(button.dataset.profile) return setView('profile',button.dataset.profile);
        if(button.hasAttribute('data-retry')) return refresh();
        if(!button.dataset.request) return;
        const accept=button.dataset.request==='accept';
        const row=button.closest('.peer-row');
        row.querySelectorAll('button').forEach(b=>b.disabled=true);
        try{
          const table=supabase.from('connections');
          const action=accept?table.update({status:'accepted',updated_at:new Date().toISOString()}):table.delete();
          const {data,error}=await action.eq('id',row.dataset.id).eq('receiver_id',ownerId).eq('status','pending').select('id');
          if(!active())return;
          if(error)throw error;
          toast(!data?.length?'Request already handled.':accept?'Connected!':'Request declined.');
          refreshConnections();
          refreshAlerts();
          if(accept)await reloadPosts();
        }catch{
          if(active()){toast('Could not update the request. Please try again.');refresh();}
        }
      };
      for (const button of header.children) button.onclick = ()=>{
        const managing = button===header.lastElementChild;
        panel.hidden = button!==header.firstElementChild;
        requests.hidden = button.getAttribute('aria-controls')!=='connection-requests';
        settings.hidden = !managing;
        for (const tab of header.children) {
          tab.classList.toggle('active',tab===button);
          tab.setAttribute('aria-pressed',String(tab===button));
        }
      };
      mountVisibility(panel.querySelector('.peer-privacy'), ownerId);
    }
    let network, mutualOnly = false;
    const relations = new Map();
    if (mutual) mutual.onclick = () => {
      mutualOnly = !mutualOnly;
      expanded = false;
      search.value = '';
      draw();
    };
    function peerAction(p) {
      if (p.id === ownerId) return '<span class="muted-sm">You</span>';
      const relation = relations.get(p.id);
      if (visiting && relation !== 'accepted') {
        if (relation) return `<button class="read-alert" data-profile="${esc(p.id)}">${relation === 'incoming' ? 'Respond' : 'Pending'}</button>`;
        return `<button class="btn-ghost btn-sm" data-connect="${esc(p.id)}">Connect</button>`;
      }
      return `<button class="btn-ghost btn-sm" data-chat="${esc(p.id)}"
      aria-label="Message ${esc(p.full_name || 'member')}">Message</button>`;
    }
    let people = [], expanded = false, version = 0;
    function draw() {
      const term = search.value.trim().toLowerCase();
      const shared = visiting && (!network.can_view_list || mutualOnly);
      const matches = people.filter(p => (!shared || relations.get(p.id) === 'accepted') &&
        [p.full_name, displayHeadline(p,state.experiences)].some(v => v?.toLowerCase().includes(term)));
      total.textContent = visiting ? network.total : people.length;
      if (visiting) {
        mutual.hidden = !network.can_view_list;
        mutual.textContent = mutualOnly ? 'All connections' : network.mutual_count + ' mutual connections';
        access.textContent = !network.can_view_list ? 'Full list private · ' + network.mutual_count + ' mutual connections'
          : mutualOnly ? 'Showing mutual connections' : '';
      }
      if (!chat) search.hidden = !people.length;
      more.hidden = !!chat || matches.length <= 4;
      more.textContent = expanded ? 'Show fewer' : 'See all ' + matches.length + ' connections';
      grid.innerHTML = (chat || expanded ? matches : matches.slice(0, 4)).map(p => `
      <div class="peer-row">
        <button class="peer-open" data-profile="${esc(p.id)}">
          ${avatarHTML(p)}
          <span><strong>${esc(p.full_name || 'Member')}</strong>
          <small>${esc(displayHeadline(p,state.experiences))}</small></span>
        </button>
        ${peerAction(p)}
      </div>`).join('') || `<p class="muted-sm">${term ? 'No matching connections.' :
          visiting ? (shared ? 'No mutual connections yet.' : 'No connections yet.') :
          'Your connections will appear here when a request is accepted.'}</p>`;
    }
    if (!chat) search.oninput = () => { expanded = false; draw(); };
    more.onclick = () => { expanded = !expanded; draw(); };
    grid.onclick = async e => {
      if (!active()) return;
      const btn = e.target.closest('button');
      if (btn?.dataset.connect) {
        btn.disabled = true;
        const { error } = await supabase.from('connections').insert({
          requester_id: ownerId, receiver_id: btn.dataset.connect, status: 'pending'
        });
        if (!active()) return;
        toast(error ? 'Could not send the request. Checking status.' : 'Connection request sent.');
        return refresh();
      }
      if (btn?.dataset.chat) getMessenger().open(btn.dataset.chat, true);
      if (btn?.dataset.profile) {
        if (chat) chat.close();
        setView('profile', btn.dataset.profile);
      }
      if (btn?.hasAttribute('data-retry')) refresh();
    };
    async function refresh() {
      if (!active()) return;
      const request = ++version;
      try {
        const next = visiting ? await visibleNetwork(member, () => active() && request === version) : null;
        if (!active() || request !== version) return;
        const ids = next?.ids || new Set();
        const latest = new Map(), ownRows=[];
        for (let start = 0; ; start += 100) {
          let query = supabase.from('connections').select('id,requester_id,receiver_id,status');
          if (chat && !visiting) query = query.eq('status','accepted');
          const { data, error } = await query
            .or(`requester_id.eq.${ownerId},receiver_id.eq.${ownerId}`)
            .order('id').range(start, start + 99);
          if (!active() || request !== version) return;
          if (error) throw error;
          for (const row of data) {
            const outgoing = row.requester_id === ownerId;
            const other = outgoing ? row.receiver_id : row.requester_id;
            if (!outgoing && row.receiver_id !== ownerId) continue;
            if (!visiting) ownRows.push(row);
            latest.set(other, row.status === 'accepted' ? 'accepted' : outgoing ? 'pending' : 'incoming');
          }
          if (data.length < 100) break;
        }
        const {accepted,incoming}=connectionLists(ownRows,ownerId);
        for(const id of accepted) ids.add(id);
        const missing = [...new Set([...ids,...incoming.map(row=>row.requester_id)])].filter(id => !state.profilesMap[id]);
        for (let i = 0; i < missing.length; i += 40) {
          const { data, error } = await supabase.from('profiles').select(profileFields).in('id', missing.slice(i,i+40));
          if (!active() || request !== version) return;
          if (error) throw error;
          for (const p of data) state.profilesMap[p.id] = p;
        }
        if(requests){
          count.textContent=incoming.length;
          requests.innerHTML=incoming.map(row=>{
            const person=state.profilesMap[row.requester_id];
            const title=displayHeadline(person,state.experiences);
            return `<div class="peer-row" data-id="${esc(row.id)}">
              <button class="peer-open" data-profile="${esc(row.requester_id)}">
                ${person?avatarHTML(person):''}<span><strong>${esc(person?.full_name || 'Member')}</strong>
                ${title?'<small>'+esc(title)+'</small>':''}</span>
              </button>
              <button class="btn btn-sm" data-request="accept">Accept</button>
              <button class="btn-ghost btn-sm" data-request="decline">Decline</button>
            </div>`;
          }).join('') || '<p class="muted-sm">No pending connection requests.</p>';
        }
        network = next;
        relations.clear();
        latest.forEach((value,key) => relations.set(key,value));
        people = [...ids].map(id => state.profilesMap[id]).filter(Boolean)
          .sort((a,b) => (a.full_name || '').localeCompare(b.full_name || ''));
        if (chat) chat.filter = draw;
        draw();
      } catch {
        if (!active() || request !== version) return;
        if (chat) chat.filter = null;
        else search.hidden = true;
        if (mutual) mutual.hidden = true;
        if (access) access.textContent = '';
        people = [];
        more.hidden = true;
        if(requests){
          count.textContent='';
          requests.innerHTML='<button class="read-alert" data-retry>Retry loading requests</button>';
        }
        total.textContent = '';
        grid.innerHTML = '<p class="muted-sm">Could not load connections. <button class="read-alert" data-retry>Retry</button></p>';
      }
    }
    root.addEventListener('refresh-peers', refresh);
    refresh();
  }

  function refreshConnections() {
    document.getElementById('chat-connections')?.dispatchEvent(new Event('refresh-peers'));
    if (state.view === 'profile') document.getElementById('my-connections')?.dispatchEvent(new Event('refresh-peers'));
  }

  async function hydrateNetworkButtons() {
    const wrap = document.getElementById('profile-net-actions');
    if (!wrap) return;

    const targetId = wrap.dataset.targetId;
    const targetName = wrap.dataset.targetName || 'Member';
    const myId = state.user?.id || state.session?.user?.id;

    const connBtn = document.getElementById('btn-connect-user');
    const followBtn = document.getElementById('btn-follow-user');
    const msgBtn = document.getElementById('btn-msg-user');

    if (msgBtn) {
      msgBtn.onclick = () => getMessenger().open(targetId, true);
    }

    // If signed out, prompt sign-in on Connect / Follow
    if (!myId) {
      if (connBtn) { connBtn.disabled = false; connBtn.textContent = 'Connect'; connBtn.onclick = () => openAuthModal('signin'); }
      if (followBtn) { followBtn.disabled = false; followBtn.textContent = 'Follow'; followBtn.onclick = () => openAuthModal('signin'); }
      return;
    }

    const [{ data: conns, error: connectionError }, { data: flws, error: followError }] = await Promise.all([
      supabase.from('connections')
        .select('*')
        .or(`and(requester_id.eq.${myId},receiver_id.eq.${targetId}),and(requester_id.eq.${targetId},receiver_id.eq.${myId})`)
        .limit(1),
      supabase.from('follows')
        .select('following_id')
        .eq('follower_id', myId)
        .eq('following_id', targetId)
        .limit(1)
    ]);

    const conn = conns?.[0] || null;
    let isFollowing = Boolean(flws?.length);

    // Follow button
    if (followBtn && followError) {
      followBtn.disabled = false;
      followBtn.textContent = 'Retry follow check';
      followBtn.onclick = () => hydrateNetworkButtons();
    } else if (followBtn) {
      followBtn.disabled = false;
      followBtn.textContent = isFollowing ? 'Following' : 'Follow';
      followBtn.onclick = async () => {
        followBtn.disabled = true;
        try {
          const pair = { follower_id: myId, following_id: targetId };
          const table = supabase.from('follows');
          const action = isFollowing ? table.delete().match(pair) : table.insert(pair);
          const { data, error } = await action.select('following_id');
          if (error || !data?.length) {
            toast(error?.code === '42501' ? 'Permission denied. Follow status could not be updated.'
              : 'Could not confirm the change. Checking follow status again.');
            return await hydrateNetworkButtons();
          }
          isFollowing = !isFollowing;
          followBtn.textContent = isFollowing ? 'Following' : 'Follow';
          toast(isFollowing ? 'Following!' : 'Unfollowed.');
        } catch {
          toast('Unable to confirm follow status. Please refresh.');
        } finally {
          followBtn.disabled = false;
        }
      };
    }

    // Connect button
    if (connBtn) {
      connBtn.disabled = false;
      connBtn.title = '';
      connBtn.className = 'btn btn-sm';
      if (connectionError) {
        connBtn.textContent = 'Retry connection check';
        connBtn.onclick = () => hydrateNetworkButtons();
        return;
      }
      if (!conn) {
        connBtn.textContent = 'Connect';
        connBtn.onclick = async () => {
          connBtn.disabled = true;
          const { error } = await supabase.from('connections').insert({ requester_id: myId, receiver_id: targetId, status: 'pending' });
          if (error) { connBtn.disabled = false; return toast(error.message); }
          toast('Connection request sent.');
          await loadPeers(myId);
          hydrateNetworkButtons();
        };
      } else if (conn.status === 'pending' && conn.requester_id === myId) {
        connBtn.textContent = 'Pending';
        connBtn.className = 'btn-ghost btn-sm';
        connBtn.onclick = async () => {
          connBtn.disabled = true;
          const { data, error } = await supabase.from('connections').delete()
            .eq('id', conn.id).eq('status', 'pending').eq('requester_id', myId).select('id');
          toast(error ? 'Could not withdraw the request.' : data?.length ? 'Request withdrawn.' : 'Request is no longer pending.');
          return hydrateNetworkButtons();
        };
      } else if (conn.status === 'pending' && conn.receiver_id === myId) {
        connBtn.textContent = 'Accept';
        connBtn.onclick = async () => {
          connBtn.disabled = true;
          const { error } = await supabase.from('connections').update({ status: 'accepted', updated_at: new Date().toISOString() }).eq('id', conn.id);
          if (error) { connBtn.disabled = false; return toast(error.message); }
          toast('Connected!');
          refreshConnections();
          await reloadPosts();
          hydrateNetworkButtons();
        };
      } else {
        connBtn.textContent = 'Connected';
        connBtn.className = 'btn-ghost btn-sm';
        connBtn.title = 'Click to disconnect';
        connBtn.onclick = async () => {
          if (!window.confirm(`Disconnect from ${targetName}? You will need a new request to reconnect.`)) return;
          connBtn.disabled = true;
          const { data, error } = await supabase.from('connections').delete()
            .eq('id', conn.id).eq('status', 'accepted').select('id');
          if (error) {
            connBtn.disabled = false;
            return toast('Could not disconnect. Please try again.');
          }
          toast(data?.length ? 'Disconnected.' : 'This connection has already been removed.');
          if (state.user?.id !== myId) return;
          disconnectPosts(targetId);
          refreshConnections();
          await reloadPosts();
          refreshAlerts();
          return hydrateNetworkButtons();
        };
      }
    }
  }

  return { mountConnections, hydrateNetworkButtons, refreshConnections };
}
