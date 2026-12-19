'use strict';
// CV files (private Supabase Storage bucket) and the GitHub repository review.
// Paths are <user_id>/<cv_id>/<safe_name>; the storage policies rely on the
// first segment being the user id. Limits must match supabase/setup.sql.

const MAX_CV_BYTES = 6 * 1024 * 1024;
const CV_BUCKET = 'cvs';
const CV_MIME = {pdf:'application/pdf', doc:'application/msword', docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'};
let githubState = {status:'idle'};   // re-rendered on language change

function cvMime(name, type) {
  const ext = String(name).toLowerCase().split('.').pop();
  return CV_MIME[ext] || type || 'application/octet-stream';
}
async function uploadCVBlob(blob, name) {
  const cvId = id();
  const safeName = String(name).replace(/[^\w.\-]+/g, '_').slice(-100) || 'cv';
  const path = `${currentUser.id}/${cvId}/${safeName}`;
  const mime = cvMime(name, blob.type);
  const {error} = await sb.storage.from(CV_BUCKET).upload(path, blob, {contentType:mime, upsert:false});
  if (error) throw error;
  return {id:cvId, path, mime};
}
function renderCVs() {
  $('#cv-list').innerHTML = vault.cvs.length
    ? [...vault.cvs].sort((a,b) => (b.addedAt || '').localeCompare(a.addedAt || '')).map(cv => `<div class="cv-item"><div class="cv-file-icon">${cv.name.toLowerCase().endsWith('.pdf') ? 'PDF' : 'DOC'}</div><div class="cv-item-info"><strong>${escapeHTML(cv.label)}</strong><small>${escapeHTML(cv.name)} · ${escapeHTML(fmtDate((cv.addedAt || '').slice(0, 10)))}</small></div><div class="cv-item-actions"><button data-download-cv="${escapeHTML(cv.id)}">${escapeHTML(t('cv.download'))}</button><button data-delete-cv="${escapeHTML(cv.id)}" aria-label="${escapeHTML(t('cv.delete'))}" title="${escapeHTML(t('cv.delete'))}">×</button></div></div>`).join('')
    : `<div class="soft-empty with-art">${emptyArt('document', 'small')}${escapeHTML(t('cv.empty'))}</div>`;
}
async function uploadCV(event) {
  event.preventDefault();
  const form = event.currentTarget; const fd = new FormData(form); const file = fd.get('file'); const label = clean(fd.get('label'));
  if (!(file instanceof File) || !file.size) return showAppAlert(t('cv.errChoose'), 'error');
  if (!/\.(pdf|docx?)$/i.test(file.name)) return showAppAlert(t('cv.errType'), 'error');
  if (file.size > MAX_CV_BYTES) return showAppAlert(t('cv.errSize'), 'error');
  await withBusy(form, async () => {
    try {
      const stored = await uploadCVBlob(file, file.name);
      vault.cvs.push({...stored, label, name:file.name, size:file.size, addedAt:new Date().toISOString()});
      await forceSave(); form.reset(); renderCVs(); showAppAlert(t('cv.uploaded'));
    } catch (error) { console.error(error); showAppAlert(t('cv.errUpload', {error: error.message || error}), 'error'); }
  });
}
async function downloadCV(cvId) {
  const cv = vault.cvs.find(x => x.id === cvId); if (!cv) return;
  try {
    let blob;
    if (cv.path) {
      const {data, error} = await sb.storage.from(CV_BUCKET).download(cv.path);
      if (error) throw error;
      blob = data;
    } else if (cv.data) {
      blob = new Blob([base64ToBytes(cv.data)], {type:cv.mime});   // legacy inline CV
    } else throw new Error(t('cv.missing'));
    downloadBlob(blob, cv.name);
  } catch (error) { console.error(error); showAppAlert(t('cv.errDownload', {error: error.message || error}), 'error'); }
}
async function deleteCV(cvId) {
  const cv = vault.cvs.find(x => x.id === cvId); if (!cv) return;
  if (!confirm(t('cv.confirmDelete', {label: cv.label}))) return;
  if (cv.path) {
    const {error} = await sb.storage.from(CV_BUCKET).remove([cv.path]);
    if (error) { console.error(error); return showAppAlert(t('cv.errDelete', {error: error.message}), 'error'); }
  }
  vault.cvs = vault.cvs.filter(x => x.id !== cv.id);
  await forceSave(); renderCVs();
}

// ---------- GitHub review (public API, unauthenticated, rate-limited) ----------
function resetGitHubResults() { githubState = {status:'idle'}; renderGitHubResults(); }
function renderGitHubResults() {
  const result = $('#github-results'); if (!result) return;
  const s = githubState;
  if (s.status === 'idle') { result.innerHTML = `<div class="soft-empty">${escapeHTML(t('github.idle'))}</div>`; return; }
  if (s.status === 'loading') { result.innerHTML = `<div class="soft-empty">${escapeHTML(t('github.loading'))}</div>`; return; }
  if (s.status === 'error') { result.innerHTML = `<div class="soft-empty">${escapeHTML(t(s.errorKey, s.errorParams || {}))} ${escapeHTML(t('github.errorHint'))}</div>`; return; }
  if (!s.repos.length) { result.innerHTML = `<div class="soft-empty">${escapeHTML(t('github.noRepos'))}</div>`; return; }
  result.innerHTML = s.repos.map((repo, index) => {
    const description = repo.description || t('github.noDescription');
    const language = repo.language || t('github.noLanguage');
    const updated = new Date(repo.updated_at).toLocaleDateString(locale(), {day:'numeric', month:'short', year:'numeric'});
    const latestMessages = (s.commits[index] || []).slice(0, 2).map(commit => (commit.commit?.message || '').split('\n')[0]).filter(Boolean);
    // The CV bullet itself stays in English: CVs in Bangladesh are usually written in English.
    const latestText = latestMessages.length ? `Recent commits: ${latestMessages.join('; ')}.` : 'No recent public commit messages were returned.';
    const suggestion = `Worked on ${repo.name}: ${repo.description || 'No repository description is available.'}. ${latestText} Main language: ${repo.language || 'not specified'}. Verify your contribution and outcomes before adding this to your CV.`;
    return `<div class="repo-item"><div class="repo-item-top"><a href="${escapeHTML(repo.html_url)}" target="_blank" rel="noopener">${escapeHTML(repo.name)} ↗</a><small>${escapeHTML(language)}</small></div><p>${escapeHTML(description)}</p><small>${escapeHTML(t('github.updated', {date: updated}))} · ★ ${escapeHTML(num(repo.stargazers_count))}</small>${latestMessages.length ? `<p><strong>${escapeHTML(t('github.recentCommit'))}</strong> ${escapeHTML(latestMessages.join(' · '))}</p>` : ''}<div style="margin-top:7px"><button class="mini-link" data-copy-suggestion="${encodeURIComponent(suggestion)}">${escapeHTML(t('github.copyBullet'))}</button> <a href="${escapeHTML(repo.html_url)}/commits" target="_blank" rel="noopener" class="tiny" style="color:var(--accent-text);font-weight:700">${escapeHTML(t('github.history'))}</a></div></div>`;
  }).join('');
}
async function reviewGitHubUsername(username) {
  githubState = {status:'loading'}; renderGitHubResults();
  try {
    const response = await fetch(`https://api.github.com/users/${encodeURIComponent(username)}/repos?sort=updated&per_page=6&type=owner`, {headers:{Accept:'application/vnd.github+json'}});
    if (!response.ok) { githubState = {status:'error', errorKey: response.status === 404 ? 'github.notFound' : 'github.httpError', errorParams:{status:response.status}}; renderGitHubResults(); return; }
    const repos = await response.json();
    if (!Array.isArray(repos)) throw new Error('Unexpected GitHub response.');
    const commits = await Promise.all(repos.slice(0, 5).map(async repo => {
      try {
        const r = await fetch(`https://api.github.com/repos/${encodeURIComponent(username)}/${encodeURIComponent(repo.name)}/commits?per_page=3`, {headers:{Accept:'application/vnd.github+json'}});
        if (!r.ok) return [];
        const list = await r.json();
        return Array.isArray(list) ? list : [];
      } catch { return []; }
    }));
    if (vault && vault.profile.githubUsername !== username) { vault.profile.githubUsername = username; scheduleSave(); }
    githubState = {status:'ok', repos, commits};
  } catch (error) {
    console.error(error);
    githubState = {status:'error', errorKey:'github.unexpected'};
  }
  renderGitHubResults();
}
async function reviewGitHub(event) {
  event.preventDefault();
  const username = clean(new FormData(event.currentTarget).get('username')).replace(/^@/, '');
  if (!username) return;
  await reviewGitHubUsername(username);
}
