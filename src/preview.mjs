import {esc} from './ui.mjs';

export function postBody(text,full=false) {
  const body=String(text??'');
  const chars=Array.from(body);
  const lines=body.split(/\r?\n/);
  if (full || (chars.length<=420 && lines.length<=6)) return '<p class="post-body">'+esc(body)+'</p>';
  const preview=Array.from(lines.slice(0,6).join('\n')).slice(0,380).join('').trimEnd();
  return '<details class="post-preview"><summary><span class="post-body">'+esc(preview)+'…</span><span class="read-toggle"><span>Read more</span><span>Show less</span></span></summary><p class="post-body">'+esc(body)+'</p></details>';
}
