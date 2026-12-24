// Cloudflare Worker für Cultor Culina: liest öffentliche TikTok-Rezept-Beiträge (Foto & Video)
// sowie deren Gerichtsfoto mit sauberem CORS aus — 0 € im kostenlosen Cloudflare-Tarif.

const ALLOWED_ORIGINS = [
  /^https:\/\/schollini\.github\.io$/i,
  /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i,
];
const TIKTOK_HOST = /(?:^|\.)tiktok\.com$/i;
const IMG_HOST = /(?:^|\.)(?:tiktokcdn(?:-[a-z]+)?\.com|tiktokv\.com|ibyteimg\.com)$/i;
const MAX_HTML_BYTES = 3 * 1024 * 1024;
// So meldet TikTok gelöschte Beiträge (10204) und private Beiträge oder Konten (die übrigen)
const POST_GONE = new Set([10204, 10215, 10216, 10222, 10223]);
const MAX_IMG_BYTES = 10 * 1024 * 1024;

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allow = ALLOWED_ORIGINS.some((re) => re.test(origin)) ? origin : 'https://schollini.github.io';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin',
  };
}

function json(data, request, status = 200, cache = 'no-store') {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(request),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cache,
    },
  });
}

function canonicalizeTikTokUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { return ''; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  if (!TIKTOK_HOST.test(u.hostname)) return '';
  // /@user/photo/12345 oder /@user/video/12345 → immer saubere /video/12345 URL ohne Tracking-Anhang
  const m = u.pathname.match(/^\/(@[^/]+)\/(?:photo|video)\/(\d+)/i);
  if (m) return `https://www.tiktok.com/${m[1]}/video/${m[2]}`;
  const m2 = u.pathname.match(/^\/(?:photo|video)\/(\d+)/i);
  if (m2) return `https://www.tiktok.com/video/${m2[1]}`;
  return `https://${u.hostname}${u.pathname}`;
}

// Der kostenlose Cloudflare-Tarif gibt jedem Abruf 10 ms Rechenzeit. Wer regelmäßig darüber liegt, wird mit
// Fehler 1102 abgewürgt, und in der App sieht das aus wie „kein Rezept gefunden“. Darum wird unten jedes
// Stück einer Antwort genau einmal durchsucht und nur der gebrauchte Teil ausgewertet.
async function readBytes(res, maxBytes) {
  if (!res.body) return new Uint8Array(0);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    if (total >= maxBytes) await reader.cancel();
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) { bytes.set(c, offset); offset += c.byteLength; }
  return bytes.subarray(0, maxBytes);
}

// Findet das Ende eines JSON-Objekts, auch wenn der Text in Stücken kommt: gibt die Stelle hinter der
// letzten Klammer zurück oder -1, solange das Objekt noch offen ist.
function jsonEnd() {
  let depth = 0;
  let quoted = false;
  let escaped = false;
  return (text) => {
    for (let i = 0; i < text.length; i += 1) {
      const c = text.charCodeAt(i);
      if (quoted) {
        if (escaped) escaped = false;
        else if (c === 92) escaped = true;
        else if (c === 34) quoted = false;
      } else if (c === 34) quoted = true;
      else if (c === 123) depth += 1;
      else if (c === 125) {
        depth -= 1;
        if (depth <= 0) return i + 1;
      }
    }
    return -1;
  };
}

// Liest eine Antwort nur bis zu dem JSON-Objekt hinter der Marke und gibt es zurück, sonst null.
async function readJsonAfter(res, mark, maxBytes) {
  if (!res.body) return null;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const end = jsonEnd();
  let rest = ''; // Ende des vorigen Stücks, falls die Marke genau auf der Grenze liegt
  let found = '';
  let open = false;
  let total = 0;
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read();
      if (done) return null;
      total += value.byteLength;
      let text = decoder.decode(value, { stream: true });
      if (!open) {
        text = rest + text;
        const at = text.indexOf(mark);
        if (at < 0) { rest = text.slice(1 - mark.length); continue; }
        open = true;
        text = text.slice(at + mark.length);
      }
      const stop = end(text);
      if (stop < 0) { found += text; continue; }
      await reader.cancel();
      return JSON.parse(found + text.slice(0, stop));
    }
    await reader.cancel();
    return null;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function resolveTikTokUrl(raw) {
  let clean = canonicalizeTikTokUrl(raw);
  if (!clean) return '';
  // Kurzlinks (vm.tiktok.com, vt.tiktok.com, /t/...) per leichtgewichtigem Redirect-Header auflösen (spart 1 vollen Seitenabruf)
  if (!/\/video\/\d+$/.test(clean)) {
    let cur = clean;
    for (let hop = 0; hop < 3 && !/\/video\/\d+$/.test(cur); hop += 1) {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 8000);
      try {
        const r = await fetch(cur, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: { 'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8' },
        });
        await r.body?.cancel();
        const loc = r.headers.get('location');
        if (!loc) break;
        const resolved = canonicalizeTikTokUrl(new URL(loc, cur).toString());
        if (!resolved || resolved === cur) break;
        cur = resolved;
      } catch {
        break;
      } finally {
        clearTimeout(t);
      }
    }
    clean = cur;
  }
  return clean;
}

function extractPost(detail, canonicalUrl) {
  const item = detail?.itemInfo?.itemStruct;
  if (!item) return null;
  // item.desc ist eine einzige lange Zeile. In item.contents steht derselbe Text mit seinen Zeilen, und nur
  // daran sind Zutaten, Gruppen und Schritte sicher zu trennen.
  const flat = String(item.desc || '').trim();
  const lines = (Array.isArray(item.contents) ? item.contents : [])
    .map((c) => String(c?.desc || '').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const size = (text) => text.replace(/\s+/g, '').length;
  const desc = size(lines) >= size(flat) * 0.95 ? lines : flat;
  const title = String(item.imagePost?.title || '').trim();
  const images = (item.imagePost?.images || [])
    .map((img) => img?.imageURL?.urlList?.[0] || '')
    .filter((u) => /^https:\/\//i.test(u))
    .slice(0, 8);
  // Vorschaubilder nach Qualität: zoomCover (bis 960 px), dann cover, zuletzt originCover (oft nur ~500 px)
  const zoom = item.video?.zoomCover && typeof item.video.zoomCover === 'object'
    ? Object.entries(item.video.zoomCover).sort((a, b) => Number(b[0]) - Number(a[0])).map(([, u]) => u)
    : [];
  const covers = [...zoom, item.video?.cover, item.video?.originCover, images[0]]
    .map((u) => String(u || '').trim())
    .filter((u, i, all) => /^https:\/\//i.test(u) && all.indexOf(u) === i)
    .slice(0, 5);
  const cover = covers[0] || '';
  // Verschiedene Bilder eines Videos, je Bild die Adressen von groß nach klein: das gewählte Titelbild
  // (bis 2160 px) und das Bild vom Videoanfang (540 px, oft ohne die Schrift des Titelbilds)
  const web = (list) => [...new Set(list.map((u) => String(u || '').trim()))].filter((u) => /^https:\/\//i.test(u));
  const frames = item.imagePost
    ? []
    : [web([item.video?.cover, ...zoom.slice(0, 2)]), web([item.video?.originCover])].filter((x) => x.length);
  return {
    ok: true,
    desc,
    title,
    authorName: String(item.author?.nickname || item.author?.uniqueId || '').trim(),
    authorHandle: String(item.author?.uniqueId || '').trim(),
    videoId: String(item.id || '').trim(),
    isPhoto: !!item.imagePost,
    images,
    cover,
    covers,
    frames,
    canonicalUrl,
  };
}

async function handleLookup(request, rawUrl) {
  const canonicalUrl = await resolveTikTokUrl(rawUrl);
  if (!canonicalUrl) return json({ ok: false, error: 'Ungültiger TikTok-Link.' }, request, 400);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(canonicalUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
      },
    });
    if (!res.ok) {
      return json({ ok: false, error: `TikTok antwortete mit ${res.status}.` }, request, 502);
    }
    const detail = await readJsonAfter(res, '"webapp.video-detail":', MAX_HTML_BYTES);
    const post = extractPost(detail, canonicalUrl);
    if (!post) {
      const gone = POST_GONE.has(Number(detail?.statusCode));
      return json({
        ok: false,
        error: gone ? 'Dieser TikTok-Beitrag ist gelöscht oder privat.' : 'TikTok hat für diesen Link keine Beitragsdaten geliefert.',
        gone,
        canonicalUrl,
      }, request, 404);
    }
    return json(post, request);
  } catch {
    return json({ ok: false, error: 'TikTok konnte gerade nicht erreicht werden.' }, request, 502);
  } finally {
    clearTimeout(timer);
  }
}

async function handleImage(request, rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch { return json({ ok: false, error: 'Ungültige Bild-URL.' }, request, 400); }
  const isTikTok = IMG_HOST.test(u.hostname);
  const fromApp = /^https:\/\/schollini\.github\.io$/i.test(request.headers.get('Origin') || '')
    || /^https:\/\/schollini\.github\.io\//i.test(request.headers.get('Referer') || '');
  if (u.protocol !== 'https:' || (!isTikTok && (!fromApp || BLOCKED_HOST.test(u.hostname) || !u.hostname.includes('.')))) {
    return json({ ok: false, error: 'Bild-Domain nicht erlaubt.' }, request, 403);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(u.toString(), {
      signal: controller.signal,
      headers: isTikTok ? { Referer: 'https://www.tiktok.com/' } : { 'User-Agent': BROWSER_UA, Accept: 'image/avif,image/webp,image/*,*/*;q=0.8' },
    });
    const ct = res.headers.get('content-type') || '';
    const len = Number(res.headers.get('content-length') || 0);
    if (!res.ok || !ct.startsWith('image/') || len > MAX_IMG_BYTES) {
      await res.body?.cancel();
      return json({ ok: false, error: 'Bild nicht verfügbar.' }, request, 502);
    }
    return new Response(res.body, {
      status: 200,
      headers: {
        ...corsHeaders(request),
        'Content-Type': ct,
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return json({ ok: false, error: 'Bild konnte nicht geladen werden.' }, request, 502);
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Rezept-Webseiten (Blog-Link aus einer Video-Beschreibung oder direkt eingefügt)
// Gibt NUR das ausgelesene Rezept bzw. den bereinigten Seitentext zurück, nie das rohe HTML.
const BLOCKED_HOST = /^(?:localhost|.*\.localhost|.*\.local|.*\.internal|.*\.lan|\d{1,3}(?:\.\d{1,3}){3}|\[[^\]]*\])$/i;
const BROWSER_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

// Zeichen wie &uuml; &frac12; &#8211;. Buchstaben mit Akzent setzen sich aus Buchstabe und Zeichen zusammen.
const ACCENT = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308', ring: '\u030A', cedil: '\u0327', caron: '\u030C' };
const ENTITY = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: ' ', thinsp: ' ', shy: '', zwnj: '', zwj: '',
  szlig: 'ß', aelig: 'æ', AElig: 'Æ', oelig: 'œ', OElig: 'Œ', oslash: 'ø', Oslash: 'Ø', inodot: 'ı', imath: 'ı',
  frac12: '½', frac14: '¼', frac34: '¾', frac13: '⅓', frac23: '⅔', frac15: '⅕', frac18: '⅛', frasl: '⁄', times: '×', deg: '°', ordm: 'º', ordf: 'ª',
  ndash: '–', mdash: '—', minus: '−', hellip: '…', bull: '•', middot: '·', lsquo: '‘', rsquo: '’', sbquo: '‚', ldquo: '“', rdquo: '”', bdquo: '„',
  laquo: '«', raquo: '»', lsaquo: '‹', rsaquo: '›', euro: '€', pound: '£', cent: '¢', sect: '§', copy: '©', reg: '®', trade: '™', micro: 'µ',
  rarr: '→', larr: '←', uarr: '↑', darr: '↓', check: '✓', asymp: '≈',
  plusmn: '±', sup1: '¹', sup2: '²', sup3: '³', iexcl: '¡', iquest: '¿', prime: '′', Prime: '″', ouml: 'ö',
};
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ';
const codeChar = (n) => (n >= 128 && n < 160 ? CP1252[n - 128] : n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const decodeOnce = (s) => s.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z][a-zA-Z0-9]{1,9}));/g, (all, dec, hex, name) => {
  if (dec) return codeChar(Number(dec));
  if (hex) return codeChar(parseInt(hex, 16));
  if (name in ENTITY) return ENTITY[name];
  const m = name.match(/^([a-zA-Z])(acute|grave|circ|tilde|uml|ring|cedil|caron)$/);
  return m ? (m[1] + ACCENT[m[2]]).normalize('NFC') : all;
});
// Manche Seiten verschlüsseln doppelt (&amp;nbsp;), darum im Zweifel ein zweites Mal
function decodeEntities(value) {
  const s = String(value ?? '');
  if (!s.includes('&')) return s;
  const once = decodeOnce(s);
  return once.includes('&') && /&(?:#\w{1,8}|[a-zA-Z]{2,8});/.test(once) ? decodeOnce(once) : once;
}
const squash = (s) => s.replace(/[\u200B-\u200D\u2060\uFEFF]+/g, '').replace(/\s{2,}|[^\S ]/g, ' ').trim();
const plain = (s) => squash(decodeEntities(String(s ?? '').replace(/<[^>]+>/g, ' ')));
// Ein Feld kann selbst HTML enthalten: Umbrüche, Absätze und Listenpunkte trennen die Einträge.
// Kaputte Seiten lassen vorn Reste von Tags stehen (style=“…“>), die gehören nicht zum Text.
const textLines = (value) => decodeEntities(String(value ?? '')
  .replace(/^[^<>]{0,900}\b(?:style|class|id)\s*=\s*["'“”][^<>]{0,900}>/i, '')
  .replace(/<(?:br|\/p|\/li|\/div|\/h[1-6])\b[^>]*>/gi, '\n')
  .replace(/<[^>]+>/g, ' ')).split('\n').map(squash).filter(Boolean);

// Zeichensatz einer Seite: Kopfzeile der Antwort, sonst die Angabe am Anfang der Seite, sonst UTF-8.
// Ältere russische Seiten benutzen windows-1251 und kämen sonst als Zeichensalat an.
const CP1251 = 'ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u0098™љ›њќћџ\u00a0ЎўЈ¤Ґ¦§Ё©Є«¬\u00ad®Ї°±Ііґµ¶·ё№є»јЅѕї';
function decodePage(bytes, contentType) {
  const head = String.fromCharCode(...bytes.subarray(0, 2048));
  const name = (/charset\s*=\s*["']?([\w-]+)/i.exec(contentType) || /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(head) || [])[1] || 'utf-8';
  try {
    return new TextDecoder(name).decode(bytes);
  } catch {
    if (!/1251/.test(name)) return new TextDecoder().decode(bytes);
    let out = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      out += String.fromCharCode(...bytes.subarray(i, i + 8192)).replace(/[\u0080-\u00ff]/g, (c) => {
        const n = c.charCodeAt(0);
        return n >= 192 ? String.fromCharCode(n + 848) : CP1251[n - 128];
      });
    }
    return out;
  }
}

function instructionLines(node, out = [], depth = 0) {
  if (!node || depth > 6) return out;
  if (typeof node === 'string') { out.push(...textLines(node)); return out; }
  if (Array.isArray(node)) { node.forEach((n) => instructionLines(n, out, depth + 1)); return out; }
  if (typeof node !== 'object') return out;
  const inner = node.itemListElement || node.steps;
  if (isType(node, 'HowToSection') && node.name) out.push(`## ${plain(node.name)}`);
  // Der Name allein („Schritt 1“) ist nur dann die Anweisung, wenn sonst nichts da ist
  if (node.text) out.push(...textLines(node.text));
  else if (inner) instructionLines(inner, out, depth + 1);
  else if (node.name && !isType(node, 'HowToSection')) out.push(plain(node.name));
  return out;
}

// Der Rezept-Block der Seite (schema.org). Kleine Fehler darin sind häufig: echte Zeilenumbrüche in Texten,
// ein Komma zu viel, \' statt '. Dann einmal repariert versuchen.
function parseLd(raw) {
  const s = raw.replace(/^\s*(?:\/\/\s*)?<!(?:--|\[CDATA\[)/, '').replace(/(?:\/\/\s*)?(?:-->|\]\]>)\s*;?\s*$/, '').trim();
  try { return JSON.parse(s); } catch { /* unten reparieren */ }
  try {
    return JSON.parse(s.replace(/"(?:[^"\\]|\\[\s\S])*"|,\s*(?=[}\]])/g, (m) => (m[0] === ','
      ? '' : m.replace(/\\'/g, "'").replace(/[\u0000-\u001f]+/g, ' ').replace(/\\(?!["\\/bfnrtu])/g, ''))));
  } catch { return null; }
}
const isType = (node, name) => [].concat(node?.['@type'] || []).some((t) => String(t).split(/[/:#]/).pop() === name);
function collectRecipes(node, out = [], depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8 || out.length > 20) return out;
  if (!Array.isArray(node) && isType(node, 'Recipe')) { out.push(node); return out; }
  for (const value of Object.values(node)) if (value && typeof value === 'object') collectRecipes(value, out, depth + 1);
  return out;
}
const ldIngredients = (r) => [].concat(r.recipeIngredient || r.ingredients || []).flatMap((x) => textLines(typeof x === 'object' ? x?.name : x)).slice(0, 120);

function findLdRecipe(html) {
  const found = [];
  for (let at = html.indexOf('application/ld+json'); at >= 0;) {
    const start = html.indexOf('>', at);
    const end = start < 0 ? -1 : html.indexOf('</script', start);
    if (end < 0) break;
    collectRecipes(parseLd(html.slice(start + 1, end)), found);
    at = html.indexOf('application/ld+json', end);
  }
  if (!found.length) return null;
  // Mehrere Rezept-Blöcke (Teaser weiterer Rezepte): der vollständigste zählt, bei Gleichstand der erste
  const parts = found.map((r) => ({ r, ingredients: ldIngredients(r), steps: instructionLines(r.recipeInstructions).slice(0, 80) }));
  const rank = (p) => (p.ingredients.length ? 2 : 0) + (p.steps.length ? 1 : 0);
  const { r, ingredients, steps } = parts.reduce((best, p) => (rank(p) > rank(best) ? p : best));
  // Rezeptseiten geben oft mehrere Größen an (1:1, 4:3, 16:9); alle mitgeben, die App nimmt das größte
  const imgs = [].concat(r.image || []).map((x) => (typeof x === 'string' ? x : String(x?.url || x?.contentUrl || ''))).filter((u) => /^https?:\/\//i.test(u)).slice(0, 6);
  const n = r.nutrition && typeof r.nutrition === 'object' ? r.nutrition : {};
  const list = (v) => [].concat(v || []).map(plain).filter(Boolean).join(', ').slice(0, 200);
  return {
    name: plain(r.name),
    description: plain(r.description).slice(0, 600),
    // Oft steht erst nur eine Zahl da und dann „4 Portionen“ oder „1 Springform“: Der längste Text sagt am meisten
    yield: [].concat(r.recipeYield || r.yield || []).map(plain).filter((x) => x.length < 60).sort((x, y) => y.length - x.length)[0] || '',
    prepTime: plain(r.prepTime),
    cookTime: plain(r.cookTime),
    totalTime: plain(r.totalTime),
    ingredients,
    steps,
    nutrition: Object.fromEntries(['servingSize', 'calories', 'proteinContent', 'carbohydrateContent', 'fatContent', 'fiberContent']
      .map((k) => [k, plain(n[k]).slice(0, 60)]).filter(([, v]) => v)),
    kind: [list(r.recipeCategory), list(r.recipeCuisine)].filter(Boolean).join('; '),
    image: imgs[0] || '',
    images: imgs,
  };
}

// Ältere Rezeptseiten kennzeichnen Zutaten und Schritte direkt im HTML (Microdata), etwa <li itemprop="recipeIngredient">300 g
// Mehl</li> oder <meta itemprop="recipeIngredient" content="Mehl - 300 гр">. Ergänzt den Rezept-Block, wenn ihm die Zutaten fehlen.
const withoutCopy = (list) => { const n = list.length / 2; return n && list.slice(0, n).join('\n') === list.slice(n).join('\n') ? list.slice(0, n) : list; }; // Druckfassung auf derselben Seite
function withMicrodata(html, recipe) {
  const found = { recipeingredient: [], ingredients: [], recipeinstructions: [], recipeyield: [] };
  for (let at = html.indexOf('itemprop'); at >= 0; at = html.indexOf('itemprop', at + 8)) {
    const list = found[(/^\s*=\s*["']?([a-z]+)/i.exec(html.slice(at + 8, at + 40)) || [])[1]?.toLowerCase()];
    if (!list || list.length >= 120) continue;
    TAG.lastIndex = html.lastIndexOf('<', at);
    const tag = TAG.exec(html);
    if (!tag || tag[1]) continue;
    const given = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag[0]);
    const from = TAG.lastIndex;
    let value = given ? given[1] ?? given[2] : '';
    if (!given) {
      // Bis zum passenden Ende, auch wenn gleiche Tags darin stecken
      const same = new RegExp(`<(/?)${tag[2]}\\b`, 'gi');
      same.lastIndex = from;
      for (let open = 1, m = same.exec(html); m && m.index - from < 30000; m = same.exec(html)) {
        open += m[1] ? -1 : 1;
        if (!open) { value = html.slice(from, m.index); break; }
      }
    }
    list.push(...textLines(value));
  }
  const ingredients = withoutCopy(found.recipeingredient.length ? found.recipeingredient : found.ingredients).slice(0, 120);
  if (!ingredients.length) return recipe;
  const steps = recipe?.steps.length ? recipe.steps : withoutCopy(found.recipeinstructions).slice(0, 80);
  return { name: '', description: '', prepTime: '', cookTime: '', totalTime: '', nutrition: {}, kind: '', image: '', images: [], ...recipe, yield: recipe?.yield || (found.recipeyield[0] || '').slice(0, 60), ingredients, steps };
}

// Angaben im Kopf der Seite: Vorschaubilder (og:image, twitter:image), Titel und Kurztext
function headInfo(html, base) {
  const stop = html.indexOf('</head');
  const head = html.slice(0, stop > 0 ? stop : 200000);
  const images = [];
  const info = {};
  for (const [tag] of head.matchAll(/<meta\b[^>]*>/gi)) {
    const key = (/(?:property|name)\s*=\s*["']([\w:.-]+)["']/i.exec(tag) || [])[1]?.toLowerCase();
    if (!key || !/^(?:og:|twitter:|description$)/.test(key)) continue;
    const raw = decodeEntities((/\bcontent\s*=\s*"([^"]*)"/i.exec(tag) || /\bcontent\s*=\s*'([^']*)'/i.exec(tag) || [])[1]).trim();
    if (/^(?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)$/.test(key)) {
      try {
        const u = new URL(raw, base).toString();
        if (/^https?:\/\//i.test(u) && !images.includes(u)) images.push(u);
      } catch { /* keine Adresse */ }
    } else if (raw && !info[key]) info[key] = raw;
  }
  return {
    images: images.slice(0, 3),
    title: (plain((/<title[^>]*>([\s\S]*?)<\/title>/i.exec(head) || [])[1]) || squash(info['og:title'] || '')).slice(0, 200),
    summary: (info['og:description'] || info['twitter:description'] || info.description || '').slice(0, 5000),
    link: sourceLink(html, info['og:see_also'], base),
  };
}
// Merkzettel wie Pinterest zeigen nur ein Bild und verlinken das Rezept: Adresse der eigentlichen Seite
function sourceLink(html, seeAlso, base) {
  if (!/(?:^|\.)pinterest\.[a-z.]+$/i.test(new URL(base).hostname)) return '';
  const urls = [seeAlso, ...[...html.matchAll(/"link":"(https?:[^"]{8,500})"/g)].slice(0, 20).map((m) => m[1].replace(/\\u002F|\\\//gi, '/'))];
  return urls.find((u) => /^https?:\/\/[^\s"<>]+$/i.test(u || '') && !/^https?:\/\/[^/]*(?:pinterest|pinimg)\./i.test(u)) || '';
}

// Sichtbarer Text der Seite, Zeile für Zeile. Überschriften bekommen „## “ davor: Daran erkennt die App die
// Gruppen („Für den Teig“), die im Rezept-Block der Seiten fehlen.
const NO_TEXT = new Set(['script', 'style', 'noscript', 'svg', 'iframe', 'template', 'select', 'nav', 'footer', 'video', 'audio', 'object']);
const NEW_LINE = new Set(['p', 'br', 'li', 'ul', 'ol', 'div', 'tr', 'table', 'section', 'article', 'header', 'aside', 'main', 'form', 'button', 'label', 'dl', 'dt', 'dd', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'figure', 'figcaption', 'hr', 'legend', 'caption', 'summary', 'details']);
const HEADING = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'b', 'dt', 'th', 'legend', 'caption', 'summary']);
const VISIBLE = /[^\s\u200B-\u200D\u2060\uFEFF]/;
// Ein Tag bis zum Ende; ein > in Anführungszeichen gehört noch dazu
const TAG = /<(\/?)([a-z][a-z0-9]*)(?:[^>"']*(?:"[^"]{0,5000}"[^>"']*|'[^']{0,5000}'[^>"']*)*>|[^>]*>)/iy;
// So viel sagt eine Zeile darüber, dass hier das Rezept steht
const RECIPE_WORDS = new Set(['zutaten', 'zubereitung', 'zutatenliste', 'ingredients', 'directions', 'instructions', 'method', 'preparation', 'ингредиенты', 'приготовление', 'способ', 'продукты', 'ingredienti', 'preparazione', 'procedimento', 'ingrédients', 'préparation', 'ingredientes', 'preparación', 'elaboración', 'malzemeler', 'yapılışı', 'hazırlanışı', 'składniki', 'przygotowanie']);
const WITH_UNIT = /(?:\d|[½¼¾⅓⅔⅛])\s?(?:g|kg|ml|cl|dl|l|el|tl|prisen?|zehen?|dosen?|pck|oz|cups?|tbsp|tsp|cloves?|г|кг|мл|л|шт|стакана?|зубчика?|ст|ч)(?![\p{L}\d])/iu;
const COUNTED = /^[^\p{L}\d]{0,4}(?:\d+(?:[.,/]\d+)?|[½¼¾⅓⅔⅛])\s+(?!min|std|stund|sek|hour|kcal|kommentar|comment|bewertung|review|rezept|recipe|portion|person|stern|star|мин|час)\p{L}/iu;
const DATED = /(?:19|20)\d\d\s?г(?![\p{L}\d])/iu; // „Суббота, 04 Декабря 2010 г.“ über einem Kommentar ist keine Menge
function lineWorth(line) {
  if (line.length > 160) return 0;
  if (line.length < 60 && RECIPE_WORDS.has(line.replace(/^\W*## /, '').toLowerCase().split(/[\s:(]/, 1)[0])) return 5;
  return WITH_UNIT.test(line) && !DATED.test(line) ? 3 : COUNTED.test(line) ? 1 : 0;
}

// Lange Seiten: Gesucht ist die dichteste Stelle mit Mengen, also die Zutatenliste. Davor kommt etwas Vorlauf
// mit (Portionen, Zeiten), dahinter der Rest bis zur Obergrenze. Was weit hinter dem Rezept steht (Teaser,
// Kommentare), wird gar nicht erst gelesen.
const LIST_SIZE = 2500;
function pageText(html, max) {
  const lines = [];
  const worth = [];
  let total = 0;
  let best = { score: 0, from: 0, at: 0 };
  let first = 0; // erste Zeile des Fensters, das gerade betrachtet wird
  let size = 0;
  let score = 0;
  const add = (text) => {
    lines.push(text);
    worth.push(lineWorth(text));
    total += text.length + 1;
    size += text.length + 1;
    score += worth[worth.length - 1];
    for (; size > LIST_SIZE && first < lines.length - 1; first += 1) { size -= lines[first].length + 1; score -= worth[first]; }
    if (score > best.score) best = { score, from: first, at: total };
  };
  const enough = () => total > 90000 || (best.score > 15 && total - best.at > max);

  let line = '';
  let beside = ''; // Text der Zeile, der nicht in einer Überschrift steht
  let heading = false; // Zeile enthält Text aus einer Überschrift
  let bold = 0; // so viele Überschriften sind gerade offen
  const flush = () => {
    if (VISIBLE.test(line)) {
      const text = squash(decodeEntities(line));
      if ((text.length > 1 || /[½¼¾⅓⅔⅛]/.test(text)) && lines[lines.length - 1] !== text) {
        add(heading && text.length < 120 && !/[\p{L}\p{N}]/u.test(beside) ? `## ${text}` : text);
      }
    }
    line = '';
    beside = '';
    heading = false;
  };
  for (let i = Math.max(0, html.indexOf('<body')); i < html.length && !enough();) {
    const lt = html.indexOf('<', i);
    if (lt !== i) {
      const text = html.slice(i, lt < 0 ? html.length : lt);
      line += text;
      if (bold > 0) heading = heading || VISIBLE.test(text); else beside += text;
      if (lt < 0) break;
    }
    TAG.lastIndex = lt;
    const tag = TAG.exec(html);
    if (!tag) {
      if (html.startsWith('<!', lt)) i = html.indexOf('>', html.startsWith('<!--', lt) ? html.indexOf('-->', lt) : lt) + 1 || html.length;
      else { line += '<'; i = lt + 1; }
      continue;
    }
    i = TAG.lastIndex;
    const name = tag[2].toLowerCase();
    if (NO_TEXT.has(name)) {
      const close = tag[1] || html[i - 2] === '/' ? -1 : html.indexOf(`</${tag[2]}`, i);
      if (close >= 0) i = html.indexOf('>', close) + 1 || html.length;
      line += ' ';
      continue;
    }
    if (NEW_LINE.has(name)) flush();
    else if (name !== 'sup' && name !== 'sub') line += ' '; // <span>300</span><span>g</span> nicht zusammenkleben
    if (HEADING.has(name)) bold = Math.max(0, bold + (tag[1] ? -1 : 1));
  }
  flush();
  if (total <= max) return lines.join('\n');
  let { from } = best;
  while (from < lines.length - 1 && !worth[from] && best.score) from += 1;
  for (let room = max * 0.2; from > 0 && room > lines[from - 1].length; from -= 1) room -= lines[from - 1].length + 1;
  return lines.slice(from).join('\n').slice(0, max);
}

async function handlePage(request, rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch { return json({ ok: false, error: 'Ungültiger Link.' }, request, 400); }
  if (!/^https?:$/.test(u.protocol) || BLOCKED_HOST.test(u.hostname) || !u.hostname.includes('.')) {
    return json({ ok: false, error: 'Diese Adresse ist nicht erlaubt.' }, request, 403);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(u.toString(), {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': BROWSER_UA,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'de-DE,de;q=0.9,en;q=0.8',
      },
    });
    if (res.url && BLOCKED_HOST.test(new URL(res.url).hostname)) {
      await res.body?.cancel();
      return json({ ok: false, error: 'Diese Adresse ist nicht erlaubt.' }, request, 403);
    }
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !/html|xml/i.test(ct)) {
      await res.body?.cancel();
      return json({ ok: false, error: `Die Seite antwortete mit ${res.status}.`, status: res.status }, request, 502);
    }
    const html = decodePage(await readBytes(res, MAX_HTML_BYTES), ct);
    const base = res.url || u.toString();
    const block = findLdRecipe(html);
    const recipe = block?.ingredients.length ? block : withMicrodata(html, block);
    // Der Text der Seite kommt immer mit: Er ergänzt, was dem Rezept-Block fehlt (Gruppen, Schritte, Tipps)
    const complete = recipe?.ingredients.length && recipe.steps.length;
    return json({ ok: true, url: base, recipe, text: pageText(html, complete ? 9000 : 15000), ...headInfo(html, base) }, request);
  } catch {
    return json({ ok: false, error: 'Die Seite konnte nicht geladen werden.' }, request, 502);
  } finally {
    clearTimeout(timer);
  }
}

// ---------- YouTube: Titel, Beschreibung und Länge eines Videos (für den schnellen Weg ohne Video-Anschauen)
function ytFromPlayer(j) {
  const vd = j?.videoDetails;
  if (!vd?.title) return null;
  return {
    title: String(vd.title || ''),
    desc: String(vd.shortDescription || ''),
    lengthSeconds: Number(vd.lengthSeconds || 0),
    author: String(vd.author || ''),
  };
}
// Offizielle YouTube Data API (10.000 Abrufe am Tag kostenlos). Der Schlüssel liegt als Geheimnis
// YOUTUBE_API_KEY bei Cloudflare, nie im Repository. null, wenn die Abfrage nicht klappt.
async function ytApi(path, key, signal) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/${path}`, { signal, headers: { 'X-Goog-Api-Key': key } });
  if (res.ok) return res.json();
  await res.body?.cancel();
  return null;
}
const AMOUNTS = /\d\s?(?:g|kg|ml|l|EL|TL|cups?|tbsp|tsp|oz|г|кг|мл|л|ст|ч)(?![\wа-яё])/gi;
async function ytFromApi(id, key, signal) {
  const found = await ytApi(`videos?part=snippet,contentDetails&id=${id}`, key, signal);
  const v = found?.items?.[0];
  if (!v?.snippet) return Array.isArray(found?.items) && !found.items.length ? { gone: true } : null; // YouTube kennt das Video nicht (mehr)
  const desc = String(v.snippet.description || '');
  const d = String(v.contentDetails?.duration || '').match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  // „Rezept in den Kommentaren“: Fehlen Mengen in der Beschreibung, zählt der Kommentar des Kanals selbst
  let comment = '';
  if ((desc.match(AMOUNTS) || []).length < 3) {
    try {
      const threads = await ytApi(`commentThreads?part=snippet&order=relevance&maxResults=20&textFormat=plainText&videoId=${id}`, key, signal);
      comment = (threads?.items || []).map((t) => t?.snippet?.topLevelComment?.snippet)
        .filter((c) => c?.authorChannelId?.value && c.authorChannelId.value === v.snippet.channelId)
        .map((c) => String(c.textOriginal || c.textDisplay || '')).filter((text) => (text.match(AMOUNTS) || []).length)
        .sort((x, y) => y.length - x.length)[0] || '';
    } catch { /* Kommentare aus oder nicht erreichbar */ }
  }
  return {
    title: String(v.snippet.title || ''),
    desc,
    ...(comment ? { comment: comment.slice(0, 5000) } : {}),
    lengthSeconds: d ? (Number(d[1] || 0) * 86400) + (Number(d[2] || 0) * 3600) + (Number(d[3] || 0) * 60) + Number(d[4] || 0) : 0,
    author: String(v.snippet.channelTitle || ''),
    via: 'api',
  };
}
async function handleYouTube(request, id, env) {
  if (!/^[\w-]{11}$/.test(id)) return json({ ok: false, error: 'Ungültige Video-ID.' }, request, 400);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    let info = null;
    const key = String(env?.YOUTUBE_API_KEY || '').trim();
    if (key) {
      try { info = await ytFromApi(id, key, controller.signal); } catch { /* Rückfall unten */ }
    }
    if (info?.gone) return json({ ok: false, gone: true, error: 'Dieses Video ist privat oder gelöscht.' }, request, 404);
    // Ohne Schlüssel (oder wenn die Schnittstelle ausfällt): bisheriger Weg
    if (!info) try {
      const r = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'User-Agent': BROWSER_UA, 'Accept-Language': 'de-DE,de;q=0.9' },
        body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: '2.20251201.01.00', hl: 'de', gl: 'DE' } }, videoId: id }),
      });
      if (r.ok) info = ytFromPlayer(await r.json());
    } catch { /* Rückfall: Watch-Seite */ }
    if (!info) {
      const r = await fetch(`https://www.youtube.com/watch?v=${id}&hl=de`, {
        signal: controller.signal,
        headers: { 'User-Agent': BROWSER_UA, 'Accept-Language': 'de-DE,de;q=0.9', Cookie: 'SOCS=CAI; CONSENT=YES+1' },
      });
      info = ytFromPlayer(await readJsonAfter(r, 'ytInitialPlayerResponse =', MAX_HTML_BYTES));
    }
    if (!info) {
      return json({ ok: false, error: 'YouTube hat keine Videodaten geliefert.' }, request, 404);
    }
    return json({ ok: true, id, ...info }, request);
  } catch {
    return json({ ok: false, error: 'YouTube konnte gerade nicht erreicht werden.' }, request, 502);
  } finally {
    clearTimeout(timer);
  }
}

// ---------- Titelbild aufbereiten: Bild-KI bei Cloudflare (Workers AI, 10.000 „Neuronen“ am Tag kostenlos,
// ein Bild braucht gut 100). Der Dienst nimmt nur feste Aufgaben an, keine freien Anweisungen, sonst nutzen
// Fremde ihn als Gratis-KI. Gespeichert wird hier nichts.
const PAINT_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const PAINT_SIDES = [1024, 768, 512]; // Kantenlänge des fertigen Bilds, immer quadratisch
const MAX_PAINT_BYTES = 900 * 1024; // alle Vorlagen zusammen; sie sind höchstens 512 px groß
const foodWords = (s, max) => String(s || '').replace(/[^\p{L}\p{N}\s,'&()-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const WHOLE = 'The whole dish is completely visible in the center of the picture, the empty table surrounds it on all sides.';
// Schräg von oben: Man sieht das Essen gut, das Gericht sitzt mittig und dahinter bleibt kaum Platz für Störendes
const VIEW = [
  'The camera looks down at the food from above at an angle, so that the table fills most of the picture. Only at the very top there may be a narrow strip of empty, softly blurred kitchen background in calm colors.',
  'The camera looks down at the food from above at an angle. The empty table fills the whole picture around the dish, nothing else and nobody is visible.',
];
const LOOK = 'Realistic food photography, natural light, sharp focus on the food.';
// putzen: das Foto bleibt, nur Störendes verschwindet · anrichten: Essen, das jemand hochhält, liegt danach
// auf einem Teller · neu: Bild nur nach dem Rezept, wenn es gar keine brauchbare Vorlage gibt
function paintPrompt(task, dish, extra, second) {
  const view = VIEW[second ? 1 : 0];
  if (task === 'neu') return `Professional food photo of ${dish}.${extra ? ` Main ingredients: ${extra}.` : ''} The finished dish is served in whatever fits it best, a simple plate, bowl, baking dish or drinking glass, and stands on a wooden table. ${view} ${WHOLE} ${LOOK}`;
  if (task === 'anrichten') return `Professional food photo of ${dish}. Use the food from the reference photo: same ingredients, same colors, same crust and sauce. It is now a full, generous serving on a simple plate or in a bowl that stands on a wooden table; if the reference photo shows only one piece, there are several of them. Nothing is held up and nothing floats. ${view} ${WHOLE} ${LOOK}`;
  return `Edit this photo into a professional food photo of ${dish}. Remove every person completely: no face, no body, no clothing, no arms, no hands, no fingers. Remove all captions, subtitles, numbers, stickers, logos, icons and app buttons. Keep the food exactly as it is: same dish, same shape, same ingredients, same colors, same plate, bowl, pan or glass. Zoom out: the dish takes up only about 60 percent of the picture width. ${view} ${WHOLE} Keep the original table and the original light. ${LOOK}`;
}

// Tageskontingent aufgebraucht (die App nimmt dann ein anderes Bild)
const usedUp = (ex) => /neurons|allocation|\b4006\b|\b3036\b/i.test(String(ex?.message || ex));
async function paint(env, prompt, images, seed, side) {
  for (let turn = 1; ; turn += 1) {
    const form = new FormData();
    form.append('prompt', prompt);
    form.append('width', String(side));
    form.append('height', String(side));
    form.append('seed', String(seed));
    images.forEach((b, i) => form.append(`input_image_${i}`, b, `bild${i}.jpg`));
    const packed = new Response(form);
    try {
      const out = await env.AI.run(PAINT_MODEL, { multipart: { body: packed.body, contentType: packed.headers.get('content-type') } });
      if (!out?.image) throw new Error('kein Bild');
      return Uint8Array.from(atob(out.image), (c) => c.charCodeAt(0));
    } catch (ex) {
      // Kurz überlastet: einmal gleich noch einmal
      if (turn > 1 || usedUp(ex)) throw ex;
    }
  }
}

async function handlePaint(request, env) {
  if (!ALLOWED_ORIGINS.some((re) => re.test(request.headers.get('Origin') || ''))) return json({ ok: false, error: 'Nicht erlaubt.' }, request, 403);
  if (!env?.AI) return json({ ok: false, error: 'Die Bild-KI ist nicht eingerichtet.' }, request, 503);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_PAINT_BYTES) return json({ ok: false, error: 'Das Bild ist zu groß.' }, request, 413);
  let form;
  try { form = await request.formData(); } catch { return json({ ok: false, error: 'Ungültige Anfrage.' }, request, 400); }
  const task = ['anrichten', 'neu'].includes(form.get('aufgabe')) ? form.get('aufgabe') : 'putzen';
  const dish = foodWords(form.get('gericht'), 120);
  const images = task === 'neu' ? [] : form.getAll('bild').filter((b) => b && typeof b !== 'string' && b.size).slice(0, 1);
  if (!dish || (task !== 'neu' && !images.length)) return json({ ok: false, error: 'Es fehlen Angaben zum Gericht.' }, request, 400);
  if (images.reduce((n, b) => n + b.size, 0) > MAX_PAINT_BYTES) return json({ ok: false, error: 'Das Bild ist zu groß.' }, request, 413);
  const attempt = Math.min(99, Math.max(1, Math.round(Number(form.get('versuch')) || 1)));
  const side = PAINT_SIDES.find((x) => x === Number(form.get('seite'))) || PAINT_SIDES[0];
  try {
    const bytes = await paint(env, paintPrompt(task, dish, foodWords(form.get('zutaten'), 200), attempt % 2 === 0), images, attempt * 7, side);
    return new Response(bytes, { status: 200, headers: { ...corsHeaders(request), 'Content-Type': bytes[0] === 0x89 ? 'image/png' : 'image/jpeg', 'Cache-Control': 'no-store' } });
  } catch (ex) {
    const used = usedUp(ex);
    return json({ ok: false, error: used ? 'Das kostenlose Tageskontingent der Bild-KI ist aufgebraucht.' : 'Die Bild-KI hat nicht geantwortet.', used }, request, used ? 429 : 502);
  }
}

// Mengenbegrenzung je Internet-Adresse und Minute, damit fremde Programme die kostenlosen Kontingente
// nicht leeren. Ein Import braucht nur eine Handvoll Abrufe. Ohne die Bindung (Tests) gibt es keine Grenze.
async function tooMany(request, limiter) {
  if (!limiter) return false;
  try {
    const { success } = await limiter.limit({ key: request.headers.get('CF-Connecting-IP') || 'unbekannt' });
    return !success;
  } catch { return false; } // Zähler gestört: lieber durchlassen als den Import lahmlegen
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }
    const url = new URL(request.url);
    if (request.method === 'POST' && url.pathname === '/bild') {
      if (await tooMany(request, env?.LIMIT_KI)) return json({ ok: false, error: 'Zu viele Anfragen. Bitte in einer Minute noch einmal versuchen.' }, request, 429);
      return handlePaint(request, env);
    }
    if (request.method !== 'GET') {
      return json({ ok: false, error: 'Nur GET erlaubt.' }, request, 405);
    }
    const target = url.searchParams.get('url') || '';
    // Bilder dürfen öfter (ein Import lädt mehrere), Nachschlagen (YouTube, TikTok, Seiten) seltener
    const limiter = url.pathname === '/img' ? env?.LIMIT_BILDER : (target || url.pathname === '/yt') ? env?.LIMIT_IMPORT : null;
    if (await tooMany(request, limiter)) return json({ ok: false, error: 'Zu viele Anfragen. Bitte in einer Minute noch einmal versuchen.' }, request, 429);
    if (url.pathname === '/img') return handleImage(request, target);
    if (url.pathname === '/page') return handlePage(request, target);
    if (url.pathname === '/yt') return handleYouTube(request, url.searchParams.get('id') || '', env);
    if (!target) return json({ ok: true, service: 'culina-tiktok' }, request, 200, 'public, max-age=60');
    return handleLookup(request, target);
  },
};
