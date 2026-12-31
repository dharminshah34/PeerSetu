import { esc } from './ui.mjs';
import { activeVotes, kinds } from '../community.mjs?v=four';

const reactionIcons = {Practical:'🛠️',Educational:'📚',Insightful:'🧠',Interesting:'💡',Relatable:'🙌','Thought-provoking':'🔍',Supportive:'🤝'};
function reactionBar(p,uid) {
  const votes = activeVotes(p);
  const selected = votes.find(v=>v.user_id===uid)?.kind;
  const counts = kinds[p.feed].map(kind=>[kind,votes.filter(v=>v.kind===kind).length]);
  const summary = counts.filter(([,n])=>n).map(([k,n])=>k+' '+n).join(' · ');
  if (p.author_id===uid) return '<small>'+summary+'</small>';
  return `<details class="reactions"><summary>${selected ? 'Your reaction: '+selected : 'React'} ${summary}</summary>
    <small>Choose one. Select it again to remove it.</small>
    ${counts.map(([k])=>`<button class="act" aria-pressed="${selected===k}" data-action="react" data-id="${esc(p.id)}" data-kind="${k}">${reactionIcons[k]} ${k}</button>`).join('')}
    </details>`;
}

export { reactionBar, reactionIcons };
