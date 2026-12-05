import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const headers = { 'Content-Security-Policy': "frame-src 'none'" };

// The browser preview is a development convenience: by default the dev server answers local hosts only.
// Public tunnel hosts are opt-in and never reach the packaged app, e.g.
// LUMA_PREVIEW_HOSTS=.e2b.app npm run dev:web
const environment = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {};
const previewHosts = (environment.LUMA_PREVIEW_HOSTS ?? '').split(',').map((host) => host.trim()).filter(Boolean);

export default defineConfig({
  base: './',
  plugins: [react()],
  // A worker may be opened long after startup. Prebundle its bindings so the first lookup does not reload the app.
  optimizeDeps: { include: ['rusty-chromaprint-wasm/dist/rusty_chromaprint_wasm_bg.js'] },
  // Keep fonts as bundled files so the desktop CSP can restrict them to the app origin.
  build: { assetsInlineLimit: 0 },
  server: { allowedHosts: previewHosts, headers },
  preview: { allowedHosts: previewHosts, headers },
});
