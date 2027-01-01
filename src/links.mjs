export function profilePath(id, name, tab='posts') {
  const slug=String(name || '').normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'')
    .replace(/[^a-z0-9]+/g,'-').slice(0,48).replace(/^-|-$/g,'') || 'member';
  if (!/^[a-f0-9]{8}-[a-f0-9-]{27}$/i.test(id)) return '#profile/'+encodeURIComponent(id)+'/'+tab;
  return '#people/'+slug+'-'+id.replaceAll('-','').slice(0,12)+(tab==='posts'?'':'/'+tab);
}
export function resolveMember(slug, profiles) {
  const suffix=slug?.match(/-([a-f0-9]{12})$/i)?.[1];
  if (!suffix) return null;
  const matches=Object.keys(profiles).filter(id=>id.replaceAll('-','').startsWith(suffix));
  return matches.length===1 ? matches[0] : null;
}
function profileLink(id,name) {
  return location.origin + location.pathname + profilePath(id,name);
}

function postLink(id) {
  return location.origin + location.pathname + '#post-' + id;
}

export { profileLink, postLink };
