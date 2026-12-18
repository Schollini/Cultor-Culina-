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
export async function shrink(blob, max = 1600, crop = null, q = 0.85) {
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
    c.width = Math.round(sw * k);
    c.height = Math.round(sh * k);
    c.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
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
