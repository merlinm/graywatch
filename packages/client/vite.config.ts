/* Dev server on :5173 forwards the API and WebSocket to the Graywatch server. */

import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const target = process.env.GRAYWATCH_SERVER ?? 'http://localhost:8080';

export default defineConfig({
  plugins: [react()],
  server: {
    proxy: {
      '/api': target,
      '/ws': { target, ws: true },
    },
  },
});
