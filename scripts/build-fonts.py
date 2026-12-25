"""Builds public/fonts/NotalizerText-*.ttf: Tinos (Apache-2.0) with the musical accidentals it lacks
copied from DejaVu Serif. The same files are used on screen and embedded in exported PDFs.
Usage: python scripts/build-fonts.py /path/to/dejavu/ttf   (needs fonttools)"""
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.subset import Subsetter, Options

import math

def ellipse(p, cx, cy, rx, ry, rot=0, ccw=False):
    pts = []
    n = 8
    for i in range(n):
        for a, k in ((i, 1), (i + .5, 1 / math.cos(math.pi / n))):
            t = 2 * math.pi * a / n * (1 if ccw else -1)
            x, y = rx * k * math.cos(t), ry * k * math.sin(t)
            pts.append((round(cx + x * math.cos(rot) - y * math.sin(rot)), round(cy + x * math.sin(rot) + y * math.cos(rot))))
    p.moveTo(pts[0])
    for i in range(n):
        p.qCurveTo(pts[2 * i + 1], pts[(2 * i + 2) % (2 * n)])
    p.closePath()

def rect(p, x0, y0, x1, y1, slant=0):
    p.moveTo((x0, y0)); p.lineTo((x0 + slant, y1)); p.lineTo((x1 + slant, y1)); p.lineTo((x1, y0)); p.closePath()

def quarter(p):
    ellipse(p, 360, 170, 310, 215, .38); rect(p, 580, 220, 650, 1560)
def dot(p): ellipse(p, 170, 170, 105, 105)
def coda(p):
    ellipse(p, 740, 620, 430, 560); ellipse(p, 740, 620, 270, 480, ccw=True)
    rect(p, 700, -120, 780, 1360); rect(p, 120, 580, 1360, 660)
def segno(p, S):
    from fontTools.pens.transformPen import TransformPen
    S.draw(TransformPen(p, (1.05, 0, 0, 1, 60, 0)))
    rect(p, 180, -120, 270, 1480, 760); ellipse(p, 190, 700, 95, 95); ellipse(p, 1130, 640, 95, 95)

T = 'node_modules/@expo-google-fonts/tinos/'
EXTRA = [0x266D, 0x266E, 0x266F, 0x25B3]
RANGES = [(0x20, 0x17F), (0x18F, 0x18F), (0x1A0, 0x1B0), (0x1E00, 0x1EFF), (0x370, 0x3FF), (0x400, 0x4FF),
          (0x2010, 0x2027), (0x2030, 0x203A), (0x20AC, 0x20AC), (0x2122, 0x2122)] + [(e, e) for e in EXTRA + [0xE1D5, 0xE1E7, 0xE047, 0xE048]]
for src, dv, name in [('400Regular/Tinos_400Regular.ttf', 'DejaVuSerif.ttf', 'Regular'),
                      ('700Bold/Tinos_700Bold.ttf', 'DejaVuSerif-Bold.ttf', 'Bold'),
                      ('400Regular_Italic/Tinos_400Regular_Italic.ttf', 'DejaVuSerif-Italic.ttf', 'Italic')]:
    f, d = TTFont(T + src), TTFont(sys.argv[1] + '/' + dv)
    assert f['head'].unitsPerEm == d['head'].unitsPerEm
    gs, dm = d.getGlyphSet(), d.getBestCmap()
    order = f.getGlyphOrder()
    for cp in EXTRA:
        gn = f'nz{cp:04X}'
        pen = TTGlyphPen(None)
        gs[dm[cp]].draw(pen)
        f['glyf'].glyphs[gn] = pen.glyph()
        order = order + [gn] if gn not in order else order
        f['hmtx'].metrics[gn] = d['hmtx'][dm[cp]]
        for t in f['cmap'].tables:
            if t.isUnicode():
                t.cmap[cp] = gn
    # A few musical signs drawn for this project, at their SMuFL code points
    S = f.getGlyphSet()[f.getBestCmap()[ord('S')]]
    for cp, (draw, adv) in {0xE1D5: (quarter, 1000), 0xE1E7: (dot, 420), 0xE048: (coda, 1500), 0xE047: (lambda p: segno(p, S), 1350)}.items():
        gn = f'nz{cp:04X}'
        pen = TTGlyphPen(None)
        draw(pen)
        f['glyf'].glyphs[gn] = pen.glyph()
        order = order + [gn]
        f['hmtx'].metrics[gn] = (adv, 60)
        for t in f['cmap'].tables:
            if t.isUnicode(): t.cmap[cp] = gn
    f.setGlyphOrder(order)
    f['glyf'].glyphOrder = order
    f['maxp'].numGlyphs = len(order)
    for t in ('GDEF', 'GPOS', 'GSUB', 'hdmx', 'VDMX', 'LTSH', 'kern', 'DSIG', 'post_'):
        if t in f: del f[t]
    f['post'].formatType = 3.0
    for r in f['name'].names:
        if r.nameID in (1, 4, 16): r.string = 'Notalizer Text' + ('' if r.nameID != 4 else ' ' + name)
        if r.nameID == 6: r.string = 'NotalizerText-' + name
    o = Options(); o.hinting = False; o.name_IDs = ['*']
    s = Subsetter(o); s.populate(unicodes=[c for a, b in RANGES for c in range(a, b + 1)]); s.subset(f)
    f.save(f'public/fonts/NotalizerText-{name}.ttf')
