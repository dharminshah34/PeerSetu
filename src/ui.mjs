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

export function verifiedWork(badge) {
  return badge?.work_state==='verified' && !!badge.employer && Date.parse(badge.expires_at)>Date.now();
}
function verifiedBadgeHTML(badge) {
  if(!verifiedWork(badge))return '';
  const gold=badge?.gold?'<span class="gold-badge" role="img" aria-label="Verified profile" title="Profile verified by PeerSetu">✓</span>':'';
  return gold+'<span class="verified-badge" title="Work email verified">✓ Verified at '+esc(badge.employer)+'</span>';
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

export { toast, esc, avatarHTML, timeAgo, verifiedBadgeHTML, fileToDataUrl, initialsFrom, fileToBase64, weekStartISO };
