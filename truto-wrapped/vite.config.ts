import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';

// The Cloudflare plugin runs src/worker.ts in the real Workers runtime, with KV emulated in .wrangler/.
export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare()],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  server: { port: 5191, strictPort: true },
});
