try {
  var a = localStorage.getItem('culina.appearance');
  if (a === 'light' || a === 'dark') document.documentElement.dataset.appearance = a;
} catch (e) {}
