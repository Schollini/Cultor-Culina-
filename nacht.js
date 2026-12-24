// Nur für eine Prüfung der Titelbilder mit echter KI. Der Zweig wird danach gelöscht.
const raw = (ref, f) => `https://raw.githubusercontent.com/Schollini/Cultor-Culina-/${ref}/${f}`;
const echt = window.fetchEcht || (window.fetchEcht = window.fetch.bind(window));
const pause = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
export const N = { log: [], erg: {}, M: null, REC: {}, jetzt: '', zeiten: [], fertig: true };

// Lädt den Code der App aus einem Stand des Repos und schreibt mit, was gefragt, gemalt und geantwortet wird
export async function laden(code, test, ersatz = {}) {
  N.TEST = test;
  N.REC = await (await echt(raw(test, 'rezepte.json'))).json();
  window.fetch = async (u, o) => {
    const s = String(u?.url || u);
    if (s.endsWith('/bild')) {
      const e = { id: N.jetzt, art: 'malen', aufgabe: o.body.get('aufgabe'), versuch: o.body.get('versuch'), vorlage: o.body.get('bild') };
      N.log.push(e); N.zeiten.push(Date.now());
      const t0 = performance.now();
      const res = await echt(u, o);
      e.ms = Math.round(performance.now() - t0); e.status = res.status;
      const b = await res.blob();
      if (res.ok) e.blob = b; else e.fehler = (await b.text()).slice(0, 120);
      return new Response(b, { status: res.status, headers: res.headers });
    }
    if (s.includes('generativelanguage')) {
      const e = { id: N.jetzt, art: 'gemini', modell: s.replace(/.*models\/|:.*$/g, '') }; N.log.push(e);
      const t0 = performance.now();
      const res = await echt(u, o);
      const text = await res.text();
      e.status = res.status; e.ms = Math.round(performance.now() - t0);
      try { const d = JSON.parse(text); e.antwort = d.error ? d.error.status : JSON.parse(d.candidates[0].content.parts.map((p) => p.text || '').join('')).images; } catch { e.antwort = 'unlesbar'; }
      return new Response(text, { status: res.status, headers: res.headers });
    }
    return echt(u, o);
  };
  const url = {};
  // Baustein samt allem, was er einbindet (seit 0.21 auch quelle.js und mengen.js)
  const hole = async (n) => {
    if (url[n]) return;
    let t = await (await echt(raw(code, `js/${n}.js`))).text();
    for (const [, m] of t.matchAll(/from '\.\/(\w+)\.js'/g)) await hole(m);
    t = t.replace(/from '\.\/(\w+)\.js'/g, (_, m) => `from '${url[m]}'`);
    for (const [a, b] of ersatz[n] || []) { if (!t.includes(a)) throw new Error(`nicht gefunden: ${a}`); t = t.replace(a, b); }
    url[n] = URL.createObjectURL(new Blob([t], { type: 'text/javascript' }));
  };
  await hole('titelbild');
  N.M = { AI: await import(url.ai), C: await import(url.titelbild), Img: await import(url.images) };
  return { schluessel: N.M.AI.hasKey(), rezepte: Object.keys(N.REC).length };
}
const FOTOS = new Map();
export async function fotos(id) {
  if (!FOTOS.has(id)) {
    const r = N.REC[id];
    let l = [];
    if (r.yt) l = await N.M.C.youTubePhotos(r.yt);
    else if (r.video) { const m = await N.M.AI.fetchTikTokMeta(`https://www.tiktok.com/@x/video/${r.video}`); l = m ? await N.M.C.tikTokPhotos(m) : []; }
    FOTOS.set(id, l);
  }
  return FOTOS.get(id);
}
// Ein Rezept nach dem anderen, genau wie beim Import. Die Bild-KI nimmt höchstens 8 Bilder je Minute an
export async function lauf(ids) {
  N.fertig = false;
  for (const id of ids) {
    for (;;) { N.zeiten = N.zeiten.filter((t) => Date.now() - t < 62000); if (N.zeiten.length <= 3) break; await pause(500); }
    N.jetzt = id;
    const t0 = performance.now();
    try {
      const ph = await fotos(id);
      const r = await N.M.C.makeCover(ph, N.REC[id]);
      N.erg[id] = { ms: Math.round(performance.now() - t0), fotos: ph.length, was: r?.blob ? r.ai || 'echt' : JSON.stringify(r), quelle: r?.credit?.source || '', blob: r?.blob };
    } catch (ex) { N.erg[id] = { fehler: String(ex?.message || ex) }; }
    await pause(300);
  }
  N.fertig = true;
}
const klein = (l) => (l.art === 'malen' ? `MALEN ${l.aufgabe} v${l.versuch} ${l.status} ${l.ms}ms ${l.fehler || ''}`
  : `${l.modell.replace('gemini-', '')} ${l.status} ${l.ms}ms ${Array.isArray(l.antwort) ? l.antwort.map((a) => (a.stage
    ? `\n    ${a.index}: ${a.stage} gleich=${a.sameDish} liegt=${a.rests} app${a.appeal} [${(a.things || []).map((t) => t.label)}] | ${a.seen}`
    : `\n    ${a.index}: ${a.people ? 'MENSCH ' : ''}${a.writing ? 'SCHRIFT ' : ''}${a.icons ? 'ZEICHEN ' : ''}${a.cropped ? 'ANGESCHNITTEN ' : ''}${a.odd ? 'KOMISCH ' : ''}passt${a.match} app${a.appeal} | ${a.seen}`)).join('') : l.antwort}`);
export const text = (ids) => ids.map((id) => `### ${id} ${N.REC[id].title}: ${N.erg[id]?.was || N.erg[id]?.fehler || '…'} ${N.erg[id]?.quelle || ''} (${Math.round((N.erg[id]?.ms || 0) / 1000)} s)\n${N.log.filter((l) => l.id === id).map(klein).join('\n')}`).join('\n');
export const stand = () => `${N.fertig ? 'fertig' : `läuft (${N.jetzt})`} · Bilder gemalt ${N.log.filter((l) => l.art === 'malen' && l.status === 200).length}, abgelehnt ${N.log.filter((l) => l.art === 'malen' && l.status && l.status !== 200).length} · Gemini ${N.log.filter((l) => l.art === 'gemini').length}\n${Object.entries(N.erg).map(([k, v]) => `${k}:${v.was || v.fehler}`).join(' ')}`;
// Bilderbogen: je Rezept alle gemalten Fassungen, das Ergebnis mit grünem Rahmen. nur: nur die Ergebnisse
export function bogen(ids, breite = 240, { nur = false } = {}) {
  document.body.style.cssText = 'margin:0;background:#fff;font:11px Arial;display:flex;flex-wrap:wrap;gap:4px;align-content:flex-start';
  document.body.innerHTML = '';
  const zeig = (titel, blob, gruen) => { const d = document.createElement('div'); d.style.cssText = `width:${breite}px`; const i = document.createElement('img'); i.style.cssText = `width:${breite}px;height:${breite}px;object-fit:contain;background:#ddd;display:block;box-sizing:border-box;${gruen ? 'border:3px solid #1a9c3c' : ''}`; if (blob) i.src = URL.createObjectURL(blob); const s = document.createElement('div'); s.style.cssText = 'height:14px;overflow:hidden;white-space:nowrap'; s.textContent = titel; d.append(i, s); document.body.append(d); };
  for (const id of ids) {
    const e = N.erg[id] || {};
    if (!nur) N.log.filter((l) => l.id === id && l.blob).forEach((l) => zeig(`${id} ${l.aufgabe} v${l.versuch}`, l.blob));
    zeig(`${id} ${e.was || e.fehler || '…'} ${N.REC[id].title}`, e.blob, true);
  }
}

// Endkontrolle auf Bilder aus probe/ mit einer anderen Fassung des Codes
export const probeBild = async (name) => (await echt(raw(N.TEST, `probe/${name}.jpg`))).blob();
