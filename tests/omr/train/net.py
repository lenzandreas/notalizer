"""The network: a small U-Net that works at half the resolution of the picture."""
import torch
import torch.nn as nn
import torch.nn.functional as F

# the same lists as in src/omr/symbols.ts
SIGNS = ('black half whole x dot tenuto accent marcato fermata fermatad sharp flat natural dsharp dflat gclef fclef cclef perc '
         'common cut d0 d1 d2 d3 d4 d5 d6 d7 d8 d9 rest1 rest2 rest4 rest8 rest16 rest32 flag8u flag8d flag16u flag16d flag32u '
         'flag32d segno coda p m f s z ottava brace').split()
LAYERS = 'ledger vertical beam curve text'.split()


def conv(i, o, k=3, stride=1, dilation=1):
    return nn.Sequential(nn.Conv2d(i, o, k, stride, dilation * (k // 2), dilation, bias=False), nn.BatchNorm2d(o), nn.ReLU(True))


class Res(nn.Module):
    def __init__(self, c, dilation=1):
        super().__init__()
        self.a = conv(c, c, 3, 1, dilation)
        self.b = nn.Sequential(nn.Conv2d(c, c, 3, 1, 1, bias=False), nn.BatchNorm2d(c))

    def forward(self, x):
        return F.relu(x + self.b(self.a(x)))


class Net(nn.Module):
    """Takes ink (0..1) with staff lines 10 pixels apart. Gives the layers (every pixel) and, for every second pixel, how
    likely the middle of each sign is there and its box: offset x and y, log of width and height, offset of its line."""

    def __init__(self, w=(32, 48, 72, 96)):
        super().__init__()
        a, b, c, d = w
        self.i = nn.Sequential(nn.PixelUnshuffle(2), conv(4, a), Res(a))
        self.d1 = nn.Sequential(conv(a, b, 3, 2), Res(b), Res(b))
        self.d2 = nn.Sequential(conv(b, c, 3, 2), Res(c), Res(c))
        self.d3 = nn.Sequential(conv(c, d, 3, 2), Res(d), Res(d, 2), Res(d, 4), Res(d))
        self.u3, self.r3 = nn.Conv2d(d, c, 1), Res(c)
        self.u2, self.r2 = nn.Conv2d(c, b, 1), Res(b)
        self.u1, self.r1 = nn.Conv2d(b, a, 1), Res(a)
        self.seg = nn.Sequential(nn.Conv2d(a, 4 * len(LAYERS), 1), nn.PixelShuffle(2))
        self.h = conv(a, 48)
        self.heat = nn.Conv2d(48, len(SIGNS), 1)
        self.reg = nn.Conv2d(48, 5, 1)
        nn.init.constant_(self.heat.bias, -4.6)

    def forward(self, x):
        up = lambda q: F.interpolate(q, scale_factor=2, mode='nearest')
        a = self.i(x)
        b = self.d1(a)
        c = self.d2(b)
        c = self.r3(c + up(self.u3(self.d3(c))))
        b = self.r2(b + up(self.u2(c)))
        a = self.r1(a + up(self.u1(b)))
        h = self.h(a)
        return self.seg(a), self.heat(h), self.reg(h)
