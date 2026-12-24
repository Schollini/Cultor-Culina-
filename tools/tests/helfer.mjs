// Ersatz für den Browser-Speicher, damit die App-Module unter Node laufen
export function fakeStorage() {
  const m = new Map();
  globalThis.localStorage = {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
  };
  return m;
}

// Nachgestellte KI: Sie sieht dieselbe nummerierte Vorlage wie die echte („12| 300 g Mehl“).
// zeilen(stück): Nummern aller Zeilen, die in diesem Stück Text stehen. zeile(wort): erste Zeile, in der das Wort steht.
export function vorlage(body) {
  const text = body.contents[0].parts.map((p) => p.text || '').join('\n');
  const lines = [...text.matchAll(/^(\d+)\| (.*)$/gm)].map(([, n, t]) => ({ n: Number(n), text: t.replace(/^\d+[.)] /, '') }));
  return {
    text, lines,
    zeilen: (stueck) => lines.filter((l) => stueck.includes(l.text)).map((l) => l.n),
    zeile: (wort) => lines.find((l) => l.text.includes(wort))?.n || 0,
    nachfrage: text.includes('fehlen noch'),
  };
}
export const kiAntwort = (data) => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(data) }] } }] });
