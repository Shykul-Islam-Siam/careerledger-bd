'use strict';
// Small, optional animations (Web Animations API, no library). Everything here is
// decoration: if the device asks for reduced motion, or the API is missing, the
// functions do nothing and the page simply appears in its final state.

const motionOff = () => !Element.prototype.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const EASE_OUT = 'cubic-bezier(.2,.7,.2,1)';
const REVEAL_SELECTOR = '.page-heading,.stat-card,.strip-item,.panel,.filter-bar,.feed-disclaimer,.job-card,.gov-circular-row,.exam-highlight,.exam-card,.cv-item,.repo-item';

// Fade and lift the blocks of a page in, one after another (first 14 only, so long lists stay instant).
function revealPage(section) {
  if (!section || motionOff()) return;
  $$(REVEAL_SELECTOR, section).filter(el => el.offsetParent !== null).slice(0, 14).forEach((el, i) => {
    el.animate([{opacity:0, transform:'translateY(10px)'}, {opacity:1, transform:'none'}], {duration:340, delay:i * 32, easing:EASE_OUT, fill:'backwards'});
  });
  countUp(section);
  growBars(section);
}

// Count numbers up from zero. Works with Bengali digits and a trailing "%".
const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
const toLatin = (s) => s.replace(/[০-৯]/g, d => BN_DIGITS.indexOf(d));
function countUp(root) {
  if (motionOff()) return;
  $$('.stat-value,.reminder-big,.strip-item strong,.cd-num', root).forEach(el => {
    const text = el.textContent.trim();
    const match = /^([\d০-৯,]+)(%?)$/.exec(text);
    if (!match) return;
    const target = Number(toLatin(match[1]).replace(/,/g, ''));
    if (!target) return;
    const start = performance.now(), duration = Math.min(900, 380 + target * 25);
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = p < 1 ? `${num(Math.round(target * eased))}${match[2]}` : text;
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

// Grow the analytics bars from zero to their width.
function growBars(root) {
  if (motionOff()) return;
  $$('.bar-fill', root).forEach((el, i) => {
    el.animate([{transform:'scaleX(0)'}, {transform:'scaleX(1)'}], {duration:650, delay:120 + i * 45, easing:EASE_OUT, fill:'backwards'});
  });
}

function popIn(el, {from = 'translateY(12px) scale(.98)', duration = 240} = {}) {
  if (!el || motionOff()) return;
  el.animate([{opacity:0, transform:from}, {opacity:1, transform:'none'}], {duration, easing:EASE_OUT});
}
function fadeIn(el, duration = 200) {
  if (!el || motionOff()) return;
  el.animate([{opacity:0}, {opacity:1}], {duration, easing:'ease-out'});
}
// Quick press feedback, e.g. the save star.
function pulse(el) {
  if (!el || motionOff()) return;
  el.animate([{transform:'scale(1)'}, {transform:'scale(1.35)'}, {transform:'scale(1)'}], {duration:320, easing:EASE_OUT});
}
// Shadow under the topbar once the page has scrolled.
window.addEventListener('scroll', () => { $('.topbar')?.classList.toggle('scrolled', window.scrollY > 4); }, {passive:true});

function spin(el) {
  if (!el || motionOff()) return;
  el.animate([{transform:'rotate(-90deg) scale(.6)', opacity:.2}, {transform:'none', opacity:1}], {duration:360, easing:EASE_OUT});
}
