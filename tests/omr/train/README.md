# Training the network that reads scans

`public/models/signs.onnx` finds the signs of music in a picture (see `src/omr/symbols.ts`). It learns from PDFs of
public-domain scores: their drawing tells exactly what is where, and pictures of them are made to look like old and poor
scans. The training needs no annotated scans and runs on an ordinary computer.

```sh
npx tsx tests/omr/train/label.ts pages score1.pdf score2.pdf …   # pictures and labels, about 2600 pages were used
pip install torch opencv-python-headless onnx
cd tests/omr/train
python train.py pages signs.pt 1.6                               # hours; add an older .pt file to go on from there
python export.py signs.pt ../../../public/models/signs.onnx
```

The scores were those of the PDMX collection that are marked as public domain, some of them engraved again with other music
fonts by MuseScore and LilyPond, and songs of the OpenScore Lieder Corpus. Files that serve for measuring were left out.
