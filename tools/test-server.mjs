// Test-Server: liefert die App aus, aber immer mit der Test-Datenbank auf diesem PC
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = process.argv[2]; const T = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/json', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2' };
for (const port of [8771, 8772, 8773]) http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(root, p); if (!f.startsWith(path.normalize(root)) || !fs.existsSync(f)) { r.writeHead(404); r.end(); return; }
  let b = fs.readFileSync(f);
  if (p === '/js/firebase-config.js') b = "export const FIREBASE = { apiKey: 'demo', projectId: 'demo-culina', authDomain: 'demo', appId: 'demo' };";
  if (p === '/js/firebase.js') { const s = b.toString(); const t = s.replace('let emulator = null;', "let emulator = { auth: 'http://127.0.0.1:9099', host: '127.0.0.1', port: 8085 };"); if (s === t) throw new Error('kein Test-Anschluss'); b = t; }
  if (p === '/js/reset.js') { const s = b.toString(); const t = s.replace('https://identitytoolkit.googleapis.com', 'http://127.0.0.1:9099/identitytoolkit.googleapis.com'); if (s === t) throw new Error('kein Test-Anschluss'); b = t; }
  if (p === '/index.html' || p === '/passwort.html') b = b.toString().replace("connect-src 'self' https:", "connect-src 'self' http://127.0.0.1:* https:");
  r.writeHead(200, { 'content-type': T[p.split('.').pop()] || 'application/octet-stream', 'cache-control': 'no-store' }); r.end(b);
}).listen(port, '127.0.0.1');
console.log('bereit');
