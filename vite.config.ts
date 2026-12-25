/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import { defineConfig } from 'vite'

// language data for reading text in scans, under the fixed names Tesseract asks for
fs.mkdirSync('public/ocr', { recursive: true })
for (const l of ['eng', 'deu']) {
  const to = `public/ocr/${l}.traineddata.gz`
  if (!fs.existsSync(to)) fs.copyFileSync(`node_modules/@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, to)
}

export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  build: { target: 'es2022', chunkSizeWarningLimit: 9000 },
  optimizeDeps: { exclude: ['verovio'], include: ['tesseract.js'] },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'], testTimeout: 60000 },
})
