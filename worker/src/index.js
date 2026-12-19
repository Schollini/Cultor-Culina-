// Cloudflare Worker für Cultor Culina: liest öffentliche TikTok-Rezept-Beiträge (Foto & Video)
// sowie deren Gerichtsfoto mit sauberem CORS aus — 0 € im kostenlosen Cloudflare-Tarif.

const ALLOWED_ORIGINS = [
  /^https:\/\/schollini\.github\.io$/i,
  /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i,
];
const TIKTOK_HOST = /(?:^|\.)tiktok\.com$/i;
const IMG_HOST = /(?:^|\.)(?:tiktokcdn(?:-[a-z]+)?\.com|tiktokv\.com|ibyteimg\.com)$/i;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_IMG_BYTES = 10 * 1024 * 1024;

function corsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allow = ALLOWED_ORIGINS.some((re) => re.test(origin)) ? origin : 'https://schollini.github.io';
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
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

async function readTextBounded(res, maxBytes, stopAfter = '') {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks = [];
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let total = 0;
  let scanned = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
        await reader.cancel();
        break;
      }
      chunks.push(value);
      if (stopAfter) {
        scanned += decoder.decode(value, { stream: true });
        const idx = scanned.indexOf(stopAfter);
        if (idx >= 0) {
          const endScript = scanned.indexOf('</script>', idx);
          if (endScript >= 0) {
            await reader.cancel();
            return scanned.slice(0, endScript + 9);
          }
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
  if (stopAfter) return scanned + decoder.decode();
  const merged = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(merged);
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

function extractPost(html, canonicalUrl) {
  const m = html.match(/id="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  let data;
  try { data = JSON.parse(m[1]); } catch { return null; }
  const scope = data?.['__DEFAULT_SCOPE__'] || {};
  const item = scope?.['webapp.video-detail']?.itemInfo?.itemStruct;
  if (!item) return null;
  const contentDesc = Array.isArray(item.contents)
    ? item.contents.map((c) => String(c?.desc || '').trim()).filter(Boolean).join('\n')
    : '';
  const desc = String(item.desc || contentDesc || '').trim();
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
      console.error(JSON.stringify({ event: 'tiktok_lookup_http', status: res.status, canonicalUrl }));
      return json({ ok: false, error: `TikTok antwortete mit ${res.status}.` }, request, 502);
    }
    const html = await readTextBounded(res, MAX_HTML_BYTES, '__UNIVERSAL_DATA_FOR_REHYDRATION__');
    const post = extractPost(html, canonicalUrl);
    if (!post) {
      console.log(JSON.stringify({ event: 'tiktok_lookup_empty', canonicalUrl, htmlLen: html.length }));
      return json({ ok: false, error: 'TikTok hat für diesen Link keine Beitragsdaten geliefert.', canonicalUrl }, request, 404);
    }
    console.log(JSON.stringify({
      event: 'tiktok_lookup_ok',
      isPhoto: post.isPhoto,
      descLen: post.desc.length,
      imgCount: post.images.length,
    }));
    return json(post, request, 200, 'public, max-age=300');
  } catch (ex) {
    console.error(JSON.stringify({ event: 'tiktok_lookup_err', message: String(ex?.message || ex) }));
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
        'Cache-Control': 'public, max-age=3600',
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

const decodeEntities = (s) => String(s || '')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#039;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const plain = (s) => decodeEntities(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

function instructionLines(node, out = []) {
  if (!node) return out;
  if (typeof node === 'string') { const t = plain(node); if (t) out.push(t); return out; }
  if (Array.isArray(node)) { node.forEach((n) => instructionLines(n, out)); return out; }
  if (typeof node === 'object') {
    const type = [].concat(node['@type'] || []);
    if (type.includes('HowToSection')) {
      if (node.name) out.push(`## ${plain(node.name)}`);
      instructionLines(node.itemListElement, out);
    } else if (node.text || node.name) {
      out.push(plain(node.text || node.name));
    } else if (node.itemListElement) {
      instructionLines(node.itemListElement, out);
    }
  }
  return out;
}

function findLdRecipe(html) {
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  const found = [];
  const walk = (o) => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (!o || typeof o !== 'object') return;
    if (o['@graph']) walk(o['@graph']);
    if ([].concat(o['@type'] || []).includes('Recipe')) found.push(o);
    if (o.mainEntity) walk(o.mainEntity);
  };
  for (const m of html.matchAll(re)) {
    try { walk(JSON.parse(m[1].trim())); } catch { /* kaputtes JSON überspringen */ }
  }
  const r = found.find((x) => Array.isArray(x.recipeIngredient) && x.recipeIngredient.length) || found[0];
  if (!r) return null;
  // Rezeptseiten geben oft mehrere Größen an (1:1, 4:3, 16:9); alle mitgeben, die App nimmt das größte
  const imgs = [].concat(r.image || []).map((x) => (typeof x === 'string' ? x : String(x?.url || x?.contentUrl || ''))).filter((u) => /^https?:\/\//i.test(u)).slice(0, 6);
  return {
    name: plain(r.name),
    description: plain(r.description).slice(0, 600),
    yield: [].concat(r.recipeYield || []).map(plain).filter(Boolean)[0] || '',
    prepTime: String(r.prepTime || ''),
    cookTime: String(r.cookTime || ''),
    totalTime: String(r.totalTime || ''),
    ingredients: [].concat(r.recipeIngredient || []).map(plain).filter(Boolean).slice(0, 80),
    steps: instructionLines(r.recipeInstructions).slice(0, 60),
    image: imgs[0] || '',
    images: imgs,
  };
}

function mainText(html) {
  let s = html
    .replace(/<(script|style|noscript|svg|nav|header|footer|form|iframe|aside)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');
  const main = s.match(/<(article|main)\b[\s\S]*?<\/\1>/i);
  if (main && main[0].length > 2000) s = main[0];
  s = s.replace(/<(br|\/p|\/li|\/h[1-6]|\/div|\/tr)\b[^>]*>/gi, '\n');
  return decodeEntities(s.replace(/<[^>]+>/g, ' '))
    .split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 1)
    .join('\n').slice(0, 15000);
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
      console.log(JSON.stringify({ event: 'page_http', status: res.status, host: u.hostname, ct }));
      return json({ ok: false, error: `Die Seite antwortete mit ${res.status}.`, status: res.status }, request, 502);
    }
    const html = await readTextBounded(res, 3 * 1024 * 1024);
    const recipe = findLdRecipe(html);
    const title = plain((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').slice(0, 200);
    const text = recipe?.ingredients?.length ? '' : mainText(html);
    console.log(JSON.stringify({ event: 'page_ok', host: u.hostname, ld: !!recipe, ingr: recipe?.ingredients?.length || 0, textLen: text.length }));
    return json({ ok: true, url: res.url || u.toString(), title, recipe, text }, request, 200, 'public, max-age=600');
  } catch (ex) {
    console.error(JSON.stringify({ event: 'page_err', host: u.hostname, message: String(ex?.message || ex) }));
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
async function ytFromApi(id, key, signal) {
  const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=snippet,contentDetails&id=${id}`, {
    signal,
    headers: { 'X-Goog-Api-Key': key },
  });
  if (!res.ok) {
    console.error(JSON.stringify({ event: 'yt_api_http', status: res.status, id }));
    await res.body?.cancel();
    return null;
  }
  const v = (await res.json())?.items?.[0];
  if (!v?.snippet) return null;
  const d = String(v.contentDetails?.duration || '').match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  return {
    title: String(v.snippet.title || ''),
    desc: String(v.snippet.description || ''),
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
      const html = await readTextBounded(r, 3 * 1024 * 1024, 'ytInitialPlayerResponse');
      const m = html.match(/ytInitialPlayerResponse\s*=\s*(\{[\s\S]*?\});\s*(?:var\s|<\/script>)/);
      if (m) { try { info = ytFromPlayer(JSON.parse(m[1])); } catch { /* leer */ } }
    }
    if (!info) {
      console.log(JSON.stringify({ event: 'yt_empty', id }));
      return json({ ok: false, error: 'YouTube hat keine Videodaten geliefert.' }, request, 404);
    }
    console.log(JSON.stringify({ event: 'yt_ok', id, descLen: info.desc.length, len: info.lengthSeconds }));
    return json({ ok: true, id, ...info }, request, 200, 'public, max-age=3600');
  } catch (ex) {
    console.error(JSON.stringify({ event: 'yt_err', id, message: String(ex?.message || ex) }));
    return json({ ok: false, error: 'YouTube konnte gerade nicht erreicht werden.' }, request, 502);
  } finally {
    clearTimeout(timer);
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
    if (request.method !== 'GET') {
      return json({ ok: false, error: 'Nur GET erlaubt.' }, request, 405);
    }
    const url = new URL(request.url);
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
