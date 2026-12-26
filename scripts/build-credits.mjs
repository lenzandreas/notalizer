// Writes public/credits.txt: the licences of everything that is delivered with the app.
// Usage: node scripts/build-credits.mjs   (run again after changing dependencies)
import fs from 'node:fs'
import path from 'node:path'

const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const seen = new Map()
function visit(name, from) {
  for (let d = from; ; d = path.dirname(d)) {
    const dir = path.join(d, 'node_modules', name)
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      if (seen.has(dir)) return
      const p = read(path.join(dir, 'package.json'))
      const file = fs.readdirSync(dir).find((f) => /^(licen[sc]e|copying)/i.test(f) && fs.statSync(path.join(dir, f)).isFile())
      seen.set(dir, { name: p.name, version: p.version, license: typeof p.license === 'string' ? p.license : (p.license?.type ?? 'see text'), url: (typeof p.repository === 'string' ? p.repository : (p.repository?.url ?? p.homepage ?? '')).replace(/^git\+/, '').replace(/\.git$/, ''), text: file && fs.readFileSync(path.join(dir, file), 'utf8').trim() })
      for (const n of Object.keys(p.dependencies ?? {})) visit(n, dir)
      return
    }
    if (d === path.dirname(d)) return
  }
}
for (const n of Object.keys(read('package.json').dependencies)) visit(n, process.cwd())
const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name))
const own = `Notalizer contains the following works of others.

Basic Pitch (note detection model, public/models/pitch)
  Copyright 2022 Spotify AB. Apache License 2.0. https://github.com/spotify/basic-pitch
FluidR3 GM (instrument sounds, shortened and compressed in public/sounds/notalizer.sf3)
  Copyright (c) 2000-2002, 2008 Frank Wen. MIT License.
Tinos (score text, extended by musical signs in public/fonts)
  Digitized data copyright Google Corporation. Apache License 2.0.
DejaVu Serif (musical signs added to that font)
  Copyright (c) 2003 Bitstream, Inc.; DejaVu changes are in the public domain. Bitstream Vera licence.
Bravura, Leland, Emmentaler and other music fonts under the SIL Open Font License 1.1
  Coarse 16 x 16 outlines of their signs (src/omr/glyphs.json) are used to recognise printed music.
Tesseract language data for English and German (public/ocr)
  Apache License 2.0. https://github.com/tesseract-ocr/tessdata_best

Networks for listening to recordings, all under the MIT License and unchanged apart from their file format:
SCNet (Weinan Tong et al., github.com/starrytong/SCNet; ONNX file from huggingface.co/audiojs/scnet),
SwiftF0 (Lars Nieradzik, github.com/lars76/swift-f0) and
Beat This! (Francesco Foscarin, Jan Schlüter, Gerhard Widmer, github.com/CPJKU/beat_this; ONNX file from
huggingface.co/nilsbc/beat-this-onnx).
The syllable detector learnt from "vocadito" (Rachel Bittner et al., zenodo.org/records/5578807, CC BY 4.0).

The network that finds the signs of music in scans (public/models/signs.onnx) was made for Notalizer. It learnt from
public-domain scores of "PDMX" (Phillip Long et al., zenodo.org/records/15571083, CC BY 4.0) and of the OpenScore Lieder
Corpus (github.com/OpenScore/Lieder, CC0), printed with the music fonts named above.

alphaTab (reads Guitar Pro files) is used unchanged under the Mozilla Public License 2.0.
Verovio and lamejs are used under the GNU Lesser General Public License 3. Their unchanged sources
are available at the addresses below, and you may replace them in a build of your own.

`
const groups = new Map()
for (const p of list) {
  const t = p.text ?? ''
  if (!groups.has(t)) groups.set(t, [])
  groups.get(t).push(`${p.name} ${p.version} (${p.license}) ${p.url}`)
}
const line = '-'.repeat(80)
fs.writeFileSync('public/credits.txt', own + [...groups].map(([t, names]) => `${line}\n${names.join('\n')}\n${t ? `\n${t}\n` : ''}`).join('\n'))
console.log(list.length, 'packages;', list.filter((p) => !p.text).map((p) => `${p.name} ${p.license}`).join(', '))
