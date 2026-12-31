import { esc } from './ui.mjs';
import { readPeriodFromElement, buildPeriodPickerHTML, wirePresentToggles } from './dates.mjs';

// --- AI CV Extraction Helpers (Onboarding & Profile Page) ---
function getPeriodSortValue(period = '') {
  const s = String(period || '').toLowerCase();
  // Roles marked "Present" always go to the very top
  const isPresent = s.includes('present') || s.includes('current');
  const years = s.match(/\b(19|20)\d{2}\b/g)?.map(Number) || [];
  const endYear = isPresent ? 9999 : (years.length ? Math.max(...years) : 0);
  const startYear = years.length ? Math.min(...years) : 0;
  return endYear * 10000 + startYear;
}

function sortExperiencesByPeriod(exps = []) {
  return [...exps].sort((a, b) => getPeriodSortValue(b.period) - getPeriodSortValue(a.period));
}
function limitWords(text = '', maxWords = 50) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(0, maxWords).join(' ') + '…';
}
function collectOnboardRolesFromDOM() {
  return Array.from(document.querySelectorAll('#onboard-cv-preview .ob-exp-item')).map(el => ({
    organization: el.querySelector('.ob-exp-org')?.value.trim() || '',
    role_title: el.querySelector('.ob-exp-role')?.value.trim() || '',
    period: readPeriodFromElement(el, 'ob-exp'),
    summary: el.querySelector('.ob-exp-summary')?.value.trim() || ''
  }));
}

function collectOnboardEducationsFromDOM() {
  return Array.from(document.querySelectorAll('#onboard-cv-preview .ob-edu-item')).map(el => ({
    institution: el.querySelector('.ob-edu-inst')?.value.trim() || '',
    degree: el.querySelector('.ob-edu-deg')?.value.trim() || '',
    period: readPeriodFromElement(el, 'ob-edu')
  })).filter(x => x.institution && x.degree);
}

function collectCVRowsFromDOM() {
  return Array.from(document.querySelectorAll('#cv-parsed-list .cv-item')).map(el => ({
    organization: el.querySelector('.cv-org').value.trim(),
    role_title: el.querySelector('.cv-role').value.trim(),
    period: readPeriodFromElement(el, 'cv'),
    summary: el.querySelector('.cv-summary').value.trim()
  }));
}

function renderParsedCVRows(rows) {
  const listEl = document.getElementById('cv-parsed-list');
  const saveBtn = document.getElementById('btn-save-cv-exp');
  saveBtn.disabled = rows.length === 0;

  listEl.innerHTML = rows.map((r, idx) => `
    <div class="cv-item" data-cv-idx="${idx}">
      <div class="cv-item-top">
        <span>Role #${idx + 1}</span>
        <button class="link-del" type="button" data-cv-remove="${idx}">Remove</button>
      </div>
      <div class="cv-grid">
        <div class="fg" style="margin-bottom:0;">
          <label>Company / Organization</label>
          <input class="cv-org" value="${esc(r.organization)}" placeholder="e.g., Netflix" />
        </div>
        <div class="fg" style="margin-bottom:0;">
          <label>Profile / Role</label>
          <textarea class="cv-role" rows="2" style="resize:vertical;min-height:42px;" placeholder="e.g., Senior Financial Accountant">${esc(r.role_title)}</textarea>
        </div>
      </div>
      <div class="fg" style="margin-top:8px;margin-bottom:8px;">
        <label>Period</label>
        ${buildPeriodPickerHTML('cv', r.period, true)}
      </div>
      <div class="fg" style="margin-bottom:0;">
        <label>Summary (optional — drag bottom edge to expand)</label>
        <textarea class="cv-summary" rows="3" style="resize:vertical;min-height:64px;" placeholder="Key responsibilities or highlights...">${esc(r.summary)}</textarea>
      </div>
    </div>
  `).join('');

  wirePresentToggles(listEl, 'cv');

  listEl.querySelectorAll('[data-cv-remove]').forEach(btn => {
    btn.onclick = () => {
      const idx = Number(btn.dataset.cvRemove);
      const current = collectCVRowsFromDOM().filter((_, i) => i !== idx);
      renderParsedCVRows(current.length ? current : [{ organization: '', role_title: '', period: '', summary: '' }]);
    };
  });
}

export { sortExperiencesByPeriod, limitWords, collectCVRowsFromDOM, renderParsedCVRows, collectOnboardRolesFromDOM, collectOnboardEducationsFromDOM };
