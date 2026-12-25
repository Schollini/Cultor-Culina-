import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeStorage } from './helfer.mjs';
import { cleanRecipeLink, extractLinkInput, fetchTikTokMeta, instagramEmbeds, instagramPost, recipeFromLink, setKey, sharedInputFromQuery, youTubeId } from '../../js/ai.js';

test('YouTube-Teilen-Kennungen gehen verloren, Video-ID, Startzeit und Playlist bleiben', () => {
  const { url, extraText } = extractLinkInput('Probier das https://youtu.be/abcdefghijk?si=test&t=24');
  assert.equal(extraText, 'Probier das');
  assert.equal(url, 'https://youtu.be/abcdefghijk?t=24');
  assert.equal(youTubeId(url), 'abcdefghijk');
  assert.equal(
    cleanRecipeLink('https://m.youtube.com/watch?pp=test&v=abcdefghijk&feature=shared&list=PLdemo&sI=test#kapitel'),
    'https://m.youtube.com/watch?v=abcdefghijk&list=PLdemo#kapitel',
  );
});

test('Instagram- und TikTok-Teilen-Kennungen werden auf ihren Plattformen entfernt', () => {
  assert.equal(cleanRecipeLink('https://www.instagram.com/reel/ABC/?igsh=test'), 'https://www.instagram.com/reel/ABC/');
  assert.equal(cleanRecipeLink('https://www.instagram.com/p/ABC/?img_index=2&igsh=x&hl=de'), 'https://www.instagram.com/p/ABC/');
  assert.equal(
    cleanRecipeLink('https://www.tiktok.com/@koch/photo/123?is_from_webapp=1&sender_device=pc&web_id=7777&lang=de'),
    'https://www.tiktok.com/@koch/photo/123?lang=de',
  );
  assert.equal(cleanRecipeLink('https://vm.tiktok.com/Zdemo/?_r=1&_t=test&share_link_id=test'), 'https://vm.tiktok.com/Zdemo/');
});

test('Plattformparameter auf fremden Domains sowie Kodierung und Fragmente bleiben erhalten', () => {
  const url = 'https://youtube.com.example.org/kochen?feature=ofen&si=x&pp=x&igsh=x&sender_device=x&web_id=x&is_from_webapp=x&portionen=4&name=A%20B&name=C+D#zutaten';
  assert.equal(cleanRecipeLink(url), url);
  assert.equal(cleanRecipeLink(url.replace('?feature=', '?utm_source=social&feature=')), url);
  assert.equal(cleanRecipeLink('https://example.org/@instagram.com/reel?igsh=x'), 'https://example.org/@instagram.com/reel?igsh=x');
});

test('Signierte Links bleiben in ihrer Originalschreibweise erhalten', () => {
  for (const signature of ['signature', 'sig', 'X-Amz-Signature', 'X-Goog-Signature', '%73ig']) {
    const url = `https://www.tiktok.com/@koch/video/123?web_id=7&utm_source=a&${signature}=sig%2b#original`;
    assert.equal(cleanRecipeLink(url), url);
  }
});

test('TikTok-Metadatenabruf übergibt und liefert bereinigte URLs', async (t) => {
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    requests.push(new URL(url));
    return Response.json({ ok: true, canonicalUrl: 'https://www.tiktok.com/@koch/video/123?web_id=7777&lang=de' });
  });
  const meta = await fetchTikTokMeta('https://vm.tiktok.com/Zdemo/?is_from_webapp=1&sender_device=pc');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].searchParams.get('url'), 'https://vm.tiktok.com/Zdemo/');
  assert.equal(meta.canonicalUrl, 'https://www.tiktok.com/@koch/video/123?lang=de');
});

test('Teilen-Kennungen erreichen weder Worker noch Gemini', async (t) => {
  fakeStorage();
  setKey('lokaler-testschluessel');
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    requests.push({ url: new URL(url), body: opts.body });
    if (requests.length === 1) return Response.json({ ok: false, error: 'Die Seite antwortete mit 403.', status: 403 });
    return Response.json({ candidates: [{ content: { parts: [{ text: '{"isRecipe":false}' }] } }] });
  });
  const cleanUrl = 'https://www.kochseite.example/pasta?lang=de';
  await recipeFromLink(cleanUrl + '&fbclid=test');
  assert.equal(requests.length, 2);
  assert.equal(requests[0].url.pathname, '/page');
  assert.equal(requests[0].url.searchParams.get('url'), cleanUrl);
  assert.equal(requests[1].url.hostname, 'generativelanguage.googleapis.com');
  const prompt = JSON.parse(requests[1].body).contents[0].parts[0].text;
  assert.ok(prompt.includes(cleanUrl));
  assert.ok(!prompt.includes('fbclid='));
});

test('Instagram: Aus jeder Adresse eines Beitrags wird die Ansicht zum Einbetten, Profile und Teilen-Links haben keine', () => {
  const reel = ['https://www.instagram.com/reel/DCmdaw8CM78/embed/captioned/', 'https://www.instagram.com/p/DCmdaw8CM78/embed/captioned/'];
  assert.deepEqual(instagramEmbeds('https://www.instagram.com/reel/DCmdaw8CM78/?igsh=abc'), reel);
  assert.deepEqual(instagramEmbeds('https://instagram.com/koch.name/reels/DCmdaw8CM78'), reel);
  assert.deepEqual(instagramEmbeds('https://www.instagram.com/p/DCmdaw8CM78/?img_index=2'), [...reel].reverse());
  for (const url of ['https://www.instagram.com/koch.name/', 'https://www.instagram.com/share/reel/BAabcdefgh', 'https://example.org/reel/DCmdaw8CM78/', 'kein Link']) assert.deepEqual(instagramEmbeds(url), []);
});

test('Instagram: Vom Text der Ansicht bleibt nur, was unter dem Beitrag steht', () => {
  const kopf = 'koch.name\nOriginal-Audio\nProfil ansehen\nkoch.name\n2.158 Beiträge · 60K Follower\nMehr auf Instagram ansehen\nGefällt mir Kommentieren Teilen Speichern\nGefällt 31.128 Mal';
  assert.deepEqual(instagramPost(`${kopf}\nkoch.name\nSchoko Krüstchen\n150g Zucker\n2 Eier\nAlle 667 Kommentare ansehen\nKommentieren … Instagram`), { desc: 'Schoko Krüstchen\n150g Zucker\n2 Eier' });
  assert.deepEqual(instagramPost(`${kopf.replace(/koch\.name/g, 'koch.name Verifiziert')}\nkoch.name\nSuppe\nKommentieren … Instagram`), { desc: 'Suppe' });
  assert.deepEqual(instagramPost(`${kopf}\nKommentieren … Instagram`), { desc: '' });
  assert.deepEqual(instagramPost('koch.name und firma\nView profile\nkoch.name\n3,392 posts · 107K followers\nView more on Instagram\n115 likes\nkoch.name\nPotatoes\nView all 5 comments\nAdd a comment... Instagram'), { desc: 'Potatoes' });
  assert.deepEqual(instagramPost('Instagram\nEntweder funktioniert der Link für dieses Foto oder Video nicht oder der Beitrag wurde entfernt.\nZu Instagram'), { gone: true });
});

test('Android-Teilen-Menü: Adressen werden bereits im Link-Feld bereinigt', () => {
  assert.equal(sharedInputFromQuery(''), '');
  assert.equal(sharedInputFromQuery('?share-text=Lecker%20https%3A%2F%2Fvm.tiktok.com%2FZdemo%2F'), 'https://vm.tiktok.com/Zdemo/ Lecker');
  assert.equal(sharedInputFromQuery('?share-title=Pasta&share-url=https%3A%2F%2Fyoutu.be%2Fabcdefghijk%3Fsi%3Dx'), 'https://youtu.be/abcdefghijk');
  assert.equal(sharedInputFromQuery('?share-text=nur%20Text&share-title=Titel'), 'Titel nur Text');
  const { url } = extractLinkInput(sharedInputFromQuery('?share-url=https%3A%2F%2Fyoutu.be%2Fabcdefghijk%3Fsi%3Dx%26t%3D5'));
  assert.equal(url, 'https://youtu.be/abcdefghijk?t=5');
});

const share = params => sharedInputFromQuery(new URLSearchParams(params));

test('Android: explizite Adresse gewinnt, keine fremden oder doppelten Links im Begleittext', () => {
  const url = 'https://rezept.invalid/1';
  const shared = share({
    'share-text': 'Siehe https://shop.invalid/p 200 g Mehl ' + url + '?utm_source=abc',
    'share-url': url + '?utm_campaign=test',
  });
  assert.equal(shared, url + ' Siehe 200 g Mehl');
  assert.deepEqual(extractLinkInput(shared), { url, extraText: 'Siehe 200 g Mehl' });
  assert.equal(share({ 'share-text': url, 'share-url': url }), url);
});

test('Android: bei ungültiger oder fehlender Adresse zuerst Text, sonst Titel verwenden', () => {
  const url = 'https://rezept.invalid/2';
  for (const value of ['', 'kein Link', 'ftp://test.invalid/', 'http://', 'https://test.invalid/ noch Text', 'https://nutzer@test.invalid']) {
    assert.equal(share({ 'share-url': value, 'share-text': 'Hier ' + url + '. https://shop.invalid' }), url + ' Hier');
  }
  assert.equal(share({ 'share-title': url, 'share-text': 'Ein Rezept' }), url + ' Ein Rezept');
  assert.equal(share({ 'share-url': 'kaputt' }), '');
});
