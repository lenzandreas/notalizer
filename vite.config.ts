/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 9000 },
  optimizeDeps: { exclude: ['verovio'] },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'], testTimeout: 60000 },
})
