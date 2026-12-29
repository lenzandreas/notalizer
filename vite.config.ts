/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import path from 'node:path'
import { runInNewContext } from 'node:vm'
import { defineConfig, type Plugin } from 'vite'

// language data for reading text in scans, under the fixed names Tesseract asks for
fs.mkdirSync('public/ocr', { recursive: true })
for (const l of ['eng', 'deu']) {
  const to = `public/ocr/${l}.traineddata.gz`
  if (!fs.existsSync(to)) fs.copyFileSync(`node_modules/@tesseract.js-data/${l}/4.0.0_best_int/${l}.traineddata.gz`, to)
}

/** Writes the service worker, which keeps the app usable offline, with the list of files of this build. */
const offline = (): Plugin => ({
  name: 'offline',
  apply: 'build',
  generateBundle(_, bundle) {
    // the text recognition and the audio analysis are only stored once they have been used; jsPDF loads some packages for functions we do not call
    const unused = (f: string) => {
      const x = bundle[f]
      return x.type === 'chunk' && x.moduleIds.some((id) => /node_modules\/(html2canvas|dompurify|canvg)\//.test(id))
    }
    const files = Object.keys(bundle).filter((f) => !/tesseract|ort-wasm|transcribe\.worker|scan\.worker/.test(f) && !unused(f))
    const hash = createHash('sha256').update(files.join()).update(fs.readFileSync('src/sw.js')).digest('hex').slice(0, 12)
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: `const VERSION = '${hash}'\nconst FILES = ${JSON.stringify(files)}\n${fs.readFileSync('src/sw.js', 'utf8')}` })
  },
})

/**
 * Verovio's module carries its program as text, which browsers would decode and compile again at every start. As a file
 * of its own they compile it while it loads, and keep the result.
 */
const verovio = (): Plugin => ({
  name: 'verovio',
  transform(code, id) {
    if (process.env.VITEST || !/verovio-module\.mjs$/.test(id.split('?')[0])) return
    const swap = (from: string | RegExp, to: string) => {
      const next = code.replace(from, () => to)
      if (next === code) throw new Error('Verovio is built in another way now: see vite.config.ts')
      code = next
    }
    const text = /binaryDecode\(('(?:[^'\\]|\\[\s\S])*')\)/.exec(code)
    if (!text) throw new Error('Verovio is built in another way now: see vite.config.ts')
    const file = path.resolve('node_modules/.cache/notalizer/verovio.wasm')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, Buffer.from(runInNewContext(text[1]) as string, 'latin1'))
    swap(text[0], '')
    swap('wasmBinaryFile??=findWasmBinary();', '')
    swap('await instantiateAsync(0,wasmBinaryFile,info)', 'await start(info)')
    // servers that do not know the type of the file cannot stream it
    const start = 'const start=(info)=>WebAssembly.instantiateStreaming(fetch(program),info).catch(async()=>WebAssembly.instantiate(await(await fetch(program)).arrayBuffer(),info));'
    return { code: `import program from ${JSON.stringify(`${file}?url`)};${start}${code}`, map: null }
  },
})

export default defineConfig({
  base: './',
  plugins: [react(), verovio(), offline()],
  worker: { format: 'es', plugins: () => [verovio()] },
  build: { target: 'es2022', chunkSizeWarningLimit: 9000 },
  optimizeDeps: { exclude: ['verovio'], include: ['tesseract.js', '@coderline/alphatab/core', 'jspdf', 'pdf-lib', 'svg2pdf.js', 'pdfjs-dist'] },
  test: { environment: 'jsdom', include: ['tests/**/*.test.ts'], testTimeout: 60000 },
})
