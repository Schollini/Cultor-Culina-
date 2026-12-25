import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeStorage } from './helfer.mjs';
import { cleanRecipeLink, extractLinkInput, facebookPost, facebookView, fetchTikTokMeta, instagramEmbeds, instagramPost, recipeFromLink, recipeLinkIn, setKey, sharedInputFromQuery, sortInput, youTubeId } from '../../js/ai.js';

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

test('Facebook: Jede Adresse eines Videos oder Beitrags führt zu der Ansicht, die seinen Text zeigt', () => {
  const reel = 'https://www.facebook.com/reel/708096667632102/';
  for (const url of [reel, 'https://m.facebook.com/torten.koch/videos/708096667632102/?extid=x', 'https://www.facebook.com/koch/videos/zutaten-f%C3%BCr-den-teig/708096667632102/', 'https://www.facebook.com/watch/?v=708096667632102',
    'https://m.facebook.com/login/?next=https%3A%2F%2Fwww.facebook.com%2Freel%2F708096667632102%2F', 'https://m.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Fkoch%2Fvideos%2F708096667632102%2F']) assert.equal(facebookView(url), reel);
  const beitrag = (url) => new URL(facebookView(url)).searchParams.get('href');
  assert.equal(beitrag('https://www.facebook.com/koch/posts/ein-langer-titel/1224838633022254/'), 'https://www.facebook.com/koch/posts/1224838633022254');
  assert.equal(beitrag('https://m.facebook.com/koch/photos/a.463551467717952/946588092747618/?type=3'), 'https://www.facebook.com/koch/photos/946588092747618');
  assert.equal(beitrag('https://www.facebook.com/koch/posts/pfbid02AbCdEf'), 'https://www.facebook.com/koch/posts/pfbid02AbCdEf');
  for (const url of ['https://www.facebook.com/photo/?fbid=341&set=a.18', 'https://m.facebook.com/story.php?story_fbid=14&id=10']) assert.equal(beitrag(url), url);
  for (const url of ['https://www.facebook.com/share/r/1AbCdEfGh/', 'https://fb.watch/abc123/', 'https://www.facebook.com/koch', 'https://example.org/reel/708096667632102/', 'kein Link']) assert.equal(facebookView(url), '');
  assert.equal(cleanRecipeLink('https://www.facebook.com/reel/708096667632102/?mibextid=x&rdid=y&share_url=z'), 'https://www.facebook.com/reel/708096667632102/');
  assert.equal(cleanRecipeLink('https://www.facebook.com/watch/?v=708096667632102&ref=sharing'), 'https://www.facebook.com/watch/?v=708096667632102');
});

test('Facebook: Unter „Folgen“ steht der Text eines Videos, in der Ansicht zum Einbetten der eines Beitrags', () => {
  const video = (text, summary) => facebookPost({ url: 'https://www.facebook.com/koch/videos/708096667632102/', text: `## Facebook\nAnmelden\nApp öffnen\nKochseite\nFolgen\n${text}\n2 Tsd.\n42\nTippen, um Stummschaltung aufzuheben\nAnmelden`, summary });
  // Der Text hat seine Umbrüche verloren, der gekürzte Anfang in der Kopfzeile der Seite hat sie noch
  assert.equal(video('Kuchen! Zutaten: Eier - 4 Stück Mehl - 350 g BACKEN BEI 180 °C', 'Kuchen!\n\nZutaten:\nEier - 4 Stück\nMe...'), 'Kuchen!\n\nZutaten:\nEier - 4 Stück\nMehl - 350 g BACKEN BEI 180 °C');
  assert.equal(video('Tippen, um den Ton einzuschalten', 'Suppe\n2 Eier'), 'Suppe\n2 Eier'); // Video ohne Text darunter
  const ohne = (summary, text = '') => facebookPost({ url: 'https://www.facebook.com/reel/708096667632102/', text, summary });
  assert.equal(ohne('REZEPT:\n1/2 Würfel Hefe\n150 ml...'), ''); // nur der Anfang
  assert.equal(ohne('Dondo recipe\n1 cup flour'), 'Dondo recipe\n1 cup flour'); // so kurz, dass alles da ist
  const beitrag = (text) => facebookPost({ url: 'https://www.facebook.com/plugins/post.php?show_text=true&href=x', text });
  assert.equal(beitrag('Backstube\nvor etwa 6 Jahren\nSchoko-Kuchen\nZutaten:\n180 g Butter ...\n4 Eier\nMehr ansehen\n35\n11'), 'Schoko-Kuchen\nZutaten:\n180 g Butter\n4 Eier');
  assert.equal(beitrag('Backstube\nvor 3 Tagen\n8 Suppen\nRezepte: https://koch.example/…/8-suppen…/\n+4\n1,2 Tsd.\nKommentieren'), '8 Suppen\nRezepte:');
  assert.equal(beitrag('Dieser Facebook-Beitrag ist nicht mehr verfügbar.\nHilfebereich'), '');
});

test('Umwege über Google, Facebook und YouTube: Der Link führt gleich zum Ziel', () => {
  const ziel = 'https://www.kochseite.example/pasta?lang=de';
  const e = encodeURIComponent(`${ziel}&utm_source=x`);
  for (const url of [`https://www.google.com/url?sa=t&url=${e}&ved=1`, `https://www.google.de/url?q=${e}`, `https://l.facebook.com/l.php?u=${e}&h=AT0`, `https://l.instagram.com/?u=${e}&e=AT0`, `https://www.youtube.com/redirect?event=video_description&q=${e}`]) assert.equal(cleanRecipeLink(url), ziel);
  assert.equal(cleanRecipeLink('https://www.google.com/amp/s/www.kochseite.example/pasta/amp/?x=1'), 'https://www.kochseite.example/pasta/amp/');
  for (const url of ['https://www.google.com/url?q=pasta', 'https://www.google.com/search?q=https%3A%2F%2Fx.example', 'https://example.org/url?q=https%3A%2F%2Fx.example']) assert.equal(cleanRecipeLink(url), url);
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

test('Von vielen Links unter einem Video führt nur einer zum Rezept', () => {
  const blog = 'https://kueche.example/2016/07/02/naan-indisches-brot/';
  assert.equal(recipeLinkIn(`Mein Kochbuch findest du hier:\n\nThalia: https://www.thalia.de/shop/home/artikeldetails/A1071531478\n\nRezept: ${blog}\n\nMusik: http://incompetech.com/music/`, 'NAAN - Indisches Brot'), blog);
  assert.equal(recipeLinkIn(`** FULL WRITTEN RECIPE: **\n${blog}\n\n** COOKBOOKS! **\nhttps://kueche.example/cookbook/`, 'Naan'), blog);
  assert.equal(recipeLinkIn('Das ganze Rezept zum Nachlesen:\nhttps://koch.example/blogs/rezepte/kartoffelgratin\n\nAlle 1.000 Rezepte zum Nachkochen:\nhttps://koch.example/blogs/rezepte', 'Kartoffelgratin'), 'https://koch.example/blogs/rezepte/kartoffelgratin');
  assert.equal(recipeLinkIn('Link zum Rezept: https://bit.ly/2y4XwLW\nSUBSCRIBE: http://bit.ly/1mk8ehM', 'Gulasch'), 'https://bit.ly/2y4XwLW');
  assert.equal(recipeLinkIn('Lecker!\nhttps://koch.example/spicy-asian-noodle-soup/', 'Spicy Noodle Soup'), 'https://koch.example/spicy-asian-noodle-soup/');
  for (const x of [
    'Lizenz: https://creativecommons.org/licenses/by/4.0/\nQuelle: http://incompetech.com/music/',
    'SUBSCRIBE: http://bit.ly/1mk8ehM\nWEBSITE: http://www.koch.example',
    '📓 Mein Kochbuch: https://buch.example/p/kochbuch-feierabend\n10 % Rabatt mit dem Code: https://messer.example?sca_ref=7894066.jhc8',
    'Группа Вконтакте - https://vk.com/recepti_eda\nМой Дзен https://zen.yandex.ru/id/5e7edab3d7d06471069d436f',
    'Buy Me A Coffee: https://www.buymeacoffee.com/nikki',
    'Hier der Link zur Umrechnungstabelle:\nhttps://backen.example/rezepte/ratgeber/backform-umrechner',
    'ganz ohne Link',
  ]) assert.equal(recipeLinkIn(x, 'Saftiger Auflauf'), '', x);
});

test('Beide Eingabefenster nehmen Link und Rezepttext an, auch einen Link ohne https://', () => {
  const rezept = 'Apfelkuchen\n200 g Mehl\n3 Eier\n1 kg Äpfel\nAlles verrühren und 40 Minuten backen.';
  // Im Link-Feld: Link zuerst, sonst das Rezept, sonst nichts
  assert.deepEqual(sortInput('Schau mal https://vm.tiktok.com/ZGd/'), { link: 'https://vm.tiktok.com/ZGd/', text: 'Schau mal' });
  assert.deepEqual(sortInput(rezept), { link: '', text: rezept });
  assert.deepEqual(sortInput('Pfannkuchen'), { link: '', text: '' });
  assert.equal(sortInput('www.chefkoch.de/rezepte/123/Apfelkuchen.html').link, 'https://www.chefkoch.de/rezepte/123/Apfelkuchen.html');
  assert.equal(sortInput('Guck mal: eda.ru/recepty/vypechka/pirog-123.').link, 'https://eda.ru/recepty/vypechka/pirog-123');
  assert.equal(sortInput('youtu.be/abcdefghijk').link, 'https://youtu.be/abcdefghijk');
  assert.equal(sortInput('200 g Mehl.Dann 3 Eier').link, '');
  assert.deepEqual(sortInput(`${rezept}\nQuelle: www.meinblog.de`), { link: '', text: `${rezept}\nQuelle: www.meinblog.de` });
  // Im Text-Feld: Das Rezept zuerst, sein Link ist die Quelle, Werbung nicht
  assert.deepEqual(sortInput('Das Rezept müssen wir unbedingt mal zusammen ausprobieren, sieht super aus! https://vm.tiktok.com/ZGd/', { textFirst: true }).link, 'https://vm.tiktok.com/ZGd/');
  assert.deepEqual(sortInput(`${rezept}\nhttps://www.chefkoch.de/rezepte/123/Apfelkuchen.html`, { textFirst: true }), { link: '', text: `${rezept}\nhttps://www.chefkoch.de/rezepte/123/Apfelkuchen.html`, source: 'https://www.chefkoch.de/rezepte/123/Apfelkuchen.html' });
  assert.equal(sortInput(`${rezept}\nMehl: https://amzn.to/xyz`, { textFirst: true }).source, undefined);
  assert.deepEqual(sortInput('Pfannkuchen', { textFirst: true }), { link: '', text: 'Pfannkuchen' });
  // Eine Merkliste aus lauter Links: jeder zählt einmal
  assert.deepEqual(sortInput('1. https://a.de/x?utm_source=y\n2. https://b.de/y\n3) https://a.de/x').links, ['https://a.de/x', 'https://b.de/y']);
  assert.equal(sortInput('Schau https://a.de/x und https://b.de/y').links, undefined);
});
