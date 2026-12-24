import { bindings, defineConfig } from 'cf/config';
import * as entrypoint from './src/index.js' with { type: 'cf-worker' };

export default defineConfig({
  worker: {
    name: 'culina-tiktok',
    entrypoint,
    compatibilityDate: '2026-12-18',
    // Mengenbegrenzung je Internet-Adresse (siehe tooMany in src/index.js)
    env: {
      LIMIT_IMPORT: bindings.rateLimit({ namespace: '1001', simple: { limit: 30, period: 60 } }),
      LIMIT_BILDER: bindings.rateLimit({ namespace: '1002', simple: { limit: 120, period: 60 } }),
      LIMIT_KI: bindings.rateLimit({ namespace: '1003', simple: { limit: 8, period: 60 } }),
      // Bild-KI für Titelbilder (kostenlos bis 10.000 Neuronen am Tag, danach Fehler statt Kosten)
      AI: bindings.ai(),
    },
    logpush: false,
    observability: {
      enabled: false,
      logs: { enabled: false, invocationLogs: false, persist: false },
      traces: { enabled: false, persist: false },
      issues: { enabled: false },
    },
  },
});
