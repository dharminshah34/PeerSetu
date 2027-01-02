import { avatarHTML, esc, timeAgo, toast } from './ui.mjs';
import { supabase, state } from './core.mjs';
import {connectAfterSolution} from './solution-connect.mjs';

export function initInbox({ visitPost, loadData, refreshConnections, hydrateNetworkButtons, getMessenger, setView }) {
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
      .on('postgres_changes', {
        event:'*', schema:'public', table:'post_alerts', filter:'recipient_id=eq.'+id
      },()=>{ if (owner===id) refreshAlerts(); })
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
    const [feed, unread, activity, unseen] = await Promise.all([
      activeAlerts(supabase.from('notifications').select('*', { count: 'exact' }))
        .order('created_at', { ascending: false }).order('id').limit(pageSize),
      activeAlerts(supabase.from('notifications').select('id', { count: 'exact', head: true }))
        .eq('is_read', false),
      supabase.from('post_alerts').select('*',{count:'exact'}).eq('recipient_id',owner)
        .order('created_at',{ascending:false}).order('id').limit(pageSize),
      supabase.from('post_alerts').select('id',{count:'exact',head:true}).eq('recipient_id',owner).eq('is_read',false)
    ]);
    if (version !== generation) return;
    if (feed.error || unread.error) {
      listAlerts.innerHTML = '<div class="alert-item">Could not load notifications. Close and reopen to retry.</div>';
      badge.hidden = readAll.hidden = true;
      bell.setAttribute('aria-label', 'Notifications unavailable');
      return;
    }
    const total=feed.count+(activity.count || 0);
    const unreadCount=unread.count+(unseen.count || 0);
    rows=[...feed.data,...(activity.data || [])].sort((a,b)=>Date.parse(b.created_at)-Date.parse(a.created_at) || a.id.localeCompare(b.id)).slice(0,pageSize);
    const missing = [...new Set(rows.map(r => r.actor_id).filter(id => !state.profilesMap[id]))];
    if (missing.length) {
      const { data } = await supabase.from('profiles').select('id,full_name,avatar_url').in('id', missing);
      if (version !== generation) return;
      for (const p of data || []) state.profilesMap[p.id] ??= p;
    }
    badge.hidden = readAll.hidden = !unreadCount;
    badge.textContent = unreadCount > 99 ? '99+' : unreadCount;
    bell.setAttribute('aria-label', 'Notifications, ' + unreadCount + ' unread');
    const labels = {
      reaction: 'reacted to your post.',
      reply: 'replied to your post.',
      solution: 'accepted your answer.',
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
        ${labels[r.kind]}${r.post_id?'<small class="alert-title">'+esc(state.posts.find(post=>post.id===r.post_id)?.title || 'View post')+'</small>':''}</button>
      <div class="alert-meta">${timeAgo(r.created_at)}
        ${r.is_read ? '' : '<button class="read-alert" data-op="read">Mark as read</button>'}</div>
      ${r.kind==='solution'?'<button class="btn btn-sm" data-op="solution-connect">Connect</button>':''}
      ${r.kind === 'connection_request' ? `<div class="alert-actions">
        <button class="btn btn-sm" data-op="accept">Accept</button>
        <button class="btn-ghost btn-sm" data-op="decline">Decline</button></div>` : ''}
      </div></div>`;
    }).join('') || '<div class="alert-item">No notifications yet.</div>';
    if (rows.length < total && rows.length >= pageSize)
      listAlerts.insertAdjacentHTML('beforeend', '<button class="btn-ghost" data-op="more">Show more</button>');
  }

  async function markRead(row) {
    const id = owner;
    const tables=row?[row.post_id?'post_alerts':'notifications']:['notifications','post_alerts'];
    const updates=await Promise.all(tables.map(table=>{
      let query=supabase.from(table).update({is_read:true}).eq('recipient_id',id).eq('is_read',false);
      if (table==='notifications') query=query.eq('active',true);
      return row?query.eq('id',row.id):query;
    }));
    if (owner !== id) return;
    if (updates.some(r=>r.error)) toast('Could not mark notifications as read.');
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
    if (op==='solution-connect' && row.kind==='solution') {
      button.disabled=true;
      await connectAfterSolution(owner,row.post_id,row.actor_id);
      return refreshAlerts();
    }
    if (op === 'profile' || op === 'read') {
      if (!row.is_read) markRead(row);
      if (op === 'profile') {
        showAlerts(false);
        if (row.post_id) {
          const uid=owner;
          await loadData();
          if (owner!==uid) return;
          if (location.hash==='#post-'+row.post_id) visitPost();
          else location.hash='post-'+row.post_id;
        } else if (row.kind === 'message') getMessenger().open(row.actor_id);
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
    if (accept && data?.length && !error) await loadData();
    if (state.view === 'profile') hydrateNetworkButtons();
  };

  return { syncInbox, refreshAlerts, showAlerts };
}
