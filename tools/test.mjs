// Alle Tests auf einmal: node tools/test.mjs
// Was die Test-Datenbank von Firebase braucht, läuft nur, wenn sie auf diesem PC gestartet ist.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const run = (args) => spawnSync(process.execPath, args, { stdio: 'inherit', cwd: path.resolve(dir, '..') }).status;
const ergebnis = [];

// Braucht die Firebase-Testwerkzeuge (Ordner .testwerkzeuge neben der App) und Java ab Version 21
function datenbankTests() {
  const mods = path.resolve(dir, '../../.testwerkzeuge/node_modules');
  const cli = path.join(mods, 'firebase-tools/lib/bin/firebase.js');
  if (!fs.existsSync(cli)) return 3;
  const javas = [process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin'), path.join(os.homedir(), 'curseforge/minecraft/Install/java/Jre_21/bin')].filter(Boolean);
  const java = javas.find((j) => fs.existsSync(path.join(j, 'java.exe')) || fs.existsSync(path.join(j, 'java')));
  const env = { ...process.env };
  if (java) { const k = Object.keys(env).find((x) => x.toUpperCase() === 'PATH') || 'PATH'; env[k] = java + path.delimiter + env[k]; }
  const befehl = `node tools/tests/datenbank.mjs "${mods}"`;
  return spawnSync(process.execPath, [cli, 'emulators:exec', '--only', 'auth,firestore', '--project', 'demo-culina', befehl], { stdio: 'inherit', cwd: path.resolve(dir, '..'), env }).status;
}
const merke = (name, code) => ergebnis.push([name, code === 0 ? 'ok' : code === 3 ? 'übersprungen' : 'FEHLER']);

merke('Berechnungen, Verschlüsselung, Teilen, Import-Dienst', run(['--test', ...fs.readdirSync(path.join(dir, 'tests')).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(dir, 'tests', f))]));
merke('TikTok-Import und Teilrezepte', run([path.join(dir, 'e10-diagnose.mjs')]));
merke('Teilrezept speichern und ergänzen', run([path.join(dir, 'tests', 'teilrezept-browser.mjs')]));
merke('Android-Teilen-Menü', run([path.join(dir, 'tests', 'teilen-menue-browser.mjs')]));
merke('Speichern, Sicherung und Wiederherstellen im Browser', run([path.join(dir, 'tests', 'sicherung-browser.mjs')]));
merke('Angriffstest: fremder Code in allen Textfeldern', run([path.join(dir, 'tests', 'fremdtext-browser.mjs')]));
merke('Rezept selbst schreiben und Kochmodus', run([path.join(dir, 'tests', 'kochen-browser.mjs')]));
merke('Zufallsrezept', run([path.join(dir, 'tests', 'zufall-browser.mjs')]));
merke('Eingelesenes Rezept: Mengenbereiche, Tipps, Bearbeiten, Einkaufsliste', run([path.join(dir, 'tests', 'anzeige-browser.mjs')]));
merke('Fotos und Links speichern, wenn die KI nicht antwortet', run([path.join(dir, 'tests', 'fotos-browser.mjs')]));
merke('Titelbild: vom Link bis zum fertigen Bild', run([path.join(dir, 'tests', 'titelbild-browser.mjs'), 'import']) || run([path.join(dir, 'tests', 'titelbild-browser.mjs'), 'auswahl']));
merke('Einführungs-Rundgang zeigt auf die echten Knöpfe', run([path.join(dir, 'tests', 'rundgang-browser.mjs')]));
merke('Zugriffsregeln, Anmeldung, Cloud-Sicherung, Freunde', datenbankTests());

console.log('\n' + ergebnis.map(([n, s]) => `${s.padEnd(13)} ${n}`).join('\n'));
process.exit(ergebnis.some(([, s]) => s === 'FEHLER') ? 1 : 0);
