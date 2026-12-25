"""Step 1 of the symbol templates: writes glyph outlines from music fonts as JSON to stdout.
Usage: python scripts/build-glyphs.py Bravura.otf emmentaler-20.otf ... > outlines.json   (needs fonttools)
Then: npx tsx scripts/build-glyphs.mts outlines.json"""
import json, sys
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import DecomposingRecordingPen

SMUFL = {
    'gclef': 0xE050, 'gclef8': 0xE052, 'cclef': 0xE05C, 'fclef': 0xE062, 'fclef8': 0xE064, 'perc': 0xE069, 'tab': 0xE06D,
    **{f'd{i}': 0xE080 + i for i in range(10)}, 'common': 0xE08A, 'cut': 0xE08B,
    'whole': 0xE0A2, 'half': 0xE0A3, 'black': 0xE0A4, 'x': 0xE0A9, 'dot': 0xE1E7,
    'flag8u': 0xE240, 'flag8d': 0xE241, 'flag16u': 0xE242, 'flag16d': 0xE243, 'flag32u': 0xE244, 'flag32d': 0xE245,
    'flat': 0xE260, 'natural': 0xE261, 'sharp': 0xE262, 'dsharp': 0xE263, 'dflat': 0xE264,
    'accent': 0xE4A0, 'marcato': 0xE4AC, 'fermata': 0xE4C0, 'fermatad': 0xE4C1,
    'rest4': 0xE4E5, 'rest8': 0xE4E6, 'rest16': 0xE4E7, 'rest32': 0xE4E8, 'segno': 0xE047, 'coda': 0xE048,
    'p': 0xE520, 'm': 0xE521, 'f': 0xE522, 's': 0xE524, 'z': 0xE525, 'mp': 0xE52C, 'mf': 0xE52D, 'pp': 0xE52B, 'ff': 0xE52F, 'ppp': 0xE52A, 'fff': 0xE530,
    'trill': 0xE566, **{f'd{i}t': 0xE880 + i for i in (3, 5, 6, 7)},
}
FETA = {
    'gclef': 'clefs.G', 'gclefs': 'clefs.G_change', 'cclef': 'clefs.C', 'fclef': 'clefs.F', 'fclefs': 'clefs.F_change', 'perc': 'clefs.percussion', 'tab': 'clefs.tab',
    **{f'd{i}': n for i, n in enumerate('zero one two three four five six seven eight nine'.split())}, 'common': 'timesig.C44', 'cut': 'timesig.C22',
    'whole': 'noteheads.s0', 'half': 'noteheads.s1', 'black': 'noteheads.s2', 'x': 'noteheads.s2cross', 'dot': 'dots.dot',
    'flag8u': 'flags.u3', 'flag8d': 'flags.d3', 'flag16u': 'flags.u4', 'flag16d': 'flags.d4', 'flag32u': 'flags.u5', 'flag32d': 'flags.d5',
    'flat': 'accidentals.flat', 'natural': 'accidentals.natural', 'sharp': 'accidentals.sharp', 'dsharp': 'accidentals.doublesharp', 'dflat': 'accidentals.flatflat',
    'accent': 'scripts.sforzato', 'marcato': 'scripts.umarcato', 'fermata': 'scripts.ufermata', 'fermatad': 'scripts.dfermata',
    'rest4': 'rests.2', 'rest8': 'rests.3', 'rest16': 'rests.4', 'rest32': 'rests.5', 'segno': 'scripts.segno', 'coda': 'scripts.coda',
    'p': 'p', 'm': 'm', 'f': 'f', 's': 's', 'z': 'z', 'trill': 'scripts.trill',
}
out = []
for path in sys.argv[1:]:
    font = TTFont(path)
    glyphs, cmap, names = font.getGlyphSet(), font.getBestCmap(), set(font.getGlyphOrder())
    feta = 'noteheads.s2' in names
    for cls, ref in (FETA if feta else SMUFL).items():
        name = ref if feta else cmap.get(ref)
        if name not in names:
            continue
        pen = DecomposingRecordingPen(glyphs)
        glyphs[name].draw(pen)
        out.append({'c': cls.replace('clefs', 'clef').rstrip('t') if cls[0] == 'd' and cls[-1] == 't' and cls[1].isdigit() else cls.replace('clefs', 'clef'), 'font': path.split('/')[-1], 'ops': [[op, *[v for pt in pts for v in pt]] for op, pts in pen.value]})
json.dump(out, sys.stdout)
