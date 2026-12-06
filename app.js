import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://kprmurvdzmxajomiempw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_D5eQUn40clq0kPyU0OEi9Q_ysos_A71';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const DESC = {
  Technical: 'Deep domain discussions, architecture teardowns, and practitioner playbooks.',
  Jobs: 'Direct hiring posts, transparent comp bands, and verified referrals.',
  General: 'Career milestones, reflections, and broader industry conversations.'
};
const TAGS = ['All', 'Finance & Tax', 'Engineering', 'Product & Growth', 'Operations'];

const state = {
  user: null,
  profile: null,
  tab: 'Technical',
  tag: 'All',
  authMode: 'signin',
  posts: [],
  techUsedThisWeek: 0
};

function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 3200);
}

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

async function syncUser(session) {
  state.user = session?.user ?? null;
  state.profile = null;
  if (state.user) {
    const { data } = await supabase.from('profiles').select('*').eq('id', state.user.id).single();
    state.profile = data;
  }
  updateAuthUI();
}

function updateAuthUI() {
  const pill = document.getElementById('user-pill');
  const btn = document.getElementById('btn-auth');
  if (state.user) {
    const name = state.profile?.full_name || state.user.email;
    pill.textContent = name;
    pill.style.display = 'block';
    btn.textContent = 'Sign Out';
  } else {
    pill.style.display = 'none';
    btn.textContent = 'Sign In';
  }
}

async function loadData() {
  const { data, error } = await supabase
    .from('posts')
    .select(`
      id, author_id, feed, tag, title, body, moved_from_tech, created_at,
      author:profiles!posts_author_id_fkey(full_name, headline, avatar_initials),
      post_upvotes(user_id),
      fluff_flags(user_id),
      community_notes(
        id, body, created_at,
        author:profiles!community_notes_author_id_fkey(full_name),
        note_votes(user_id)
      )
    `)
    .order('created_at', { ascending: false });

  if (error) {
    toast('Database error: ' + error.message);
    return;
  }

  state.posts = data || [];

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

function render() {
  ['Technical', 'Jobs', 'General'].forEach(t => {
    document.getElementById(`cnt-${t}`).textContent = state.posts.filter(p => p.feed === t).length;
  });

  document.getElementById('feed-title').textContent = `${state.tab} Feed`;
  document.getElementById('feed-sub').textContent = DESC[state.tab];

  document.getElementById('q-used').textContent = state.techUsedThisWeek;
  const bar = document.getElementById('q-bar');
  bar.style.width = `${Math.min(100, (state.techUsedThisWeek / 2) * 100)}%`;
  bar.classList.toggle('full', state.techUsedThisWeek >= 2);
  document.getElementById('q-note').textContent = state.user
    ? 'Capped at 2 Technical posts/week to reward depth. Jobs & General remain unlimited.'
    : 'Sign in to track your weekly Technical post allowance. Jobs & General remain unlimited.';

  document.getElementById('tags').innerHTML = TAGS.map(g => {
    const count = state.posts.filter(p => p.feed === state.tab && (g === 'All' || p.tag === g)).length;
    return `<button class="tag-btn ${state.tag === g ? 'active' : ''}" data-tag="${esc(g)}">
      <span>${esc(g)}</span><span>${count}</span>
    </button>`;
  }).join('');

  const list = state.posts.filter(p => p.feed === state.tab && (state.tag === 'All' || p.tag === state.tag));
  const container = document.getElementById('posts');

  if (!list.length) {
    container.innerHTML = `<div class="card muted-center">No posts in <strong>${esc(state.tab)}</strong> yet. Click <strong>+ New Post</strong> to publish the first one!</div>`;
    return;
  }

  const uid = state.user?.id;
  container.innerHTML = list.map(p => {
    const upvotes = p.post_upvotes || [];
    const flags = p.fluff_flags || [];
    const notes = p.community_notes || [];
    const upOn = uid && upvotes.some(v => v.user_id === uid);
    const flagOn = uid && flags.some(f => f.user_id === uid);

    return `
      <article class="post">
        <div class="post-top">
          <div class="author">
            <div class="avatar">${esc(p.author?.avatar_initials || 'PS')}</div>
            <div>
              <div class="author-name">${esc(p.author?.full_name || 'Peer Member')}</div>
              <div class="author-meta">${esc(p.author?.headline || 'Member')} • ${timeAgo(p.created_at)}</div>
            </div>
          </div>
          <div class="pills">
            ${p.moved_from_tech ? '<span class="pill moved">Moved from Technical</span>' : ''}
            <span class="pill">${esc(p.tag)}</span>
          </div>
        </div>
        <h3>${esc(p.title)}</h3>
        <p>${esc(p.body)}</p>
        ${notes.map(n => {
          const votes = n.note_votes || [];
          const voted = uid && votes.some(v => v.user_id === uid);
          return `
            <div class="note">
              <div class="note-hdr">★ Community Note • ${esc(n.author?.full_name || 'Peer Reviewer')}</div>
              <div>${esc(n.body)}</div>
              <button class="note-btn" data-action="help-note" data-id="${n.id}" ${voted ? 'disabled' : ''}>
                ${voted ? '✓ Helpful' : 'Mark Helpful'} (${votes.length})
              </button>
            </div>`;
        }).join('')}
        <div class="actions">
          <button class="act ${upOn ? 'on' : ''}" data-action="upvote" data-id="${p.id}">▲ ${upvotes.length}</button>
          ${p.feed === 'Technical' ? `
            <button class="act" data-action="toggle-note" data-id="${p.id}">+ Add Community Note</button>
            <button class="act fluff ${flagOn ? 'on' : ''}" data-action="flag-fluff" data-id="${p.id}">
              ⚑ ${flagOn ? 'Flagged' : 'Flag as Fluff'} (${flags.length}/3)
            </button>` : ''}
        </div>
        ${p.feed === 'Technical' ? `
          <div class="composer" id="cmp-${p.id}">
            <textarea id="ni-${p.id}" rows="2" placeholder="Add verified context, data, or a correction..."></textarea>
            <div style="text-align:right;">
              <button class="btn" data-action="save-note" data-id="${p.id}">Attach Note</button>
            </div>
          </div>` : ''}
      </article>`;
  }).join('');
}

function requireAuth() {
  if (state.user) return true;
  openAuthModal('signin');
  toast('Please sign in first.');
  return false;
}

function openAuthModal(mode = 'signin') {
  state.authMode = mode;
  document.querySelectorAll('.auth-tab').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
  document.getElementById('signup-fields').style.display = mode === 'signup' ? 'block' : 'none';
  document.getElementById('auth-title').textContent = mode === 'signup' ? 'Join PeerSetu' : 'Sign in to PeerSetu';
  document.getElementById('auth-modal').classList.add('open');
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

    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { full_name: fullName, headline } }
    });
    btn.disabled = false;
    if (error) return toast(error.message);
    document.getElementById('auth-modal').classList.remove('open');
    toast('Welcome to PeerSetu!');
  } else {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    btn.disabled = false;
    if (error) return toast(error.message);
    document.getElementById('auth-modal').classList.remove('open');
    toast('Signed in.');
  }
}

async function publishPost() {
  if (!requireAuth()) return;
  const feed = document.getElementById('in-feed').value;
  const tag = document.getElementById('in-tag').value;
  const title = document.getElementById('in-title').value.trim();
  const body = document.getElementById('in-body').value.trim();
  if (!title || !body) return toast('Enter both headline and details.');

  const btn = document.getElementById('btn-publish');
  btn.disabled = true;
  const { error } = await supabase.from('posts').insert({
    author_id: state.user.id,
    feed,
    tag,
    title,
    body
  });
  btn.disabled = false;

  if (error) return toast(error.message);

  document.getElementById('in-title').value = '';
  document.getElementById('in-body').value = '';
  document.getElementById('post-modal').classList.remove('open');
  state.tab = feed;
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === feed));
  toast(`Published to ${feed}`);
  await loadData();
}

// Event Listeners
document.getElementById('brand-home').onclick = () => {
  state.tab = 'Technical';
  document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === 'Technical'));
  render();
};

document.querySelectorAll('.tab').forEach(btn => {
  btn.onclick = () => {
    state.tab = btn.dataset.tab;
    document.querySelectorAll('.tab').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    render();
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

document.getElementById('btn-new-post').onclick = () => {
  if (!requireAuth()) return;
  document.getElementById('in-feed').value = state.tab;
  document.getElementById('post-modal').classList.add('open');
};
document.getElementById('btn-close-post').onclick = () => document.getElementById('post-modal').classList.remove('open');
document.getElementById('btn-publish').onclick = publishPost;

document.getElementById('posts').onclick = async e => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;

  if (action === 'toggle-note') {
    if (!requireAuth()) return;
    document.getElementById(`cmp-${id}`)?.classList.toggle('open');
    return;
  }

  if (!requireAuth()) return;

  if (action === 'upvote') {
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

  if (action === 'help-note') {
    const { error } = await supabase.from('note_votes').insert({ note_id: id, user_id: state.user.id });
    if (error) return toast('Already voted helpful.');
    await loadData();
  }
};

// Boot
const { data: { session } } = await supabase.auth.getSession();
await syncUser(session);
await loadData();

supabase.auth.onAuthStateChange(async (_event, newSession) => {
  await syncUser(newSession);
  await loadData();
});
