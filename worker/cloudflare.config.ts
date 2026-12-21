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
