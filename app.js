import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://kprmurvdzmxajomiempw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_D5eQUn40clq0kPyU0OEi9Q_ysos_A71';
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const DESC = {
  Technical: 'Deep domain discussions, architecture teardowns, and practitioner playbooks.',
  Jobs: 'Direct hiring posts, transparent comp bands, and verified referrals.',
  General: 'Career milestones, reflections, and broader industry conversations.'
};
const TAGS = ['All', 'Finance & Tax', 'Engineering', 'Product & Growth', 'Operations'];

const PERIOD_REGEX = /\b((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{1,2}\/\d{4}|\b20\d{2}|\b19\d{2})\s*(?:-|–|—|to)\s*((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)[a-z]*\.?\s+\d{4}|\d{1,2}\/\d{4}|20\d{2}|19\d{2}|Present|Current|Now)\b/i;
const ROLE_HINTS = /\b(engineer|developer|accountant|controller|analyst|manager|lead|director|vp|head|founder|consultant|architect|specialist|associate|intern|auditor|designer|product|operations|finance|tax)\b/i;

const state = {
  user: null,
  profile: null,
  view: 'feed',          // 'feed' | 'profile'
  profileUserId: null,   // whose LinkedIn-style profile is open
  profileTab: 'posts',   // 'posts' | 'notes' | 'upvoted'
