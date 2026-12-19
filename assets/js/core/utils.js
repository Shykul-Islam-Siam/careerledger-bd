'use strict';
// Small helpers shared by every other script. All scripts are classic
// (non-module) files loaded in order by index.html, so top-level names here
// are visible everywhere.

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const id = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);
const clean = (value) => String(value ?? '').trim();
// Every user or feed value placed in an HTML template must go through this.
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const debounce = (fn, ms) => { let timer; return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), ms); }; };
const base64ToBytes = (base64) => Uint8Array.from(atob(base64), c => c.charCodeAt(0));
const appUrl = () => `${location.origin}${location.pathname}`;

const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
const daysUntil = (dateValue) => {
  if (!dateValue) return null;
  const now = new Date(`${todayISO()}T00:00:00`);
  const due = new Date(`${dateValue}T00:00:00`);
  const days = Math.round((due - now) / 86400000);
  return Number.isNaN(days) ? null : days;
};

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
