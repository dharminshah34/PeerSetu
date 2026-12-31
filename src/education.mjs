import { toast } from './ui.mjs';
import { state, supabase } from './core.mjs';

export function createEducation({ loadData }) {
  // --- Education Local/Supabase Persistence ---
  function loadLocalEducations(userId) {
    try {
      const items = JSON.parse(localStorage.getItem(`peersetu_edu_${userId}`) || '[]');
      return Array.isArray(items) ? items.filter(item => item?.id && item.institution && item.degree) : [];
    } catch {
      return [];
    }
  }

  function saveLocalEducations(userId, items) {
    localStorage.setItem(`peersetu_edu_${userId}`, JSON.stringify(items));
  }

  function sameQualification(a, b) {
    return ['institution', 'degree', 'period'].every(key =>
      String(a[key] ?? '').trim() === String(b[key] ?? '').trim());
  }

  async function saveQualification(button, ownerId, item, draft = false, editId = null) {
    if (state.user?.id !== ownerId || button.disabled) return;
    button.disabled = true;
    try {
      const table = supabase.from('profile_educations');
      const check = await table.select('id,institution,degree,period').eq('profile_id', ownerId);
      if (check.error) return toast('Could not check existing qualifications. Please try again.');
      const exists = check.data.some(row => row.id !== editId && sameQualification(row, item));
      if (editId) {
        if (exists) return toast('Another qualification already has these details.');
        const { institution, degree, period } = item;
        const result = await table.update({ institution, degree, period })
          .eq('id', editId).eq('profile_id', ownerId).select('id').single();
        if (result.error || !result.data?.id) return toast('Update could not be confirmed. Please try again.');
      } else if (!exists) {
        const { institution, degree, period } = item;
        const result = await table.insert({ profile_id: ownerId, institution, degree, period })
          .select('id').single();
        if (result.error || !result.data?.id) return toast('Save could not be confirmed. Please try again.');
      }
      if (draft) {
        const remaining = loadLocalEducations(ownerId).filter(d => !sameQualification(d, item));
        saveLocalEducations(ownerId, remaining);
      }
      toast(editId ? 'Qualification updated.' : exists ? 'Already on your profile.' : 'Qualification saved to your profile.');
      await loadData();
    } finally {
      button.disabled = false;
    }
  }

  return { loadLocalEducations, saveQualification, saveLocalEducations };
}
