import { domains } from '../community.mjs?v=four';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

// Enable only after the community schema and access rules are verified.
const communityEnabled = true;

const SUPABASE_URL = 'https://kprmurvdzmxajomiempw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_D5eQUn40clq0kPyU0OEi9Q_ysos_A71';
// Capture the recovery callback before the client consumes the URL fragment.
export const recoveryLink = typeof location!=='undefined' && new URLSearchParams(location.hash.slice(1)).get('type')==='recovery';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);
// Public profile reads must remain compatible with private verification fields.
const profileFields = 'id,full_name,headline,avatar_initials,avatar_url,location,about,credentials,industry_code,public_subjects,verified_domain,created_at';

const DESC = {
  ...(communityEnabled ? {'Q&A':'Ask a professional question. Questions do not use your weekly allowance.'} : {}),
  Technical: 'Deep domain discussions, architecture teardowns, and practitioner playbooks.',
  General: 'Career milestones, reflections, and broader industry conversations.'
};
// Older posts and saved feed links still use the original four labels.
const TAGS = ['All', ...Object.keys(domains), 'Finance & Tax', 'Engineering', 'Product & Growth', 'Operations'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_MAP = {
  jan: 'Jan', january: 'Jan', feb: 'Feb', february: 'Feb', mar: 'Mar', march: 'Mar',
  apr: 'Apr', april: 'Apr', may: 'May', jun: 'Jun', june: 'Jun',
  jul: 'Jul', july: 'Jul', aug: 'Aug', august: 'Aug', sep: 'Sep', sept: 'Sep', september: 'Sep',
  oct: 'Oct', october: 'Oct', nov: 'Nov', november: 'Nov', dec: 'Dec', december: 'Dec'
};

const state = {
  user: null,
  profile: null,
  view: 'feed',          // 'feed' | 'profile'
  profileUserId: null,   // member whose profile is open
  profileTab: 'posts',   // 'posts' | 'upvoted'
  editingPostId: null,
  editingExpId: null,
  tab: 'Technical',
  tag: 'All',
  authMode: 'signin',
  posts: [],
  profilesMap: {},
  experiences: [],
  educations: [],
  techUsedThisWeek: 0
};

const options = {mode:'Discover', peers:new Set(), interests:[], interestsOnly:false, worldwide:false, filter:''};

export { MONTH_MAP, MONTHS, state, supabase, options, DESC, communityEnabled, TAGS, profileFields };
