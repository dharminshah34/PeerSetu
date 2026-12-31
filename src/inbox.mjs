import { avatarHTML, esc, timeAgo, toast } from './ui.mjs';
import { supabase, state } from './core.mjs';

export function initInbox({ refreshConnections, hydrateNetworkButtons, getMessenger, setView }) {
  // Notification inbox
  const inbox = document.getElementById('inbox');
  const bell = document.getElementById('bell');
  const alerts = document.getElementById('alerts');
  const listAlerts = document.getElementById('alerts-list');
  const badge = document.getElementById('unread');
  const readAll = document.getElementById('read-all');
  let owner, channel, generation = 0, rows = [], pageSize = 30;

  function showAlerts(open) {
    alerts.hidden = !open;
    bell.setAttribute('aria-expanded', String(open));
    if (open) refreshAlerts();
  }
  bell.onclick = () => showAlerts(alerts.hidden);
  document.addEventListener('click', e => {
    if (!alerts.hidden && !inbox.contains(e.target)) showAlerts(false);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !alerts.hidden) {
      showAlerts(false);
      bell.focus();
    }
  });

  function syncInbox(id) {
    if (id === owner) return;
    generation++;
    if (channel) supabase.removeChannel(channel);
    channel = null;
    owner = id;
    rows = [];
    pageSize = 30;
    showAlerts(false);
    inbox.hidden = !id;
    badge.hidden = readAll.hidden = true;
    bell.setAttribute('aria-label', 'Notifications');
    listAlerts.textContent = 'Loading…';
    if (!id) return;
    channel = supabase.channel('notifications-' + id)
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'notifications', filter: 'recipient_id=eq.' + id
      }, () => {
        if (owner !== id) return;
        refreshAlerts();
        refreshConnections();
        if (state.view === 'profile') hydrateNetworkButtons();
      })
      .subscribe(status => {
        if (status === 'SUBSCRIBED' && owner === id) refreshAlerts();
      });
    refreshAlerts();
  }
  window.addEventListener('focus', () => refreshAlerts());
  window.addEventListener('focus', refreshConnections);
  setInterval(() => { if (!document.hidden) refreshAlerts(); }, 60000);

  function activeAlerts(query) {
    return query.eq('recipient_id', owner).eq('active', true);
  }

  async function refreshAlerts() {
    if (!owner) return;
    const version = ++generation;
    const [feed, unread] = await Promise.all([
      activeAlerts(supabase.from('notifications').select('*', { count: 'exact' }))
        .order('created_at', { ascending: false }).order('id').limit(pageSize),
      activeAlerts(supabase.from('notifications').select('id', { count: 'exact', head: true }))
        .eq('is_read', false)
    ]);
    if (version !== generation) return;
    if (feed.error || unread.error) {
      listAlerts.innerHTML = '<div class="alert-item">Could not load notifications. Close and reopen to retry.</div>';
      badge.hidden = readAll.hidden = true;
      bell.setAttribute('aria-label', 'Notifications unavailable');
      return;
    }
    rows = feed.data;
    const missing = [...new Set(rows.map(r => r.actor_id).filter(id => !state.profilesMap[id]))];
    if (missing.length) {
      const { data } = await supabase.from('profiles').select('id,full_name,avatar_url').in('id', missing);
      if (version !== generation) return;
      for (const p of data || []) state.profilesMap[p.id] ??= p;
    }
    badge.hidden = readAll.hidden = !unread.count;
    badge.textContent = unread.count > 99 ? '99+' : unread.count;
    bell.setAttribute('aria-label', 'Notifications, ' + unread.count + ' unread');
    const labels = {
      follow: 'started following you.',
      connection_request: 'sent you a connection request.',
      connection_accepted: 'accepted your connection request.',
      message: 'sent you a private message.'
    };
    listAlerts.innerHTML = rows.map((r, i) => {
      const p = state.profilesMap[r.actor_id] || {};
      return `<div class="alert-item ${r.is_read ? '' : 'fresh'}" data-row="${i}">
      ${avatarHTML(p)}
      <div><button class="alert-profile" data-op="profile"><strong>${esc(p.full_name || 'Member')}</strong>
        ${labels[r.kind]}</button>
      <div class="alert-meta">${timeAgo(r.created_at)}
        ${r.is_read ? '' : '<button class="read-alert" data-op="read">Mark as read</button>'}</div>
      ${r.kind === 'connection_request' ? `<div class="alert-actions">
        <button class="btn btn-sm" data-op="accept">Accept</button>
        <button class="btn-ghost btn-sm" data-op="decline">Decline</button></div>` : ''}
      </div></div>`;
    }).join('') || '<div class="alert-item">No notifications yet.</div>';
    if (rows.length < feed.count && rows.length >= pageSize)
      listAlerts.insertAdjacentHTML('beforeend', '<button class="btn-ghost" data-op="more">Show more</button>');
  }

  async function markRead(row) {
    const id = owner;
    let query = activeAlerts(supabase.from('notifications').update({ is_read: true })).eq('is_read', false);
    if (row) query = query.eq('id', row.id);
    const { error } = await query;
    if (owner !== id) return;
    if (error) toast('Could not mark notifications as read.');
    refreshAlerts();
  }
  readAll.onclick = () => markRead();
  listAlerts.onclick = async e => {
    const button = e.target.closest('[data-op]');
    if (!button || !owner) return;
    const op = button.dataset.op;
    if (op === 'more') {
      pageSize += 30;
      return refreshAlerts();
    }
    const item = button.closest('[data-row]');
    const row = rows[item.dataset.row];
    if (op === 'profile' || op === 'read') {
      if (!row.is_read) markRead(row);
      if (op === 'profile') {
        showAlerts(false);
        if (row.kind === 'message') getMessenger().open(row.actor_id);
        else setView('profile', row.actor_id);
      }
      return;
    }
    const id = owner;
    item.querySelectorAll('button').forEach(b => b.disabled = true);
    const accept = op === 'accept';
    const table = supabase.from('connections');
    const action = accept ? table.update({ status: 'accepted', updated_at: new Date().toISOString() }) : table.delete();
    const { data, error } = await action.eq('id', row.connection_id).eq('receiver_id', id)
      .eq('requester_id', row.actor_id).eq('status', 'pending').select('id');
    if (owner !== id) return;
    toast(error ? 'Could not respond. Please try again.' : !data?.length ? 'This request is no longer pending.'
      : accept ? 'Connected!' : 'Request declined.');
    refreshAlerts();
    refreshConnections();
    if (state.view === 'profile') hydrateNetworkButtons();
  };

  return { syncInbox, refreshAlerts, showAlerts };
}
