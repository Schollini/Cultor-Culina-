// Fotos verkleinern, ausschneiden und anzeigen
function load(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Das Foto konnte nicht geöffnet werden.')); };
    img.src = url;
  });
}
const toBlob = (c, q = 0.85) => new Promise((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Das Foto konnte nicht verarbeitet werden.'))), 'image/jpeg', q));

// Ein langes Bildschirmfoto (eine ganze Seite am Stück) wäre verkleinert nicht mehr lesbar. Es kommt in Stücken, die sich etwas überlappen
export async function readable(blob, max) {
  const { img, url } = await load(blob);
  const long = img.naturalHeight / img.naturalWidth; // ein einzelner Handy-Bildschirm hat höchstens 2,4
  URL.revokeObjectURL(url);
  const n = long > 2.7 ? Math.min(8, Math.ceil(long / 2)) : 1;
  const edge = n > 1 ? 80 / long : 0; // gut eine Zeile Text
  return Promise.all(Array.from({ length: n }, (_, k) => shrink(blob, max, n > 1 ? [(k * 1000) / n - edge, 0, ((k + 1) * 1000) / n + edge, 1000] : null)));
}

// Auf höchstens max Pixel an der langen Seite verkleinern; crop = Ausschnitt in 0–1000 [ymin, xmin, ymax, xmax]
// rotate: 90, 180 oder 270 Grad im Uhrzeigersinn (schräg fotografierte Rezeptkarten)
export async function shrink(blob, max = 1600, crop = null, q = 0.85, rotate = 0) {
  const { img, url } = await load(blob);
  try {
    const W = img.naturalWidth;
    const H = img.naturalHeight;
    let sx = 0; let sy = 0; let sw = W; let sh = H;
    if (crop) {
      const [y0, x0, y1, x1] = crop.map((v) => Math.min(1000, Math.max(0, v)) / 1000);
      sx = Math.round(x0 * W); sy = Math.round(y0 * H);
      sw = Math.max(1, Math.round((x1 - x0) * W)); sh = Math.max(1, Math.round((y1 - y0) * H));
    }
    const k = Math.min(1, max / Math.max(sw, sh));
    const c = document.createElement('canvas');
    const dw = Math.round(sw * k);
    const dh = Math.round(sh * k);
    const turn = [90, 180, 270].includes(rotate) ? rotate : 0;
    c.width = turn % 180 ? dh : dw;
    c.height = turn % 180 ? dw : dh;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
    return await toBlob(c, q);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Hauchdünne Linien ganz außen (manche TikToks haben links und rechts 1 bis 3 weiße Pixel):
// das Bild ohne sie, in 0–1000 [ymin, xmin, ymax, xmax]
function rimOf(img) {
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  const N = 160;
  // Streifen von 10 Pixeln an einer Seite; Rückgabe: so viele Pixel gehören zur Linie
  const deep = (x, y, sw, sh) => {
    const flat = sh === 10;
    const c = document.createElement('canvas');
    c.width = flat ? N : 10;
    c.height = flat ? 10 : N;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, x, y, sw, sh, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height).data;
    // Die i-te Linie vom Bildrand aus, als Helligkeiten
    const line = (i) => Array.from({ length: N }, (_, n) => { const k = x || y ? 9 - i : i; const o = (flat ? k * N + n : n * 10 + k) * 4; return 0.3 * d[o] + 0.59 * d[o + 1] + 0.11 * d[o + 2]; });
    let end = 0;
    for (let i = 0; i < 7; i += 1) {
      const row = line(i);
      const next = line(i + 2);
      const mid = [...row].sort((p, q) => p - q)[N / 2];
      const plain = row.filter((v) => Math.abs(v - mid) <= 12).length >= N * 0.86; // einfarbig
      const lighter = row.filter((v, n) => v - next[n] > 12).length; // heller oder dunkler als das Bild daneben
      const darker = row.filter((v, n) => next[n] - v > 12).length;
      const step = Math.max(lighter, darker);
      if (step >= N * 0.85 || (plain && step >= N * 0.4)) end = i + 2;
      else if (!plain) break;
    }
    return end;
  };
  return [deep(0, 0, W, 10) / H, deep(0, 0, 10, H) / W, 1 - deep(0, H - 10, W, 10) / H, 1 - deep(W - 10, 0, 10, H) / W].map((v) => v * 1000);
}
// Größe und ein grober Fingerabdruck (16 × 16 Helligkeiten), um gleiche Bilder in verschiedenen Größen zu erkennen
export async function info(blob) {
  const { img, url } = await load(blob);
  try {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 16;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, 16, 16);
    const d = ctx.getImageData(0, 0, 16, 16).data;
    const print = Array.from({ length: 256 }, (_, i) => 0.3 * d[i * 4] + 0.59 * d[i * 4 + 1] + 0.11 * d[i * 4 + 2]);
    // Überall gleich: leer oder beschädigt. Manche Seiten liefern Fotos, die der Browser nur schwarz zeichnet
    if (Math.max(...print) - Math.min(...print) < 2) throw new Error('Das Foto ist leer.');
    return { w: img.naturalWidth, h: img.naturalHeight, print, rim: rimOf(img) };
  } finally {
    URL.revokeObjectURL(url);
  }
}
// Mittlerer Helligkeitsunterschied zweier Fingerabdrücke: unter 6 ist es dasselbe Bild
export const unlike = (a, b) => a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length;

// Einfarbige Balken und Zierstreifen am Bildrand (Kinobalken, Senderleiste), je als Box in 0–1000.
// Ein Balken ist völlig gleichfarbig und endet an einer geraden Kante über die ganze Breite. Ein heller Tisch
// oder Hintergrund, der bis zum Rand reicht, hat keine solche Kante und zählt deshalb nicht.
export async function bars(blob) {
  const { img, url } = await load(blob);
  try {
    const k = Math.min(1, 640 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * k));
    const h = Math.max(1, Math.round(img.naturalHeight * k));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    const d = ctx.getImageData(0, 0, w, h).data;
    // Eine Reihe quer zum Balken: n Punkte ab start, je step weiter
    const plain = (start, step, n) => {
      const mid = [0, 1, 2].map((ch) => Array.from({ length: n }, (_, i) => d[(start + i * step) * 4 + ch]).sort((p, q) => p - q)[n >> 1]);
      let same = 0;
      for (let i = 0; i < n; i += 1) { const o = (start + i * step) * 4; if (Math.max(Math.abs(d[o] - mid[0]), Math.abs(d[o + 1] - mid[1]), Math.abs(d[o + 2] - mid[2])) <= 6) same += 1; }
      return same >= n * 0.86;
    };
    const jump = (from, to, step, n) => {
      let far = 0;
      for (let i = 0; i < n; i += 1) { const o = (from + i * step) * 4; const q = (to + i * step) * 4; if (Math.max(Math.abs(d[o] - d[q]), Math.abs(d[o + 1] - d[q + 1]), Math.abs(d[o + 2] - d[q + 2])) > 20) far += 1; }
      return far >= n * 0.5;
    };
    // Vom Rand nach innen, solange die Reihen einfarbig sind: Die letzte Kante über die ganze Breite ist das
    // Ende des Balkens. line(i) ist die i-te Reihe, size ihre Anzahl
    const depth = (line, step, n, size) => {
      let end = 0;
      for (let i = 1; i < size * 0.4 && (plain(line(i), step, n) || plain(line(i - 1), step, n)); i += 1) {
        if (jump(line(i - 1), line(i + 2), step, n)) end = i + 2;
      }
      return end / size;
    };
    const top = depth((i) => i * w, 1, w, h);
    const bottom = depth((i) => (h - 1 - i) * w, 1, w, h);
    const left = depth((i) => i, w, h, w);
    const right = depth((i) => w - 1 - i, w, h, w);
    return [
      top && [0, 0, top, 1], bottom && [1 - bottom, 0, 1, 1], left && [0, 0, 1, left], right && [0, 1 - right, 1, 1],
    ].filter(Boolean).map((b) => b.map((v) => Math.round(v * 1000)));
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Ausschnitt eines Videobilds wie ein Foto entwickeln: flaue Bilder bekommen Schwarz und Weiß zurück,
// dunkle werden heller, die Farben etwas kräftiger. Gute Bilder bleiben fast unverändert.
export async function develop(blob, max, crop = null, q = 0.93) {
  const { img, url } = await load(blob);
  try {
    const W = img.naturalWidth;
    const H = img.naturalHeight;
    const [y0, x0, y1, x1] = (crop || [0, 0, 1000, 1000]).map((v) => Math.min(1000, Math.max(0, v)) / 1000);
    const sw = Math.max(1, Math.round((x1 - x0) * W));
    const sh = Math.max(1, Math.round((y1 - y0) * H));
    const k = Math.min(1, max / Math.max(sw, sh));
    const c = document.createElement('canvas');
    c.width = Math.round(sw * k);
    c.height = Math.round(sh * k);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, Math.round(x0 * W), Math.round(y0 * H), sw, sh, 0, 0, c.width, c.height);
    const pic = ctx.getImageData(0, 0, c.width, c.height);
    const d = pic.data;
    const count = new Uint32Array(256);
    let n = 0;
    let colour = 0;
    for (let i = 0; i < d.length; i += 4 * 7) {
      const hi = Math.max(d[i], d[i + 1], d[i + 2]);
      count[Math.round(0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2])] += 1;
      colour += hi ? (hi - Math.min(d[i], d[i + 1], d[i + 2])) / hi : 0;
      n += 1;
    }
    const at = (part) => { let sum = 0; for (let v = 0; v < 256; v += 1) { sum += count[v]; if (sum >= n * part) return v; } return 255; };
    const black = Math.min(24, at(0.004) * 0.7);
    const white = 255 - Math.min(40, (255 - at(0.996)) * 0.75);
    const mid = Math.max(0.02, (at(0.5) - black) / (white - black));
    const gamma = mid < 0.42 ? Math.max(0.78, Math.log(0.42) / Math.log(mid)) : 1;
    const more = colour / n < 0.55 ? 1.07 : 1.02;
    const curve = new Float32Array(256);
    for (let v = 0; v < 256; v += 1) curve[v] = 255 * (Math.min(1, Math.max(0, (v - black) / (white - black))) ** gamma);
    for (let i = 0; i < d.length; i += 4) {
      const r = curve[d[i]]; const g = curve[d[i + 1]]; const b = curve[d[i + 2]];
      const l = 0.3 * r + 0.59 * g + 0.11 * b;
      d[i] = l + (r - l) * more; d[i + 1] = l + (g - l) * more; d[i + 2] = l + (b - l) * more;
    }
    ctx.putImageData(pic, 0, 0);
    return await toBlob(c, q);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Ein Ausschnitt taugt als Bild, wenn er nicht winzig ist
export const usableBox = (b) => Array.isArray(b) && b.length === 4 && (b[2] - b[0]) > 120 && (b[3] - b[1]) > 120;

// Blob-Adressen für die Anzeige, eine je Foto
const urls = new Map();
export function urlFor(id, blob) {
  if (!blob) return '';
  const hit = urls.get(id);
  if (hit?.blob === blob) return hit.url;
  if (hit) URL.revokeObjectURL(hit.url);
  const url = URL.createObjectURL(blob);
  urls.set(id, { blob, url });
  return url;
}
export function forget(id) {
  const hit = urls.get(id);
  if (hit) { URL.revokeObjectURL(hit.url); urls.delete(id); }
}

export const toDataUrl = (blob) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(blob); });
export const fromDataUrl = async (d) => (await fetch(d)).blob();

// Ein Bild vom fertigen Gericht aus dem Video ziehen (standardmäßig nahe Ende, meist Bestshot)
export function videoFrame(blob, ratio = 0.82, max = 1400, q = 0.85) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    let done = false;
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { v.removeAttribute('src'); v.load(); } catch { /* egal */ }
      URL.revokeObjectURL(url);
      resolve(res);
    };
    const timer = setTimeout(() => finish(null), 8000);
    v.muted = true;
    v.playsInline = true;
    v.preload = 'metadata';
    v.onerror = () => finish(null);
    v.onloadedmetadata = () => {
      const dur = v.duration;
      const target = Number.isFinite(dur) && dur > 1 ? Math.min(dur - 0.15, Math.max(0.5, dur * ratio)) : 0.2;
      try { v.currentTime = target; } catch { finish(null); }
    };
    v.onseeked = async () => {
      try {
        const W = v.videoWidth;
        const H = v.videoHeight;
        if (!W || !H) { finish(null); return; }
        const k = Math.min(1, max / Math.max(W, H));
        const c = document.createElement('canvas');
        c.width = Math.round(W * k);
        c.height = Math.round(H * k);
        c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
        finish(await toBlob(c, q));
      } catch { finish(null); }
    };
    v.src = url;
  });
}

// Mehrere Standbilder aus einem Video (in voller Auflösung), z. B. damit die KI das schönste
// Bild des fertigen Gerichts aussucht. Liefert nur die Bilder, die sich lesen ließen.
export function videoFrames(blob, ratios = [0.35, 0.55, 0.75, 0.88, 0.97], max = 2400, q = 0.93) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement('video');
    const out = [];
    let i = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { v.removeAttribute('src'); v.load(); } catch { /* egal */ }
      URL.revokeObjectURL(url);
      resolve(out);
    };
    const timer = setTimeout(finish, 20000);
    const seekNext = () => {
      if (i >= ratios.length) { finish(); return; }
      const dur = v.duration;
      const target = Number.isFinite(dur) && dur > 1 ? Math.min(dur - 0.15, Math.max(0.3, dur * ratios[i])) : 0.2;
      try { v.currentTime = target; } catch { finish(); }
    };
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.onerror = finish;
    v.onloadedmetadata = seekNext;
    v.onseeked = async () => {
      try {
        const W = v.videoWidth;
        const H = v.videoHeight;
        if (W && H) {
          const k = Math.min(1, max / Math.max(W, H));
          const c = document.createElement('canvas');
          c.width = Math.round(W * k);
          c.height = Math.round(H * k);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
          const b = await toBlob(c, q);
          if (b) out.push(b);
        }
      } catch { /* dieses Bild auslassen */ }
      i += 1;
      seekNext();
    };
    v.src = url;
  });
}
