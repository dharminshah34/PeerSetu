export const cleanName = value=>value.normalize('NFKC').trim().replace(/\s+/gu,' ');
export const keyOf = value=>cleanName(value).toLowerCase();
export function libraryName(value, names) {
  const name=cleanName(value);
  if (name.length<2 || name.length>60 || !/[\p{L}\p{N}]/u.test(name) ||
    /[\p{Cc}\p{Cf}<>|]/u.test(name) || keyOf(name)==='all') return '';
  return names.find(n=>keyOf(n)===keyOf(name)) || name;
}
export function domainChoices(posts,defaults) {
  return [...new Set([...defaults,...posts.map(p=>p.tag).filter(Boolean)])].sort((a,b)=>a.localeCompare(b));
}
