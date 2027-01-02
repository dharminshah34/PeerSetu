// A subject can belong to several domains. Its name is shared across them.
export const domains = {
  'Finance & Accounting': 'Financial reporting|Management accounting|Cost accounting|Bookkeeping|IFRS|Ind AS|IFRS 16|Audit|Internal controls|Reconciliation|Month-end close|Excel|FP&A|Financial modelling|Budgeting|Consolidation|Revenue recognition|Cash flow|Treasury|Accounts payable|Accounts receivable|Python',
  'Banking & Investments': 'Retail banking|Investment banking|Commercial banking|Payments|Credit risk|Insurance|Wealth management|Capital markets|Equity research|Fixed income|Derivatives|Portfolio management|Venture capital|Private equity|Lending|Financial inclusion|Fintech|Risk management|Valuation|Personal finance',
  'Taxation & Compliance': 'GST|Income tax|Corporate tax|Transfer pricing|International taxation|Tax planning|Customs|VAT|Indirect tax|Withholding tax|TDS|Tax audit|E-invoicing|Tax litigation|Regulatory reporting|KYC|Anti-money laundering|Compliance management|Tax treaties',
  'Technology & Software': 'Python|JavaScript|TypeScript|Java|C++|Rust|React|SQL|PostgreSQL|Cloud computing|AWS|DevOps|APIs|Software architecture|Web development|Mobile development|Software testing|Distributed systems|Accessibility|Information security|Open source',
  'AI & Data Science': 'Artificial intelligence|Machine learning|Deep learning|AI agents|Generative AI|LLMs|RAG|Natural language processing|Computer vision|Model evaluation|Data engineering|Analytics|Statistics|Forecasting|Data visualisation|MLOps|Data governance|Power BI|Python|SQL|Automation',
  'Engineering & Manufacturing': 'Mechanical engineering|Electrical engineering|Electronics|Robotics|Automation|Industrial design|CAD|Materials science|Quality control|Lean manufacturing|Process engineering|Maintenance|Semiconductors|Automotive|Aerospace|Industrial safety|Mechatronics|3D printing|Production planning',
  'Healthcare & Medicine': 'Public health|Clinical research|Nursing|Medical education|Health informatics|Pharmacy|Hospital management|Radiology|Dentistry|Physiotherapy|Nutrition|Mental health|Telemedicine|Patient safety|Medical devices|Health policy|Primary care|Health economics|Epidemiology',
  'Law & Legal Services': 'Corporate law|Contract law|Intellectual property|Data privacy|Employment law|Arbitration|Dispute resolution|Litigation|Legal research|Competition law|Constitutional law|Environmental law|Securities law|Insolvency|Mergers and acquisitions|Legal technology|Consumer protection|Corporate governance|Negotiation',
  'Marketing & Advertising': 'Brand strategy|SEO|Content marketing|Social media|Digital advertising|Copywriting|Public relations|Market research|Email marketing|Performance marketing|Marketing analytics|Brand identity|Media planning|Consumer behaviour|Community management|Demand generation|Marketing automation|Events|Product marketing',
  'Sales & Business Development': 'B2B sales|B2C sales|Lead generation|Account management|CRM|Sales operations|Negotiation|Sales forecasting|Partnerships|Customer success|Business development|Sales enablement|Channel sales|Enterprise sales|Pricing|Customer retention|Sales strategy|Prospecting|Customer experience',
  'Human Resources': 'Recruitment|Onboarding|Learning and development|Organisation design|Talent management|Payroll|Compensation|Benefits|Employee engagement|Performance management|Workplace culture|Leadership|Mentoring|Remote work|Workforce planning|HR analytics|Employee relations|Career development|Conflict resolution',
  'Entrepreneurship & Startups': 'Fundraising|Bootstrapping|Business models|Startup finance|Pitch decks|Co-founders|Product-market fit|Business strategy|Unit economics|Business planning|Growth strategy|Incubators|Social enterprise|Small business|Founder wellbeing|Startup operations|Scaling teams|Market entry|Entrepreneurship',
  'Product & Design': 'Product management|UX research|UI design|Prototyping|Design systems|User interviews|Product analytics|Product strategy|Roadmaps|Experimentation|Service design|Interaction design|Usability testing|Design thinking|Typography|Graphic design|Product discovery|Product launches|Prioritisation',
  'Education & Research': 'Teaching|Curriculum design|Academic research|Higher education|Education technology|Learning science|Assessment|Instructional design|Research methods|Peer review|Academic writing|Scholarships|Vocational training|Special education|Online learning|Teacher training|Education policy|Research funding|Science communication',
  'Supply Chain & Operations': 'Logistics|Procurement|Inventory management|Warehousing|Transportation|Demand planning|Supplier management|Operations strategy|Process improvement|Project management|Six Sigma|Distribution|Sourcing|ERP|Capacity planning|Order management|Service operations|Business continuity|Supply chain analytics',
  'Real Estate & Construction': 'Architecture|Civil engineering|Construction management|Urban planning|Property management|Real estate finance|Infrastructure|Structural engineering|Building materials|Interior design|Smart buildings|Property valuation|Surveying|Real estate investment|Housing|BIM|Construction safety|Commercial property|Land development',
  'Sustainability & Environment': 'ESG|Carbon accounting|Renewable energy|Climate finance|Energy efficiency|Waste management|Water management|Sustainability reporting|Circular economy|Climate risk|Biodiversity|Conservation|Green buildings|Sustainable agriculture|Clean technology|Electric mobility|Solar energy|Wind energy|Environmental impact',
  'Government & Public Policy': 'Public administration|Public finance|Economic policy|Social policy|Digital governance|Development economics|Urban governance|Policy analysis|International relations|Public procurement|Civic technology|Public infrastructure|Local government|Rural development|Transport policy|Public affairs|Public services|Trade policy|Impact evaluation'
};
export const subjects = [...new Set(Object.values(domains).flatMap(s => s.split('|')))].sort();
const aliases = {AI:'Artificial intelligence',ML:'Machine learning','MS Excel':'Excel','Microsoft Excel':'Excel','Goods and Services Tax':'GST','Large language models':'LLMs','Retrieval augmented generation':'RAG',JS:'JavaScript'};
const builtIn = subjects.slice();
const approvedAliases = new Map();
export function syncSubjects(rows) {
  subjects.splice(0,subjects.length,...builtIn);
  approvedAliases.clear();
  for (const {name,canonical} of rows) {
    if (canonical) approvedAliases.set(name,canonical);
    else if (!subjects.includes(name)) subjects.push(name);
  }
  subjects.sort();
}
export function searchSubjects(term) {
  const norm = s => s.toLowerCase().replace(/[.\s-]/g,'');
  const q = norm(term);
  // Merged suggestions resolve to the approved spelling.
  const hits = new Set(Object.entries(aliases).filter(([a]) => norm(a)===q).map(([,v])=>v));
  for (const [name,target] of approvedAliases) if (norm(name)===q) hits.add(target);
  for (const s of subjects) if (norm(s).includes(q)) hits.add(s);
  for (const [domain, names] of Object.entries(domains))
    if (norm(domain).includes(q)) names.split('|').forEach(s=>hits.add(s));
  return [...hits];
}

export const kinds = {
  Technical: ['Practical','Educational','Insightful','Interesting'],
  General: ['Interesting','Relatable','Thought-provoking','Supportive']
};
// Keep the existing database vocabulary compatible with previously saved votes.

export function reactionKind(feed, kind) {
  if (feed === 'Technical' && kind === 'Expert Insight') return 'Insightful';
  if (feed === 'General' && kind === 'Appreciative') return 'Supportive';
  return kind;
}
export function activeVotes(post) {
  const byMember = new Map();
  for (const vote of post.peer_reactions || []) {
    const kind = reactionKind(post.feed, vote.kind);
    const key = vote.user_id;
    if (!vote.user_id || vote.user_id === post.author_id || !kinds[post.feed]?.includes(kind)) continue;
    if (!byMember.has(key)) byMember.set(key,{...vote,kind});
    else if (byMember.get(key)?.kind!==kind) byMember.set(key,null);
  }
  return [...byMember.values()].filter(Boolean);
}
export function recognition(posts) {
  const counts = {Practical:0, Educational:0, Insightful:0};
  for (const post of posts) {
    if (post.feed !== 'Technical') continue;
    for (const {kind} of activeVotes(post)) if (Object.hasOwn(counts,kind)) counts[kind]++;
  }
  return Object.entries(counts).filter(([,count])=>count);
}
export const questionStates = ['Unanswered','Awaiting Solution','Solved'];
// Supabase applies visibility rules before returning the embedded replies.
export function statusOf(p) {
  if (p.accepted_reply_id) return questionStates[2];
  const answered = p.post_replies?.some(r => r.author_id && r.author_id !== p.author_id);
  return questionStates[answered ? 1 : 0];
}

export function topPosts(posts, now=Date.now()) {
  const eligible = [];
  for (const post of posts) {
    if (post.audience !== 'everyone') continue;
    const hours = post.feed==='Technical' ? 168 : post.feed==='General' ? 48 : 0;
    const age = now-Date.parse(post.created_at);
    if (!hours || !(age>=0 && age<hours*3600000)) continue;
    const votes = activeVotes(post);
    if (votes.length<3) continue;
    const points = votes.reduce((sum,v)=>sum+(post.feed==='Technical' && v.kind!=='Interesting' ? 2 : 1),0);
    eligible.push({post,count:votes.length,points});
  }
  return eligible.sort((a,b)=>b.count-a.count || b.points-a.points ||
    Date.parse(b.post.created_at)-Date.parse(a.post.created_at) ||
    String(a.post.id).localeCompare(String(b.post.id))).map(x=>x.post);
}

export function orderedReplies(post) {
  return [...(post.post_replies || [])].sort((a,b)=>
    Number(b.id===post.accepted_reply_id)-Number(a.id===post.accepted_reply_id) ||
    Date.parse(a.created_at)-Date.parse(b.created_at));
}
