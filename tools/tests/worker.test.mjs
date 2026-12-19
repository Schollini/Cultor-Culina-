// Import-Dienst: was darf durch? Das Netz ist ersetzt, es geht nichts nach außen.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/src/index.js';

const APP = 'https://schollini.github.io';
let calls = [];
globalThis.fetch = async (u) => { calls.push(String(u)); return new Response('<html><title>T</title></html>', { headers: { 'content-type': 'text/html' } }); };
console.log = () => {};
const get = (path, env = {}, headers = { Origin: APP }) => worker.fetch(new Request(`https://worker.test${path}`, { headers }), env);

test('interne Adressen sind gesperrt', async () => {
  calls = [];
  for (const u of ['http://localhost/', 'http://127.0.0.1/', 'http://192.168.0.1/', 'http://[::1]/', 'http://router.local/', 'file:///etc/passwd']) {
    assert.equal((await get(`/page?url=${encodeURIComponent(u)}`)).status, 403, u);
  }
  assert.equal(calls.length, 0);
});

test('ungültige Eingaben', async () => {
  assert.equal((await get('/yt?id=kurz')).status, 400);
  assert.equal((await get('/?url=https://example.org/video')).status, 400);
  assert.equal((await worker.fetch(new Request('https://worker.test/', { method: 'POST' }), {})).status, 405);
});

test('fremde Webseiten bekommen keine Freigabe', async () => {
  const r = await get('/', {}, { Origin: 'https://boese.example' });
  assert.equal(r.headers.get('access-control-allow-origin'), APP);
});

test('Mengenbegrenzung stoppt zu viele Abrufe, die Lebenszeichen-Seite bleibt frei', async () => {
  calls = [];
  const env = { LIMIT_IMPORT: { limit: async () => ({ success: false }) }, LIMIT_BILDER: { limit: async () => ({ success: false }) } };
  for (const p of ['/yt?id=abcdefghijk', '/page?url=https%3A%2F%2Fexample.org', '/img?url=https%3A%2F%2Fexample.org%2Fa.jpg', '/?url=https%3A%2F%2Fvm.tiktok.com%2Fx']) {
    assert.equal((await get(p, env)).status, 429, p);
  }
  assert.equal(calls.length, 0);
  assert.equal((await get('/', env)).status, 200);
});
