import { esc } from './ui.mjs';
import { activeVotes, kinds } from '../community.mjs?v=four';

const reactionIcons = {Practical:'🛠️',Educational:'📚',Insightful:'🧠',Interesting:'💡',Relatable:'🙌','Thought-provoking':'🔍',Supportive:'🤝'};
function reactionBar(p,uid) {
  const votes = activeVotes(p);
  const selected = votes.find(v=>v.user_id===uid)?.kind;
  const counts = kinds[p.feed].map(kind=>[kind,votes.filter(v=>v.kind===kind).length]);
  const chips=counts.filter(([,n])=>n).map(([k,n])=>
    `<span class="reaction-chip${selected===k?' mine':''}"><span aria-hidden="true">${reactionIcons[k]}</span> ${k} ${n}${selected===k?' <span aria-label="Your reaction">✓</span>':''}</span>`).join('');
  if (p.author_id===uid) return chips?'<div class="reaction-totals">'+chips+'</div>':'';
  return `<details class="reactions"><summary><span class="react-trigger">${selected?'Change':'♡ React'}</span>${chips}</summary>
    <div class="reaction-options">${counts.map(([k])=>`<button class="act" aria-pressed="${selected===k}" data-action="react" data-id="${esc(p.id)}" data-kind="${k}">${reactionIcons[k]} ${k}</button>`).join('')}</div>
    <small>Choose one. Select it again to remove it.</small></details>`;
}

export { reactionBar, reactionIcons };
