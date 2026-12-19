// Seite hinter dem Knopf der E-Mail „Passwort vergessen“ (passwort.html). Läuft ohne die App und ohne die Firebase-Datei.
import { FIREBASE } from './firebase-config.js';
import { t as tr, getLang, setLang } from './i18n.js';

const API = 'https://identitytoolkit.googleapis.com/v1/accounts:resetPassword';
const page = document.getElementById('page');
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const t = (k, v) => esc(tr(k, v));

const q = new URLSearchParams(location.search);
const code = q.get('mode') === 'resetPassword' ? q.get('oobCode') : '';
// Die Sprache der App steckt in der Rücksprung-Adresse
try { const l = new URL(q.get('continueUrl')).searchParams.get('lang'); if (/^(de|en|ru)$/.test(l) && l !== getLang()) setLang(l); } catch { /* dann die Sprache des Geräts */ }
document.documentElement.lang = getLang();
history.replaceState(null, '', location.pathname); // der Code soll nicht im Verlauf stehen bleiben

async function call(body) {
  let res;
  try {
    res = await fetch(`${API}?key=${FIREBASE.apiKey}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ oobCode: code, ...body }), signal: AbortSignal.timeout(20000) });
  } catch { throw new Error('net'); }
  const j = await res.json().catch(() => ({}));
  if (res.ok) return j;
  const m = j.error?.message || '';
  throw new Error(/OOB_CODE|USER_|EMAIL_NOT/.test(m) ? 'old' : /PASSWORD/.test(m) ? 'weak' : /TOO_MANY/.test(m) ? 'many' : 'error');
}
const head = (title, text = '') => `<div class="pw-head"><img src="icons/icon-192.png" alt=""><h1 class="display small">${title}</h1>${text ? `<p class="muted">${text}</p>` : ''}</div>`;
const errKey = (ex) => (ex.message === 'net' ? 'acc_new_net' : `acc_err_${ex.message}`);
// Auf dem iPhone öffnet ein Link nie die App vom Home-Bildschirm, sondern eine leere Culina im Browser. Dort also kein Knopf.
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const openApp = () => (ios ? '' : `<a class="btn primary block" href="./">${t('acc_new_open')}</a>`);
const old = () => { page.innerHTML = head(t('acc_new_old'), t('acc_new_old_text')) + openApp(); };

async function start() {
  if (!code) { old(); return; }
  page.innerHTML = head(t('acc_new_title'), t('loading'));
  let email;
  try { ({ email } = await call({})); } catch (ex) {
    if (ex.message === 'old') { old(); return; }
    page.innerHTML = `${head(t('acc_new_title'), t(errKey(ex)))}<button class="btn primary block" type="button">${t('acc_new_retry')}</button>`;
    page.querySelector('button').addEventListener('click', start);
    return;
  }
  page.innerHTML = `${head(t('acc_new_title'), t('acc_new_for', { email }))}<form>
    <input type="email" name="email" autocomplete="username" value="${esc(email)}" hidden>
    <label class="field"><span>${t('acc_pw_new')}</span><span class="pwbox"><input name="pw" type="password" autocomplete="new-password" minlength="8" maxlength="200" required><button class="pwshow" type="button">${t('acc_pw_show')}</button></span><small class="muted">${t('acc_pw_rule')}</small></label>
    <p class="form-error" role="alert"></p><button class="btn primary block" type="submit">${t('acc_new_save')}</button>
    <p class="muted small center">${t('acc_new_note')}</p></form>`;
  const f = page.querySelector('form');
  const go = f.querySelector('[type="submit"]');
  const err = f.querySelector('.form-error');
  f.querySelector('.pwshow').addEventListener('click', (e) => {
    const hide = f.pw.type === 'text';
    f.pw.type = hide ? 'password' : 'text';
    e.target.textContent = tr(hide ? 'acc_pw_show' : 'acc_pw_hide');
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    go.disabled = true;
    err.textContent = '';
    try {
      await call({ newPassword: f.pw.value });
      page.innerHTML = head(t('acc_new_done'), t('acc_new_done_text')) + openApp();
    } catch (ex) {
      if (ex.message === 'old') { old(); return; }
      go.disabled = false;
      err.textContent = tr(errKey(ex));
    }
  });
}
start();
