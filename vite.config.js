import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { BASE } from './common.js';

export default defineConfig({
  base: BASE + '/',
  plugins: [react()],
  build: { outDir: 'dist', assetsInlineLimit: 0, sourcemap: false },
});
