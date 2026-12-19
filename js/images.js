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
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((turn * Math.PI) / 180);
    ctx.drawImage(img, sx, sy, sw, sh, -dw / 2, -dh / 2, dw, dh);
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
