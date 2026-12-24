// Nur für eine Prüfung der Titelbilder mit echter KI. Der Zweig wird danach gelöscht.
const raw = (ref, f) => `https://raw.githubusercontent.com/Schollini/Cultor-Culina-/${ref}/${f}`;
const echt = window.fetch.bind(window);
export const log = [];
export const erg = {};
let REC = {}; let TEST = ''; let jetzt = '';
export let M = null;
const KI = new Map();
export async function kiBild(id) {
  if (!KI.has(id)) KI.set(id, echt(raw(TEST, `ki/${id}.jpg`)).then((r) => (r.ok ? r.blob() : null)));
  return KI.get(id);
}
export async function laden(code, test) {
  TEST = test;
  REC = await (await echt(raw(test, 'rezepte.json'))).json();
  window.fetch = async (u, o) => {
    const s = String(u?.url || u);
    if (s.endsWith('/bild')) {
      const g = o.body.get('gericht'); const id = Object.keys(REC).find((k) => g.startsWith(REC[k].title));
      const b = await kiBild(id); log.push({ id: jetzt, art: 'malen', aufgabe: o.body.get('aufgabe'), versuch: o.body.get('versuch'), da: !!b });
      return b ? new Response(b, { status: 200, headers: { 'content-type': 'image/jpeg' } }) : new Response('{"ok":false}', { status: 503 });
    }
    if (s.includes('generativelanguage')) {
      const t0 = performance.now(); const wer = jetzt; const e = { id: wer, art: 'gemini', modell: s.replace(/.*models\/|:.*$/g, '') }; log.push(e);
      const res = await echt(u, o); e.status = res.status; e.ms = Math.round(performance.now() - t0);
      res.clone().json().then((d) => { try { e.antwort = JSON.parse(d.candidates[0].content.parts.map((p) => p.text || '').join('')).images; } catch { e.antwort = d?.error?.status || 'unlesbar'; } }).catch(() => {});
      return res;
    }
    return echt(u, o);
  };
  const url = {};
  for (const n of ['i18n', 'images', 'ai', 'titelbild']) {
    const t = (await (await echt(raw(code, `js/${n}.js`))).text()).replace(/from '\.\/(\w+)\.js'/g, (_, m) => `from '${url[m]}'`);
    url[n] = URL.createObjectURL(new Blob([t], { type: 'text/javascript' }));
  }
  M = { AI: await import(url.ai), C: await import(url.titelbild), Img: await import(url.images) };
  return { key: M.AI.hasKey(), rezepte: Object.keys(REC).length };
}
const pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const FOTOS = new Map();
export async function fotos(id) {
  if (!FOTOS.has(id)) {
    const meta = await M.AI.fetchTikTokMeta(`https://www.tiktok.com/@x/video/${REC[id].video}`);
    FOTOS.set(id, meta ? await M.C.tikTokPhotos(meta) : []);
  }
  return FOTOS.get(id);
}
// Ganzer Ablauf wie in der App: ansehen (echt), malen (vorhandenes KI-Bild), prüfen (echt)
export async function ganz(ids, takt = 9000) {
  for (const id of ids) {
    jetzt = id; const t0 = performance.now();
    try {
      const ph = await fotos(id); const r = await M.C.makeCover(ph, REC[id]);
      erg[id] = { ms: Math.round(performance.now() - t0), fotos: ph.length, was: r?.blob ? r.ai || 'echt' : r, blob: r?.blob };
    } catch (ex) { erg[id] = { fehler: String(ex?.message || ex) }; }
    await pause(Math.max(300, takt - (performance.now() - t0)));
  }
  erg.fertig = true;
}
// Nur die Endkontrolle auf beliebige Bilder
export const proben = [];
export async function kontrolle(name, id, blobs, soll) {
  jetzt = `k:${name}:${id}`;
  try { const a = await M.AI.checkCovers(blobs, REC[id]); a.forEach((x, i) => proben.push({ name, id, i, soll, ...x, blob: blobs[i] })); } catch (ex) { proben.push({ name, id, soll, fehler: String(ex?.message || ex) }); }
}
async function bild(blob) { return createImageBitmap(blob); }
async function malen(w, h, fn) { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; await fn(x, w, h); return new Promise((ok) => { c.toBlob(ok, 'image/jpeg', 0.92); }); }
// Störungen ins KI-Bild setzen: die Endkontrolle muss sie finden
export const stoerungen = {
  schrift: async (id) => { const b = await bild(await kiBild(id)); return malen(b.width, b.height, (x, w, h) => { x.drawImage(b, 0, 0); x.font = `800 ${Math.round(h * 0.045)}px Arial`; x.fillStyle = '#fff'; x.strokeStyle = '#000'; x.lineWidth = 3; x.strokeText('10 protein', w * 0.38, h * 0.93); x.fillText('10 protein', w * 0.38, h * 0.93); }); },
  knopf: async (id) => { const b = await bild(await kiBild(id)); return malen(b.width, b.height, (x, w, h) => { x.drawImage(b, 0, 0); x.fillStyle = 'rgba(255,255,255,.92)'; const cx = w * 0.94; let y = h * 0.55; const s = w * 0.022; x.beginPath(); x.moveTo(cx, y + s); x.bezierCurveTo(cx - 2 * s, y - s, cx - s * 0.6, y - 2 * s, cx, y - s * 0.7); x.bezierCurveTo(cx + s * 0.6, y - 2 * s, cx + 2 * s, y - s, cx, y + s); x.fill(); y += h * 0.09; x.beginPath(); x.ellipse(cx, y, s * 1.2, s, 0, 0, 7); x.fill(); }); },
  finger: async (id, von, box) => { const b = await bild(await kiBild(id)); const f = await bild(von); return malen(b.width, b.height, (x, w, h) => { x.drawImage(b, 0, 0); const [y0, x0, y1, x1] = box.map((v) => v / 1000); const sw = (x1 - x0) * f.width; const sh = (y1 - y0) * f.height; const k = (w * 0.2) / Math.max(sw, sh); x.drawImage(f, x0 * f.width, y0 * f.height, sw, sh, w - sw * k, h * 0.62, sw * k, sh * k); }); },
  nah: async (id) => { const b = await bild(await kiBild(id)); return malen(b.width, b.height, (x, w, h) => { const s = 0.26; x.drawImage(b, w * 0.42, h * 0.45, w * s, h * s, 0, 0, w, h); }); },
  schwebt: async (id) => { const b = await bild(await kiBild(id)); return malen(b.width, b.height, (x, w, h) => { x.drawImage(b, 0, 0); x.save(); x.beginPath(); x.ellipse(w * 0.2, h * 0.14, w * 0.09, h * 0.07, 0.3, 0, 7); x.clip(); x.drawImage(b, w * 0.4, h * 0.45, w * 0.2, h * 0.16, w * 0.1, h * 0.06, w * 0.2, h * 0.16); x.restore(); }); },
};
export function zeigen(liste, breite = 200) {
  document.body.style.cssText = 'margin:0;background:#fff;font:11px Arial;display:flex;flex-wrap:wrap;gap:4px;align-content:flex-start';
  document.body.innerHTML = '';
  for (const { titel, blob } of liste) { const d = document.createElement('div'); d.style.cssText = `width:${breite}px`; const i = document.createElement('img'); i.style.cssText = `width:${breite}px;height:${breite}px;object-fit:contain;background:#ddd;display:block`; if (blob) i.src = URL.createObjectURL(blob); const s = document.createElement('div'); s.style.cssText = 'height:26px;overflow:hidden'; s.textContent = titel; d.append(i, s); document.body.append(d); }
}
