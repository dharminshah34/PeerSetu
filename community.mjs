// A subject can belong to several domains. Its name is shared across them.
const domains = {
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
export function searchSubjects(term) {
  const norm = s => s.toLowerCase().replace(/[.\s-]/g,'');
  const q = norm(term);
  const hits = new Set(Object.entries(aliases).filter(([a]) => norm(a)===q).map(([,v])=>v));
  for (const s of subjects) if (norm(s).includes(q)) hits.add(s);
  for (const [domain, names] of Object.entries(domains))
    if (norm(domain).includes(q)) names.split('|').forEach(s=>hits.add(s));
  return [...hits];
}

export const kinds = {
  Technical: ['Interesting','Expert Insight','Practical','Educational','Thought-provoking','Problem Solver'],
  General: ['Interesting','Appreciative','Relatable','Inspiring','Thought-provoking','Supportive']
};
export const statusOf = p => p.accepted_reply_id ? 'Solved' : p.post_replies?.length ? 'Active' : 'Unanswered';
export function rank(posts, {mode, peers, interests, worldwide, now=Date.now()}) {
  if (mode==='My Peers') return posts.filter(p=>peers.has(p.author_id));
  const ranked = posts.map(p=>{
    const age = Math.max(0, (now-Date.parse(p.created_at))/3600000);
    const fresh = 1/(1+age/48);
    const match = interests.some(s=>p.subjects?.includes(s));
    const votes = p.peer_reactions || [];
    const replies = p.post_replies || [];
    const people = new Set([...votes.map(v=>v.user_id), ...replies.map(r=>r.author_id)]);
    people.delete(p.author_id);
    const points = votes.reduce((sum,v)=>sum+(p.feed==='Technical' ?
      [2,5,4,4,3,5][kinds.Technical.indexOf(v.kind)] || 0 : 3),0);
    const engagement = Math.min(people.size, (points/5+replies.length));
    const activity = engagement/(engagement+5);
    const score = mode==='Trending'
      ? (worldwide ? 0 : 0.35*Number(match)) + activity*fresh
      : 0.45*Number(match)+0.20*Number(peers.has(p.author_id))+0.15*activity+0.15*fresh+0.05*Number(!match);
    return {p,score,engagement};
  });
  return ranked.filter(x=>mode!=='Trending'||x.engagement>0)
    .sort((a,b)=>b.score-a.score||Date.parse(b.p.created_at)-Date.parse(a.p.created_at)).map(x=>x.p);
}
