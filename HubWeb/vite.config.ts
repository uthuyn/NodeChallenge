import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * HubCore's address for the dev proxy; the browser only ever talks to this origin (`/v1/...`), so no CORS is needed.
 * `HUB_API_URL` lets the Playwright run use its own API port (build-time setting, never shipped to the browser).
 */
const API_TARGET = process.env.HUB_API_URL ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5173, proxy: { '/v1': { target: API_TARGET, changeOrigin: true } } },
  preview: { port: 4173, proxy: { '/v1': { target: API_TARGET, changeOrigin: true } } },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // Radix and react-day-picker render a lot; a cold jsdom start on a busy box needs headroom.
    testTimeout: 15_000,
  },
});
