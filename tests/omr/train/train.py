"""python train.py <directory of pages> <weights.pt> <hours> [<weights to start from.pt>]"""
import glob
import math
import sys
import time

import torch
import torch.nn.functional as F

from data import Crops
from net import Net

pages, out, hours = sys.argv[1], sys.argv[2], float(sys.argv[3])
start = sys.argv[4] if len(sys.argv) > 4 else None
WEIGHT = torch.tensor([3., 1.5, 1.5, 3., 1.]).view(1, -1, 1, 1)


def loss(answer, layers, heat, boxes, at):
    s, h, r = answer
    layers = layers.float()
    p = torch.sigmoid(s)
    pixel = F.binary_cross_entropy_with_logits(s, layers, pos_weight=WEIGHT) * 8
    dice = (1 - (2 * (p * layers).sum((0, 2, 3)) + 20) / ((p + layers).sum((0, 2, 3)) + 20)).mean()
    log = F.logsigmoid(h)
    q = log.exp()
    away = (1 - heat) ** 2
    top = (heat == 1).float()
    found = -(top * (1 - q) ** 2 * log + away ** 2 * q ** 2 * (log - h)).sum() / top.sum().clamp(min=1)
    m = at[:, None]
    box = (F.smooth_l1_loss(r, boxes, reduction='none', beta=.1) * m).sum() / m.sum().clamp(min=1)
    return pixel + .5 * dice + found + box


def main():
    net = Net().to(memory_format=torch.channels_last)
    if start:
        net.load_state_dict(torch.load(start))
    # the mean of the last weights reads better than the last ones
    mean = {k: v.clone() for k, v in net.state_dict().items()}
    top = 1.5e-3 if start else 2.5e-3
    opt = torch.optim.AdamW(net.parameters(), lr=1e-4, weight_decay=1e-2)
    files = sorted(f[:-5] for f in glob.glob(pages + '/*.json'))
    t0 = said = time.time()
    for step, (x, *want) in enumerate(torch.utils.data.DataLoader(Crops(files), batch_size=10, num_workers=2, prefetch_factor=3), 1):
        done = (time.time() - t0) / (hours * 3600)
        if done >= 1:
            break
        for g in opt.param_groups:
            g['lr'] = top * min(1, step / 300) * (.5 + .5 * math.cos(math.pi * done)) + 1e-5
        e = loss(net(x.to(memory_format=torch.channels_last)), *want)
        opt.zero_grad()
        e.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 5)
        opt.step()
        k = min(.998, step / (step + 20))
        with torch.no_grad():
            for n, v in net.state_dict().items():
                mean[n].mul_(k).add_(v, alpha=1 - k) if v.dtype.is_floating_point else mean[n].copy_(v)
        if time.time() - said > 60:
            said = time.time()
            print(step, f'{(said - t0) / 60:.0f} min', f'{e.item():.3f}', flush=True)
            torch.save(mean, out)
    torch.save(mean, out)


if __name__ == '__main__':
    main()
