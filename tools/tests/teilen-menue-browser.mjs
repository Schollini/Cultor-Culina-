// Android-Teilen-Menü: Geteilter Link öffnet das Link-Fenster, die Adresszeile wird danach sauber
import { starte } from './browser.mjs';
const { handy, ok, fehler, ende } = await starte();
try {
  const p = await handy();
  p.setDefaultTimeout(7000);
  const basis = p.url().split('?')[0];
  await p.goto(`${basis}?share-title=Pasta&share-text=${encodeURIComponent('Schau mal https://youtu.be/abcdefghijk?si=geheim&t=5')}`);
  await p.locator('input[name="u"]').waitFor();
  const wert = await p.inputValue('input[name="u"]');
  ok('Link-Fenster mit geteiltem Text offen', wert.includes('youtu.be/abcdefghijk'), wert);
  ok('Adresszeile ohne geteilte Daten', !p.url().includes('share-'), p.url());
  const m = await (await p.request.get(`${basis}manifest.webmanifest`)).json();
  ok('Manifest hat share_target (GET, title/text/url)', m.share_target?.method === 'GET' && m.share_target.params.url === 'share-url');
  await p.goto(basis);
  await p.waitForTimeout(500);
  ok('Normaler Start ohne Link-Fenster', (await p.locator('input[name="u"]').count()) === 0);
  ok('Keine Skriptfehler', fehler.length === 0, fehler.join('; '));
} finally { await ende(); }
