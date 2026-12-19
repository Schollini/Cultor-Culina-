// Gemeinsamer Zugang zu Firebase für Konto (account-net.js) und Freunde (friends-net.js).
// Wird erst geladen, wenn jemand eines von beiden wirklich benutzt.
import { FIREBASE } from './firebase-config.js';

let emulator = null;
export const useEmulator = (e) => { emulator = e; }; // nur für Tests am PC

let ready = null;
export function firebase() {
  ready ??= init().catch((ex) => { ready = null; throw ex; });
  return ready;
}
async function init() {
  const F = await import('./vendor/firebase.mjs').catch(() => { throw new Error('net'); });
  const app = F.initializeApp(FIREBASE);
  const auth = F.initializeAuth(app, { persistence: [F.indexedDBLocalPersistence, F.browserLocalPersistence] });
  const fs = F.initializeFirestore(app, { localCache: F.memoryLocalCache() });
  if (emulator) {
    F.connectAuthEmulator(auth, emulator.auth, { disableWarnings: true });
    F.connectFirestoreEmulator(fs, emulator.host, emulator.port);
  }
  // Die gespeicherte Anmeldung wird erst gelesen, danach stimmt auth.currentUser
  await step(new Promise((resolve) => { const stop = F.onAuthStateChanged(auth, () => { resolve(); queueMicrotask(() => stop()); }); }));
  return { F, auth, fs };
}

// Firestore wartet ohne Netz endlos. Nach einer Frist melden wir das lieber.
export async function step(promise, ms = 25000) {
  let timer = 0;
  try {
    return await Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error('net')), ms); })]);
  } finally { clearTimeout(timer); }
}
