// Eingeblendete Schrift aus einem Bild entfernen, ganz auf dem Gerät (ohne KI-Bildmodell, 0 €):
// Die Buchstaben werden markiert und aus ähnlichen Stellen der Umgebung neu zusammengesetzt
// (Verfahren „PatchMatch“, erst grob, dann fein). Für kleine Schrift auf Essen gut, für große nicht.
const HALF = 3; // halbe Kantenlänge eines Flickens in Pixeln
const MARGIN = 120; // so viel Umgebung dient als Vorlage
const MAX_SHARE = 0.08; // mehr als 8 % des Bildes werden nicht neu gemalt

// boxes: [ymin, xmin, ymax, xmax] 0–1000. left = true: Schrift blieb stehen (zu groß)
export async function removeText(blob, boxes, q = 0.93) {
  if (!boxes?.length) return { blob, left: false };
  const bm = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bm.width; c.height = bm.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bm, 0, 0);
  bm.close?.();
  const data = ctx.getImageData(0, 0, c.width, c.height);
  const mask = textMask(data, boxes);
  let n = 0;
  for (let i = 0; i < mask.length; i += 1) n += mask[i];
  if (!n) return { blob, left: false };
  if (n > mask.length * MAX_SHARE) return { blob, left: true };
  await fill(data.data, mask, c.width, c.height);
  ctx.putImageData(data, 0, 0);
  const out = await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('Das Foto konnte nicht verarbeitet werden.'))), 'image/jpeg', q));
  return { blob: out, left: false };
}

// Welche Pixel gehören zur Schrift? Meist weiße Buchstaben mit dunklem Rand: helle Pixel in der
// Box, leicht verbreitert. Findet sich kaum Helles (farbige Schrift, Sticker), die ganze Box.
function textMask({ data, width: W, height: H }, boxes) {
  const mask = new Uint8Array(W * H);
  for (const box of boxes) {
    const [a, b, d, e] = box.map((v) => Math.min(1000, Math.max(0, v)) / 1000);
    const bw = (e - b) * W; const bh = (d - a) * H;
    if (bw < 2 || bh < 2) continue;
    const grow = Math.max(3, Math.min(Math.round(Math.min(bw, bh) * 0.15), Math.round(W * 0.016)));
    const x0 = Math.max(0, Math.floor(b * W) - grow); const x1 = Math.min(W, Math.ceil(e * W) + grow);
    const y0 = Math.max(0, Math.floor(a * H) - grow); const y1 = Math.min(H, Math.ceil(d * H) + grow);
    const hits = [];
    for (let y = y0; y < y1; y += 1) {
      for (let x = x0; x < x1; x += 1) {
        const i = (y * W + x) * 4;
        const lo = Math.min(data[i], data[i + 1], data[i + 2]);
        if (lo > 205 && Math.max(data[i], data[i + 1], data[i + 2]) - lo < 40) hits.push(x, y);
      }
    }
    if (hits.length / 2 < bw * bh * 0.08) {
      for (let y = y0; y < y1; y += 1) mask.fill(1, y * W + x0, y * W + x1);
      continue;
    }
    for (let k = 0; k < hits.length; k += 2) {
      for (let dy = -grow; dy <= grow; dy += 1) {
        const y = hits[k + 1] + dy;
        if (y < 0 || y >= H) continue;
        const r = Math.floor(Math.sqrt(grow * grow - dy * dy));
        mask.fill(1, y * W + Math.max(0, hits[k] - r), y * W + Math.min(W, hits[k] + r + 1));
      }
    }
  }
  return mask;
}

// Nur der Bereich um die Schrift wird bearbeitet
async function fill(px, mask, W, H) {
  let x0 = W; let y0 = H; let x1 = 0; let y1 = 0;
  for (let i = 0; i < mask.length; i += 1) {
    if (!mask[i]) continue;
    const x = i % W; const y = (i - x) / W;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  x0 = Math.max(0, x0 - MARGIN); y0 = Math.max(0, y0 - MARGIN); x1 = Math.min(W, x1 + MARGIN + 1); y1 = Math.min(H, y1 + MARGIN + 1);
  const w = x1 - x0; const h = y1 - y0;
  const base = { w, h, rgb: new Float32Array(w * h * 3), hole: new Uint8Array(w * h) };
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const a = (y + y0) * W + x + x0;
      base.hole[y * w + x] = mask[a];
      for (let k = 0; k < 3; k += 1) base.rgb[(y * w + x) * 3 + k] = px[a * 4 + k];
    }
  }
  const levels = [base];
  while (levels.length < 4 && Math.min(levels.at(-1).w, levels.at(-1).h) > 60) levels.push(half(levels.at(-1)));
  let coarse = null;
  for (let l = levels.length - 1; l >= 0; l -= 1) {
    coarse = solve(levels[l], coarse, l === 0 ? 3 : 6);
    // Zwischendurch der Oberfläche Luft lassen
    await new Promise((ok) => setTimeout(ok));
  }
  for (let i = 0; i < w * h; i += 1) {
    if (!base.hole[i]) continue;
    const a = ((Math.floor(i / w) + y0) * W + (i % w) + x0) * 4;
    for (let k = 0; k < 3; k += 1) px[a + k] = base.rgb[i * 3 + k];
  }
}

function half({ w, h, rgb, hole }) {
  const nw = Math.ceil(w / 2); const nh = Math.ceil(h / 2);
  const out = { w: nw, h: nh, rgb: new Float32Array(nw * nh * 3), hole: new Uint8Array(nw * nh) };
  for (let y = 0; y < nh; y += 1) {
    for (let x = 0; x < nw; x += 1) {
      const sum = [0, 0, 0]; let n = 0;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const i = Math.min(h - 1, 2 * y + dy) * w + Math.min(w - 1, 2 * x + dx);
        if (hole[i]) continue;
        for (let k = 0; k < 3; k += 1) sum[k] += rgb[i * 3 + k];
        n += 1;
      }
      if (!n) out.hole[y * nw + x] = 1;
      else for (let k = 0; k < 3; k += 1) out.rgb[(y * nw + x) * 3 + k] = sum[k] / n;
    }
  }
  return out;
}

// Eine Stufe: für jeden Flicken am Loch den ähnlichsten heilen Flicken suchen, dann mitteln
function solve(img, coarse, rounds) {
  const { w, h, rgb, hole } = img;
  const good = new Uint8Array(w * h); // Flickenmitte taugt als Vorlage (kein Loch darin)
  const goals = []; // Flicken, die das Loch berühren
  for (let y = HALF; y < h - HALF; y += 1) {
    for (let x = HALF; x < w - HALF; x += 1) {
      let touched = 0;
      for (let dy = -HALF; dy <= HALF && !touched; dy += 1) for (let dx = -HALF; dx <= HALF; dx += 1) if (hole[(y + dy) * w + x + dx]) { touched = 1; break; }
      if (touched) goals.push(y * w + x); else good[y * w + x] = 1;
    }
  }
  const sources = [];
  for (let i = 0; i < good.length; i += 1) if (good[i]) sources.push(i);
  if (!sources.length || !goals.length) return { w, h, rgb, nnf: null };

  // Feste Zufallsfolge: dasselbe Bild ergibt dasselbe Ergebnis
  let seed = 12345;
  const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
  const nnf = new Int32Array(w * h).fill(-1);
  for (const g of goals) {
    let s = -1;
    if (coarse?.nnf) {
      const x = g % w; const y = (g - x) / w;
      const c = coarse.nnf[(y >> 1) * coarse.w + (x >> 1)];
      if (c >= 0) {
        const cx = (c % coarse.w) * 2 + (x & 1); const cy = Math.floor(c / coarse.w) * 2 + (y & 1);
        if (cx < w && cy < h && good[cy * w + cx]) s = cy * w + cx;
      }
    }
    nnf[g] = s >= 0 ? s : sources[rnd(sources.length)];
  }
  // Startwerte fürs Loch: aus der gröberen Stufe, ganz grob von außen nach innen gemittelt
  if (coarse) {
    for (let i = 0; i < w * h; i += 1) {
      if (!hole[i]) continue;
      const c = (Math.floor(i / w) >> 1) * coarse.w + ((i % w) >> 1);
      for (let k = 0; k < 3; k += 1) rgb[i * 3 + k] = coarse.rgb[c * 3 + k];
    }
  } else {
    let left = [];
    const todo = hole.slice();
    for (let i = 0; i < w * h; i += 1) if (todo[i]) left.push(i);
    while (left.length) {
      const done = [];
      for (const i of left) {
        const sum = [0, 0, 0]; let n = 0;
        for (const j of [i % w ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1, i - w, i + w]) {
          if (j < 0 || j >= w * h || todo[j]) continue;
          for (let k = 0; k < 3; k += 1) sum[k] += rgb[j * 3 + k];
          n += 1;
        }
        if (n) { for (let k = 0; k < 3; k += 1) rgb[i * 3 + k] = sum[k] / n; done.push(i); }
      }
      if (!done.length) break;
      for (const i of done) todo[i] = 0;
      left = left.filter((i) => todo[i]);
    }
  }

  const dist = (g, s, max) => {
    let sum = 0;
    for (let dy = -HALF; dy <= HALF && sum < max; dy += 1) {
      let a = (g + dy * w - HALF) * 3; let b = (s + dy * w - HALF) * 3;
      for (let k = 0; k < (2 * HALF + 1) * 3; k += 1, a += 1, b += 1) { const d = rgb[a] - rgb[b]; sum += d * d; }
    }
    return sum;
  };
  const cost = new Float64Array(w * h);
  const votes = new Float32Array(w * h * 4);
  for (let round = 0; round < rounds; round += 1) {
    for (const g of goals) cost[g] = dist(g, nnf[g], Infinity);
    for (let pass = 0; pass < 4; pass += 1) {
      const step = pass % 2 ? -1 : 1;
      for (let n = 0; n < goals.length; n += 1) {
        const g = goals[step > 0 ? n : goals.length - 1 - n];
        const test = (s) => {
          if (s < 0 || s >= w * h || !good[s]) return;
          const d = dist(g, s, cost[g]);
          if (d < cost[g]) { cost[g] = d; nnf[g] = s; }
        };
        // Der Nachbar hat oft schon die richtige Stelle gefunden
        if (nnf[g - step] >= 0) test(nnf[g - step] + step);
        if (nnf[g - step * w] >= 0) test(nnf[g - step * w] + step * w);
        for (let r = Math.max(w, h); r >= 1; r >>= 1) {
          const x = (nnf[g] % w) + rnd(2 * r + 1) - r; const y = Math.floor(nnf[g] / w) + rnd(2 * r + 1) - r;
          if (x >= 0 && x < w && y >= 0 && y < h) test(y * w + x);
        }
      }
    }
    votes.fill(0);
    for (const g of goals) {
      // gut passende Flicken zählen deutlich mehr, so bleibt die Struktur scharf
      const weight = Math.exp(-cost[g] / ((2 * HALF + 1) ** 2 * 3 * 200)) + 1e-6;
      for (let dy = -HALF; dy <= HALF; dy += 1) {
        for (let dx = -HALF; dx <= HALF; dx += 1) {
          const t = g + dy * w + dx;
          if (!hole[t]) continue;
          const s = (nnf[g] + dy * w + dx) * 3;
          for (let k = 0; k < 3; k += 1) votes[t * 4 + k] += rgb[s + k] * weight;
          votes[t * 4 + 3] += weight;
        }
      }
    }
    for (let i = 0; i < w * h; i += 1) {
      if (hole[i] && votes[i * 4 + 3]) for (let k = 0; k < 3; k += 1) rgb[i * 3 + k] = votes[i * 4 + k] / votes[i * 4 + 3];
    }
  }
  return { w, h, rgb, nnf };
}
