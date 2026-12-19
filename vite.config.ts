import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { resolve } from 'path';

// Browser extension build: each entry must be self-contained (no shared chunks).
// Content scripts and service workers cannot use ES module imports.
// We use IIFE format for content script and service worker, ESM for popup.

export default defineConfig(({ mode }) => {
  const target = process.env.BUILD_TARGET;

  if (target === 'content') {
    return {
      build: {
        outDir: 'dist/content',
        emptyOutDir: false,
        lib: {
          entry: resolve(__dirname, 'src/content/content-entry.ts'),
          name: 'IRCTCContent',
          formats: ['iife'],
          fileName: () => 'content-main.js',
        },
        rollupOptions: {
          output: {
            assetFileNames: 'content-styles.css',
          },
        },
      },
      resolve: {
        alias: { '@': resolve(__dirname, 'src') },
      },
    };
  }

  if (target === 'service-worker') {
    return {
      build: {
        outDir: 'dist/background',
        emptyOutDir: false,
        lib: {
          entry: resolve(__dirname, 'src/background/service-worker-entry.ts'),
          name: 'IRCTCServiceWorker',
          formats: ['iife'],
          fileName: () => 'service-worker.js',
        },
      },
      resolve: {
        alias: { '@': resolve(__dirname, 'src') },
      },
    };
  }

  // Default: popup build
  return {
    plugins: [preact()],
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      rollupOptions: {
        input: {
          popup: resolve(__dirname, 'src/popup/index.tsx'),
        },
        output: {
          entryFileNames: 'popup/popup.js',
          chunkFileNames: 'popup/[name]-[hash].js',
          assetFileNames: 'popup/[name]-[hash][extname]',
        },
      },
    },
    resolve: {
      alias: { '@': resolve(__dirname, 'src') },
    },
  };
});
