import { MONTH_MAP, MONTHS } from './core.mjs';

// --- Period Dropdown & Present Helpers ---
function parsePeriodString(period = '') {
  const raw = String(period || '').trim();
  const isPresent = /\b(present|current|now|till date|to date|ongoing)\b/i.test(raw);
  const parts = raw.split(/\s*[–—-]\s*|\s+to\s+/i);

  const extractMY = (str = '') => {
    const mMatch = str.match(/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/i);
    const yMatch = str.match(/\b(19|20)\d{2}\b/);
    return {
      month: mMatch ? (MONTH_MAP[mMatch[1].toLowerCase()] || '') : '',
      year: yMatch ? yMatch[0] : ''
    };
  };

  const from = extractMY(parts[0] || '');
  const to = isPresent ? { month: '', year: '' } : extractMY(parts[1] || '');
  return { fromMonth: from.month, fromYear: from.year, toMonth: to.month, toYear: to.year, isPresent };
}

function buildPeriodPickerHTML(prefix, period = '', allowPresent = true) {
  const { fromMonth, fromYear, toMonth, toYear, isPresent } = parsePeriodString(period);
  const currentYear = new Date().getFullYear();
  const years = [];
  for (let y = currentYear; y >= 1970; y--) years.push(String(y));

  const monthOpts = selected =>
    `<option value="">Month</option>` +
    MONTHS.map(m => `<option value="${m}" ${m === selected ? 'selected' : ''}>${m}</option>`).join('');

  const yearOpts = selected =>
    `<option value="">Year</option>` +
    years.map(y => `<option value="${y}" ${y === selected ? 'selected' : ''}>${y}</option>`).join('');

  const disabledAttr = isPresent ? 'disabled' : '';
  return `
    <div class="${prefix}-period-picker" style="display:flex;flex-direction:column;gap:6px;">
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <div>
          <label style="font-size:11px;color:#64748b;display:block;margin-bottom:2px;">From</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <select class="${prefix}-from-month">${monthOpts(fromMonth)}</select>
            <select class="${prefix}-from-year">${yearOpts(fromYear)}</select>
          </div>
        </div>
        <div>
          <label style="font-size:11px;color:#64748b;display:block;margin-bottom:2px;">To</label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
            <select class="${prefix}-to-month" ${disabledAttr}>${monthOpts(toMonth)}</select>
            <select class="${prefix}-to-year" ${disabledAttr}>${yearOpts(toYear)}</select>
          </div>
        </div>
      </div>
      ${allowPresent ? `
        <label style="display:flex;align-items:center;gap:6px;font-size:12px;font-weight:500;cursor:pointer;">
          <input type="checkbox" class="${prefix}-present" ${isPresent ? 'checked' : ''} />
          Currently working here (Present)
        </label>` : ''}
    </div>
  `;
}

function readPeriodFromElement(container, prefix) {
  const fm = container.querySelector(`.${prefix}-from-month`)?.value || '';
  const fy = container.querySelector(`.${prefix}-from-year`)?.value || '';
  const tm = container.querySelector(`.${prefix}-to-month`)?.value || '';
  const ty = container.querySelector(`.${prefix}-to-year`)?.value || '';
  const isPresent = !!container.querySelector(`.${prefix}-present`)?.checked;

  if (!fy) return '';
  const fromStr = fm ? `${fm} ${fy}` : fy;
  if (isPresent) return `${fromStr} – Present`;
  if (!ty) return fromStr;
  const toStr = tm ? `${tm} ${ty}` : ty;
  return `${fromStr} – ${toStr}`;
}

function wirePresentToggles(rootEl, prefix) {
  rootEl.querySelectorAll(`.${prefix}-present`).forEach(cb => {
    cb.onchange = () => {
      const box = cb.closest(`.${prefix}-period-picker`);
      const disabled = cb.checked;
      const toM = box.querySelector(`.${prefix}-to-month`);
      const toY = box.querySelector(`.${prefix}-to-year`);
      if (toM) { toM.disabled = disabled; if (disabled) toM.value = ''; }
      if (toY) { toY.disabled = disabled; if (disabled) toY.value = ''; }
    };
  });
}

export { parsePeriodString, buildPeriodPickerHTML, wirePresentToggles, readPeriodFromElement };
