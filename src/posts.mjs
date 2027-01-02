import {domainChoices,libraryName} from './catalog.mjs';
import { toast } from './ui.mjs';
import {offerConnection} from './solution-connect.mjs';
import { domains, kinds } from '../community.mjs?v=four';
import { state, communityEnabled, supabase, options } from './core.mjs';

export function initPosts({ subjectPicker, requireAuth, loadData, setView, sharePost, recordPage }) {
  let postSubjects = [];
  const domain = document.getElementById('in-tag');
  const custom=document.getElementById('custom-domain');
  let domainNames=[];
  function showSubjects() {
    if (communityEnabled) subjectPicker('post-subjects', postSubjects,
      'Subjects (up to 3, first is primary)', null, null, Object.hasOwn(domains,domain.value)?domains[domain.value].split('|'):[]);
  }
  domain.onchange = () => {
    custom.hidden=domain.value!=='__new__';
    if (!custom.hidden) custom.focus();
    showSubjects();
  };
  const busy = new Set();
  const dialog = document.getElementById('report-post');
  const form = dialog.querySelector('form');
  const submit = form.querySelector('[type=submit]');
  form.querySelector('[type=button]').onclick = ()=>dialog.close();
  form.onsubmit = async event=>{
    event.preventDefault();
    if (submit.disabled || form.dataset.owner!==state.user?.id) return;
    submit.disabled = true;
    try {
      const reply = form.dataset.reply;
      const {error} = await supabase.from(reply?'reply_reports':'post_reports').insert({
        ...(reply ? {reply_id:reply} : {post_id:form.dataset.post}), reason:form.elements.reason.value
      });
      if (form.dataset.owner!==state.user?.id) return;
      if (error && error.code!=='23505') return toast('Report could not be sent. Please try again.');
      dialog.close();
      await loadData();
      toast('Report submitted for review.');
    } finally {
      submit.disabled = false;
    }
  };

  function setComposerLabels() {
    const question = document.getElementById('in-feed').value === 'Q&A';
    const general = document.getElementById('in-feed').value==='General';
    domain.parentElement.hidden=general;
    domain.required=!general;
    document.getElementById('post-subjects').hidden=general || !communityEnabled;
    const editing = !!state.editingPostId;
    document.getElementById('post-modal-title').textContent = question
      ? (editing ? 'Edit question' : 'Ask the community') : (editing ? 'Edit Post' : 'Create a Post');
    document.getElementById('btn-publish').textContent = editing ? 'Save Changes' : question ? 'Ask question' : 'Publish';
    document.querySelector('label[for="in-title"]').textContent = question ? 'Question' : 'Headline';
    document.getElementById('in-title').placeholder = question ? 'What would you like help with?' : general?'What’s new?':'Share a concrete takeaway';
    document.getElementById('in-body').placeholder = question ? 'Add context and what you have already tried' : general?'Share a milestone, reflection or update':'Share examples, results or lessons learned';
  }
  document.getElementById('in-feed').onchange = setComposerLabels;
  const audienceInput=document.getElementById('in-audience');
  function describeAudience(){
    document.getElementById('audience-help').textContent=audienceInput.value==='peers'
      ? 'People who connect with you later will also see this post. Following alone gives no access. You can’t make this post public later.'
      : 'Anyone can read this, including visitors who are signed out.';
  }
  audienceInput.onchange=describeAudience;

  function openPostModal(editPost = null) {
    domainNames=domainChoices(state.posts,Object.keys(domains));
    custom.hidden=true;
    custom.value='';
    const names = [...domainNames];
    if (editPost?.tag && !names.includes(editPost.tag)) names.push(editPost.tag);
    domain.replaceChildren(new Option('Choose a domain', ''), ...names.map(name => new Option(name, name)), new Option('+ Add a domain','__new__'));
    domain.value = editPost?.tag || (domainNames.includes(state.tag) ? state.tag : '');
    postSubjects = [...(editPost?.subjects || [])];
    showSubjects();
    state.editingPostId = editPost ? editPost.id : null;
    audienceInput.value=editPost?.audience || 'everyone';
    audienceInput.disabled=editPost?.audience==='peers';
    describeAudience();
    document.getElementById('in-feed').value = editPost?.feed || state.tab;
    setComposerLabels();
    document.getElementById('post-feed-group').style.display = editPost ? 'none' : 'block';

    if (editPost) {
      document.getElementById('in-title').value = editPost.title;
      document.getElementById('in-body').value = editPost.body;
    } else {
      document.getElementById('in-title').value = '';
      document.getElementById('in-body').value = '';
    }
    document.getElementById('post-modal').classList.add('open');
  }

  async function publishOrUpdatePost() {
    if (!requireAuth()) return;
    const general=document.getElementById('in-feed').value==='General';
    const tag = general?'General':domain.value==='__new__'?libraryName(custom.value,domainNames):domain.value;
    if (!tag && !custom.hidden) return toast('Enter a domain name of 2–60 characters.');
    if (!tag) return toast('Choose a domain before publishing.');
    const title = document.getElementById('in-title').value.trim();
    const body = document.getElementById('in-body').value.trim();
    if (!title || !body) return toast('Enter both headline and details.');

    if (communityEnabled && !state.editingPostId && document.getElementById('in-feed').value!=='General' && !postSubjects.length)
      return toast('Choose a primary subject before publishing.');
    const btn = document.getElementById('btn-publish');
    const audience=audienceInput.value;
    if(!['everyone','peers'].includes(audience))return toast('Choose who can see this post.');
    btn.disabled = true;

    if (state.editingPostId) {
      const { error } = await supabase
        .from('posts')
        .update(general?{title,body,audience}:{ tag, title, body, audience, ...(communityEnabled ? {subjects:postSubjects} : {}) })
        .eq('id', state.editingPostId)
        .eq('author_id', state.user.id).select('id').single();
      btn.disabled = false;
      if (error) return toast(error.message);
      document.getElementById('post-modal').classList.remove('open');
      toast('Post updated.');
      await loadData();
      return;
    }

    const feed = document.getElementById('in-feed').value;
    const { error } = await supabase.from('posts').insert({
      ...(communityEnabled ? {subjects:general?[]:postSubjects} : {}),
      author_id: state.user.id,
      audience,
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
    options.interestsOnly = false;
    options.mode = 'Discover';
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === feed));
    setView('feed');
    toast(`Published to ${feed}`);
    await loadData();
  }

  document.getElementById('btn-new-post').onclick = () => {
    if (!requireAuth()) return;
    openPostModal(null);
  };
  document.getElementById('btn-close-post').onclick = () => document.getElementById('post-modal').classList.remove('open');
  document.getElementById('btn-publish').onclick = publishOrUpdatePost;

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


    if (action === 'del-reply') {
      const { error } = await supabase.from('post_replies').delete().eq('id', id).eq('author_id', state.user.id);
      if (error) return toast(error.message);
      toast('Reply deleted.');
      await loadData();
      return;
    }

    if (action==='bookmark') {
      const post = state.posts.find(p=>String(p.id)===id);
      if (!post || btn.disabled) return;
      const uid = state.user.id;
      const remove = post.savedBy===uid;
      btn.disabled = true;
      try {
        const table = supabase.from('post_bookmarks');
        const {error} = await (remove ? table.delete().eq('post_id',id).eq('member_id',uid) :
          table.insert({post_id:id}));
        if (state.user?.id!==uid) return;
        if (error && error.code!=='23505') return toast('Could not change saved posts. Please try again.');
        await loadData();
        toast(remove ? 'Removed from Saved Posts.' : 'Saved privately under Profile > Saved Posts.');
      } finally { btn.disabled = false; }
      return;
    }
    if (action==='report' || action==='report-reply') {
      const post = state.posts.find(p=>String(p.id)===id);
      if (!post || submit.disabled) return;
      const reply = action==='report-reply' && post.post_replies?.find(r=>r.id===btn.dataset.reply);
      if (action==='report-reply' && !reply) return;
      if ((reply || post).author_id===state.user.id) return;
      form.reset();
      form.dataset.reply = reply ? reply.id : '';
      const kind = reply ? (post.feed==='Q&A'?'answer':'comment') : 'post';
      form.querySelector('h3').textContent='Report '+kind;
      form.querySelector('p').textContent=reply
        ? 'This hides the '+kind+' for you and shares its text with moderators, even in a peers-only discussion.'
        : 'This hides the post for you and sends it for review.';
      form.elements.reason.options[1].disabled=!!reply;
      form.dataset.post = id;
      form.dataset.owner = state.user.id;
      dialog.showModal();
      return;
    }
    if (communityEnabled && action==='react') {
      const p = state.posts.find(p=>String(p.id)===id);
      const uid = state.user.id, kind = btn.dataset.kind;
      if (!p || uid===p.author_id || !kinds[p.feed]?.includes(kind) || busy.has(id)) return;
      busy.add(id);
      const buttons = btn.closest('details').querySelectorAll('button');
      buttons.forEach(b=>b.disabled=true);
      try {
        const mine = p.peer_reactions?.find(v=>v.user_id===uid);
        const row = {user_id:uid,post_id:id};
        const table = supabase.from('post_reactions');
        const query = !mine ? table.insert({...row,kind}) :
          mine.kind===kind ? table.delete().match(row) : table.update({kind}).match(row);
        const {error,data} = await query.select('kind');
        if (error || !data?.length) toast('Reaction not saved. Check your choice and try again.');
        await loadData();
      } finally {
        buttons.forEach(b=>b.disabled=false);
        busy.delete(id);
      }
      return;
    }

    if (communityEnabled && action==='accept') {
      const owner=state.user.id;
      btn.disabled=true;
      const {error} = await supabase.rpc('peersetu_accept_answer',{question_id:id,answer_id:btn.dataset.answer});
      btn.disabled=false;
      if(owner!==state.user?.id)return;
      if (error) return toast('Could not accept the answer. Refresh and try again.');
      options.filter = '';
      recordPage(true);
      await loadData();
      await offerConnection(owner,id,btn.dataset.answer);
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


    if (action === 'save-reply') {
      const body = document.getElementById(`ri-${id}`).value.trim();
      if (!body) return toast('Write a reply first.');
      const { error } = await supabase.from('post_replies').insert({ post_id: id, author_id: state.user.id, body });
      if (error) return toast(error.message);
      toast('Reply posted.');
      await loadData();
    }

  };
}
