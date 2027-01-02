import { toast } from './ui.mjs';
import { state } from './core.mjs';
import { postLink } from './links.mjs';

export function createSharing({ requireAuth, getMessenger }) {
  function sharePost(id) {
    if (!state.posts.some(p => String(p.id) === id && p.audience==='everyone')) return;
    openShare(postLink(id), 'Post');
  }

  function openShare(link, type) {
    const dialog = document.getElementById('share-post');
    const title = 'Share ' + type.toLowerCase();
    dialog.querySelector('h3').textContent = title;
    dialog.setAttribute('aria-label', title);
    const field = dialog.querySelector('input');
    field.hidden = true;
    field.setAttribute('aria-label', type + ' link');
    field.value = link;
    document.getElementById('share-wa').href = 'https://wa.me/?text=' + encodeURIComponent(link);
    document.getElementById('share-copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(link);
        dialog.close();
        toast(type + ' link copied.');
      } catch {
        field.hidden = false;
        field.select();
      }
    };
    document.getElementById('share-chat').onclick = () => {
      dialog.close();
      if (requireAuth()) getMessenger().share(link);
    };
    dialog.showModal();
  }

  return { openShare, sharePost };
}
