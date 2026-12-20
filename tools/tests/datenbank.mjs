// Läuft innerhalb der Firebase-Test-Umgebung auf diesem PC (siehe tools/test.mjs):
// erst die Zugriffsregeln, dann Anmeldung, Cloud-Sicherung und Freunde mit mehreren Test-Handys.
import { spawn, spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tools = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(tools, '..');
const mods = process.argv[2];
const run = (args) => spawnSync(process.execPath, args, { stdio: 'inherit', cwd: root }).status;

console.log('\n--- Zugriffsregeln');
const regeln = run([path.join(tools, 'rules-test.mjs')]);

console.log('\n--- Anmeldung, Cloud-Sicherung, Freunde');
// Der Test beginnt mit der alten App (0.17.0, ohne Konto) und aktualisiert sie
const hole = (stand) => {
  const ordner = fs.mkdtempSync(path.join(os.tmpdir(), 'culina-alt-'));
  execFileSync('git', ['archive', '-o', path.join(ordner, 'alt.tar'), stand], { cwd: root });
  execFileSync('tar', ['-xf', 'alt.tar'], { cwd: ordner });
  return ordner;
};
const alt = hole('6cdf725');
const offen = hole('03efaf9'); // 0.19.7: letzte Version mit unverschlüsselter Freundesliste im Konto
const server = spawn(process.execPath, [path.join(tools, 'test-server.mjs'), root], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((ok, no) => { server.stdout.once('data', ok); server.once('exit', no); });
let konto = 1;
try { konto = run([path.join(tools, 'account-test.mjs'), mods, alt, offen]); } finally { server.kill(); for (const o of [alt, offen]) fs.rmSync(o, { recursive: true, force: true }); }

process.exit(regeln || konto ? 1 : 0);
