// Barcode-Scanner (reines JS für iPhone Safari + BarcodeDetector-Schnellpfad) & Open Food Facts (0 € / 0 KI).

const L_PATTERNS = [
  [3, 2, 1, 1], // 0
  [2, 2, 2, 1], // 1
  [2, 1, 2, 2], // 2
  [1, 4, 1, 1], // 3
  [1, 1, 3, 2], // 4
  [1, 2, 3, 1], // 5
  [1, 1, 1, 4], // 6
  [1, 3, 1, 2], // 7
  [1, 2, 1, 3], // 8
  [3, 1, 1, 2], // 9
];
const G_PATTERNS = L_PATTERNS.map((p) => [p[3], p[2], p[1], p[0]]);
const FIRST_DIGIT_PARITY = [
  'LLLLLL', // 0
  'LLGLGG', // 1
  'LLGGLG', // 2
  'LLGGGL', // 3
  'LGLLGG', // 4
  'LGGLLG', // 5
  'LGGGLL', // 6
  'LGLGLG', // 7
  'LGLGGL', // 8
  'LGGLGL', // 9
];

const USER_AGENT_HEADERS = {};
const OFF_FIELDS = 'code,product_name,product_name_de,product_name_en,product_name_ru,product_name_pl,product_name_tr,brands,serving_size,serving_quantity,quantity,product_quantity,product_quantity_unit,categories_tags,image_front_small_url,nutriments';

// ---------- Prüfsumme & Normalisierung (EAN-13, EAN-8, UPC-A)
function ean13ChecksumOk(code) {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(code[i]) * (i % 2 === 0 ? 1 : 3);
  return ((10 - (sum % 10)) % 10) === Number(code[12]);
}

function ean8ChecksumOk(code) {
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += Number(code[i]) * (i % 2 === 0 ? 3 : 1);
  return ((10 - (sum % 10)) % 10) === Number(code[7]);
}

export function validateEan(raw) {
  const digits = String(raw ?? '').replace(/\D+/g, '');
  if (digits.length === 13) return ean13ChecksumOk(digits) ? digits : null;
  if (digits.length === 12) {
    const as13 = `0${digits}`;
    return ean13ChecksumOk(as13) ? as13 : null;
  }
  if (digits.length === 8) return ean8ChecksumOk(digits) ? digits : null;
  return null;
}

// ---------- Reiner JS-1D-Decoder (funktioniert auf iPhone Safari ohne BarcodeDetector)
function matchDigit(lens, patterns) {
  const total = lens[0] + lens[1] + lens[2] + lens[3];
  if (total <= 0) return { digit: -1, err: Infinity };
  const n0 = (lens[0] * 7) / total;
  const n1 = (lens[1] * 7) / total;
  const n2 = (lens[2] * 7) / total;
  const n3 = (lens[3] * 7) / total;
  let bestD = -1;
  let bestErr = Infinity;
  for (let d = 0; d < 10; d++) {
    const p = patterns[d];
    const e0 = Math.abs(n0 - p[0]);
    const e1 = Math.abs(n1 - p[1]);
    const e2 = Math.abs(n2 - p[2]);
    const e3 = Math.abs(n3 - p[3]);
    const maxSingle = Math.max(e0, e1, e2, e3);
    if (maxSingle > 0.72) continue;
    const sum = e0 + e1 + e2 + e3;
    if (sum < bestErr) { bestErr = sum; bestD = d; }
  }
  return { digit: bestD, err: bestErr };
}

function matchLeftDigit(lens) {
  const l = matchDigit(lens, L_PATTERNS);
  const g = matchDigit(lens, G_PATTERNS);
  if (l.digit < 0 && g.digit < 0) return null;
  if (l.err <= g.err) return { digit: l.digit, parity: 'L', err: l.err };
  return { digit: g.digit, parity: 'G', err: g.err };
}

function guardOk(lens, expected) {
  const expSum = expected.reduce((a, b) => a + b, 0);
  const tot = lens.reduce((a, b) => a + b, 0);
  if (tot <= 0) return false;
  for (let i = 0; i < expected.length; i++) {
    const norm = (lens[i] * expSum) / tot;
    if (Math.abs(norm - expected[i]) > 0.72) return false;
  }
  return true;
}

function decodeRuns(runs) {
  const len = runs.length;
  // EAN-13 (59 Läufe) und EAN-8 (43 Läufe) prüfen
  for (let i = 0; i <= len - 43; i++) {
    if (!runs[i].dark) continue;
    const s0 = runs[i].len;
    const s1 = runs[i + 1].len;
    const s2 = runs[i + 2].len;
    if (!guardOk([s0, s1, s2], [1, 1, 1])) continue;
    const mod = (s0 + s1 + s2) / 3;

    // 1) EAN-13 versuchen
    if (i + 59 <= len) {
      const cIdx = i + 27;
      const eIdx = i + 56;
      const center = [runs[cIdx].len, runs[cIdx + 1].len, runs[cIdx + 2].len, runs[cIdx + 3].len, runs[cIdx + 4].len];
      const end = [runs[eIdx].len, runs[eIdx + 1].len, runs[eIdx + 2].len];
      if (!runs[cIdx].dark && guardOk(center, [1, 1, 1, 1, 1]) && runs[eIdx].dark && guardOk(end, [1, 1, 1])) {
        const cMod = center.reduce((a, b) => a + b, 0) / 5;
        if (Math.abs(cMod - mod) / mod < 0.65) {
          let parityStr = '';
          let leftDigits = '';
          let ok = true;
          for (let k = 0; k < 6; k++) {
            const p = i + 3 + k * 4;
            const res = matchLeftDigit([runs[p].len, runs[p + 1].len, runs[p + 2].len, runs[p + 3].len]);
            if (!res) { ok = false; break; }
            parityStr += res.parity;
            leftDigits += res.digit;
          }
          if (ok) {
            const first = FIRST_DIGIT_PARITY.indexOf(parityStr);
            if (first >= 0) {
              let rightDigits = '';
              for (let k = 0; k < 6; k++) {
                const p = i + 32 + k * 4;
                const res = matchDigit([runs[p].len, runs[p + 1].len, runs[p + 2].len, runs[p + 3].len], L_PATTERNS);
                if (res.digit < 0) { ok = false; break; }
                rightDigits += res.digit;
              }
              if (ok) {
                const code = validateEan(`${first}${leftDigits}${rightDigits}`);
                if (code) return code;
              }
            }
          }
        }
      }
    }

    // 2) EAN-8 versuchen
    if (i + 43 <= len) {
      const cIdx = i + 19;
      const eIdx = i + 40;
      const center = [runs[cIdx].len, runs[cIdx + 1].len, runs[cIdx + 2].len, runs[cIdx + 3].len, runs[cIdx + 4].len];
      const end = [runs[eIdx].len, runs[eIdx + 1].len, runs[eIdx + 2].len];
      if (!runs[cIdx].dark && guardOk(center, [1, 1, 1, 1, 1]) && runs[eIdx].dark && guardOk(end, [1, 1, 1])) {
        let digits = '';
        let ok = true;
        for (let k = 0; k < 4; k++) {
          const p = i + 3 + k * 4;
          const res = matchDigit([runs[p].len, runs[p + 1].len, runs[p + 2].len, runs[p + 3].len], L_PATTERNS);
          if (res.digit < 0) { ok = false; break; }
          digits += res.digit;
        }
        if (ok) {
          for (let k = 0; k < 4; k++) {
            const p = i + 24 + k * 4;
            const res = matchDigit([runs[p].len, runs[p + 1].len, runs[p + 2].len, runs[p + 3].len], L_PATTERNS);
            if (res.digit < 0) { ok = false; break; }
            digits += res.digit;
          }
        }
        if (ok) {
          const code = validateEan(digits);
          if (code) return code;
        }
      }
    }
  }
  return null;
}

function buildRuns(lum, threshold) {
  const n = lum.length;
  const runs = [];
  let curDark = lum[0] < threshold;
  let curLen = 1;
  for (let x = 1; x < n; x++) {
    const isDark = lum[x] < threshold;
    if (isDark === curDark) curLen++;
    else {
      runs.push({ dark: curDark, len: curLen });
      curDark = isDark;
      curLen = 1;
    }
  }
  runs.push({ dark: curDark, len: curLen });
  return runs;
}

export function decodeScanline(lum) {
  if (!lum || lum.length < 95) return null;
  let min = 255;
  let max = 0;
  let sum = 0;
  for (let i = 0; i < lum.length; i++) {
    const v = lum[i];
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
  }
  if (max - min < 32) return null;
  const mid = (min + max) * 0.5;
  const mean = sum / lum.length;
  const thresholds = [mid, (mid + mean) * 0.5, mean * 0.92];
  for (const thr of thresholds) {
    const runs = buildRuns(lum, thr);
    if (runs.length < 43) continue;
    const hit = decodeRuns(runs);
    if (hit) return hit;
    const rev = [...runs].reverse();
    const hitRev = decodeRuns(rev);
    if (hitRev) return hitRev;
  }
  return null;
}

export function decodeImageData(imageData) {
  const { data, width, height } = imageData || {};
  if (!data || width < 95 || height < 20) return null;
  const lum = new Uint8Array(width);
  const bandRatios = [0.5, 0.44, 0.56, 0.38, 0.62, 0.32, 0.68, 0.25, 0.75, 0.20, 0.80, 0.47, 0.53];
  for (const ratio of bandRatios) {
    const y = Math.max(0, Math.min(height - 1, Math.floor(height * ratio)));
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      const i = rowOff + x * 4;
      lum[x] = Math.round(data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114);
    }
    const hit = decodeScanline(lum);
    if (hit) return hit;
  }
  return null;
}

function createDetector() {
  try {
    if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
      return new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
    }
  } catch { /* fallback to pure JS */ }
  return null;
}

export async function decodeFromBlob(blob) {
  if (!blob) return null;
  let bitmap = null;
  let imgEl = null;
  try {
    if (typeof createImageBitmap === 'function') {
      bitmap = await createImageBitmap(blob);
    }
  } catch { bitmap = null; }

  const drawSrc = bitmap || await new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const im = new Image();
    im.onload = () => { URL.revokeObjectURL(url); imgEl = im; resolve(im); };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Bild konnte nicht gelesen werden.')); };
    im.src = url;
  });

  try {
    const sw = drawSrc.width || drawSrc.naturalWidth;
    const sh = drawSrc.height || drawSrc.naturalHeight;
    if (!sw || !sh) return null;

    const detector = createDetector();
    if (detector) {
      try {
        const found = await detector.detect(drawSrc);
        for (const f of found || []) {
          const code = validateEan(f?.rawValue);
          if (code) return code;
        }
      } catch { /* try pure JS */ }
    }

    const scale = Math.min(1, 1200 / Math.max(sw, sh));
    const w = Math.max(1, Math.round(sw * scale));
    const h = Math.max(1, Math.round(sh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(drawSrc, 0, 0, w, h);
    const hit0 = decodeImageData(ctx.getImageData(0, 0, w, h));
    if (hit0) return hit0;

    // 90° gedreht testen (falls Barcode hochkant fotografiert wurde)
    const rot = document.createElement('canvas');
    rot.width = h;
    rot.height = w;
    const rctx = rot.getContext('2d', { willReadFrequently: true });
    rctx.translate(h / 2, w / 2);
    rctx.rotate(Math.PI / 2);
    rctx.drawImage(canvas, -w / 2, -h / 2);
    return decodeImageData(rctx.getImageData(0, 0, h, w));
  } finally {
    if (bitmap?.close) bitmap.close();
    if (imgEl) imgEl.src = '';
  }
}

export async function startLiveScanner(videoEl, { onCode, onError } = {}) {
  let stopped = false;
  let timer = null;
  let stream = null;
  let lastHit = '';
  let hitCount = 0;

  const stop = () => {
    stopped = true;
    if (timer) { clearTimeout(timer); timer = null; }
    if (stream) {
      stream.getTracks().forEach((tr) => { try { tr.stop(); } catch { /* egal */ } });
      stream = null;
    }
    if (videoEl) videoEl.srcObject = null;
  };

  if (!navigator.mediaDevices?.getUserMedia) {
    onError?.('no-camera');
    return { stop };
  }

  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  } catch {
    onError?.('permission');
    return { stop };
  }

  if (stopped) { stop(); return { stop }; }
  videoEl.srcObject = stream;
  videoEl.setAttribute('playsinline', '');
  videoEl.muted = true;
  try { await videoEl.play(); } catch { /* Safari autoplay fallback */ }

  const detector = createDetector();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const tick = async () => {
    if (stopped) return;
    if (videoEl.readyState >= 2 && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      let code = null;
      if (detector) {
        try {
          const found = await detector.detect(videoEl);
          for (const f of found || []) {
            const c = validateEan(f?.rawValue);
            if (c) { code = c; break; }
          }
        } catch { /* fallback below */ }
      }
      if (!code) {
        const vw = videoEl.videoWidth;
        const vh = videoEl.videoHeight;
        const scale = Math.min(1, 720 / vw);
        const w = Math.max(1, Math.round(vw * scale));
        const h = Math.max(1, Math.round(vh * scale));
        if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
        ctx.drawImage(videoEl, 0, 0, w, h);
        code = decodeImageData(ctx.getImageData(0, 0, w, h));
      }
      if (code) {
        if (code === lastHit) hitCount++;
        else { lastHit = code; hitCount = 1; }
        if (hitCount >= 2) {
          stop();
          onCode?.(code);
          return;
        }
      }
    }
    if (!stopped) timer = setTimeout(tick, 130);
  };

  timer = setTimeout(tick, 220);
  return { stop };
}

// ---------- Open Food Facts Parser & API (0 € / öffentlich / CORS: *)
const clampRound = (val, max, dec = 1) => {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const f = 10 ** dec;
  return Math.min(max, Math.round(n * f) / f);
};

// Getränk oder Essen? Die Packungsangabe zählt vor der Kategorie (Kakaopulver ist kein Getränk).
export function isLiquid(p) {
  const liquid = /\d\s*(ml|cl|dl|l|liter|litre)(?![a-zäöü])/i;
  const solid = /\d\s*(g|kg|gr|gramm)(?![a-zäöü])/i;
  const q = String(p?.quantity || '');
  if (solid.test(q)) return false;
  if (liquid.test(q)) return true;
  const unit = String(p?.product_quantity_unit || '').toLowerCase();
  if (unit) return unit === 'ml';
  const serving = String(p?.serving_size || '');
  if (solid.test(serving)) return false;
  if (liquid.test(serving)) return true;
  return (p?.categories_tags || []).includes('en:beverages');
}

// Manche Einträge haben falsche kcal. Widersprechen sie den kJ, gewinnt der Wert, der zu den Nährstoffen passt.
export function pickKcal(n) {
  const kcal = Number(n?.['energy-kcal_100g']);
  const fromKj = Number(n?.['energy-kj_100g']) / 4.184;
  if (!(fromKj > 0)) return kcal > 0 ? kcal : 0;
  if (!Number.isFinite(kcal)) return fromKj;
  if (Math.abs(kcal - fromKj) <= Math.max(5, fromKj * 0.2)) return kcal;
  const v = (k) => Math.max(0, Number(n[k]) || 0);
  const macros = 4 * v('proteins_100g') + 4 * v('carbohydrates_100g') + 9 * v('fat_100g') + 2 * v('fiber_100g') + 7 * 0.789 * v('alcohol_100g');
  return macros > 0 && Math.abs(kcal - macros) < Math.abs(fromKj - macros) ? kcal : fromKj;
}

export function parseOffProduct(p, lang = 'de') {
  if (!p || typeof p !== 'object') return null;
  const n = p.nutriments || {};
  const kcal = Math.min(1000, Math.max(0, Math.round(pickKcal(n))));
  const protein = clampRound(n.proteins_100g, 100, 1);
  const carbs = clampRound(n.carbohydrates_100g, 100, 1);
  const fat = clampRound(n.fat_100g, 100, 1);
  const fiber = clampRound(n.fiber_100g, 100, 1);

  const saltRaw = n.salt_100g ?? (Number(n.sodium_100g) > 0 ? Number(n.sodium_100g) * 2.5 : 0);
  // Open Food Facts speichert Vitamine & Mineralstoffe in _100g als GRAMM!
  const micros = {
    sugar: clampRound(n.sugars_100g, 100, 1),
    satFat: clampRound(n['saturated-fat_100g'], 100, 1),
    salt: clampRound(saltRaw, 100, 2),
    vitC: clampRound(Number(n['vitamin-c_100g']) * 1000, 1500, 1),
    vitD: clampRound(Number(n['vitamin-d_100g']) * 1e6, 100, 1),
    iron: clampRound(Number(n.iron_100g) * 1000, 60, 1),
    calcium: clampRound(Number(n.calcium_100g) * 1000, 2500, 0),
    magnesium: clampRound(Number(n.magnesium_100g) * 1000, 1000, 0),
  };
  const hasMicros = Object.values(micros).some((v) => v > 0);

  const nameCandidates = [
    p[`product_name_${lang}`],
    p.product_name_de,
    p.product_name_en,
    p.product_name,
    p.generic_name,
  ].map((s) => String(s || '').trim()).filter(Boolean);
  const name = nameCandidates[0] || '';
  if (!name) return null;

  const sq = Number(p.serving_quantity);
  const unit = isLiquid(p) ? 'ml' : 'g';
  let servingGrams = Number.isFinite(sq) && sq >= 5 && sq <= 1000 ? Math.round(sq) : 100;
  // Getränke ohne Portionsangabe: kleine Packung ganz, sonst ein großes Glas
  if (unit === 'ml' && !(sq >= 5 && sq <= 1000)) {
    const pack = Number(p.product_quantity);
    servingGrams = pack >= 5 && pack <= 500 ? Math.round(pack) : 250;
  }

  return {
    code: String(p.code || '').replace(/\D+/g, ''),
    name: name.slice(0, 140),
    brand: String(p.brands || '').split(',')[0].trim().slice(0, 60),
    image: typeof p.image_front_small_url === 'string' && p.image_front_small_url.startsWith('https://') ? p.image_front_small_url : '',
    unit,
    servingGrams,
    servingLabel: String(p.serving_size || '').trim().slice(0, 40),
    per100g: { kcal, protein, carbs, fat, fiber },
    micros: hasMicros ? micros : null,
  };
}

export function scaleProduct(prod, grams = 100) {
  const g = Math.max(1, Math.min(5000, Number(grams) || 100));
  const f = g / 100;
  const r1 = (v) => Math.round((Number(v) || 0) * f * 10) / 10;
  const r0 = (v) => Math.round((Number(v) || 0) * f);
  let micros = null;
  if (prod?.micros) {
    micros = {
      sugar: r1(prod.micros.sugar),
      satFat: r1(prod.micros.satFat),
      salt: Math.round((Number(prod.micros.salt) || 0) * f * 100) / 100,
      vitC: r1(prod.micros.vitC),
      vitD: r1(prod.micros.vitD),
      iron: r1(prod.micros.iron),
      calcium: r0(prod.micros.calcium),
      magnesium: r0(prod.micros.magnesium),
    };
  }
  return {
    grams: Math.round(g),
    kcal: Math.round((Number(prod?.per100g?.kcal) || 0) * f),
    protein: r1(prod?.per100g?.protein),
    carbs: r1(prod?.per100g?.carbs),
    fat: r1(prod?.per100g?.fat),
    fiber: r1(prod?.per100g?.fiber),
    micros,
  };
}

async function fetchJsonWithTimeout(url, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: USER_AGENT_HEADERS });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchProduct(rawCode, lang = 'de') {
  const code = validateEan(rawCode) || String(rawCode ?? '').replace(/\D+/g, '');
  if (!code || code.length < 8) return null;
  const url = `https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=${OFF_FIELDS}`;
  const data = await fetchJsonWithTimeout(url, 10000);
  if (data?.status !== 1 || !data.product) return null;
  return parseOffProduct(data.product, lang);
}

export async function searchProducts(query, lang = 'de') {
  const q = String(query ?? '').trim();
  if (q.length < 2) return [];
  const host = lang === 'en' ? 'world' : ['ru', 'pl', 'tr'].includes(lang) ? lang : 'de';
  const url = `https://${host}.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(q)}&search_simple=1&action=process&json=1&page_size=6&fields=${OFF_FIELDS}`;
  const data = await fetchJsonWithTimeout(url, 10000);
  const list = Array.isArray(data?.products) ? data.products : [];
  return list.map((p) => parseOffProduct(p, lang)).filter((x) => x && x.per100g.kcal > 0);
}
