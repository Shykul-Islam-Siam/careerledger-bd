'use strict';
// Theme: "system" (follow the device), "light" or "dark", saved per device.
// The resolved theme is set as <html data-theme="light|dark">; colours come
// from the variables in assets/css/tokens.css. An inline script in index.html
// applies the same logic before first paint.

const THEME_KEY = 'careerledger-theme';
const THEMES = ['system', 'light', 'dark'];
const darkQuery = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function themePreference() {
  try { const saved = localStorage.getItem(THEME_KEY); if (THEMES.includes(saved)) return saved; } catch {}
  return 'system';
}
function resolvedTheme(pref = themePreference()) {
  if (pref === 'system') return darkQuery?.matches ? 'dark' : 'light';
  return pref;
}
function applyTheme() {
  const theme = resolvedTheme();
  document.documentElement.dataset.theme = theme;
  const meta = $('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || (theme === 'dark' ? '#0d1520' : '#f6f8f8');
  $$('[data-theme-toggle]').forEach(el => {
    el.textContent = theme === 'dark' ? '☀' : '☾';
    el.title = t(theme === 'dark' ? 'theme.toLight' : 'theme.toDark');
    el.setAttribute('aria-label', el.title);
  });
  const select = $('#theme-select'); if (select) select.value = themePreference();
}
function setTheme(pref) {
  if (!THEMES.includes(pref)) return;
  try { localStorage.setItem(THEME_KEY, pref); } catch {}
  applyTheme();
}
// The quick toggle switches to an explicit light/dark choice.
function toggleTheme() { setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark'); }

darkQuery?.addEventListener?.('change', () => { if (themePreference() === 'system') applyTheme(); });
