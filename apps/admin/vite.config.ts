import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Set by scripts/dev.mjs from .env. Not PORT: that may be set for other reasons.
const apiPort = process.env.FORMSAATHI_API_PORT ?? '8080';

export default defineConfig({
  plugins: [react()],
  base: '/admin/',
  server: {
    port: 5174,
    strictPort: true,
    proxy: { '/api': `http://localhost:${apiPort}` },
  },
});
