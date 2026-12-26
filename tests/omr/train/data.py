"""Pieces of pages that look like scans, with what the network should answer."""
import json
import random

import cv2
import numpy as np
import torch

from net import LAYERS, SIGNS

cv2.setNumThreads(0)
INDEX = {c: i for i, c in enumerate(SIGNS)}
INDEX['staccato'] = INDEX['dot']
INDEX['bar'] = INDEX['rest1']
SIZE = 320
# shown more often than they occur
RARE = ('cclef cclef cclef flag16u d2 d3 d4 d8 rest16 rest32 rest2 rest1 dsharp dflat flag16u flag16d flag32u flag32d cut common whole '
        'natural perc ottava segno coda fermata marcato accent tenuto d1 d5 d6 d7 d9 d0 brace x flag8u flag8d rest8 half').split()


def ink(g, s):
    """How much darker than the paper around it every pixel is, 0..1; the same as inkOf in src/omr/raster.ts"""
    g = g.astype(np.float32)
    paper = cv2.blur(g, (int(s * 8) | 1,) * 2)
    return np.clip((paper * .95 - g) / (paper * .6 + 1), 0, 1)


def degrade(g, r, s):
    """Prints and scans a picture badly."""
    k = r.random()
    if k < .45:  # ink spreads
        m = max(2, round(s * r.uniform(.06, .24)))
        g = cv2.erode(g, cv2.getStructuringElement(r.choice([cv2.MORPH_RECT, cv2.MORPH_ELLIPSE]), (r.randint(1, max(2, m - 1)), m)))
    elif k < .58 and s > 14:
        g = cv2.dilate(g, np.ones((r.choice([1, 2]), r.choice([1, 2])), np.uint8))
    g = cv2.GaussianBlur(g, (0, 0), r.uniform(.3, .055 * s + .35)).astype(np.float32)
    h, w = g.shape
    rng = np.random.default_rng(r.getrandbits(32))
    if r.random() < .6:  # uneven ink and rough edges
        n = cv2.GaussianBlur(rng.normal(size=(h, w)).astype(np.float32), (0, 0), r.uniform(.6, 2.5))
        g += n / (n.std() + 1e-6) * r.uniform(4, 34)
    if r.random() < .25:  # worn places
        n = cv2.resize(rng.random((h // 24 + 2, w // 24 + 2)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
        g += np.clip(n - .6, 0, 1) * r.uniform(60, 300)
    if r.random() < .5:  # scanned in black and white
        g = (g > r.uniform(115, 195)) * 255.
        if r.random() < .5:
            m = rng.random((h, w))
            g[m < r.uniform(0, .004)] = 0
            g[m > 1 - r.uniform(0, .01)] = 255
    else:  # grey paper, uneven light, noise
        a, b = r.uniform(0, 70), r.uniform(170, 255)
        g = a + np.clip(g, 0, 255) * (b - a) / 255
        x, y = np.meshgrid(np.linspace(-1, 1, w, dtype=np.float32), np.linspace(-1, 1, h, dtype=np.float32))
        g = g * (1 - r.uniform(0, .25) * (x * r.uniform(-1, 1) + y * r.uniform(-1, 1) + 1) / 2) + rng.normal(size=(h, w)) * r.uniform(0, 14)
        if r.random() < .4:
            g = cv2.imdecode(cv2.imencode('.jpg', np.clip(g, 0, 255).astype(np.uint8), [1, r.randint(30, 80)])[1], 0)
    return np.clip(g, 0, 255).astype(np.float32)


def braces(d):
    """Braces are unknown shapes that reach from one staff to the next at their left end."""
    out = []
    for x0, y0, x1, y1 in d['other']:
        if y1 - y0 > 80 and x1 - x0 < 70 and any(abs(y0 - a[2]) < 30 and abs(y1 - b[6]) < 30 and a[0] - 80 < x1 < a[0] + 20 for a, b in zip(d['staves'], d['staves'][1:])):
            out.append(['brace', x0, y0, x1, y1, (y0 + y1) / 2])
    return out


def gaps(d):
    """The places between beams that lie right above each other, which old prints often fill with ink"""
    out, beams, s = [], d['beams'], d['s']
    for i, p in enumerate(beams):
        for q in beams[i + 1:]:
            x0, x1 = max(p[0], q[0]), min(p[2], q[2])
            if x1 - x0 < s * .5:
                continue
            at = lambda u, x: u[1] + (u[3] - u[1]) * (x - u[0]) / max(1e-6, u[2] - u[0])
            a, b, c, e = at(p, x0), at(p, x1), at(q, x0), at(q, x1)
            if s * .4 < abs(a - c) < s * 1.1 and s * .4 < abs(b - e) < s * 1.1:
                out.append((x0, a, x1, b, x1, e, x0, c))
    return out


def load(name):
    d = json.load(open(name + '.json'))
    d['syms'] += braces(d)
    d['gaps'] = gaps(d)
    d['n'] = {}
    for q in d['syms']:
        d['n'][q[0]] = d['n'].get(q[0], 0) + 1
    return cv2.imread(name + '.png', 0), d


def spot(d, w, h, r, near):
    """Where to cut out a piece"""
    st = r.choice(d['staves'])
    x, y = r.uniform(st[0] - 40, st[1] + 20), r.uniform(st[2] - 130, st[6] + 150)
    if r.random() < .1:
        x, y = r.uniform(0, w), r.uniform(0, h)
    if d['syms'] and r.random() < .45:
        near = near or r.choices(d['syms'], [1 / d['n'][q[0]] for q in d['syms']])[0]
    if near:
        x, y = near[1] + r.uniform(-250, 250), near[2] + r.uniform(-250, 250)
    elif d['gaps'] and r.random() < .35:
        q = r.choice(d['gaps'])
        x, y = q[0] + r.uniform(-200, 200), q[1] + r.uniform(-150, 150)
    return min(max(x, 0), w - 1), min(max(y, 0), h - 1)


def crop(img, d, r, near=None):
    h, w = img.shape
    cx, cy = spot(d, w, h, r, near)
    # the size of the scan, and an error in the measured distance of the staff lines
    s = min(24, r.uniform(5.5, 13) if r.random() < .35 else r.uniform(13, 24))
    wrong = r.uniform(.92, 1.08)
    k = s / d['s']
    n = int(SIZE * s / 10 / wrong) + 2
    M = cv2.getRotationMatrix2D((cx, cy), r.gauss(0, .18), k)
    M[0, 2] += n / 2 - cx
    M[1, 2] += n / 2 - cy
    g, M2 = img, M
    if k <= .8:  # no jagged lines when shrinking
        x0, y0 = max(0, int(cx - n / k)), max(0, int(cy - n / k))
        g = cv2.GaussianBlur(img[y0:int(cy + n / k) + 2, x0:int(cx + n / k) + 2], (0, 0), .42 / k)
        M2 = M.copy()
        M2[:, 2] += M[:, :2] @ np.array([x0, y0])
    g = cv2.warpAffine(g, M2, (n, n), flags=cv2.INTER_LINEAR, borderValue=255)
    if r.random() < .45:
        share, dark = r.choice([.3, .7, 1]), r.uniform(0, 170)
        for q in d['gaps']:
            if r.random() < share:
                q = np.asarray(q, np.float64).reshape(-1, 2) @ M[:, :2].T + M[:, 2]
                if q.max() < 0 or q[:, 0].min() > n or q[:, 1].min() > n:
                    continue
                t = np.zeros_like(g)
                cv2.fillPoly(t, [np.int32(np.round(q * 16))], 1, cv2.LINE_AA, 4)
                g = np.where(t > 0, np.minimum(g, np.uint8(dark)), g)
    g = degrade(g, r, s)
    f = 10 * wrong / s
    g = cv2.resize(g, None, fx=f, fy=f, interpolation=cv2.INTER_AREA if f < 1 else cv2.INTER_LINEAR)[:SIZE, :SIZE]
    g = cv2.copyMakeBorder(g, 0, SIZE - g.shape[0], 0, SIZE - g.shape[1], cv2.BORDER_REPLICATE)
    x = ink(g, 10)
    return (x[None], *answer(d, M * f, x))


def answer(d, A, x):
    """What the network should say about a piece; A leads from the page to the piece."""
    z = A[0, 0]
    place = lambda q: np.asarray(q, np.float64).reshape(-1, 2) @ A[:, :2].T + A[:, 2]
    fine = lambda q: np.int32(np.round(place(q) * 16))
    seg = np.zeros((len(LAYERS), SIZE, SIZE), np.uint8)
    lo, hi = -A[:, 2] / z, (SIZE - A[:, 2]) / z
    inside = lambda a, b, c, e: c > lo[0] - 30 and a < hi[0] + 30 and e > lo[1] - 30 and b < hi[1] + 30

    def line(layer, x0, y0, x1, y1, w):
        if not inside(x0, min(y0, y1), x1, max(y0, y1)):
            return
        if layer < 2:  # thin lines must not vanish
            w = max(w, 1.8 / z)
        length = max(1e-6, np.hypot(x1 - x0, y1 - y0))
        nx, ny = -(y1 - y0) / length * w / 2, (x1 - x0) / length * w / 2
        cv2.fillPoly(seg[layer], [fine([x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny])], 1, cv2.LINE_8, 4)

    for a, b, y, w in d['ledger']:
        line(0, a, y, b, y, w)
    for a, y0, y1, w in d['vert']:
        line(1, a, y0, a, y1, w)
    for a, b, c, e, w in d['beams']:
        line(2, a, b, c, e, w)
    for shape in d['curves']:
        rings = [fine(c) for c in shape if len(c) > 5]
        if rings:
            cv2.fillPoly(seg[3], rings, 1, cv2.LINE_8, 4)
    for a, b, c, e in d['words']:
        if inside(a, b, c, e):
            cv2.fillPoly(seg[4], [fine([a, b, c, b, c, e, a, e])], 1, cv2.LINE_8, 4)
    seg[4] &= x > .25

    h = SIZE // 2
    heat = np.zeros((len(SIGNS), h, h), np.float32)
    box = np.zeros((5, h, h), np.float32)
    at = np.zeros((h, h), np.float32)
    for c, x0, y0, x1, y1, y in d['syms']:
        if c not in INDEX:
            continue
        (px, py), = place([(x0 + x1) / 2, (y0 + y1) / 2]) / 2
        i, j = int(np.floor(px)), int(np.floor(py))
        if not (0 <= i < h and 0 <= j < h):
            continue
        w, t = (x1 - x0) * z / 10, (y1 - y0) * z / 10
        wide = .62 if min(w, t) < .6 else .85 if t < 6 else 1.3
        X = np.arange(max(0, i - 3), min(h, i + 4))
        Y = np.arange(max(0, j - 3), min(h, j + 4))
        hill = np.exp(-((X[None] + .5 - px) ** 2 + (Y[:, None] + .5 - py) ** 2) / 2 / wide ** 2)
        part = heat[INDEX[c]][Y[0]:Y[-1] + 1, X[0]:X[-1] + 1]
        np.maximum(part, hill, out=part)
        heat[INDEX[c], j, i] = 1
        box[:, j, i] = [px - i - .5, py - j - .5, np.log(max(w, .1)), np.log(max(t, .1)), (y - (y0 + y1) / 2) * z / 10]
        at[j, i] = 1
    return seg, heat, box, at


class Crops(torch.utils.data.IterableDataset):
    """Endless pieces; every other page is chosen because it has some rare sign."""

    def __init__(self, files, per=6):
        self.files, self.per, self.by = files, per, {}
        for f in files:
            d = json.load(open(f + '.json'))
            for c in {q[0] for q in d['syms'] + braces(d)}:
                self.by.setdefault(c, []).append(f)

    def __iter__(self):
        r = random.Random(torch.initial_seed() % 2 ** 31)
        rare = [c for c in RARE if c in self.by]
        while True:
            pool = []
            for k in range(6):
                c = r.choice(rare) if k % 2 else None
                img, d = load(r.choice(self.by[c] if c else self.files))
                spots = [q for q in d['syms'] if q[0] == c]
                pool += [crop(img, d, r, r.choice(spots) if spots and i % 2 else None) for i in range(self.per)]
            r.shuffle(pool)
            yield from pool
