// Builds public/sounds/notalizer.sf3: a trimmed, Vorbis-compressed subset of FluidR3 GM (MIT licence).
// Usage: node scripts/build-soundfont.mjs /path/to/FluidR3_GM.sf2     (needs ffmpeg)
import fs from 'node:fs'
import { spawn } from 'node:child_process'
import { SoundBankLoader } from 'spessasynth_core'

const KEEP = [0, 4, 6, 11, 16, 19, 21, 22, 24, 25, 26, 27, 29, 32, 33, 40, 41, 42, 43, 46, 48, 52, 56, 57, 58, 60, 61, 64, 65, 66, 67, 68, 70, 71, 73, 74, 80, 105, 13, 115]
const src = process.argv[2] ?? '/usr/share/sounds/sf2/FluidR3_GM.sf2'
const buf = fs.readFileSync(src)
const bank = SoundBankLoader.fromArrayBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
for (const p of [...bank.presets]) {
  const drum = p.isGMGSDrum || p.bankMSB === 128
  if (drum ? p.program !== 0 : !(p.bankMSB === 0 && p.bankLSB === 0 && KEEP.includes(p.program))) bank.deletePreset(p)
}
bank.removeUnusedElements()
console.log('presets', bank.presets.map((p) => `${p.isGMGSDrum ? 'D' : ''}${p.program}:${p.name}`).join(', '))

const encode = (pcm, rate) =>
  new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', ['-loglevel', 'error', '-f', 'f32le', '-ar', String(rate), '-ac', '1', '-i', '-', '-c:a', 'libvorbis', '-q:a', '1', '-f', 'ogg', '-'])
    const out = []
    ff.stdout.on('data', (d) => out.push(d))
    ff.on('close', (c) => (c ? reject(new Error('ffmpeg ' + c)) : resolve(new Uint8Array(Buffer.concat(out)))))
    ff.stdin.end(Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength))
  })
const queue = [...bank.samples]
let done = 0
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (let s; (s = queue.pop()); done++) {
      if (s.sampleLength < 2) continue
      s.setRawData(await encode(s.getAudioData().slice(), s.sampleRate), s.sampleLength)
    }
  }),
)
fs.writeFileSync('public/sounds/notalizer.sf3', Buffer.from(bank.writeSF3()))
console.log(done, 'samples', (fs.statSync('public/sounds/notalizer.sf3').size / 1e6).toFixed(1), 'MB')
