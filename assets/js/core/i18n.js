'use strict';
// Translation. Dictionaries live in assets/js/i18n/<lang>.js and register
// themselves on window.I18N. English is the fallback for any missing key.
//
// In HTML:  data-i18n="key"            -> textContent
//           data-i18n-html="key"       -> innerHTML (dictionary text only, never user data)
//           data-i18n-attr="placeholder:key,title:key"
// In JS:    t('key', {name:'…'})      -> "{name}" placeholders are replaced
//
// Stored values (statuses, sectors, categories) stay in English so the data and
// the email function do not depend on the language; only their labels change.

const LANGUAGES = {
  en: {label:'English', short:'EN', locale:'en-GB'},
  bn: {label:'বাংলা', short:'বাং', locale:'bn-BD'},
};
const LANG_KEY = 'careerledger-lang';

function detectLanguage() {
  try { const saved = localStorage.getItem(LANG_KEY); if (LANGUAGES[saved]) return saved; } catch {}
  return (navigator.language || '').toLowerCase().startsWith('bn') ? 'bn' : 'en';
}
let currentLang = detectLanguage();

const locale = () => LANGUAGES[currentLang].locale;

// `lang` is for output in a language other than the screen's (the CSV export).
function t(key, params = {}, lang = currentLang) {
  const dict = (window.I18N || {})[lang] || {};
  const fallback = (window.I18N || {}).en || {};
  const text = dict[key] ?? fallback[key] ?? key;
  return String(text).replace(/\{(\w+)\}/g, (match, name) => (name in params ? params[name] : match));
}
// Picks "<key>.one" for 1 and "<key>.other" otherwise; {n} is the formatted number.
function tn(key, n, params = {}) {
  return t(`${key}.${n === 1 ? 'one' : 'other'}`, {...params, n: num(n)});
}
// Translate a stored English value (e.g. a status) through a key prefix, keeping it if unknown.
function tv(prefix, value, lang = currentLang) {
  const key = `${prefix}.${value}`;
  const dict = (window.I18N || {})[lang] || {};
  const fallback = (window.I18N || {}).en || {};
  return dict[key] ?? fallback[key] ?? String(value ?? '');
}

const num = (n) => (typeof n === 'number' ? new Intl.NumberFormat(locale()).format(n) : String(n));
const fmtDate = (value, options = {day:'numeric', month:'short', year:'numeric'}) => {
  if (!value) return t('common.notSet');
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(date.getTime()) ? t('common.notSet') : date.toLocaleDateString(locale(), options);
};
const fmtTime = (date) => date.toLocaleTimeString(locale(), {hour:'2-digit', minute:'2-digit'});
// The feed stores "12 posts" / "Not specified" in English.
function positionsLabel(value) {
  const match = /^([\d,]+) posts?$/i.exec(String(value || ''));
  if (match) return t('jobs.posts', {n: num(Number(match[1].replace(/,/g, '')))});
  return t('jobs.postsNotSpecified');
}

function applyTranslations(root = document) {
  $$('[data-i18n]', root).forEach(el => { el.textContent = t(el.dataset.i18n); });
  $$('[data-i18n-html]', root).forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
  $$('[data-i18n-attr]', root).forEach(el => {
    for (const pair of el.dataset.i18nAttr.split(',')) {
      const [attr, key] = pair.split(':').map(s => s.trim());
      if (attr && key) el.setAttribute(attr, t(key));
    }
  });
  $$('[data-lang-toggle]', root).forEach(el => {
    const other = currentLang === 'bn' ? 'en' : 'bn';
    el.textContent = LANGUAGES[other].short;
    el.title = t('lang.switchTo', {language: LANGUAGES[other].label});
    el.setAttribute('aria-label', el.title);
    el.lang = other;
  });
  const select = $('#language-select'); if (select) select.value = currentLang;
}

function setLanguage(lang) {
  if (!LANGUAGES[lang] || lang === currentLang) return;
  currentLang = lang;
  try { localStorage.setItem(LANG_KEY, lang); } catch {}
  document.documentElement.lang = lang;
  document.title = t('meta.title');
  applyTranslations();
  document.dispatchEvent(new CustomEvent('languagechange', {detail:{lang}}));
}
