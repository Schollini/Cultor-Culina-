// Titelbild eines Rezepts, das aus einem Video, Beitrag oder einer Rezeptseite kommt.
//  1. ansehen      Die KI beschreibt jedes Bild: Wo liegt das Gericht, wie weit ist es, was stört?
//  2. ausschneiden Das ganze Gericht, mittig und mit Rand. Reicht das schon, bleibt es das echte Foto.
//  3. aufbereiten  Sonst nimmt die Bild-KI Hände, Personen, Schrift und App-Leisten heraus und schafft Platz.
//  4. prüfen       Nur was eine zweite, strenge Prüfung besteht, kommt in die App: nie Personen, nie Schrift.
// Ist nirgends das fertige Gericht zu sehen, malt die Bild-KI eins nach dem Rezept (ai: 'new').
import * as AI from './ai.js';
import * as Img from './images.js';

// ---------- Ausschnitt berechnen
// Boxen sind [oben, links, unten, rechts], von der KI in 0–1000
const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
const FORMATS = [0.8, 0.88, 1, 1.12, 1.25, 1.4, 1.55];
// Wie sehr ein Teil stört, wenn die Bild-KI es danach noch entfernt
const WEIGHT = { face: 5, skin: 2.5, clothes: 2.5, app: 3, logo: 1.5, text: 1.5, sticker: 1.5, packaging: 2, cutlery: 0.2 };
// Sicherheitsabstand um Störendes, bezogen auf die lange Bildseite
const PAD = { face: 0.015, clothes: 0.01, packaging: 0.005, bar: 0.004, cutlery: 0 };

const harmless = (label, site) => label === 'cutlery' || (site && label === 'packaging');

// Bester Ausschnitt: das ganze Gericht mittig, mit Rand auf allen Seiten, nicht zu nah und nicht zu weit weg.
// clean: es darf nichts Störendes darin sein (nur Besteck), sonst null. Balken am Bildrand gehören nie dazu.
// site: Foto einer Rezeptseite. Es ist schon gut aufgenommen, also weniger heranzoomen; Gläser und Flaschen
// in der Dekoration stören nicht.
export function planCrop({ w: W, h: H }, { food, dish, things = [] }, { clean = false, site = false } = {}) {
  // So klein darf das Essen, so groß soll der Ausschnitt sein; so sehr zählt es, wenn das Essen bis zum Rand des Fotos reicht
  const [room, sharp, edge] = site ? [0.2, 720, 0.7] : [0.34, 640, 0.35];
  const px = (b) => [(b[0] / 1000) * H, (b[1] / 1000) * W, (b[2] / 1000) * H, (b[3] / 1000) * W];
  const F = px(food || dish);
  const D = px(dish || food);
  const long = Math.max(W, H);
  const T = things.map(({ label, box }) => {
    const p = px(box);
    const d = (PAD[label] ?? 0.012) * long;
    return { label, box: [p[0] - d, p[1] - d, p[2] + d, p[3] + d] };
  });
  const size = area(F) || 1;
  const cx = (F[1] + F[3]) / 2;
  const cy = (F[0] + F[2]) / 2;
  const rate = (a, k, x, y) => {
    if (k > 1 || k < 0.28) return null;
    const cw = Math.min(W, H * a) * k;
    const ch = cw / a;
    const left = Math.min(W - cw, Math.max(0, x));
    const top = Math.min(H - ch, Math.max(0, y));
    const R = [top, left, top + ch, left + cw];
    const seen = overlap(R, F) / size;
    if (seen < 0.45) return null;
    let bad = 0;
    for (const t of T) {
      const o = overlap(R, t.box);
      if (!o) continue;
      if (t.label === 'bar' || (clean && !harmless(t.label, site))) return null;
      bad += (WEIGHT[t.label] || 2) * (0.35 + (3 * o) / (cw * ch));
    }
    const share = (seen * size) / (cw * ch);
    const whole = overlap(R, D) / (area(D) || 1); // so viel vom ganzen Gericht samt Teller ist zu sehen
    // Fehlender Rand ums Essen; endet dort schon das Foto, zählt es weniger
    const gap = (d, side, end) => Math.min(1.6, Math.max(0, 0.07 - d / side) / 0.07) * (end ? edge : 1);
    const margin = gap(F[0] - R[0], ch, R[0] < 2) + gap(R[2] - F[2], ch, R[2] > H - 2) + gap(F[1] - R[1], cw, R[1] < 2) + gap(R[3] - F[3], cw, R[3] > W - 2);
    const cost = (1 - seen) * 55 + (1 - whole) * 10 + margin * 2.6
      + Math.hypot((cx - (left + cw / 2)) / cw, (cy - (top + ch / 2)) / ch) * 9
      + Math.max(0, room - share) * 60 + Math.max(0, share - 0.8) * 12
      + (Math.max(0, sharp - Math.min(cw, ch)) / sharp) * 14
      + Math.abs(Math.log(a / 1.05)) * 3 + bad;
    return { a, k, x: left, y: top, cost, R, seen, share, whole };
  };
  // Wie viel Rand ums Essen am Ende fehlt (0 = rundherum Platz, 4 = auf allen Seiten angeschnitten)
  const tight = ([y0, x0, y1, x1]) => [[F[0] - y0, y1 - y0], [y1 - F[2], y1 - y0], [F[1] - x0, x1 - x0], [x1 - F[3], x1 - x0]]
    .reduce((n, [d, side]) => n + Math.min(1, Math.max(0, 0.05 - d / side) / 0.05), 0);
  // Erst ein grobes Raster, dann die besten Stellen verfeinern
  const found = [];
  for (const a of FORMATS) {
    const maxW = Math.min(W, H * a);
    for (let k = 1; k >= 0.3; k -= 0.07) {
      const cw = maxW * k;
      const ch = cw / a;
      const nx = Math.max(1, Math.ceil((W - cw) / (W * 0.06)));
      const ny = Math.max(1, Math.ceil((H - ch) / (H * 0.04)));
      let best = null;
      for (let iy = 0; iy <= ny; iy += 1) {
        for (let ix = 0; ix <= nx; ix += 1) {
          const r = rate(a, k, ((W - cw) * ix) / nx, ((H - ch) * iy) / ny);
          if (r && (!best || r.cost < best.cost)) best = r;
        }
      }
      if (best) found.push(best);
    }
  }
  if (!found.length) return null;
  found.sort((a, b) => a.cost - b.cost);
  let best = found[0];
  for (let cur of found.slice(0, 6)) {
    for (let s = 1; s > 0.1; s *= 0.6) {
      for (let again = true, n = 0; again && n < 12; n += 1) {
        again = false;
        const dx = W * 0.03 * s; const dy = H * 0.02 * s; const dk = 0.035 * s;
        const cw = cur.R[3] - cur.R[1]; const ch = cur.R[2] - cur.R[0];
        const near = [[0, dx, 0], [0, -dx, 0], [0, 0, dy], [0, 0, -dy]];
        for (const g of [dk, -dk]) {
          // um die Mitte, sowie an jeder Kante festgehalten
          const gw = cw * (g / cur.k); const gh = ch * (g / cur.k);
          for (const [fx, fy] of [[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]]) near.push([g, -gw * fx, -gh * fy]);
        }
        for (const [g, mx, my] of near) {
          const r = rate(cur.a, cur.k + g, cur.x + mx, cur.y + my);
          if (r && r.cost < cur.cost - 1e-6) { cur = r; again = true; }
        }
      }
    }
    if (cur.cost < best.cost) best = cur;
  }
  const [y0, x0, y1, x1] = best.R;
  // Mindestens an einer Seite sieht man den Rand des Geschirrs. Sonst ist es nur ein Ausschnitt vom Teller: zu nah
  const open = D[0] > y0 + (y1 - y0) * 0.005 || D[2] < y1 - (y1 - y0) * 0.005 || D[1] > x0 + (x1 - x0) * 0.005 || D[3] < x1 - (x1 - x0) * 0.005;
  return {
    box: [y0 / H, x0 / W, y1 / H, x1 / W].map((v) => Math.round(v * 10000) / 10),
    cost: best.cost, seen: best.seen, share: best.share, whole: best.whole, open, tight: tight(best.R), side: Math.round(Math.min(y1 - y0, x1 - x0)),
  };
}

// ---------- Bilder sammeln
// Ein Foto ist { blob, credit? }. Alles in der größten Auflösung, die sich laden lässt.
// Kommt vom Original kein einziges Bild an, obwohl es welche hat, ist das ein Fehler, und die App versucht es später
// noch einmal. Sonst würde sie bei schlechtem Netz ein Bild erfinden, obwohl das Video eins zeigt.
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const twice = (fn) => fn().catch(() => wait(3000).then(fn));
const unreachable = () => new Error('Bilder des Originals nicht erreichbar');
// null: dort gibt es kein Bild. Ohne Verbindung kommt das als Ausnahme an
async function fetchBlob(url) {
  const res = await fetch(url);
  if (!res.ok) return null;
  const b = await res.blob();
  return b.type.startsWith('image/') && b.size > 500 ? b : null;
}
const tryBlob = (url) => fetchBlob(url).catch(() => null);
const viaWorker = (url) => fetchBlob(AI.tiktokImageUrl(url));
// Bild einer Rezeptseite: direkt, sonst über den Worker
const fetchAny = async (url) => (await tryBlob(url)) || viaWorker(url);
async function firstOf(urls, load) {
  let failed = null;
  for (const u of urls) {
    try {
      const blob = await load(u);
      if (blob) return blob;
    } catch (ex) { failed = ex; }
  }
  if (failed) throw failed;
  return null;
}
// Alles, was ankommt. Nur wenn gar nichts ankam und etwas schiefging, ist das Ganze schiefgegangen
export async function gather(list) {
  const got = await Promise.allSettled(list);
  const all = got.flatMap((x) => x.value || []);
  const bad = got.find((x) => x.status === 'rejected');
  if (!all.length && bad) throw bad.reason;
  return all;
}
const loaded = async (list) => (await gather(list)).map((blob) => ({ blob }));

// TikTok: gewähltes Titelbild und Videoanfang, bei Fotobeiträgen alle Bilder
export async function tikTokPhotos(meta) {
  if (!meta) throw unreachable();
  let frames = (meta.isPhoto ? meta.images || [] : []).slice(0, 8).map((u) => [u]);
  if (!frames.length) frames = meta.frames?.length ? meta.frames : [[...(meta.covers || []), meta.cover].filter(Boolean)].filter((x) => x.length);
  if (!frames.length) throw unreachable(); // Jeder Beitrag hat Bilder: Hier fehlen nur die Angaben
  return loaded(frames.map((urls) => twice(async () => {
    const blob = await firstOf(urls, viaWorker);
    if (!blob) throw unreachable();
    return blob;
  })));
}

// YouTube: echte Bilder aus dem Video. Alle Varianten laden und an den Bildern selbst erkennen,
// was passt: Gibt es Hochkant-Bilder (Short), nur diese nehmen; die Querformat-Bilder zeigen ein
// Short nur klein mit unscharfen Rändern. Sonst die größten Querformat-Bilder (bis 1920×1080).
export const youTubePhotos = (id) => twice(async () => {
  const got = await Promise.all(AI.youTubeFrameUrls(id).map(async (u) => {
    const blob = await tryBlob(u);
    const size = blob && await Img.info(blob).catch(() => null);
    return size ? { blob, w: size.w, h: size.h, px: Math.max(size.w, size.h) } : null;
  }));
  let good = got.filter((x) => x && x.px > 300);
  if (!good.length) throw unreachable();
  const vertical = good.filter((x) => x.h > x.w);
  if (vertical.length) good = vertical;
  const most = Math.max(...good.map((x) => x.px));
  return good.filter((x) => x.px >= most * 0.8).slice(0, 5).map(({ blob }) => ({ blob }));
});

// Rezeptseite: Dasselbe Foto steht oft in mehreren Größen und Zuschnitten da. Je Zuschnitt die größte Fassung nehmen,
// höchstens vier. bigger: die beste Fassung, dahinter Ersatz. Chefkoch nennt nur ein kleines Querformat, hat dasselbe
// Foto aber auch größer, manchmal ist eine Fassung beschädigt.
const bigger = (u) => (/chefkoch-cdn\.de\/.*\/crop-\d+x\d+\//.test(u)
  ? ['960x720', '960x960'].map((size) => u.replace(/crop-\d+x\d+/, `crop-${size}`))
  : [u.replace(/-\d{2,4}x\d{2,4}(?=\.(?:jpe?g|png|webp)(?:$|\?))/i, '')]);
async function largest(urls) {
  const got = await Promise.allSettled([...new Set(urls)].slice(0, 4).map(async (u) => {
    const blob = await fetchAny(u);
    const size = blob && await Img.info(blob).catch(() => null);
    return size && { blob, short: Math.min(size.w, size.h) };
  }));
  return got.map((x) => x.value).filter(Boolean).sort((a, b) => b.short - a.short)[0]?.blob || null;
}
export async function sitePhotos(urls, siteUrl) {
  const groups = new Map(); // Adresse ohne Anhängsel → [große Fassungen, Ersatz]
  for (const u of [].concat(urls || []).filter((x) => /^https?:\/\//i.test(x))) {
    const [big, ...other] = bigger(u);
    const key = big.replace(/[?#].*$/, '');
    const [bigs, own] = groups.get(key) || [[], []];
    groups.set(key, [[...bigs, big], [...own, ...other, u]]);
  }
  let host = '';
  try { host = new URL(siteUrl).hostname.replace(/^www\./, ''); } catch { /* leer */ }
  const photos = await loaded([...groups.values()].slice(0, 4).map(([bigs, own]) => twice(async () => (await largest(bigs)) || firstOf([...new Set(own)].slice(0, 3), fetchAny))));
  return photos.map((p) => ({ ...p, site: true, credit: { source: host || 'Rezeptseite', url: siteUrl } }));
}

// ---------- Ansehen
const VIEW_PX = 1024; // so groß sieht die KI die Bilder
const PAINT_PX = 504; // größer nimmt die Bild-KI Vorlagen nicht an
export const COVER_PX = 2400; // lange Seite des gespeicherten Titelbilds
export const COVER_Q = 0.93;

async function look(photos, recipe, opts) {
  const all = (await Promise.all(photos.map(async (p) => {
    const [size, bars] = await Promise.all([Img.info(p.blob), Img.bars(p.blob)]).catch(() => []);
    return size && Math.min(size.w, size.h) >= 200 ? { ...p, size, bars } : null;
  }))).filter(Boolean).sort((a, b) => (b.size.w * b.size.h) - (a.size.w * a.size.h));
  if (photos.length && !all.length && !opts?.web) throw unreachable();
  // Dasselbe Bild in kleiner nicht noch einmal ansehen
  const list = all.filter((p, i) => !all.slice(0, i).some((o) => Img.unlike(o.size.print, p.size.print) < 6)).slice(0, 12);
  const small = await Promise.all(list.map((p) => Img.shrink(p.blob, VIEW_PX, null, 0.88)));
  const packs = [];
  for (let i = 0; i < list.length; i += 6) packs.push([list.slice(i, i + 6), small.slice(i, i + 6)]);
  const seen = await Promise.all(packs.map(([, blobs]) => twice(() => AI.viewPhotos(blobs, recipe, opts))));
  return packs.flatMap(([part], k) => part.map((p, i) => {
    const v = { ...p, ...seen[k][i] };
    if (v.stage === 'none') return v;
    v.things = [...v.things, ...p.bars.map((box) => ({ label: 'bar', box }))];
    const real = planCrop(v.size, v, { clean: true, site: v.site });
    const wide = planCrop(v.size, v, { site: v.site });
    // Auf Fotos von Rezeptseiten hält die KI manchmal Stoff oder Holz für Haut. Der Ausschnitt darum herum wäre
    // schlecht; dann entscheidet die Endkontrolle, ob wirklich etwas stört
    const doubt = v.site && wide && (!real || real.cost > wide.cost + 3) ? wide : null;
    return { ...v, real, wide, doubt };
  }));
}

// Taugt ein Ausschnitt als echtes Foto? 2 = ja, 0 = nein, 1 = ordentlich, aber zu nah dran, klein oder
// hochgehalten (auf Löffel oder Gabel): Dann tritt es gegen die aufbereitete Fassung an
function realRank({ appeal, held, site }, p) {
  if (!p || appeal < 6) return 0;
  // Fotos von Rezeptseiten sind gut aufgenommen: Es genügt, wenn sie groß genug sind und das Gericht zeigen
  if (site) return p.side < 320 || p.seen < 0.8 ? 0 : p.side >= 500 && p.seen >= 0.85 && p.cost <= 17 && appeal >= 7 ? 2 : 1;
  if (p.seen < 0.93 || p.cost > 10 || p.side < 560) return 0;
  return !held && p.open && p.cost <= 5.5 && p.tight <= 2.4 && p.share <= 0.9 && p.whole >= 0.72 && p.side >= 640 && appeal >= 8 ? 2 : 1;
}
const byWorth = (worth) => (a, b) => worth(b) - worth(a);
const finished = (v) => v.stage === 'finished' && v.sameDish;
const doubtful = (seen) => seen.filter((v) => finished(v) && realRank(v, v.doubt) === 2).sort(byWorth((v) => v.appeal - v.doubt.cost * 0.5));
// Vorlagen für die Bild-KI, beste zuerst. Noch nicht fertiges Essen nur, wenn es schon gut aussieht.
// Ein Gericht, von dem nur ein Streifen am Bildrand zu sehen ist, taugt nicht als Vorlage
const fit = (v) => v.appeal * 1.5 - v.wide.cost * 0.15 - (v.held ? 2 : 0);
const templates = (seen) => {
  const good = seen.filter((v) => v.sameDish && v.wide && v.wide.share >= 0.25);
  return [
    ...good.filter((v) => v.stage === 'finished' && v.appeal >= 4).sort(byWorth(fit)),
    ...good.filter((v) => v.stage === 'cooking' && v.appeal >= 7).sort(byWorth((v) => v.appeal)),
  ];
};
// Wie das Gericht aussieht: in Worten für die Bild-KI (dishName, looks), als Bild für die Endkontrolle (like). Daran misst
// sie, ob ein gemaltes Bild wirklich dieses Gericht zeigt. Ein Bild von der Zubereitung taugt dafür nicht
async function model(seen, recipe) {
  const { dishName, looks } = seen.find((v) => finished(v) && v.looks) || await AI.dishLooks(recipe);
  const [best] = seen.filter((v) => finished(v) && v.wide).sort(byWorth((v) => v.appeal * 1.5 - v.wide.cost * 0.15));
  return {
    dishName,
    looks,
    like: best ? await Img.shrink(best.blob, 768, inside(best.wide.box, best.size), 0.85) : null,
  };
}
// Vorlage für die zweite Fassung: ein anderes Bild nur, wenn es das fertige Gericht fast genauso gut zeigt
const nextTemplate = ([a, b]) => (b && finished(b) && fit(b) >= fit(a) - 1.5 ? b : a);

// ---------- Aufbereiten
// Ausschnitt ohne hauchdünne Linien am Bildrand
const inside = (box, { rim }) => box.map((v, i) => (i < 2 ? Math.max(v, rim[i]) : Math.min(v, rim[i])));
// Sind die kostenlosen KI-Bilder des Tages aufgebraucht, gibt Cloudflare sie eigentlich um 0 Uhr UTC wieder frei, oft
// aber erst Stunden später. Darum stündlich wieder nachsehen: Eine abgelehnte Anfrage kostet nichts
export const PAINT_WAIT = 3600000;
let paintPause = 0;
export const usedUp = () => Date.now() < paintPause;
// job enthält, wie das Gericht aussieht (model). Es merkt sich auch, warum kein Bild kam: trouble = Störung der Bild-KI,
// used = aufgebraucht. Später lohnt ein neuer Versuch
async function paint(job, recipe, v, attempt) {
  if (usedUp()) { job.used = true; return null; }
  const task = !v ? 'neu' : v.held || v.stage === 'cooking' ? 'anrichten' : 'putzen';
  try {
    const photo = v ? await Img.shrink(v.blob, PAINT_PX, inside(v.wide.box, v.size), 0.9) : null;
    const cutlery = !!v && v.things.some((t) => t.label === 'cutlery' && overlap(t.box, v.wide.box));
    const blob = await AI.paintCover(task, recipe, photo, { attempt, cutlery, dishName: job.dishName, looks: job.looks });
    // Aus noch nicht fertigem Essen wird ein neues Bild: Das ist kein Bild aus dem Original mehr
    return { blob, ai: v?.stage === 'finished' ? 'clean' : 'new', credit: v?.credit };
  } catch (ex) {
    if (ex.used) { job.used = true; paintPause = Date.now() + PAINT_WAIT; } else job.trouble = true;
    return null;
  }
}
// Echtes Foto zuschneiden
const cut = async (v, plan = v.real) => ({ blob: await Img.develop(v.blob, COVER_PX, inside(plan.box, v.size), COVER_Q), ai: '', credit: v.credit, rank: realRank(v, plan), cost: plan.cost, web: v.web });
// Derselbe Ausschnitt mit allem, was beim Ansehen zu stören schien. Die Endkontrolle sieht diese Stellen vergrößert
async function cutDoubt(v) {
  const { w, h } = v.size;
  const person = (t) => ['face', 'skin', 'clothes'].includes(t.label);
  const odd = v.things.filter((t) => !harmless(t.label, true) && t.label !== 'bar' && overlap(t.box, v.doubt.box)).sort((a, b) => person(b) - person(a));
  const spots = odd.slice(0, 4).map(({ box: [y0, x0, y1, x1] }) => {
    const half = Math.max((y1 - y0) * h, (x1 - x0) * w, Math.max(w, h) * 160) * 0.75;
    const [cy, cx] = [((y0 + y1) / 2) * h, ((x0 + x1) / 2) * w];
    return Img.shrink(v.blob, 640, [(cy - half) / h, (cx - half) / w, (cy + half) / h, (cx + half) / w], 0.88);
  });
  return { ...await cut(v, v.doubt), spots: await Promise.all(spots) };
}

// ---------- Prüfen
async function check(covers, recipe, { like = null, looks = '' } = {}) {
  const list = covers.filter(Boolean);
  if (!list.length) return [];
  const small = await Promise.all(list.map((c) => Img.shrink(c.blob, VIEW_PX, null, 0.88)));
  const answer = await twice(() => AI.checkCovers([...small, ...list.flatMap((c) => c.spots || [])], recipe, { like, looks }));
  let next = list.length;
  return list.map((c, i) => {
    const spots = (c.spots || []).map(() => { next += 1; return answer[next - 1]; });
    return { ...c, ...answer[i], clean: answer[i].clean && spots.every((x) => x.clean), free: c.ai === 'new' && !!like };
  });
}
// Ohne Vorlage gemalt (free), obwohl das Original das Gericht zeigt: Dann muss es ihm wirklich gleichen
const untrue = (c) => c.free && c.match < 8;
// Ob das Gericht ganz im Bild ist, weiß die App bei einem guten echten Foto (rank 2) selbst, und „unnatürlich“
// kann nur Gemaltes sein: Fallendes Basilikum auf einem echten Foto ist kein Fehler.
// Internetfotos zeigen ein fremdes Gericht: Von allein kommt nur ein sehr gutes und sehr ähnliches ins Rezept.
const passed = (c) => c.clean && (!c.cut || (c.rank === 2 && !c.web)) && !(c.ai && c.odd) && Math.min(c.match, c.appeal) >= (c.web ? 8 : 6) && !untrue(c);
// Bei ähnlich schönen Bildern gewinnt das gute echte Foto, danach das aufbereitete aus dem Original. Zu nahe oder
// kleine echte Fotos, nur nach dem Rezept Gemaltes und Internetfotos müssen deutlich schöner sein
const lead = (c) => (c.ai === 'clean' ? 0 : c.rank === 2 && !c.web ? 4 : -1.5);
const worth = (c) => c.appeal + Math.min(0, c.match - 8) * 0.5 + lead(c) - (c.odd ? 1 : 0) - (c.cost || 0) * 0.1;
const bestOf = (covers) => covers.filter(passed).sort(byWorth(worth))[0] || null;

// Gemalte Bilder: Sitzt das Gericht klein oder schief im Bild, etwas näher heran
async function finish(c) {
  let { blob } = c;
  if (c.ai) {
    const [y0, x0, y1, x1] = c.dish || [0, 0, 1000, 1000];
    const off = Math.max(Math.abs(x0 + x1 - 1000), Math.abs(y0 + y1 - 1000)) / 2000;
    const share = ((y1 - y0) * (x1 - x0)) / 1e6;
    const size = await Img.info(blob);
    const plan = c.dish && (off > 0.12 || share < 0.28) ? planCrop(size, { food: c.dish, dish: c.dish }) : null;
    blob = await Img.shrink(blob, COVER_PX, inside(plan && plan.side >= 0.6 * Math.min(size.w, size.h) ? plan.box : [0, 0, 1000, 1000], size), COVER_Q);
  }
  return { blob, ai: c.ai, credit: c.credit || null };
}

// ---------- Freie Fotos aus dem Internet, die dem Gericht am nächsten kommen
async function webPhotos(recipe, max) {
  const found = await AI.searchFreePhotos(recipe.imageQuery?.length ? recipe.imageQuery : [recipe.title]).catch(() => []);
  const photos = (await Promise.all(found.map(async (x) => ({ credit: x.credit, full: x.full, blob: await tryBlob(x.preview) })))).filter((x) => x.blob);
  const seen = photos.length ? await look(photos, recipe, { web: true }) : [];
  return Promise.all(seen.filter((v) => finished(v) && v.real && v.real.seen >= 0.9 && v.appeal >= 6)
    .sort(byWorth((v) => v.appeal - v.real.cost * 0.1)).slice(0, max)
    .map(async (v) => cut({ ...v, web: true, blob: (v.full && await fetchAny(v.full).catch(() => null)) || v.blob })));
}

// ---------- Titelbild von allein
// Gibt { blob, ai, credit, why } zurück, null ohne passendes Bild und { failed: true }, wenn die KI nicht erreichbar war
// (used: die kostenlosen KI-Bilder sind aufgebraucht). why, nur bei einem Bild nach dem Rezept: none = das Original hat
// kein Bild, unseen = das fertige Gericht ist darauf nicht zu sehen, trouble = sein Bild ließ sich gerade nicht
// aufbereiten, plain = es wurde nicht schön genug.
// last: letzter Versuch, dann lieber ein Internetfoto als weiter auf die Bild-KI warten
// original: nur, wenn das Original das fertige Gericht zeigt, sonst null
export async function makeCover(photos, recipe, { last = false, original = false } = {}) {
  const job = {};
  const failed = () => ({ failed: true, used: !!job.used });
  let seen;
  try { seen = photos.length ? await look(photos, recipe) : []; } catch { return failed(); }
  const real = seen.filter((v) => finished(v) && realRank(v, v.real)).sort(byWorth((v) => realRank(v, v.real) * 10 + v.appeal - v.real.cost * 0.5))[0];
  const solid = !!real && realRank(real, real.real) === 2;
  const doubt = doubtful(seen).find((v) => !solid || v.doubt.cost < real.real.cost - 3);
  const from = templates(seen);
  const shown = !!real || from.some(finished); // das fertige Gericht ist brauchbar zu sehen
  if (original && !shown) return null;
  try { Object.assign(job, await model(seen, recipe)); } catch { return failed(); }
  const done = async (c) => ({ ...await finish(c), ...(c.ai === 'new' ? { why: !photos.length ? 'none' : !shown ? 'unseen' : job.trouble ? 'trouble' : 'plain' } : {}) });
  const rounds = [
    // Ein gutes echtes Foto allein; ein mäßiges zusammen mit der aufbereiteten Fassung; ohne fertiges
    // Gericht auch gleich das Bild nach dem Rezept
    () => [solid && cut(real), doubt && cutDoubt(doubt)],
    () => [real && !solid && cut(real), from[0] && paint(job, recipe, from[0], 1), !shown && paint(job, recipe, null, 1)],
    () => [from.length && paint(job, recipe, nextTemplate(from), 2), paint(job, recipe, null, shown ? 1 : 2)],
    () => (job.trouble ? [] : [paint(job, recipe, null, 3)]),
    () => ((job.trouble || job.used) && !last ? [] : webPhotos(recipe, 3)),
  ];
  const tried = [];
  for (const round of rounds) {
    try {
      const made = await Promise.all(await round());
      tried.push(...await check(made, recipe, job));
      const best = bestOf(tried);
      if (best) return await done(best);
    } catch { job.trouble = true; break; }
  }
  // Nichts war rundum gut: das beste Bild ohne Personen und Schrift, auf dem das Gericht ganz zu sehen ist
  const rest = tried.filter((c) => c.clean && !c.cut && !c.web && !untrue(c) && c.match >= 6 && c.appeal >= 5).sort(byWorth(worth))[0];
  if (rest) return done(rest);
  return job.trouble || job.used ? failed() : null;
}

// ---------- Auswahl „Anderes Bild“: echte Ausschnitte, aufbereitete Fassungen, Bild nach dem Rezept, Internetfotos
// Leere Liste: nichts Passendes dabei. Ist die KI nicht erreichbar, kommt das als Ausnahme an.
export async function coverChoices(photos, recipe, { fromVideo = false } = {}) {
  const job = {};
  const nr = 1 + Math.floor(Math.random() * 90); // jedes Mal andere Fassungen
  const seen = photos.length ? await look(photos, recipe) : [];
  Object.assign(job, await model(seen, recipe));
  const from = templates(seen);
  const made = await Promise.all([
    ...seen.filter((v) => finished(v) && v.real && v.real.seen >= 0.8 && v.real.side >= 360).sort(byWorth((v) => v.appeal - v.real.cost * 0.3)).slice(0, 3).map((v) => cut(v)),
    ...doubtful(seen).slice(0, 1).map(cutDoubt),
    ...(from.length ? [paint(job, recipe, from[0], nr), paint(job, recipe, nextTemplate(from), nr + 1)] : []),
    // Beim eigenen Video zählen dessen Bilder; der Rest nur, wenn darin nichts Brauchbares ist
    ...(fromVideo && from.length ? [] : [paint(job, recipe, null, nr), webPhotos(recipe, 2).catch(() => [])]),
    ...(from.length ? [] : [paint(job, recipe, null, nr + 1)]),
  ]);
  const good = (await check(made.flat(), recipe, job)).filter((c) => c.clean && c.match >= 5 && (!c.web || c.appeal >= 7));
  if (!good.length && (job.trouble || job.used)) throw new AI.AiError('Die Bild-KI ist gerade nicht erreichbar.');
  return Promise.all(good.sort(byWorth(worth)).slice(0, 8).map(finish));
}

// ---------- Ein einzelnes Bild (Screenshot) zum Titelbild machen
// { blob, ai } oder null, wenn darauf kein Gericht zu sehen ist. Fehler der KI kommen als Ausnahme an.
export async function coverFromPhoto(blob, recipe, attempt = 1) {
  const [v] = await look([{ blob }], recipe);
  if (!v || v.stage === 'none' || !v.wide) return null;
  const job = await model([v], recipe);
  const good = v.stage === 'finished' && realRank(v, v.real);
  const made = [good && cut(v), good !== 2 && paint(job, recipe, v, attempt)];
  let tried = await check(await Promise.all(made), recipe, job);
  if (!bestOf(tried)) tried = [...tried, ...await check([await paint(job, recipe, v, attempt + 1)], recipe, job)];
  const best = bestOf(tried) || tried.filter((c) => c.clean && !c.cut).sort(byWorth(worth))[0];
  if (!best && (job.trouble || job.used)) throw new AI.AiError('Die Bild-KI ist gerade nicht erreichbar.');
  return best ? finish(best) : null;
}
