import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {rank, searchSubjects, kinds, statusOf} from './community.mjs';

// Enable only after the community schema and access rules are verified.
const communityEnabled = true;

const SUPABASE_URL = 'https://kprmurvdzmxajomiempw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_D5eQUn40clq0kPyU0OEi9Q_ysos_A71';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
// Public profile reads must remain compatible with private verification fields.
const profileFields = 'id,full_name,headline,avatar_initials,avatar_url,location,about,credentials,verified_domain,created_at';

const DESC = {
  ...(communityEnabled ? {'Q&A':'Ask a professional question. Questions do not use your weekly allowance.'} : {}),
  Technical: 'Deep domain discussions, architecture teardowns, and practitioner playbooks.',
  General: 'Career milestones, reflections, and broader industry conversations.'
};
const TAGS = ['All', 'Finance & Tax', 'Engineering', 'Product & Growth', 'Operations'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_MAP = {
  jan: 'Jan', january: 'Jan', feb: 'Feb', february: 'Feb', mar: 'Mar', march: 'Mar',
  apr: 'Apr', april: 'Apr', may: 'May', jun: 'Jun', june: 'Jun',
  jul: 'Jul', july: 'Jul', aug: 'Aug', august: 'Aug', sep: 'Sep', sept: 'Sep', september: 'Sep',
  oct: 'Oct', october: 'Oct', nov: 'Nov', november: 'Nov', dec: 'Dec', december: 'Dec'
};

const state = {
  user: null,
  profile: null,
  view: 'feed',          // 'feed' | 'profile'
  profileUserId: null,   // member whose profile is open
  profileTab: 'posts',   // 'posts' | 'notes' | 'upvoted'
  editingPostId: null,
  editingExpId: null,
  tab: 'Technical',
  tag: 'All',
  authMode: 'signin',
  posts: [],
  profilesMap: {},
  experiences: [],
  educations: [],
  techUsedThisWeek: 0
};

const options = {mode:'Discover', peers:new Set(), interests:[], worldwide:false, filter:''};
let postSubjects = [];
const modes = ['My Peers','Discover','Trending'];
const preferenceKey = () => 'peersetu:feed:' + (state.user?.id || 'guest');
function rememberFeed() {
  const {mode, interests, worldwide} = options;
  try { localStorage.setItem(preferenceKey(), JSON.stringify({mode, interests, worldwide})); }
  catch { toast('Preferences will last for this session only.'); }
}
function restoreFeed() {
  let prefs;
  try { prefs = JSON.parse(localStorage.getItem(preferenceKey())); } catch {}
  options.mode = modes.includes(prefs?.mode) ? prefs.mode : 'Discover';
  options.interests = Array.isArray(prefs?.interests) ? prefs.interests : [];
  options.worldwide = !!prefs?.worldwide;
  options.filter = '';
  options.peers.clear();
}
async function loadPeers(uid) {
  if (!uid) return;
  const [friends, follows] = await Promise.all([
    supabase.from('connections').select('requester_id,receiver_id').eq('status','accepted')
      .or(`requester_id.eq.${uid},receiver_id.eq.${uid}`),
    supabase.from('follows').select('following_id').eq('follower_id',uid)
  ]);
  if (state.user?.id !== uid) return;
  const ids = (friends.data || []).map(x=>x.requester_id===uid ? x.receiver_id : x.requester_id);
  options.peers = new Set([...ids,...(follows.data || []).map(x=>x.following_id)]);
  if (friends.error || follows.error) toast('Some connections could not be loaded.');
}

function subjectPicker(id, selected, label, save, available = null) {
  const el = document.getElementById(id);
  el.hidden = available?.size === 0;
  if (el.hidden) return;
  el.innerHTML = '<div class="label-sm">'+label+'</div><div class="chosen"></div><input type="search" aria-label="'+label+'" placeholder="Search subjects"><div class="matches"></div>';
  const input = el.querySelector('input');
  const choices = el.querySelector('.matches');
  const draw = () => {
    const term = input.value.trim();
    const visible = s => !available || available.has(s);
    el.querySelector('.chosen').innerHTML = selected.filter(visible).map(s=>`<button type="button" class="act on" data-topic="${esc(s)}">${esc(s)} ×</button>`).join('');
    const list = term ? searchSubjects(term).filter(s=>visible(s) && !selected.includes(s)).slice(0,8) : [];
    choices.innerHTML = list.map(s=>`<button type="button" data-topic="${esc(s)}">+ ${esc(s)}</button>`).join('') ||
      (term ? (available ? '<small>No other matching subjects with posts in this feed.</small>' :
        '<small>No more matches. You can continue without this subject.</small>') : '');
  };
  input.oninput = draw;
  el.onclick = e => {
    const s = e.target.closest('[data-topic]')?.dataset.topic;
    if (!s) return;
    if (selected.includes(s)) selected.splice(selected.indexOf(s),1);
    else selected.push(s);
    input.value = '';
    draw();
    save?.();
  };
  draw();
}

function feedOptions() {
  const el = document.getElementById('feed-options');
  el.hidden = false;
  const filters = kinds[state.tab] || ['Unanswered','Active','Solved'];
  el.innerHTML = modes.map(m=>`<button data-mode="${m}" aria-pressed="${options.mode===m}">${m}</button>`).join('')+
    (options.mode==='Trending' ? '<select aria-label="Trending audience"><option>For you</option><option '+(options.worldwide?'selected':'')+'>Across PeerSetu</option></select>' : '')+
    '<select aria-label="Content filter"><option value="">'+(kinds[state.tab]?'All reactions':'All questions')+'</option>'+
    filters.map(k=>`<option ${options.filter===k?'selected':''}>${k}</option>`).join('')+'</select>';
  el.onclick = async e => {
    const mode = e.target.dataset.mode;
    if (!mode || (mode==='My Peers' && !requireAuth())) return;
    options.mode = mode;
    rememberFeed();
    if (mode==='My Peers') await loadPeers(state.user?.id);
    render();
  };
  el.onchange = e => {
    if (e.target === el.lastElementChild) options.filter = e.target.value;
    else options.worldwide = !!e.target.selectedIndex;
    rememberFeed();
    render();
  };
}

function reactionBar(p,uid) {
  const votes = p.peer_reactions || [];
  const mine = votes.filter(v=>v.user_id===uid);
  const counts = kinds[p.feed].map(kind=>[kind,votes.filter(v=>v.kind===kind).length]);
  const summary = counts.filter(([,n])=>n).map(([k,n])=>k+' '+n).join(' · ');
  if (p.author_id===uid) return '<small>'+summary+'</small>';
  return `<details class="reactions"><summary>♡ React · ${mine.length}/2 ${summary}</summary>
    ${counts.map(([k])=>`<button class="act" aria-pressed="${mine.some(v=>v.kind===k)}" data-action="react" data-id="${esc(p.id)}" data-kind="${k}">${k}</button>`).join('')}</details>`;
}

let onboardParsedCV = { profile: null, experiences: [], educations: [] };
let pendingAvatarDataUrl = '';
let pendingAvatarFile = null;

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove('show'), 3400);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initialsFrom(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (name.slice(0, 2) || 'PS').toUpperCase();
}

function timeAgo(iso) {
  const mins = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

function weekStartISO() {
  const d = new Date();
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diff));
  monday.setHours(0, 0, 0, 0);
  return monday.toISOString();
}

function verifiedBadgeHTML(domain) {
  if (!domain) return '';
  return `<span class="verified-badge" title="Verified domain: ${esc(domain)}">✓ ${esc(domain)}</span>`;
}

function avatarHTML(prof, sizeClass = 'avatar') {
  const url = prof?.avatar_url || (prof?.id ? localStorage.getItem(`peersetu_avatar_${prof.id}`) : '');
  if (url) {
    return `<div class="${sizeClass}" style="overflow:hidden;padding:0;"><img src="${esc(url)}" alt="${esc(prof?.full_name || 'Avatar')}" style="width:100%;height:100%;object-fit:cover;display:block;" /></div>`;
  }
  return `<div class="${sizeClass}">${esc(prof?.avatar_initials || initialsFrom(prof?.full_name || 'PS'))}</div>`;
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      resolve(result.split(',')[1] || '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// --- Period Dropdown & Present Helpers ---
function parsePeriodString(period = '') {
  const raw = String(period || '').trim();
  const isPresent = /\b(present|current|now|till date|to date|ongoing)\b/i.test(raw);
  const parts = raw.split(/\s*[–—-]\s*|\s+to\s+/i);

  const extractMY = (str = '') => {
    const mMatch = str.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i);
    const yMatch = str.match(/\b(19|20)\d{2}\b/);
    return {
      month: mMatch ? (MONTH_MAP[mMatch[1].toLowerCase()] || '') : '',
      year: yMatch ? yMatch[0] : ''
    };
  };

  const from = extractMY(parts[0] || '');
  const to = isPresent ? { month: '', year: '' } : extractMY(parts[1] || '');
  return { fromMonth: from.month, fromYear: from.year, toMonth: to.month, toYear: to.year, isPresent };
}

function buildPeriodPickerHTML(prefix, period = '', allowPresent = true) {
  const { fromMonth, fromYear, toMonth, toYear, isPresent } = parsePeriodString(period);
  const currentYear = new Date().getFullYear();
  const years = [];
  for (let y = currentYear; y >= 1970; y--) years.push(String(y));

  const monthOpts = selected =>
    `<option value="">Month</option>` +
    MONTHS.map(m => `<option value="${m}" ${m === selected ? 'selected' : ''}>${m}</option>`).join('');

  const yearOpts = selected =>
    `<option value="">Year</option>` +
    years.map(y => `<option value="${y}" ${y === selected ? 'selected' : ''}>${y}</option>`).join('');

  const disabledAttr = isPresent ? 'disabled' : '';
  return `
    <div class="${prefix}-period-picker" style="display:flex;flex-direction:column;gap:6px;">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div>
          <label style="font-size:11px;color:#64748b;display:block;margin-bottom:2px;">From</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <select class="${prefix}-from-month">${monthOpts(fromMonth)}</select>
            <select class="${prefix}-from-year">${yearOpts(fromYear)}</select>
          </div>
        </div>
        <div>
          <label style="font-size:11px;color:#64748b;display:block;margin-bottom:2px;">To</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <select class="${prefix}-to-month" ${disabledAttr}>${monthOpts(toMonth)}</select>
            <select class="${prefix}-to-year" ${disabledAttr}>${yearOpts(toYear)}</select>
          </div>
        </div>
      </div>
      ${allowPresent ? `
        <label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:500;cursor:pointer;">
          <input type="checkbox" class="${prefix}-present" ${isPresent ? 'checked' : ''} />
          Currently working here (Present)
        </label>` : ''}
    </div>
  `;
}

function readPeriodFromElement(container, prefix) {
  const fm = container.querySelector(`.${prefix}-from-month`)?.value || '';
  const fy = container.querySelector(`.${prefix}-from-year`)?.value || '';
  const tm = container.querySelector(`.${prefix}-to-month`)?.value || '';
  const ty = container.querySelector(`.${prefix}-to-year`)?.value || '';
  const isPresent = !!container.querySelector(`.${prefix}-present`)?.checked;

  if (!fy) return '';
  const fromStr = fm ? `${fm} ${fy}` : fy;
  if (isPresent) return `${fromStr} – Present`;
  if (!ty) return fromStr;
  const toStr = tm ? `${tm} ${ty}` : ty;
  return `${fromStr} – ${toStr}`;
}

function wirePresentToggles(rootEl, prefix) {
  rootEl.querySelectorAll(`.${prefix}-present`).forEach(cb => {
    cb.onchange = () => {
      const box = cb.closest(`.${prefix}-period-picker`);
      const disabled = cb.checked;
      const toM = box.querySelector(`.${prefix}-to-month`);
      const toY = box.querySelector(`.${prefix}-to-year`);
      if (toM) { toM.disabled = disabled; if (disabled) toM.value = ''; }
      if (toY) { toY.disabled = disabled; if (disabled) toY.value = ''; }
    };
  });
}

// --- Education Local/Supabase Persistence ---
function loadLocalEducations(userId) {
  try {
    const items = JSON.parse(localStorage.getItem(`peersetu_edu_${userId}`) || '[]');
    return Array.isArray(items) ? items.filter(item => item?.id && item.institution && item.degree) : [];
  } catch {
    return [];
  }
}

function saveLocalEducations(userId, items) {
  localStorage.setItem(`peersetu_edu_${userId}`, JSON.stringify(items));
}

function sameQualification(a, b) {
  return ['institution', 'degree', 'period'].every(key =>
    String(a[key] ?? '').trim() === String(b[key] ?? '').trim());
}

async function saveQualification(button, ownerId, item, draft = false, editId = null) {
  if (state.user?.id !== ownerId || button.disabled) return;
  button.disabled = true;
  try {
    const table = supabase.from('profile_educations');
    const check = await table.select('id,institution,degree,period').eq('profile_id', ownerId);
    if (check.error) return toast('Could not check existing qualifications. Please try again.');
    const exists = check.data.some(row => row.id !== editId && sameQualification(row, item));
    if (editId) {
      if (exists) return toast('Another qualification already has these details.');
      const { institution, degree, period } = item;
      const result = await table.update({ institution, degree, period })
        .eq('id', editId).eq('profile_id', ownerId).select('id').single();
      if (result.error || !result.data?.id) return toast('Update could not be confirmed. Please try again.');
    } else if (!exists) {
      const { institution, degree, period } = item;
      const result = await table.insert({ profile_id: ownerId, institution, degree, period })
        .select('id').single();
      if (result.error || !result.data?.id) return toast('Save could not be confirmed. Please try again.');
    }
    if (draft) {
      const remaining = loadLocalEducations(ownerId).filter(d => !sameQualification(d, item));
      saveLocalEducations(ownerId, remaining);
    }
    toast(editId ? 'Qualification updated.' : exists ? 'Already on your profile.' : 'Qualification saved to your profile.');
    await loadData();
  } finally {
    button.disabled = false;
  }
}

async function uploadAvatarIfNeeded(userId) {
  if (!pendingAvatarFile && !pendingAvatarDataUrl) return null;
  if (pendingAvatarFile) {
    const ext = (pendingAvatarFile.name.split('.').pop() || 'jpg').toLowerCase();
    const path = `${userId}/avatar-${Date.now()}.${ext}`;
    const { error } = await supabase.storage.from('avatars').upload(path, pendingAvatarFile, { upsert: true });
    if (!error) {
      const { data } = supabase.storage.from('avatars').getPublicUrl(path);
      if (data?.publicUrl) {
        localStorage.setItem(`peersetu_avatar_${userId}`, data.publicUrl);
        return data.publicUrl;
      }
    }
  }
  if (pendingAvatarDataUrl) {
    localStorage.setItem(`peersetu_avatar_${userId}`, pendingAvatarDataUrl);
  }
  return null;
}

async function syncUser(session) {
  if (state.user?.id !== session?.user?.id) document.getElementById('search-panel').close();
  if (state.user?.id !== session?.user?.id) document.getElementById('my-connections')?.remove();
  state.user = session?.user ?? null;
  if (communityEnabled) restoreFeed();
  syncInbox(state.user?.id);
  messenger.sync(state.user?.id);
  state.profile = null;
  if (state.user) {
    const { data } = await supabase.from('profiles').select(profileFields).eq('id', state.user.id).single();
    state.profile = data;
  }
  updateAuthUI();
}

function updateAuthUI() {
  const pill = document.getElementById('user-pill');
  const btn = document.getElementById('btn-auth');
  if (state.user) {
    const name = state.profile?.full_name || state.user.email;
    pill.textContent = initialsFrom(name).slice(0,2);
    pill.setAttribute("aria-label", "View profile for " + name);
    pill.style.display = 'inline-block';
    btn.textContent = 'Sign Out';
  } else {
    pill.style.display = 'none';
    btn.textContent = 'Sign In';
  }
}

async function loadData() {
  const ownerId = state.user?.id;
  const [postsRes, profilesRes, expRes, eduRes] = await Promise.all([
    supabase
      .from('posts')
      .select(`
        id, author_id, feed, tag, title, body, moved_from_tech, created_at,
        ${communityEnabled ? 'subjects, accepted_reply_id, peer_reactions(user_id,kind,slot),' : ''}
        author:profiles!posts_author_id_fkey(id, full_name, headline, avatar_initials, verified_domain),
        post_upvotes(user_id),
        fluff_flags(user_id),
        community_notes(
          id, body, author_id, created_at,
          author:profiles!community_notes_author_id_fkey(id, full_name, verified_domain),
          note_votes(user_id)
        ),
        post_replies(
          id, body, author_id, created_at,
          author:profiles!post_replies_author_id_fkey(id, full_name, verified_domain)
        )
      `)
      .in('feed', Object.keys(DESC))
      .order('created_at', { ascending: false }),
    supabase.from('profiles').select(profileFields),
    supabase.from('profile_experiences').select('*').order('created_at', { ascending: false }),
    state.user ? supabase.from('profile_educations').select('id,profile_id,institution,degree,period')
      .order('created_at', { ascending: false }) : { data: [] },
    communityEnabled && loadPeers(ownerId)
  ]);
  if (ownerId !== state.user?.id) return;

  if (postsRes.error) {
    toast('Database error: ' + postsRes.error.message);
    return;
  }

  state.posts = postsRes.data || [];
  state.profilesMap = Object.fromEntries((profilesRes.data || []).map(p => [p.id, p]));
  if (state.user && state.profilesMap[state.user.id]) {
    state.profile = state.profilesMap[state.user.id];
    updateAuthUI();
  }
  state.experiences = expRes.data || [];

  state.educationError = Boolean(eduRes.error);
  state.educations = state.user ? (eduRes.data || []) : [];

  if (state.user) {
    const monday = weekStartISO();
    state.techUsedThisWeek = state.posts.filter(
      p => p.author_id === state.user.id && (p.feed === 'Technical' || p.moved_from_tech) && p.created_at >= monday
    ).length;
  } else {
    state.techUsedThisWeek = 0;
  }

  render();
}

function setView(view, targetUserId = null, linkedPost = null) {
  state.view = view;
  if (targetUserId) state.profileUserId = targetUserId;
  document.getElementById('feed-view').style.display = view === 'feed' ? 'grid' : 'none';
  document.getElementById('profile-view').style.display = view === 'profile' ? 'block' : 'none';
  document.getElementById('feed-tabs').style.display = view === 'feed' ? 'flex' : 'none';
  render(linkedPost);
}

function render(linkedPost = null) {
  if (state.view === 'profile') {
    renderProfilePage();
    return;
  }

  Object.keys(DESC).forEach(t => {
    document.getElementById(`cnt-${t}`).textContent = state.posts.filter(p => p.feed === t).length;
  });

  const reader = document.getElementById('reader');
  reader.hidden = !state.user;
  if (state.user) {
    reader.innerHTML = avatarHTML(state.profile || {}, 'avatar') +
      '<div><strong>'+esc(state.profile?.full_name || 'Member')+'</strong><small>'+esc(state.profile?.headline || '')+'</small><button class="read-alert">View profile →</button></div>';
    reader.querySelector('button').onclick = () => document.getElementById('user-pill').click();
  }
  document.getElementById('allowance').hidden = !state.user || state.tab!=='Technical';
  const questions = state.tab === 'Q&A';
  document.getElementById('feed-title').textContent = questions ? 'Community Q&A' : `${state.tab} Feed`;
  document.getElementById('btn-new-post').textContent = questions ? '+ Ask question' : '+ New Post';
  document.getElementById('feed-sub').textContent = '';

  document.getElementById('q-used').textContent = state.techUsedThisWeek;
  const bar = document.getElementById('q-bar');
  bar.style.width = `${Math.min(100, (state.techUsedThisWeek / 2) * 100)}%`;
  bar.classList.toggle('full', state.techUsedThisWeek >= 2);
  document.getElementById('q-note').textContent = 'Questions and replies are unlimited.';

  let feedPosts = state.posts.filter(p => p.feed === state.tab);
  document.getElementById('feed-options').hidden = !feedPosts.length;
  if (communityEnabled) {
    if (feedPosts.length) feedOptions();
    const available = new Set(feedPosts.flatMap(p=>p.subjects || []));
    subjectPicker('interests',options.interests,'My interests',()=>{
      state.tag = 'All';
      rememberFeed();
      render();
    },available);
    const active = options.interests.filter(s=>available.has(s));
    feedPosts = rank(feedPosts,options).filter(p=>
      (p === linkedPost || !active.length || active.some(s=>p.subjects?.includes(s))) &&
      (!options.filter || (p.feed==='Q&A' ? statusOf(p)===options.filter :
        p.peer_reactions?.some(v=>v.kind===options.filter))));
  }
  if (!feedPosts.some(p=>p.tag===state.tag)) state.tag = 'All';
  document.getElementById('tags').innerHTML = TAGS.map(g => {
    const count = feedPosts.filter(p => g === 'All' || p.tag === g).length;
    if (!count && g !== 'All') return '';
    return `<button class="tag-btn ${state.tag === g ? 'active' : ''}" data-tag="${esc(g)}">
      <span>${esc(g)}</span><span>${count}</span>
    </button>`;
  }).join('');

  document.getElementById('domains').hidden = new Set(feedPosts.map(p=>p.tag)).size < 2;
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
        const other = state.posts.find(p=>p.feed!==state.tab);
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
      container.innerHTML = '<div class="card">No matching posts yet. <button class="read-alert">Browse Discover</button></div>';
      container.querySelector('button').onclick = () => {
        state.tag='All'; options.filter=''; options.mode='Discover'; rememberFeed(); render();
      };
      return;
    }
    container.innerHTML = `<div class="card muted-center">No posts in <strong>${esc(state.tab)}</strong> yet. Click <strong>+ New Post</strong> to publish the first one!</div>`;
    return;
  }

  const uid = state.user?.id;
  container.innerHTML = list.map(p => {
    const upvotes = p.post_upvotes || [];
    const flags = p.fluff_flags || [];
    const notes = p.community_notes || [];
    const replies = (p.post_replies || []).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    const upOn = uid && upvotes.some(v => v.user_id === uid);
    const flagOn = uid && flags.some(f => f.user_id === uid);
    const isOwner = uid && p.author_id === uid;

    return `
      <article class="post" id="post-${esc(p.id)}">
        <div class="post-top">
          <div class="author" data-action="open-profile" data-uid="${p.author_id}">
            ${avatarHTML(p.author, 'avatar')}
            <div>
              <div class="author-name">
                <span>${esc(p.author?.full_name || 'Peer Member')}</span>
                ${verifiedBadgeHTML(p.author?.verified_domain)}
              </div>
              <div class="author-meta">${esc(p.author?.headline || 'Member')} • ${timeAgo(p.created_at)}</div>
            </div>
          </div>
          <div class="pills">
            ${p.moved_from_tech ? '<span class="pill moved">Moved from Technical</span>' : ''}
            <span class="pill">${esc(p.tag)}</span>
          </div>
        </div>
        ${p.feed==='Q&A' ? '<span class="pill">'+statusOf(p)+'</span>' : ''}
        <h3>${esc(p.title)}</h3>
        <p>${esc(p.body)}</p>
        ${(p.subjects||[]).map(s=>`<span class="pill">${esc(s)}</span>`).join(' ')}
        ${communityEnabled && kinds[p.feed] ? reactionBar(p,uid) : ''}

        ${notes.map(n => {
          const votes = n.note_votes || [];
          const voted = uid && votes.some(v => v.user_id === uid);
          const canDelNote = uid && n.author_id === uid;
          return `
            <div class="note">
              <div class="note-hdr">
                <span>★ Community Note • ${esc(n.author?.full_name || 'Peer Reviewer')} ${verifiedBadgeHTML(n.author?.verified_domain)}</span>
                ${canDelNote ? `<button class="link-del" data-action="del-note" data-id="${n.id}">Delete</button>` : ''}
              </div>
              <div>${esc(n.body)}</div>
              <button class="note-btn" data-action="help-note" data-id="${n.id}" ${voted ? 'disabled' : ''}>
                ${voted ? '✓ Helpful' : 'Mark Helpful'} (${votes.length})
              </button>
            </div>`;
        }).join('')}

        ${replies.length ? `
          <div class="replies-box">
            ${replies.map(r => `
              <div class="reply-item">
                <div class="reply-hdr">
                  <span><strong>${esc(r.author?.full_name || 'Peer')}</strong> ${verifiedBadgeHTML(r.author?.verified_domain)} • ${timeAgo(r.created_at)}</span>
                  ${uid && r.author_id === uid ? `<button class="link-del" data-action="del-reply" data-id="${r.id}">Delete</button>` : ''}
                </div>
                <div>${esc(r.body)}</div>
                ${p.feed!=='Q&A' ? '' : r.id===p.accepted_reply_id ? '<strong>✓ Accepted solution</strong>' :
                  isOwner && uid!==r.author_id && !p.accepted_reply_id ?
                    `<button class="read-alert" data-action="accept" data-id="${p.id}" data-answer="${r.id}">Accept solution</button>` : ''}
              </div>`).join('')}
          </div>` : ''}

        <div class="actions">
          ${communityEnabled ? '' : `<button class="act ${upOn ? 'on' : ''}" data-action="upvote" data-id="${p.id}">▲ ${upvotes.length}</button>`}
          <button class="act" data-action="toggle-reply" data-id="${p.id}">💬 ${p.feed==='Q&A'?'Answer':'Reply'} (${replies.length})</button>
          <button class="act" data-action="share" data-id="${p.id}">↗ Share</button>
          ${p.feed === 'Technical' ? `
            <button class="act" data-action="toggle-note" data-id="${p.id}">+ Community Note</button>
            <button class="act fluff ${flagOn ? 'on' : ''}" data-action="flag-fluff" data-id="${p.id}">
              ⚑ ${flagOn ? 'Flagged' : 'Flag as Fluff'} (${flags.length}/3)
            </button>` : ''}
          ${isOwner ? `
            <button class="act" data-action="edit-post" data-id="${p.id}">Edit</button>
            <button class="act" data-action="del-post" data-id="${p.id}">Delete</button>` : ''}
        </div>

        <div class="composer" id="cmp-reply-${p.id}">
          <textarea id="ri-${p.id}" rows="2" placeholder="Write a thoughtful reply or follow-up question..."></textarea>
          <div style="text-align:right;"><button class="btn btn-sm" data-action="save-reply" data-id="${p.id}">Post Reply</button></div>
        </div>

        ${p.feed === 'Technical' ? `
          <div class="composer" id="cmp-note-${p.id}">
            <textarea id="ni-${p.id}" rows="2" placeholder="Add verified context, data, or a correction..."></textarea>
            <div style="text-align:right;"><button class="btn btn-sm" data-action="save-note" data-id="${p.id}">Attach Note</button></div>
          </div>` : ''}
      </article>`;
  }).join('');
}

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
      <h3>Connections <span class="badge"></span></h3>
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
  if (!chat && !visiting) mountVisibility(root.querySelector('.peer-privacy'), ownerId);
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
      [p.full_name, p.headline].some(v => v?.toLowerCase().includes(term)));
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
          <small>${esc(p.headline || 'PeerSetu Member')}</small></span>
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
    if (btn?.dataset.chat) messenger.open(btn.dataset.chat, true);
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
      const latest = new Map();
      for (let start = 0; ; start += 100) {
        let query = supabase.from('connections').select('requester_id,receiver_id,status');
        if (!visiting) query = query.eq('status','accepted');
        const { data, error } = await query
          .or(`requester_id.eq.${ownerId},receiver_id.eq.${ownerId}`)
          .order('id').range(start, start + 99);
        if (!active() || request !== version) return;
        if (error) throw error;
        for (const row of data) {
          const outgoing = row.requester_id === ownerId;
          const other = outgoing ? row.receiver_id : row.requester_id;
          if (!outgoing && row.receiver_id !== ownerId) continue;
          if (!visiting) ids.add(other);
          latest.set(other, row.status === 'accepted' ? 'accepted' : outgoing ? 'pending' : 'incoming');
        }
        if (data.length < 100) break;
      }
      if (!visiting) ids.delete(ownerId);
      const missing = [...ids].filter(id => !state.profilesMap[id]);
      for (let i = 0; i < missing.length; i += 40) {
        const { data, error } = await supabase.from('profiles').select(profileFields).in('id', missing.slice(i,i+40));
        if (!active() || request !== version) return;
        if (error) throw error;
        for (const p of data) state.profilesMap[p.id] = p;
      }
      network = next;
      relations.clear();
      latest.forEach((value,key) => relations.set(key,value));
      people = [...ids].map(id => state.profilesMap[id] || { id, full_name:'Member' })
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

function renderProfilePage() {
  const targetId = state.profileUserId || state.user?.id;
  const prof = state.profilesMap[targetId];
  const container = document.getElementById('profile-content');

  if (!prof) {
    container.innerHTML = `<div class="sec-card muted-center">Sign in or select a member to view a profile.</div>`;
    return;
  }

  const isSelf = state.user && state.user.id === prof.id;
  const userPosts = state.posts.filter(p => p.author_id === prof.id);
  const userNotes = state.posts.flatMap(p =>
    (p.community_notes || [])
      .filter(n => n.author_id === prof.id)
      .map(n => ({ ...n, postTitle: p.title, postFeed: p.feed }))
  );
  const upvotedPosts = state.posts.filter(p => (p.post_upvotes || []).some(v => v.user_id === prof.id) ||
    p.peer_reactions?.some(v=>v.user_id===prof.id));
  const exps = state.experiences.filter(e => e.profile_id === prof.id);
  const edus = state.user ? state.educations.filter(e => e.profile_id === prof.id) : [];
  const drafts = isSelf ? loadLocalEducations(prof.id) : [];

  let activityHTML = '';
  if (state.profileTab === 'posts') {
    activityHTML = userPosts.length
      ? userPosts.map(p => `
          <div class="exp-item">
            <div class="exp-period">${esc(p.feed)} • ${esc(p.tag)} • ${timeAgo(p.created_at)}</div>
            <div class="exp-role">${esc(p.title)}</div>
            <div class="exp-sum">${esc(p.body)}</div>
          </div>`).join('')
      : `<div class="muted-sm">No posts published yet.</div>`;
  } else if (state.profileTab === 'notes') {
    activityHTML = userNotes.length
      ? userNotes.map(n => `
          <div class="exp-item">
            <div class="exp-period">On "${esc(n.postTitle)}" (${esc(n.postFeed)}) • ${timeAgo(n.created_at)}</div>
            <div class="exp-sum">${esc(n.body)}</div>
          </div>`).join('')
      : `<div class="muted-sm">No community notes attached yet.</div>`;
  } else {
    activityHTML = upvotedPosts.length
      ? upvotedPosts.map(p => `
          <div class="exp-item">
            <div class="exp-period">${esc(p.feed)} • ${esc(p.author?.full_name || 'Peer')}</div>
            <div class="exp-role">${esc(p.title)}</div>
          </div>`).join('')
      : `<div class="muted-sm">No reactions yet.</div>`;
  }

  container.innerHTML = `
    <div class="profile-card">
      <div class="profile-banner"></div>
      <div class="profile-body">
        <div class="profile-header-row">
          <div id="profile-avatar-click" style="position:relative;display:inline-block;${isSelf ? 'cursor:pointer;' : ''}" ${isSelf ? 'title="Click to change photo"' : ''}>
            ${avatarHTML(prof, 'profile-avatar-lg')}
            ${isSelf ? `
              <input type="file" id="direct-avatar-input" accept="image/*" style="display:none;" />
              <span style="position:absolute;bottom:4px;right:4px;background:#0f172a;color:#fff;font-size:11px;padding:3px 6px;border-radius:999px;border:2px solid #fff;">✎</span>
            ` : ''}
          </div>
       <div class="profile-cta-row">
${isSelf ? `
  <button class="btn-ghost btn-sm" id="btn-open-verify">${prof.verified_domain ? 'Update Work Domain' : 'Verify Work Domain'}</button>
  <button class="btn btn-sm" id="btn-open-edit-profile">Edit Profile</button>` : `
  <span id="profile-net-actions" data-target-id="${esc(prof.id)}" data-target-name="${esc(prof.full_name || 'Member')}" style="display:inline-flex;gap:6px;align-items:center;">
    <button class="btn btn-sm" id="btn-connect-user" disabled>Loading...</button>
    <button class="btn-ghost btn-sm" id="btn-follow-user" disabled>Follow</button>
    <button class="btn-ghost btn-sm" id="btn-msg-user" data-id="${esc(prof.id)}" data-name="${esc(prof.full_name || 'Member')}">Message</button>
  </span>`}
</div>
        </div>
        <div class="profile-name">
          <span>${esc(prof.full_name)}</span>
          ${verifiedBadgeHTML(prof.verified_domain)}
        </div>
        <div class="profile-headline">${esc(prof.headline || 'PeerSetu Member')}</div>
        <div class="profile-meta">
          ${prof.location ? `<span>📍 ${esc(prof.location)}</span>` : ''}
          ${prof.credentials ? `<span>🎓 ${esc(prof.credentials)}</span>` : ''}
          <span>📝 ${userPosts.length} Posts • ★ ${userNotes.length} Notes</span>
        </div>
        ${prof.about ? `<div class="profile-about">${esc(prof.about)}</div>` : ''}
      </div>
    </div>

    ${state.user ? '<section id="my-connections" class="sec-card"></section>' : ''}
    <div class="sec-card">
      <div class="sec-hdr">
        <h3>Experience & Roles</h3>
        ${isSelf ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            <button class="btn-ghost btn-sm" id="btn-open-cv">Upload CV (PDF)</button>
            <button class="btn-ghost btn-sm" id="btn-open-exp">+ Add Role</button>
          </div>` : ''}
      </div>
      ${exps.length ? sortExperiencesByPeriod(exps).map(e => `
        <div class="exp-item">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <div class="exp-role">${esc(e.role_title)}</div>
              <div class="exp-org">${esc(e.organization)}</div>
              <div class="exp-period">${esc(e.period)}</div>
            </div>
            ${isSelf ? `
              <div style="display:flex;gap:10px;align-items:center;">
                <button class="link-del" data-action="edit-exp" data-id="${e.id}">Edit</button>
                <button class="link-del" data-action="del-exp" data-id="${e.id}">Remove</button>
              </div>` : ''}
          </div>
          ${e.summary ? `<div class="exp-sum">${esc(e.summary)}</div>` : ''}
        </div>`).join('') : `<div class="muted-sm">${isSelf ? 'Add your current and past roles or upload a PDF CV to auto-fill.' : 'No experience entries added yet.'}</div>`}
    </div>

    <div class="sec-card">
      <div class="sec-hdr">
        <h3>Qualifications & Education</h3>
        ${isSelf ? `<button class="btn-ghost btn-sm" id="btn-add-edu">+ Add School / University</button>` : ''}
      </div>
      ${isSelf ? `
        <div id="edu-form-box" style="display:none;padding:10px;border:1px solid #e2e8f0;border-radius:8px;margin-bottom:10px;background:#f8fafc;">
          <div class="cv-grid">
            <div class="fg" style="margin-bottom:0;">
              <label>School / University / Institute</label>
              <input id="edu-inst" placeholder="e.g., ICAI / University of Mumbai" />
            </div>
            <div class="fg" style="margin-bottom:0;">
              <label>Qualification / Degree</label>
              <input id="edu-deg" placeholder="e.g., Chartered Accountant, B.Com" />
            </div>
          </div>
          <div id="edu-dates" style="margin-top:8px;">${buildPeriodPickerHTML('edu', '', false)}</div>
          <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px;">
            <button class="btn-ghost btn-sm" type="button" id="btn-cancel-edu">Cancel</button>
            <button class="btn btn-sm" type="button" id="btn-save-edu">Save Qualification</button>
          </div>
        </div>` : ''}
      ${drafts.map((draft, i) => `
        <div class="exp-item">
          <div class="exp-role">${esc(draft.degree)}</div>
          <div class="exp-org">${esc(draft.institution)} ${esc(draft.period || '')}</div>
          <p class="muted-sm">Browser copy · Saving to your profile makes this visible to signed-in members.</p>
          <button class="btn btn-sm" data-save-draft="${i}">Save to profile</button>
          <button class="link-del" data-discard-draft="${i}">Discard browser copy</button>
        </div>`).join('')}
      ${!state.user ? '<div class="muted-sm">Sign in to see qualifications.</div>'
        : state.educationError ? '<div class="muted-sm">Could not load qualifications. Please refresh.</div>'
        : edus.length ? edus.map(ed => `
        <div class="exp-item">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px;">
            <div>
              <div class="exp-role">${esc(ed.degree)}</div>
              <div class="exp-org">${esc(ed.institution)}</div>
              ${ed.period ? `<div class="exp-period">${esc(ed.period)}</div>` : ''}
            </div>
            ${isSelf ? `<div style="display:flex;gap:12px">
              <button class="read-alert" data-edit-edu="${esc(ed.id)}">Edit</button>
              <button class="link-del" data-action="del-edu" data-id="${esc(ed.id)}">Remove</button>
            </div>` : ''}
          </div>
        </div>`).join('') : `<div class="muted-sm">${isSelf ? 'Add your university, school, or professional qualifications.' : 'No qualifications listed yet.'}</div>`}
    </div>

    <div class="sec-card">
      <div class="sec-hdr"><h3>Activity</h3></div>
      <div class="subtabs">
        <button class="subtab ${state.profileTab === 'posts' ? 'active' : ''}" data-ptab="posts">Posts (${userPosts.length})</button>
        <button class="subtab ${state.profileTab === 'notes' ? 'active' : ''}" data-ptab="notes">Community Notes (${userNotes.length})</button>
        <button class="subtab ${state.profileTab === 'upvoted' ? 'active' : ''}" data-ptab="upvoted">Reacted to (${upvotedPosts.length})</button>
      </div>
      <div>${activityHTML}</div>
    </div>
  `;

  if (state.user) mountConnections(container.querySelector('#my-connections'), state.user.id, null, prof.id);
 if (isSelf) {
    document.getElementById('btn-open-edit-profile').onclick = () => {
      pendingAvatarFile = null;
      pendingAvatarDataUrl = '';
      document.getElementById('ed-name').value = prof.full_name || '';
      document.getElementById('ed-headline').value = prof.headline || '';
      document.getElementById('ed-location').value = prof.location || '';
      document.getElementById('ed-credentials').value = prof.credentials || '';
      document.getElementById('ed-about').value = prof.about || '';
      const photoInput = document.getElementById('ed-avatar-file');
      if (photoInput) photoInput.value = '';
      document.getElementById('profile-edit-modal').classList.add('open');
    };
}
    const avatarWrap = document.getElementById('profile-avatar-click');
    const directInput = document.getElementById('direct-avatar-input');
    if (avatarWrap && directInput) {
      avatarWrap.onclick = () => directInput.click();
      directInput.onchange = async e => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) return toast('Photo must be under 2 MB.');
        pendingAvatarFile = file;
        pendingAvatarDataUrl = await fileToDataUrl(file);
        const avatarUrl = await uploadAvatarIfNeeded(state.user.id);
        if (avatarUrl) {
          const { error } = await supabase.from('profiles').update({ avatar_url: avatarUrl }).eq('id', state.user.id);
          if (error) return toast(error.message);
        }
        pendingAvatarFile = null;
        pendingAvatarDataUrl = '';
        toast('Profile photo updated!');
        await loadData();
      };
   } const bindClick = (id, fn) => { const el = document.getElementById(id); if (el) el.onclick = fn; };

  bindClick('btn-open-exp', () => {
    state.editingExpId = null;
    document.getElementById('exp-title').value = '';
    document.getElementById('exp-org').value = '';
    document.getElementById('exp-period').value = '';
    document.getElementById('exp-summary').value = '';
    const mount = document.getElementById('exp-period-picker-mount');
    if (mount) {
      mount.innerHTML = buildPeriodPickerHTML('exp-edit', '', true);
      wirePresentToggles(mount, 'exp-edit');
    }
    document.getElementById('exp-modal').classList.add('open');
  });

  bindClick('btn-open-cv', () => {
    document.getElementById('cv-file').value = '';
    document.getElementById('cv-status').textContent = '';
    document.getElementById('cv-parsed-list').innerHTML = '';
    document.getElementById('btn-add-cv-row').style.display = 'none';
    document.getElementById('btn-save-cv-exp').disabled = true;
    document.getElementById('cv-modal').classList.add('open');
  });

  bindClick('btn-open-verify', () => {
    document.getElementById('ver-email').value = '';
    document.getElementById('ver-code').value = '';
    document.getElementById('ver-code-hint').style.display = 'none';
    document.getElementById('verify-modal').classList.add('open');
  });
  const eduBox = document.getElementById('edu-form-box');
  const btnAddEdu = document.getElementById('btn-add-edu');
  const btnSaveEdu = document.getElementById('btn-save-edu');
  let editingEducation = null;
  let initialDates = '';
  function openEducationForm(row) {
    if (btnSaveEdu.disabled) return;
    editingEducation = row;
    const institution = document.getElementById('edu-inst');
    institution.value = row?.institution || '';
    document.getElementById('edu-deg').value = row?.degree || '';
    document.getElementById('edu-dates').innerHTML = buildPeriodPickerHTML('edu', row?.period || '', false);
    initialDates = readPeriodFromElement(eduBox, 'edu');
    btnSaveEdu.textContent = row ? 'Save changes' : 'Save Qualification';
    eduBox.style.display = 'block';
    institution.focus();
    eduBox.scrollIntoView({ block: 'center' });
  }
  container.querySelectorAll('[data-edit-edu]').forEach(btn => {
    btn.onclick = () => {
      const row = edus.find(ed => ed.id === btn.dataset.editEdu);
      if (row && state.user?.id === prof.id) openEducationForm(row);
    };
  });
  if (btnAddEdu && eduBox) {
    btnAddEdu.onclick = () => openEducationForm(null);
  }

  const btnCancelEdu = document.getElementById('btn-cancel-edu');
  if (btnCancelEdu && eduBox) {
    btnCancelEdu.onclick = () => {
      eduBox.style.display = 'none';
    };
  }

  if (btnSaveEdu && eduBox) {
    btnSaveEdu.onclick = async () => {
      const institution = document.getElementById('edu-inst')?.value.trim() || '';
      const degree = document.getElementById('edu-deg')?.value.trim() || '';
      const dates = readPeriodFromElement(eduBox, 'edu');
      const period = editingEducation && dates === initialDates ? editingEducation.period : dates;
      if (!institution || !degree) return toast('Enter school/university and qualification.');

      await saveQualification(btnSaveEdu, prof.id, { institution, degree, period }, false, editingEducation?.id);
    };
  }

  document.querySelectorAll('.subtab').forEach(btn => {
    btn.onclick = () => { state.profileTab = btn.dataset.ptab; renderProfilePage(); };
  });
  
document.querySelectorAll('[data-action="edit-exp"]').forEach(btn => {
    btn.onclick = () => {
      const exp = exps.find(item => String(item.id) === String(btn.dataset.id));
      if (!exp) return;
      state.editingExpId = exp.id;
      document.getElementById('exp-title').value = exp.role_title || '';
      document.getElementById('exp-org').value = exp.organization || '';
      document.getElementById('exp-period').value = exp.period || '';
      document.getElementById('exp-summary').value = exp.summary || '';
      const mount = document.getElementById('exp-period-picker-mount');
      if (mount) {
        mount.innerHTML = buildPeriodPickerHTML('exp-edit', exp.period || '', true);
        wirePresentToggles(mount, 'exp-edit');
      }
      document.getElementById('exp-modal').classList.add('open');
    };
  });

  document.querySelectorAll('[data-action="del-exp"]').forEach(btn => {
    btn.onclick = async () => {
      await supabase.from('profile_experiences').delete().eq('id', btn.dataset.id);
      toast('Role removed.');
      await loadData();
    };
  });

  container.querySelectorAll('[data-save-draft]').forEach(btn => {
    btn.onclick = () => saveQualification(btn, prof.id, drafts[btn.dataset.saveDraft], true);
  });
  container.querySelectorAll('[data-discard-draft]').forEach(btn => {
    btn.onclick = () => {
      if (state.user?.id !== prof.id || !confirm('Discard this browser copy? This cannot be undone.')) return;
      const draft = drafts[btn.dataset.discardDraft];
      saveLocalEducations(prof.id, loadLocalEducations(prof.id).filter(d => d.id !== draft.id));
      renderProfilePage();
    };
  });
  document.querySelectorAll('[data-action="del-edu"]').forEach(btn => {
    btn.onclick = async () => {
      if (state.user?.id !== prof.id || !confirm('Remove this qualification from your profile?')) return;
      btn.disabled = true;
      const { data, error } = await supabase.from('profile_educations').delete()
        .eq('id', btn.dataset.id).eq('profile_id', prof.id).select('id');
      btn.disabled = false;
      if (error || !data?.length) return toast('Removal could not be confirmed. Please refresh.');
      toast('Qualification removed.');
      await loadData();
    };
  });
  hydrateNetworkButtons();
}

function requireAuth() {
  if (state.user) return true;
  openAuthModal('signin');
  toast('Please sign in first.');
  return false;
}

function showAuthStep(step) {
  const isCvStep = step === 'cv';
  document.getElementById('auth-mode-switch').style.display = isCvStep ? 'none' : 'flex';
  document.getElementById('auth-step-credentials').style.display = isCvStep ? 'none' : 'block';
  document.getElementById('auth-step-cv').style.display = isCvStep ? 'block' : 'none';
  document.getElementById('auth-title').textContent = isCvStep
    ? 'Step 2: Auto-Fill Profile from CV'
    : (state.authMode === 'signup' ? 'Join PeerSetu' : 'Sign in to PeerSetu');
}

function openAuthModal(mode = 'signin') {
  state.authMode = mode;
  showAuthStep('credentials');
  document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  document.getElementById('signup-fields').style.display = mode === 'signup' ? 'block' : 'none';
  document.getElementById('auth-modal').classList.add('open');
}

function setComposerLabels() {
  const question = document.getElementById('in-feed').value === 'Q&A';
  const editing = !!state.editingPostId;
  document.getElementById('post-modal-title').textContent = question
    ? (editing ? 'Edit question' : 'Ask the community') : (editing ? 'Edit Post' : 'Create a Post');
  document.getElementById('btn-publish').textContent = editing ? 'Save Changes' : question ? 'Ask question' : 'Publish';
  document.querySelector('label[for="in-title"]').textContent = question ? 'Question' : 'Headline';
  document.getElementById('in-title').placeholder = question ? 'What would you like help with?' : 'Share a concrete takeaway';
  document.getElementById('in-body').placeholder = question ? 'Add context and what you have already tried' : 'Share examples, results or lessons learned';
}
document.getElementById('in-feed').onchange = setComposerLabels;

function openPostModal(editPost = null) {
  if (communityEnabled) {
    postSubjects = [...(editPost?.subjects || [])];
    subjectPicker('post-subjects',postSubjects,'Post subjects');
  }
  state.editingPostId = editPost ? editPost.id : null;
  document.getElementById('in-feed').value = editPost?.feed || state.tab;
  setComposerLabels();
  document.getElementById('post-feed-group').style.display = editPost ? 'none' : 'block';

  if (editPost) {
    document.getElementById('in-tag').value = editPost.tag;
    document.getElementById('in-title').value = editPost.title;
    document.getElementById('in-body').value = editPost.body;
  } else {
    document.getElementById('in-title').value = '';
    document.getElementById('in-body').value = '';
  }
  document.getElementById('post-modal').classList.add('open');
}

async function handleAuthSubmit() {
  const email = document.getElementById('auth-email').value.trim();
  const password = document.getElementById('auth-pass').value;
  if (!email || password.length < 6) return toast('Enter a valid email and 6+ character password.');

  const btn = document.getElementById('btn-submit-auth');
  btn.disabled = true;

  if (state.authMode === 'signup') {
    const fullName = document.getElementById('auth-name').value.trim();
    const headline = document.getElementById('auth-headline').value.trim() || 'Member • PeerSetu';
    if (!fullName) { btn.disabled = false; return toast('Please enter your full name.'); }

    const { data: authData, error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, headline } }
    });
    btn.disabled = false;
    if (error) return toast(error.message);

    if (authData?.session) {
      await syncUser(authData.session);
      await loadData();
    }
    document.getElementById('onboard-cv-file').value = '';
    document.getElementById('onboard-cv-status').textContent = '';
    document.getElementById('onboard-cv-preview').innerHTML = '';
    document.getElementById('btn-apply-onboard-cv').disabled = true;
    document.getElementById('auth-modal').classList.add('open');
    showAuthStep('cv');
    toast('Account created! Optionally upload your CV below.');
    return;
  }

const { data: authData, error } = await supabase.auth.signInWithPassword({ email, password });
btn.disabled = false;
if (error) return toast(error.message);

if (authData?.session) {
  await syncUser(authData.session);
  await loadData();
}

document.getElementById('auth-modal')?.classList.remove('open');
  }

async function publishOrUpdatePost() {
  if (!requireAuth()) return;
  const tag = document.getElementById('in-tag').value;
  const title = document.getElementById('in-title').value.trim();
  const body = document.getElementById('in-body').value.trim();
  if (!title || !body) return toast('Enter both headline and details.');

  const btn = document.getElementById('btn-publish');
  btn.disabled = true;

  if (state.editingPostId) {
    const { error } = await supabase
      .from('posts')
      .update({ tag, title, body, ...(communityEnabled ? {subjects:postSubjects} : {}) })
      .eq('id', state.editingPostId)
      .eq('author_id', state.user.id);
    btn.disabled = false;
    if (error) return toast(error.message);
    document.getElementById('post-modal').classList.remove('open');
    toast('Post updated.');
    await loadData();
    return;
  }

  const feed = document.getElementById('in-feed').value;
  const { error } = await supabase.from('posts').insert({
    ...(communityEnabled ? {subjects:postSubjects} : {}),
    author_id: state.user.id,
    feed,
    tag,
    title,
    body
  });
  btn.disabled = false;
  if (error) return toast(error.message);

  document.getElementById('post-modal').classList.remove('open');
  state.tab = feed;
  state.tag = 'All';
  options.filter = '';
  options.mode = 'Discover';
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === feed));
  setView('feed');
  toast(`Published to ${feed}`);
  await loadData();
}

// --- AI CV Extraction Helpers (Onboarding & Profile Page) ---
function getPeriodSortValue(period = '') {
  const s = String(period || '').toLowerCase();
  // Roles marked "Present" always go to the very top
  const isPresent = s.includes('present') || s.includes('current');
  const years = s.match(/\b(19|20)\d{2}\b/g)?.map(Number) || [];
  const endYear = isPresent ? 9999 : (years.length ? Math.max(...years) : 0);
  const startYear = years.length ? Math.min(...years) : 0;
  return endYear * 10000 + startYear;
}

function sortExperiencesByPeriod(exps = []) {
  return [...exps].sort((a, b) => getPeriodSortValue(b.period) - getPeriodSortValue(a.period));
}
function limitWords(text = '', maxWords = 50) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(0, maxWords).join(' ') + '…';
}
function collectOnboardRolesFromDOM() {
  return Array.from(document.querySelectorAll('#onboard-cv-preview .ob-exp-item')).map(el => ({
    organization: el.querySelector('.ob-exp-org')?.value.trim() || '',
    role_title: el.querySelector('.ob-exp-role')?.value.trim() || '',
    period: readPeriodFromElement(el, 'ob-exp'),
    summary: el.querySelector('.ob-exp-summary')?.value.trim() || ''
  }));
}

function collectOnboardEducationsFromDOM() {
  return Array.from(document.querySelectorAll('#onboard-cv-preview .ob-edu-item')).map(el => ({
    institution: el.querySelector('.ob-edu-inst')?.value.trim() || '',
    degree: el.querySelector('.ob-edu-deg')?.value.trim() || '',
    period: readPeriodFromElement(el, 'ob-edu')
  })).filter(x => x.institution && x.degree);
}

function collectCVRowsFromDOM() {
  return Array.from(document.querySelectorAll('#cv-parsed-list .cv-item')).map(el => ({
    organization: el.querySelector('.cv-org').value.trim(),
    role_title: el.querySelector('.cv-role').value.trim(),
    period: readPeriodFromElement(el, 'cv'),
    summary: el.querySelector('.cv-summary').value.trim()
  }));
}

function renderParsedCVRows(rows) {
  const listEl = document.getElementById('cv-parsed-list');
  const saveBtn = document.getElementById('btn-save-cv-exp');
  saveBtn.disabled = rows.length === 0;

  listEl.innerHTML = rows.map((r, idx) => `
    <div class="cv-item" data-cv-idx="${idx}">
      <div class="cv-item-top">
        <span>Role #${idx + 1}</span>
        <button class="link-del" type="button" data-cv-remove="${idx}">Remove</button>
      </div>
      <div class="cv-grid">
        <div class="fg" style="margin-bottom:0;">
          <label>Company / Organization</label>
          <input class="cv-org" value="${esc(r.organization)}" placeholder="e.g., Netflix" />
        </div>
        <div class="fg" style="margin-bottom:0;">
          <label>Profile / Role</label>
          <textarea class="cv-role" rows="2" style="resize:vertical;min-height:42px;" placeholder="e.g., Senior Financial Accountant">${esc(r.role_title)}</textarea>
        </div>
      </div>
      <div class="fg" style="margin-top:8px;margin-bottom:8px;">
        <label>Period</label>
        ${buildPeriodPickerHTML('cv', r.period, true)}
      </div>
      <div class="fg" style="margin-bottom:0;">
        <label>Summary (optional — drag bottom edge to expand)</label>
        <textarea class="cv-summary" rows="3" style="resize:vertical;min-height:64px;" placeholder="Key responsibilities or highlights...">${esc(r.summary)}</textarea>
      </div>
    </div>
  `).join('');

  wirePresentToggles(listEl, 'cv');

  listEl.querySelectorAll('[data-cv-remove]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.cvRemove);
      const current = collectCVRowsFromDOM().filter((_, i) => i !== idx);
      renderParsedCVRows(current.length ? current : [{ organization: '', role_title: '', period: '', summary: '' }]);
    };
  });
}

// Header & Navigation Events
document.getElementById('brand-home').onclick = () => {
  options.filter = '';
  state.tab = 'Technical';
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === 'Technical'));
  setView('feed');
};

document.getElementById('btn-back-feed').onclick = () => setView('feed');

document.getElementById('user-pill').onclick = () => {
  if (!state.user) return;
  state.profileTab = 'posts';
  setView('profile', state.user.id);
};

document.querySelectorAll('.tab').forEach(btn => {
  btn.onclick = () => {
    state.tab = btn.dataset.tab;
    options.filter = '';
    state.tag = 'All';
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    setView('feed');
  };
});

document.getElementById('tags').onclick = e => {
  const btn = e.target.closest('.tag-btn');
  if (!btn) return;
  state.tag = btn.dataset.tag;
  render();
};

document.getElementById('btn-auth').onclick = async () => {
  if (state.user) {
    await supabase.auth.signOut();
    setView('feed');
    toast('Signed out.');
  } else {
    openAuthModal('signin');
  }
};

document.querySelectorAll('.auth-tab').forEach(btn => {
  btn.onclick = () => openAuthModal(btn.dataset.mode);
});

document.getElementById('btn-close-auth').onclick = () => document.getElementById('auth-modal').classList.remove('open');
document.getElementById('btn-submit-auth').onclick = handleAuthSubmit;

document.getElementById('btn-skip-onboard-cv').onclick = () => {
  showAuthStep('credentials');
  document.getElementById('auth-modal').classList.remove('open');
  toast('Welcome to PeerSetu!');
};

document.getElementById('onboard-cv-file').onchange = async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    return toast('Please upload a PDF file.');
  }
  if (file.size > 5 * 1024 * 1024) {
    return toast('PDF must be under 5 MB.');
  }

  const statusEl = document.getElementById('onboard-cv-status');
  const previewEl = document.getElementById('onboard-cv-preview');
  const saveBtn = document.getElementById('btn-apply-onboard-cv');
  statusEl.textContent = 'AI is analyzing your CV...';
  saveBtn.disabled = true;

  try {
    const pdfBase64 = await fileToBase64(file);
    const { data, error } = await supabase.functions.invoke('parse-cv', {
      body: { pdfBase64 }
    });
    if (error) throw new Error(error.message);
    if (data?.error) throw new Error(data.error);

    onboardParsedCV = {
      profile: data?.profile || {},
      experiences: Array.isArray(data?.experiences) ? data.experiences : [],
      educations: Array.isArray(data?.educations) ? data.educations : []
    };

    const p = onboardParsedCV.profile;
    previewEl.style.maxHeight = '380px';
    previewEl.style.overflowY = 'auto';
    previewEl.innerHTML = `
      <div class="cv-item">
        <div class="cv-item-top"><span>AI Extracted Profile Details</span></div>
        <div class="fg"><label>Headline</label><input id="ob-headline" value="${esc(p.headline || '')}" /></div>
        <div class="cv-grid">
          <div class="fg" style="margin-bottom:0;"><label>Location</label><input id="ob-location" value="${esc(p.location || '')}" /></div>
          <div class="fg" style="margin-bottom:0;"><label>Credentials / Qualifications</label><input id="ob-credentials" value="${esc(p.credentials || '')}" /></div>
        </div>
        <div class="fg" style="margin-top:8px;margin-bottom:0;"><label>About</label><textarea id="ob-about" rows="2">${esc(p.about || '', 50)}</textarea></div>
      </div>
      <div class="muted-xs" style="margin-top:8px;">
        Edit any extracted company, role, period, or summary below (${onboardParsedCV.experiences.length} role(s) found):
      </div>
      ${onboardParsedCV.experiences.map((exp, idx) => `
        <div class="cv-item ob-exp-item" style="margin-top:8px;">
          <div class="cv-item-top"><span>Role #${idx + 1}</span></div>
          <div class="cv-grid">
            <div class="fg" style="margin-bottom:0;">
              <label>Company / Organization</label>
              <input class="ob-exp-org" value="${esc(exp.organization || '')}" placeholder="e.g., Netflix" />
            </div>
            <div class="fg" style="margin-bottom:0;">
              <label>Profile / Role</label>
              <textarea class="ob-exp-role" rows="2" style="resize:vertical;min-height:42px;" placeholder="e.g., Senior Financial Accountant">${esc(exp.role_title || '')}</textarea>
            </div>
          </div>
          <div class="fg" style="margin-top:8px;margin-bottom:8px;">
            <label>Period</label>
            ${buildPeriodPickerHTML('ob-exp', exp.period || '', true)}
          </div>
          <div class="fg" style="margin-bottom:0;">
            <label>Summary (optional — drag bottom edge to expand)</label>
            <textarea class="ob-exp-summary" rows="3" style="resize:vertical;min-height:64px;" placeholder="Key responsibilities or highlights...">${esc(exp.summary || '')}</textarea>
          </div>
        </div>
      `).join('')}
      <div class="muted-xs" style="margin-top:10px;">School / University / Qualifications (optional):</div>
      <div class="cv-item ob-edu-item" style="margin-top:6px;">
        <div class="cv-grid">
          <div class="fg" style="margin-bottom:0;">
            <label>School / University</label>
            <input class="ob-edu-inst" value="${esc(onboardParsedCV.educations[0]?.institution || '')}" placeholder="e.g., ICAI / University of Mumbai" />
          </div>
          <div class="fg" style="margin-bottom:0;">
            <label>Degree / Qualification</label>
            <input class="ob-edu-deg" value="${esc(onboardParsedCV.educations[0]?.degree || '')}" placeholder="e.g., Chartered Accountant" />
          </div>
        </div>
        <div style="margin-top:8px;">${buildPeriodPickerHTML('ob-edu', onboardParsedCV.educations[0]?.period || '', false)}</div>
      </div>
    `;
    wirePresentToggles(previewEl, 'ob-exp');
    saveBtn.disabled = false;
    statusEl.textContent = 'Review or edit your AI-extracted details below and click Save CV to Profile.';
  } catch (err) {
    statusEl.textContent = 'Could not read CV automatically—you can skip and update from your Profile page.';
    toast('CV parse error: ' + err.message);
  }
};

document.getElementById('btn-apply-onboard-cv').onclick = async () => {
  if (!state.user) return toast('Please sign in first.');
  const btn = document.getElementById('btn-apply-onboard-cv');
  btn.disabled = true;

  const profileUpdate = {
    headline: document.getElementById('ob-headline')?.value.trim() || state.profile?.headline || 'Member • PeerSetu',
    location: document.getElementById('ob-location')?.value.trim() || state.profile?.location || '',
    credentials: document.getElementById('ob-credentials')?.value.trim() || state.profile?.credentials || '',
    about: limitWords(document.getElementById('ob-about')?.value.trim() || state.profile?.about || '', 50),
  };

  const { error: profErr } = await supabase
    .from('profiles')
    .update(profileUpdate)
    .eq('id', state.user.id);

  if (profErr) {
    btn.disabled = false;
    return toast(profErr.message);
  }

  const editedRoles = collectOnboardRolesFromDOM();
  const validRoles = (editedRoles.length ? editedRoles : (onboardParsedCV.experiences || []))
    .filter(r => r.organization && r.role_title && r.period);
  if (validRoles.length) {
    const { error: expErr } = await supabase
      .from('profile_experiences')
      .insert(validRoles.map(r => ({
        profile_id: state.user.id,
        organization: r.organization,
        role_title: r.role_title,
        period: r.period,
        summary: r.summary || ''
      })));
    if (expErr) {
      btn.disabled = false;
      return toast(expErr.message);
    }
  }

  const obEdus = collectOnboardEducationsFromDOM();
  let educationNotice = '';
  if (obEdus.length) {
    const { error: eduErr } = await supabase
      .from('profile_educations')
      .insert(obEdus.map(ed => ({ profile_id: state.user.id, ...ed })));
    if (eduErr) {
      educationNotice = 'Qualifications saved only in this browser. Open your profile to retry.';
      const existing = loadLocalEducations(state.user.id);
      saveLocalEducations(state.user.id, [...obEdus.map((ed, i) => ({ id: `${Date.now()}-${i}`, ...ed })), ...existing]);
    }
  }

  btn.disabled = false;
  showAuthStep('credentials');
  document.getElementById('auth-modal').classList.remove('open');
  toast(educationNotice || 'Profile and CV experience updated!');
  await loadData();
};

document.getElementById('btn-new-post').onclick = () => {
  if (!requireAuth()) return;
  openPostModal(null);
};
document.getElementById('btn-close-post').onclick = () => document.getElementById('post-modal').classList.remove('open');
document.getElementById('btn-publish').onclick = publishOrUpdatePost;

// Profile Edit, Photo Upload, Experience, CV & Domain Verification Events
document.getElementById('ed-avatar-file')?.addEventListener('change', async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) return toast('Photo must be under 2 MB.');
  pendingAvatarFile = file;
  pendingAvatarDataUrl = await fileToDataUrl(file);
});

document.getElementById('btn-close-profile-edit').onclick = () => document.getElementById('profile-edit-modal').classList.remove('open');
document.getElementById('btn-save-profile').onclick = async () => {
  if (!requireAuth()) return;
  const full_name = document.getElementById('ed-name').value.trim();
  if (!full_name) return toast('Name cannot be empty.');
  const avatarUrl = await uploadAvatarIfNeeded(state.user.id);
  const updatePayload = {
    full_name,
    avatar_initials: initialsFrom(full_name),
    headline: document.getElementById('ed-headline').value.trim(),
    location: document.getElementById('ed-location').value.trim(),
    credentials: document.getElementById('ed-credentials').value.trim(),
    about: limitWords(document.getElementById('ed-about').value.trim(), 50),
  };
  if (avatarUrl) updatePayload.avatar_url = avatarUrl;

  const { error } = await supabase
    .from('profiles')
    .update(updatePayload)
    .eq('id', state.user.id);
  if (error && avatarUrl) {
    delete updatePayload.avatar_url;
    const retry = await supabase.from('profiles').update(updatePayload).eq('id', state.user.id);
    if (retry.error) return toast(retry.error.message);
  } else if (error) {
    return toast(error.message);
  }
  pendingAvatarFile = null;
  pendingAvatarDataUrl = '';
  document.getElementById('profile-edit-modal').classList.remove('open');
  toast('Profile saved.');
  await loadData();
};

document.getElementById('btn-close-exp').onclick = () => {
  state.editingExpId = null;
  document.getElementById('exp-modal').classList.remove('open');
};
document.getElementById('btn-save-exp').onclick = async () => {
  if (!requireAuth()) return;
  const role_title = document.getElementById('exp-title').value.trim();
  const organization = document.getElementById('exp-org').value.trim();
  const mount = document.getElementById('exp-period-picker-mount');
  const period = (mount ? readPeriodFromElement(mount, 'exp-edit') : '') || document.getElementById('exp-period').value.trim();
  const summary = document.getElementById('exp-summary').value.trim();
  if (!role_title || !organization || !period) return toast('Enter role, organization, and period.');

  if (state.editingExpId) {
    const { error } = await supabase
      .from('profile_experiences')
      .update({ role_title, organization, period, summary })
      .eq('id', state.editingExpId)
      .eq('profile_id', state.user.id);
    if (error) return toast(error.message);
    state.editingExpId = null;
    document.getElementById('exp-modal').classList.remove('open');
    toast('Experience updated.');
    await loadData();
    return;
  }

  const { error } = await supabase
    .from('profile_experiences')
    .insert({ profile_id: state.user.id, role_title, organization, period, summary });
  if (error) return toast(error.message);
  document.getElementById('exp-modal').classList.remove('open');
  toast('Experience added.');
  await loadData();
};

document.getElementById('btn-close-cv').onclick = () => document.getElementById('cv-modal').classList.remove('open');

document.getElementById('btn-add-cv-row').onclick = () => {
  const rows = collectCVRowsFromDOM();
  rows.push({ organization: '', role_title: '', period: '', summary: '' });
  renderParsedCVRows(rows);
};

document.getElementById('cv-file').onchange = async e => {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
    return toast('Please upload a PDF file.');
  }
  if (file.size > 5 * 1024 * 1024) {
    return toast('PDF must be under 5 MB.');
  }

  const statusEl = document.getElementById('cv-status');
  statusEl.textContent = 'Analyzing PDF with AI...';
  document.getElementById('btn-save-cv-exp').disabled = true;

  try {
    const pdfBase64 = await fileToBase64(file);
    const { data, error } = await supabase.functions.invoke('parse-cv', {
      body: { pdfBase64 }
    });
    if (error) throw new Error(error.message);
    if (data?.error) throw new Error(data.error);

    const parsed = Array.isArray(data?.experiences) && data.experiences.length
      ? data.experiences
      : [{ organization: '', role_title: '', period: '', summary: '' }];

    renderParsedCVRows(parsed);
    document.getElementById('btn-add-cv-row').style.display = 'inline-block';
    statusEl.textContent = `Extracted ${parsed.length} role(s). Review Company, Profile, and Period below before saving.`;
  } catch (err) {
    statusEl.textContent = 'AI extraction failed—add rows manually below.';
    renderParsedCVRows([{ organization: '', role_title: '', period: '', summary: '' }]);
    document.getElementById('btn-add-cv-row').style.display = 'inline-block';
    toast('CV parse error: ' + err.message);
  }
};

document.getElementById('btn-save-cv-exp').onclick = async () => {
  if (!requireAuth()) return;
  const rows = collectCVRowsFromDOM().filter(r => r.organization && r.role_title && r.period);
  if (!rows.length) {
    return toast('Fill in Company, Profile/Role, and Period for at least one entry.');
  }

  const btn = document.getElementById('btn-save-cv-exp');
  btn.disabled = true;
  const payload = rows.map(r => ({
    profile_id: state.user.id,
    organization: r.organization,
    role_title: r.role_title,
    period: r.period,
    summary: r.summary
  }));

  const { error } = await supabase.from('profile_experiences').insert(payload);
  btn.disabled = false;
  if (error) return toast(error.message);

  document.getElementById('cv-modal').classList.remove('open');
  document.getElementById('cv-file').value = '';
  document.getElementById('cv-parsed-list').innerHTML = '';
  document.getElementById('cv-status').textContent = '';
  toast(`Saved ${rows.length} role(s) from CV!`);
  await loadData();
};

document.getElementById('btn-close-verify').onclick = () => document.getElementById('verify-modal').classList.remove('open');
document.getElementById('btn-send-code').onclick = async () => {
  if (!requireAuth()) return;
  const email = document.getElementById('ver-email').value.trim();
  if (!email.includes('@')) return toast('Enter a valid work email.');
  const { data, error } = await supabase.rpc('request_work_verification', { p_work_email: email });
  if (error) return toast(error.message);
  const hint = document.getElementById('ver-code-hint');
  hint.textContent = `Verification code generated: ${data} (enter below within 20 minutes)`;
  hint.style.display = 'block';
  document.getElementById('ver-code').value = data;
};
document.getElementById('btn-confirm-code').onclick = async () => {
  if (!requireAuth()) return;
  const code = document.getElementById('ver-code').value.trim();
  const { data: domain, error } = await supabase.rpc('confirm_work_verification', { p_code: code });
  if (error) return toast(error.message);
  document.getElementById('verify-modal').classList.remove('open');
  toast(`Domain @${domain} verified!`);
  await loadData();
};

// Feed Post Actions (Upvotes, Fluff Flags, Notes, Replies, Edit/Delete)
document.getElementById('posts').onclick = async e => {
  const profileTrigger = e.target.closest('[data-action="open-profile"]');
  if (profileTrigger) {
    state.profileTab = 'posts';
    setView('profile', profileTrigger.dataset.uid);
    return;
  }

  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;

  if (action === 'share') return sharePost(id);

  if (action === 'toggle-note') {
    if (!requireAuth()) return;
    document.getElementById(`cmp-note-${id}`)?.classList.toggle('open');
    return;
  }

  if (action === 'toggle-reply') {
    if (!requireAuth()) return;
    document.getElementById(`cmp-reply-${id}`)?.classList.toggle('open');
    return;
  }

  if (!requireAuth()) return;

  if (action === 'edit-post') {
    const post = state.posts.find(p => p.id === id);
    if (post) openPostModal(post);
    return;
  }

  if (action === 'del-post') {
    const { error } = await supabase.from('posts').delete().eq('id', id).eq('author_id', state.user.id);
    if (error) return toast(error.message);
    toast('Post deleted.');
    await loadData();
    return;
  }

  if (action === 'del-note') {
    const { error } = await supabase.from('community_notes').delete().eq('id', id).eq('author_id', state.user.id);
    if (error) return toast(error.message);
    toast('Note deleted.');
    await loadData();
    return;
  }

  if (action === 'del-reply') {
    const { error } = await supabase.from('post_replies').delete().eq('id', id).eq('author_id', state.user.id);
    if (error) return toast(error.message);
    toast('Reply deleted.');
    await loadData();
    return;
  }

  if (communityEnabled && action==='react') {
    const p = state.posts.find(p=>String(p.id)===id);
    const uid = state.user.id, kind = btn.dataset.kind;
    if (!p || uid===p.author_id || !kinds[p.feed]?.includes(kind)) return;
    const mine = (p.peer_reactions||[]).filter(v=>v.user_id===uid);
    const removing = mine.some(v=>v.kind===kind);
    if (!removing && mine.length>=2) return toast('Remove a reaction before adding another.');
    btn.disabled = true;
    const row = {user_id:uid, post_id:id, kind};
    const table = supabase.from('peer_reactions');
    const result = await (removing ? table.delete().match(row) :
      table.insert({...row,slot:mine.some(v=>v.slot===1)?2:1}));
    if (result.error) toast('Could not update reactions. Please try again.');
    await loadData();
    const details = document.getElementById('post-'+id)?.querySelector('details');
    if (details) details.open = true;
    return;
  }

  if (communityEnabled && action==='accept') {
    const {error} = await supabase.rpc('peersetu_accept_answer',{question_id:id,answer_id:btn.dataset.answer});
    if (error) return toast('Could not accept the answer. Refresh and try again.');
    options.filter = '';
    await loadData();
    return;
  }

  if (action === 'upvote' && !communityEnabled) {
    const post = state.posts.find(p => p.id === id);
    const exists = post?.post_upvotes?.some(v => v.user_id === state.user.id);
    if (exists) {
      await supabase.from('post_upvotes').delete().match({ post_id: id, user_id: state.user.id });
    } else {
      await supabase.from('post_upvotes').insert({ post_id: id, user_id: state.user.id });
    }
    await loadData();
  }

  if (action === 'flag-fluff') {
    const { error } = await supabase.from('fluff_flags').insert({ post_id: id, user_id: state.user.id });
    if (error) return toast('You have already flagged this post.');
    toast('Flag recorded. 3 flags move this post to General.');
    await loadData();
  }

  if (action === 'save-note') {
    const body = document.getElementById(`ni-${id}`).value.trim();
    if (!body) return toast('Write a note first.');
    const { error } = await supabase.from('community_notes').insert({ post_id: id, author_id: state.user.id, body });
    if (error) return toast(error.message);
    toast('Community Note attached.');
    await loadData();
  }

  if (action === 'save-reply') {
    const body = document.getElementById(`ri-${id}`).value.trim();
    if (!body) return toast('Write a reply first.');
    const { error } = await supabase.from('post_replies').insert({ post_id: id, author_id: state.user.id, body });
    if (error) return toast(error.message);
    toast('Reply posted.');
    await loadData();
  }

  if (action === 'help-note') {
    const { error } = await supabase.from('note_votes').insert({ note_id: id, user_id: state.user.id });
    if (error) return toast('Already voted helpful.');
    await loadData();
  }
};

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
      if (row.kind === 'message') messenger.open(row.actor_id);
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

// Boot
function postLink(id) {
  return location.origin + location.pathname + '#post-' + id;
}

function sharePost(id) {
  if (!state.posts.some(p => String(p.id) === id)) return;
  const dialog = document.getElementById('share-post');
  const link = postLink(id);
  const field = dialog.querySelector('input');
  field.hidden = true;
  field.value = link;
  document.getElementById('share-wa').href = 'https://wa.me/?text=' + encodeURIComponent(link);
  document.getElementById('share-copy').onclick = async () => {
    try {
      await navigator.clipboard.writeText(link);
      dialog.close();
      toast('Post link copied.');
    } catch {
      field.hidden = false;
      field.select();
    }
  };
  document.getElementById('share-chat').onclick = () => {
    dialog.close();
    if (requireAuth()) messenger.share(link);
  };
  dialog.showModal();
}

function visitPost() {
  if (!location.hash.startsWith('#post-')) return;
  const post = state.posts.find(p => String(p.id) === location.hash.slice(6));
  if (!post) return toast('This post is unavailable. You may need to sign in.');
  options.mode = 'Discover';
  state.tag = 'All';
  // A direct link must still open when the post is outside the reader's interests.
  options.filter = '';
  state.tab = post.feed;
  document.querySelectorAll('.tab').forEach(b=>b.classList.toggle('active',b.dataset.tab===post.feed));
  setView('feed',null,post);
  const article = document.getElementById('post-' + post.id);
  article?.classList.add('shared');
  article?.scrollIntoView({block:'center'});
}

function mountSearch() {
  const panel = document.getElementById('search-panel');
  const query = document.getElementById('search-query');
  const tabs = document.getElementById('search-tabs');
  const results = document.getElementById('search-results');
  const groups = communityEnabled ? ['All','People','Posts','Questions','Subjects'] : ['All','People','Posts'];
  const clean = s => String(s ?? '').normalize('NFKC').trim().toLowerCase();
  let group, uid, relations, following, version = 0, limit;
  const button = (action,id,label,disabled=false) =>
    `<button class="btn-ghost btn-sm" data-find="${action}" data-key="${esc(id)}" ${disabled?'disabled':''}>${esc(label)}</button>`;
  function person(p) {
    const relation = relations?.get(p.id);
    const connected = relation==='accepted';
    const followed = following?.has(p.id);
    const connect = connected ? button('message',p.id,'Message') :
      relation==='incoming' ? button('profile',p.id,'Respond') :
      button('connect',p.id,relation?'Requested':'Connect',!!relation || !relations);
    return `<div class="result-row">${avatarHTML(p)}
      <button class="result-title" data-find="profile" data-key="${esc(p.id)}">
        ${esc(p.full_name || 'Member')}<small>${esc(p.headline)}${connected?' · Connected':''}</small>
      </button>${button('follow',p.id,followed?'Following':'Follow',followed||!following)}${connect}</div>`;
  }
  function draw() {
    const term = clean(query.value);
    const words = term.split(/\s+/);
    const matches = text => words.every(w=>clean(text).includes(w));
    const people = Object.values(state.profilesMap).filter(p=>p.id!==uid &&
      matches([p.full_name,p.headline,p.location,p.credentials].join(' ')))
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
    relations = uid ? null : new Map();
    following = uid ? null : new Set();
    group='All'; limit=15; query.value='';
    draw();
    panel.showModal();
    query.focus();
    if (!uid) return;
    const [friends, follows] = await Promise.all([
      supabase.from('connections').select('requester_id,receiver_id,status').or(`requester_id.eq.${uid},receiver_id.eq.${uid}`),
      supabase.from('follows').select('following_id').eq('follower_id',uid)
    ]);
    if (token!==version || !panel.open || uid!==state.user?.id) return;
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
    if (find==='message') { panel.close(); return messenger.open(key,true); }
    btn.disabled=true;
    const token=version;
    const request = find==='follow'
      ? supabase.from('follows').insert({follower_id:uid,following_id:key}).select('following_id')
      : supabase.from('connections').insert({requester_id:uid,receiver_id:key,status:'pending'}).select('requester_id');
    const {data,error} = await request;
    if (token!==version || uid!==state.user?.id) return;
    if (error || !data?.length) {
      btn.disabled=false;
      results.insertAdjacentHTML('afterbegin','<p role="alert">Could not confirm this action. Check the member’s profile.</p>');
      return;
    }
    if (find==='follow') { following.add(key); options.peers.add(key); }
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

if (communityEnabled) {
  document.querySelector('[data-tab="Q&A"]').hidden = false;
  const option = document.querySelector('#in-feed option[value="Q&A"]');
  option.hidden = option.disabled = false;
}
const messenger = createMessenger(supabase);
const { data: { session } } = await supabase.auth.getSession();
await syncUser(session);
await loadData();
visitPost();
window.addEventListener('hashchange', visitPost);

supabase.auth.onAuthStateChange((_event, newSession) => {
  // Run database reads after Supabase releases its sign-in lock.
  setTimeout(async () => {
    await syncUser(newSession);
    await loadData();
  }, 0);
});
// Private messaging. A changed account or conversation invalidates pending reads.
function createMessenger(db) {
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
      if (link.hash === location.hash) { e.preventDefault(); visitPost(); }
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
    msgBtn.onclick = () => messenger.open(targetId, true);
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
        refreshConnections();
        refreshAlerts();
        return hydrateNetworkButtons();
      };
    }
  }
}
