// Alle Tests auf einmal: node tools/test.mjs
// Was die Test-Datenbank von Firebase braucht, läuft nur, wenn sie auf diesem PC gestartet ist.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const run = (args) => spawnSync(process.execPath, args, { stdio: 'inherit', cwd: path.resolve(dir, '..') }).status;
const ergebnis = [];
const merke = (name, code) => ergebnis.push([name, code === 0 ? 'ok' : code === 3 ? 'übersprungen' : 'FEHLER']);

merke('Berechnungen, Verschlüsselung, Teilen, Import-Dienst', run(['--test', ...fs.readdirSync(path.join(dir, 'tests')).filter((f) => f.endsWith('.test.mjs')).map((f) => path.join(dir, 'tests', f))]));
merke('Speichern, Sicherung und Wiederherstellen im Browser', run([path.join(dir, 'tests', 'sicherung-browser.mjs')]));
const datenbank = await fetch('http://127.0.0.1:8085/').then(() => true, () => false);
merke('Zugriffsregeln der Datenbank', datenbank ? run([path.join(dir, 'rules-test.mjs')]) : 3);

console.log('\n' + ergebnis.map(([n, s]) => `${s.padEnd(13)} ${n}`).join('\n'));
process.exit(ergebnis.some(([, s]) => s === 'FEHLER') ? 1 : 0);
