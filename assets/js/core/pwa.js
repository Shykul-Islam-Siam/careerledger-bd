'use strict';
// Installable app: registers sw.js and offers an "Install app" button where the
// browser supports it (Chrome, Edge and Samsung Internet on Android and desktop).
// iPhone users add it from Safari's Share menu instead; the button stays hidden there.

let installPrompt = null;

function registerServiceWorker() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register('sw.js').catch(error => console.warn('Service worker not registered:', error));
}
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

function renderInstallButton() {
  const button = $('#install-app'); if (!button) return;
  button.classList.toggle('hidden', !installPrompt || isStandalone());
}
async function installApp() {
  if (!installPrompt) return;
  const prompt = installPrompt; installPrompt = null;
  prompt.prompt();
  await prompt.userChoice.catch(() => null);
  renderInstallButton();
}

window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; renderInstallButton(); });
window.addEventListener('appinstalled', () => { installPrompt = null; renderInstallButton(); });
