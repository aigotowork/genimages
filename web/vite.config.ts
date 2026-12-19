import path from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/static/',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    proxy: {
      '/api': 'http://127.0.0.1:8788',
      '/files': 'http://127.0.0.1:8788',
      '/thumb': 'http://127.0.0.1:8788',
    },
  },
  build: {
    outDir: path.resolve(__dirname, '../src/genimages/gallery/static'),
    emptyOutDir: true,
    sourcemap: false,
  },
});
