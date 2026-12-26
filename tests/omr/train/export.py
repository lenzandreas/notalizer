"""python export.py <weights.pt> <signs.onnx>"""
import sys

import torch
import torch.nn.functional as F

from net import Net


class Reader(torch.nn.Module):
    """Only the highest point of every hill in the heat maps is kept."""

    def __init__(self, net):
        super().__init__()
        self.net = net

    def forward(self, x):
        layers, heat, boxes = self.net(x)
        heat = torch.sigmoid(heat)
        return torch.sigmoid(layers), heat * (F.max_pool2d(heat, 3, 1, 1) == heat), boxes


net = Net()
net.load_state_dict(torch.load(sys.argv[1]))
net.eval()
half = {2: 'hh', 3: 'ww'}
full = {2: 'h', 3: 'w'}
torch.onnx.export(Reader(net), torch.rand(1, 1, 768, 1232), sys.argv[2], input_names=['ink'], output_names=['layers', 'peaks', 'boxes'],
                  dynamic_axes={'ink': full, 'layers': full, 'peaks': half, 'boxes': half}, opset_version=17, dynamo=False)
