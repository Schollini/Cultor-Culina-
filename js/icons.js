// Linien-Symbole (24×24), passend zur Schrift
const svg = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const icon = {
  book: svg('<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>'),
  cart: svg('<path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.4-1.1L21 8H6.2"/><circle cx="10" cy="20.5" r="1.2"/><circle cx="17" cy="20.5" r="1.2"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  camera: svg('<path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.5"/>'),
  video: svg('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>'),
  link: svg('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1"/>'),
  text: svg('<path d="M5 6h14M5 11h14M5 16h9"/>'),
  dice: svg('<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  minus: svg('<path d="M5 12h14"/>'),
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  close: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  people: svg('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0"/><path d="M16 5.2a3 3 0 0 1 0 5.6M17.5 19a5.5 5.5 0 0 0-2.4-4.5"/>'),
  chef: svg('<path d="M7 18h10v3H7z"/><path d="M7 18v-4.2A4 4 0 0 1 8.3 6a4 4 0 0 1 7.4 0A4 4 0 0 1 17 13.8V18"/>'),
  trash: svg('<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13"/>'),
  rotate: svg('<path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 5v6h-6"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>'),
  share: svg('<path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>'),
  image: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/>'),
  sparkle: svg('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/>'),
  external: svg('<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>'),
  download: svg('<path d="M12 3v12M8 11l4 4 4-4"/><path d="M5 17v3h14v-3"/>'),
  upload: svg('<path d="M12 15V3M8 7l4-4 4 4"/><path d="M5 17v3h14v-3"/>'),
  info: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8h.01"/>'),
  pot: svg('<path d="M4 10h16v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/><path d="M2 10h20M9 6c0-1 1-1 1-2M14 6c0-1 1-1 1-2"/>'),
  shelf: svg('<path d="M4 19.5V5a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 9 5v14.5M10 19.5V7a1.5 1.5 0 0 1 1.5-1.5h2A1.5 1.5 0 0 1 15 7v12.5M16 19.5l1.8-13a1.5 1.5 0 0 1 1.7-1.3l1.5.2a1.5 1.5 0 0 1 1.3 1.7L20.5 19.5"/><path d="M2.5 20h19"/>'),
  bookOpen: svg('<path d="M2 6.5A2.5 2.5 0 0 1 4.5 4H12v16H4.5A2.5 2.5 0 0 0 2 22.5zM22 6.5A2.5 2.5 0 0 0 19.5 4H12v16h7.5a2.5 2.5 0 0 1 2.5 2.5z"/>'),
  next: svg('<path d="M9 5l7 7-7 7"/>'),
  filter: svg('<path d="M4 6h16M7 12h10M10 18h4"/>'),
  globe: svg('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18"/>'),
  sort: svg('<path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5"/>'),
  chevronDown: svg('<path d="M6 9l6 6 6-6"/>'),
  shield: svg('<path d="M12 3l7 3v5c0 4.8-3 8.8-7 10-4-1.2-7-5.2-7-10V6l7-3z"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.4 6.4 0 0 0 10.5 10.5z"/>'),
  monitor: svg('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  target: svg('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>'),
  flame: svg('<path d="M12 3c2.5 3.2 6 6.2 6 10.5a6 6 0 0 1-12 0c0-2.1 1-4.1 2.4-5.7.2 1.7 1.1 2.7 2.2 3-.4-2.7.2-5.4 1.4-7.8z"/>'),
  barcode: svg('<path d="M3 5v14M6.5 5v14M9.5 5v14M13 5v14M16 5v14M19.5 5v14M21 5v14" stroke-width="1.6"/>'),
  drop: svg('<path d="M12 3.2s-6.2 6.8-6.2 11a6.2 6.2 0 0 0 12.4 0c0-4.2-6.2-11-6.2-11z"/>'),
  chart: svg('<path d="M4 19h16M7 19v-6M12 19V6M17 19v-9"/>'),
};

export function flagSvg(id) {
  if (id === 'de') {
    return '<svg class="flag-ico" viewBox="0 0 24 17" aria-hidden="true"><rect width="24" height="5.67" fill="#181818"/><rect y="5.67" width="24" height="5.67" fill="#DD2E2E"/><rect y="11.33" width="24" height="5.67" fill="#FFCE00"/></svg>';
  }
  if (id === 'en') {
    return '<svg class="flag-ico" viewBox="0 0 24 17" aria-hidden="true"><rect width="24" height="17" fill="#012169"/><path d="M0 0L24 17M24 0L0 17" stroke="#FFF" stroke-width="3.2"/><path d="M0 0L24 17M24 0L0 17" stroke="#C8102E" stroke-width="1.6"/><path d="M12 0V17M0 8.5H24" stroke="#FFF" stroke-width="5"/><path d="M12 0V17M0 8.5H24" stroke="#C8102E" stroke-width="2.8"/></svg>';
  }
  if (id === 'ru') {
    return '<svg class="flag-ico" viewBox="0 0 24 17" aria-hidden="true"><rect width="24" height="5.67" fill="#FFFFFF"/><rect y="5.67" width="24" height="5.67" fill="#0039A6"/><rect y="11.33" width="24" height="5.67" fill="#D52B1E"/></svg>';
  }
  if (id === 'pl') {
    return '<svg class="flag-ico" viewBox="0 0 24 17" aria-hidden="true"><rect width="24" height="8.5" fill="#FFFFFF"/><rect y="8.5" width="24" height="8.5" fill="#DC143C"/></svg>';
  }
  if (id === 'tr') {
    return '<svg class="flag-ico" viewBox="0 0 24 17" aria-hidden="true"><rect width="24" height="17" fill="#E30A17"/><circle cx="9" cy="8.5" r="4.2" fill="#FFF"/><circle cx="10.1" cy="8.5" r="3.35" fill="#E30A17"/><path d="M16.9 6.3l.5 1.6h1.7l-1.4 1 .55 1.6-1.35-1-1.35 1 .55-1.6-1.4-1h1.7z" fill="#FFF"/></svg>';
  }
  return '';
}
