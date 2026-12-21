// Gemeinsamer Unterbau der Browser-Tests: kleiner Server und unsichtbarer Chrome ohne Netz nach außen
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function playwright() {
  const orte = [process.env.PLAYWRIGHT_MODULES, path.join(root, 'tools', 'node_modules'), path.resolve(root, '../.testwerkzeuge/node_modules'),
    path.join(os.homedir(), '.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules')].filter(Boolean);
  for (const o of orte) {
    try { return createRequire(path.join(o, 'x.js'))('playwright-core'); } catch { /* nächster Ort */ }
  }
  return null;
}
export async function starte({ onRequest } = {}) {
const pw = playwright();
if (!pw) { console.log('ÜBERSPRUNGEN: playwright-core nicht gefunden'); process.exit(3); }

const TYPES = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/json', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2' };
const server = http.createServer((q, r) => {
  onRequest?.(q);
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  const body = p === '/js/firebase-config.js' ? "export const FIREBASE = { apiKey: 'demo', projectId: 'demo-culina', authDomain: 'demo', appId: 'demo' };" : fs.readFileSync(f);
  r.writeHead(200, { 'content-type': TYPES[p.split('.').pop()] || 'application/octet-stream' }); r.end(body);
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}/`;

let bad = 0;
const ok = (name, v, info = '') => { if (!v) bad += 1; console.log(v ? 'ok  ' : 'FAIL', name, v ? '' : info); };
const browser = await pw.chromium.launch({ channel: 'chrome', headless: true });
const fehler = [];
async function handy({ rundgang = false, serviceWorkers = 'block' } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers, locale: 'de-DE', acceptDownloads: true });
  // Teilen-Dialog des Systems abschalten, damit die Sicherung als Datei heruntergeladen wird
  await ctx.addInitScript(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }); });
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  // Einführungs-Rundgang gilt als gesehen, außer der Test prüft ihn
  if (!rundgang) await ctx.addInitScript(() => { try { localStorage.setItem('culina.tour', '1'); } catch { /* egal */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => fehler.push(e.message));
  p.on('dialog', (d) => d.accept());
  await p.goto(url);
  await p.waitForTimeout(500);
  return p;
}
const ende = async () => { await browser.close(); server.close(); process.exit(bad ? 1 : 0); };
return { handy, ok, fehler, ende };
}
