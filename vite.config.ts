import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';

// Popup build config (also used by `vite` dev server).
// The full extension build (popup + content script + service worker + manifest) is driven by
// scripts/build.mjs, which loads this file for the popup and builds the other two entries inline.
// Node-free path resolution so the config typechecks without @types/node.
const srcDir = decodeURIComponent(new URL('./src', import.meta.url).pathname);

export default defineConfig({
  plugins: [preact()],
  base: './',
  resolve: {
    alias: { '@': srcDir },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    target: 'chrome116',
    assetsDir: 'assets',
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: { popup: 'popup.html' },
    },
  },
});
