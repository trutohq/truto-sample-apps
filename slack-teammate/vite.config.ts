import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the pages come from Vite, and /api goes on to the
// teammate's own server (scripts/serve.mjs starts both).
const api = `http://127.0.0.1:${process.env.TEAMMATE_API_PORT || 3001}`

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '127.0.0.1',
    proxy: { '/api': api },
  },
  preview: { host: '127.0.0.1' },
})
