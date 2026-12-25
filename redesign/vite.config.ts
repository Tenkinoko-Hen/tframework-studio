import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  server: { host: '127.0.0.1', port: 5174 },
  build: {
    // three 单独成块并按需加载：三维打不开或没轮到时，不拖累出题和做题
    chunkSizeWarningLimit: 700,
  },
});
