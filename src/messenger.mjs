import { toast, esc, avatarHTML, timeAgo } from './ui.mjs';
import { state } from './core.mjs';
import { postLink } from './links.mjs';

// Private messaging. A changed account or conversation invalidates pending reads.
export function createMessenger(db, { mountConnections, openAuthModal, showAlerts, refreshAlerts, restorePage }) {
  const get = key => document.getElementById('msg-' + key);
  const dock = get('dock'), list = get('list'), input = get('input'), form = get('form');
  const toggle = get('toggle'), count = get('count'), back = get('back');
  const tools = get('tools'), search = get('search'), directory = get('directory');
  const threads = get('threads'), chat = get('chat');
  let sharing = '', resume = null, threadLimit = 100;
  function setShare(link = '') {
    sharing = link;
    get('sharing').hidden = !link;
  }
  get('cancel').onclick = () => setShare();
  const picker = { search, close: () => view(null, true) };
  let browsing = false;
  function showPeople(show) {
    const entering = show && directory.hidden;
    browsing = show;
    directory.hidden = !show;
    threads.hidden = show;
    get('recent').setAttribute('aria-pressed', String(!show));
    get('people').setAttribute('aria-pressed', String(show));
    if (show && !directory.firstElementChild) {
      const root = document.createElement('div');
      root.id = 'chat-connections';
      directory.append(root);
      mountConnections(root, me, picker);
    } else if (entering) directory.firstElementChild.dispatchEvent(new Event('refresh-peers'));
    if (show) directory.scrollTop = 0;
  }
  search.oninput = () => {
    showPeople(true);
    picker.filter?.();
  };
  get('people').onclick = () => {
    search.value = '';
    showPeople(true);
    picker.filter?.();
    search.focus();
  };
  get('recent').onclick = () => { search.value = ''; showPeople(false); };
  let me, peer, channel, version = 0, session = 0, limit = 40, timer;
  const pending = new Set();
  const drafts = new Map();
  const nameOf = id => state.profilesMap[id]?.full_name || 'Member';
  function notice(text = '') {
    get('status').textContent = text;
    get('status').hidden = !text;
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => refresh(), 150);
  }
  function view(id, closed = false) {
    if (peer) drafts.set(peer, input.value);
    version++;
    peer = id;
    observer.disconnect();
    dock.hidden = closed;
    tools.hidden = closed;
    chat.hidden = !peer;
    resume = null;
    if (closed) {
      setShare();
      threadLimit = 100;
      threads.replaceChildren();
      directory.replaceChildren();
      picker.filter = null;
      search.value = '';
      browsing = false;
    }
    if (closed) {
      directory.hidden = true;
    } else if (!peer) showPeople(browsing);
    toggle.setAttribute('aria-expanded', String(!closed));
    back.hidden = !peer;
    get('title').textContent = peer ? nameOf(peer) : 'Messages';
    notice();
    list.textContent = peer ? 'Loading…' : '';
    if (!closed && !threads.firstChild) threads.textContent = 'Loading…';
    input.value = drafts.get(peer) || '';
    form.hidden = true;
    limit = peer ? 40 : 100;
    if (!closed) refresh(true);
  }
  function sync(id) {
    if (id === me) return;
    session++;
    if (channel) db.removeChannel(channel);
    channel = null;
    me = id;
    view(null, true);
    drafts.clear();
    pending.clear();
    toggle.hidden = !me;
    count.hidden = true;
    toggle.setAttribute('aria-label', 'Messages');
    if (!me) return;
    channel = db.channel('private-inbox-' + me);
    for (const field of ['sender_id','receiver_id']) {
      channel.on('postgres_changes', {
        event: '*', schema: 'public', table: 'messages', filter: field + '=eq.' + me
      }, schedule);
    }
    channel.subscribe(status => { if (status === 'SUBSCRIBED') schedule(); });
    schedule();
  }
  async function connected(self, other) {
    const result = await db.from('connections').select('status').eq('status','accepted')
      .or(`and(requester_id.eq.${self},receiver_id.eq.${other}),and(requester_id.eq.${other},receiver_id.eq.${self})`).limit(1);
    if (result.error) throw result.error;
    return !!result.data.length;
  }
  async function open(id, fromProfile = false) {
    if (!me) return openAuthModal('signin');
    if (!id || id === me) return;
    const current = session;
    if (fromProfile || sharing) {
      const selection = sharing;
      try {
        const allowed = await connected(me, id);
        if (current !== session || selection !== sharing) return;
        if (!allowed) return toast('Connect with this member before messaging.');
      } catch { return toast('Could not check this connection. Please try again.'); }
    }
    showAlerts(false);
    view(id);
    if (sharing) {
      const draft = [input.value, sharing].filter(Boolean).join('\n');
      if (draft.length <= input.maxLength) input.value = draft;
      else toast('Draft too long. Shorten it and share again.');
      setShare();
    }
  }

  // Mark only incoming bubbles that are in view in a focused tab.
  const observer = new IntersectionObserver(async entries => {
    if (!me || !peer || dock.hidden || document.hidden || !document.hasFocus()) return;
    const ids = entries.filter(e => e.isIntersecting && list.contains(e.target)).map(e => e.target.dataset.unread);
    if (!ids.length) return;
    const current = session, partner = peer;
    const { error } = await db.from('messages').update({ read_at: new Date().toISOString() })
      .eq('receiver_id', me).eq('sender_id', peer).is('read_at', null).in('id', ids);
    if (session !== current || peer !== partner) return;
    if (error) return notice('Could not mark messages as read. Reopen to retry.');
    refreshAlerts();
    schedule();
  }, { root: list });
  function renderThreads(messages) {
    const threads = new Map();
    for (const m of messages) {
      const id = m.sender_id === me ? m.receiver_id : m.sender_id;
      if (!threads.has(id)) threads.set(id, { time: m.created_at, unread: 0 });
      if (m.receiver_id === me && !m.read_at) threads.get(id).unread++;
    }
    return [...threads].map(([id, t]) => `<button class="chat-peer" data-peer="${esc(id)}">
      ${avatarHTML(state.profilesMap[id] || {})}<strong>${esc(nameOf(id))}</strong>
      <small>${timeAgo(t.time)}</small>${t.unread ? `<span class="chat-count">${t.unread}</span>` : ''}
    </button>`).join('') || '<p class="chat-empty">Search your connections above to start a conversation.</p>';
  }
  function bubble(m) {
    const mine = m.sender_id === me;
    const body = m.body.split('\n').map(line => {
      const id = line.match(/#post-([a-z0-9-]+)$/i)?.[1];
      const base=location.origin+location.pathname;
      const hash=line.slice(base.length);
      if (line.startsWith(base) && /^#(?:people\/[a-z0-9-]+-[a-f0-9]{12}|profile\/[a-z0-9-]+\/posts)$/i.test(hash)) {
        return '<a href="'+hash+'" data-shared>View shared profile ↗</a>';
      }
      return id && line === postLink(id)
        ? '<a href="#post-' + id + '" data-shared>View shared post ↗</a>' : esc(line);
    }).join('\n');
    const time = new Date(m.created_at).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
    return `<div class="chat-line${mine ? ' mine' : ''}" ${!mine && !m.read_at ? `data-unread="${esc(m.id)}"` : ''}>
      <div>${body}</div><small>${time}${mine ? (m.read_at ? ' · Read' : ' · Sent') : ''}</small></div>`;
  }
  async function historyFor(filter, inbox = false) {
    const data = [];
    const fields = inbox ? 'sender_id,receiver_id,created_at,read_at' : '*';
    const max = (inbox ? threadLimit : limit) + 1, token = version;
    while (data.length < max && token === version) {
      const size = Math.min(100, max - data.length);
      const page = await db.from('messages').select(fields).or(filter)
        .order('created_at',{ascending:false}).order('id',{ascending:false})
        .range(data.length, data.length + size - 1);
      if (page.error) throw page.error;
      data.push(...page.data);
      if (page.data.length < size) break;
    }
    return { data };
  }
  async function refresh(bottom = false, older = false) {
    if (!me || document.hidden) return;
    const token = ++version;
    try {
      const total = await db.from('messages').select('id', { count:'exact', head:true })
        .eq('receiver_id', me).is('read_at', null);
      if (version !== token) return;
      if (total.error) throw total.error;
      count.hidden = !total.count;
      count.textContent = total.count > 99 ? '99+' : total.count;
      toggle.setAttribute('aria-label', 'Messages, ' + total.count + ' unread');
      if (dock.hidden) return;
      const filter = peer
        ? `and(sender_id.eq.${me},receiver_id.eq.${peer}),and(sender_id.eq.${peer},receiver_id.eq.${me})`
        : `sender_id.eq.${me},receiver_id.eq.${me}`;
      const [inbox, history, allowed] = await Promise.all([
        historyFor('sender_id.eq.' + me + ',receiver_id.eq.' + me, true),
        peer ? historyFor(filter) : {data:[]},
        peer ? connected(me, peer) : false
      ]);
      if (version !== token) return;

      const more = history.data.length > limit;
      const rows = history.data.slice(0, limit);
      const unknown = [...new Set([peer, ...inbox.data.map(m => m.sender_id === me ? m.receiver_id : m.sender_id)]
        .filter(id => id && !state.profilesMap[id]))];
      if (unknown.length) {
        const { data } = await db.from('profiles').select('id,full_name,avatar_url').in('id',unknown.slice(0,40));
        if (version !== token) return;
        for (const p of data || []) state.profilesMap[p.id] ??= p;
      }
      threads.innerHTML = renderThreads(inbox.data.slice(0,threadLimit)) +
        (inbox.data.length > threadLimit ? '<button class="read-alert" data-more>More conversations</button>' : '');
      if (!peer) return;
      const prevHeight = list.scrollHeight, prevTop = list.scrollTop;
      const nearEnd = prevHeight - prevTop - list.clientHeight < 60;
      const moreBtn = more ? '<button class="read-alert" data-more>Show older messages</button>' : '';
      observer.disconnect();
      get('title').textContent = peer ? nameOf(peer) : 'Messages';
      list.innerHTML = moreBtn + (rows.reverse().map(bubble).join('') ||
        '<p class="chat-empty">No messages yet. Say hello!</p>');
      list.scrollTop = peer && older ? prevTop + list.scrollHeight - prevHeight :
        peer && (bottom || nearEnd) ? list.scrollHeight : prevTop;
      form.hidden = !allowed;
      input.disabled = pending.has(peer);
      notice(peer && !allowed ? 'History only. Reconnect to send messages.' : '');
      list.querySelectorAll('[data-unread]').forEach(el => observer.observe(el));
    } catch {
      if (version !== token) return;
      if (dock.hidden) return;
      form.hidden = true;
      threads.textContent = 'Could not load conversations. Close and reopen to retry.';
      notice('Could not load messages. Close and reopen to retry.');
    }
  }
  input.onkeydown = e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      form.requestSubmit();
    }
  };
  form.onsubmit = async e => {
    e.preventDefault();
    const body = input.value.trim(), id = peer, self = me, current = session;
    if (!body || !self || !id || pending.has(id) || form.hidden) return;
    pending.add(id);
    input.disabled = true;
    try {
      if (!await connected(self, id)) {
        if (session === current && peer === id) { form.hidden = true; notice('Reconnect to send messages.'); }
        return;
      }
      if (session !== current || peer !== id) return;
      const result = await db.from('messages').insert({ sender_id:self, receiver_id:id, body }).select('id').single();
      if (result.error || !result.data?.id) throw new Error();
      if (session !== current) return;
      drafts.delete(id);
      if (peer === id) input.value = '';
      refresh(peer === id);
    } catch {
      if (session === current && peer === id) toast('Send could not be confirmed. Check the conversation before retrying.');
    } finally {
      if (session === current) {
        pending.delete(id);
        if (peer === id) { input.disabled = false; input.focus(); }
      }
    }
  };
  toggle.onclick = () => { showAlerts(false); view(resume); };
  get('close').onclick = () => {
    const previous = peer;
    view(null, true);
    resume = previous;
  };
  get('end').onclick = () => view(null);
  back.onclick = () => view(null);
  threads.onclick = e => {
    const btn = e.target.closest('button');
    if (btn?.dataset.peer) open(btn.dataset.peer);
    if (btn?.hasAttribute('data-more')) { threadLimit += 100; refresh(); }
  };
  list.onclick = e => {
    const link = e.target.closest('[data-shared]');
    if (link) {
      get('close').click();
      if (link.hash === location.hash) { e.preventDefault(); restorePage(); }
      return;
    }
    const btn = e.target.closest('button');
    if (btn?.hasAttribute('data-more')) { limit += 100; refresh(false,true); }
  };
  window.addEventListener('focus', schedule);
  document.addEventListener('visibilitychange', schedule);
  setInterval(schedule, 30000);
  function share(link) {
    showAlerts(false);
    view(null);
    setShare(link);
    get('people').click();
  }
  return { sync, open, refresh, share };
}
