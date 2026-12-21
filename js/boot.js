// Vor dem Laden der App aus der Adresszeile entfernen. Nur der Importdialog
// erhält diese Werte einmalig im Arbeitsspeicher, nie die Passwortseite.
if (document.currentScript?.hasAttribute('data-share-target') && location.search) {
  const url = new URL(location.href);
  const shared = new URLSearchParams();
  for (const key of new Set(url.searchParams.keys())) {
    if (!key.startsWith('share-')) continue;
    shared.set(key, url.searchParams.get(key));
    url.searchParams.delete(key);
  }
  if ([...shared.keys()].length) {
    history.replaceState(history.state, '', url.href);
    window.takeCulinaShare = () => {
      delete window.takeCulinaShare;
      return shared;
    };
  }
}

try {
  var a = localStorage.getItem('culina.appearance');
  if (a === 'light' || a === 'dark') document.documentElement.dataset.appearance = a;
} catch (e) {}
