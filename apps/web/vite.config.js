import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      'js-tiktoken/lite': fileURLToPath(
        new URL('./node_modules/js-tiktoken/lite.js', import.meta.url),
      ),
      'js-tiktoken/ranks/o200k_base': fileURLToPath(
        new URL(
          './node_modules/js-tiktoken/dist/ranks/o200k_base.js',
          import.meta.url,
        ),
      ),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
});
