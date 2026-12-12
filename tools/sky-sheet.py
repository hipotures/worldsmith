#!/usr/bin/env python3
"""Contact sheet: python3 tools/sky-sheet.py out.png [--cols 2] [--width 1280] [--label] a.png b.png ...
Each picture is scaled to the cell width (aspect kept), captioned with its file name, and the grid is saved as one PNG.
`--crop X,Y,W,H` (pixels of the source) shows that region of every picture at 1:1 instead (for looking at fine detail)."""
import sys, os
from PIL import Image, ImageDraw


def main():
    a = sys.argv[1:]
    if not a:
        print(__doc__)
        return 2
    out = a.pop(0)
    cols, width, crop = 2, 1280, None
    files = []
    i = 0
    while i < len(a):
        if a[i] == '--cols':
            cols = int(a[i + 1]); i += 2
        elif a[i] == '--width':
            width = int(a[i + 1]); i += 2
        elif a[i] == '--crop':
            crop = [int(v) for v in a[i + 1].split(',')]; i += 2
        elif a[i] == '--label':
            i += 1
        else:
            files.append(a[i]); i += 1
    if not files:
        print('no pictures given')
        return 1
    cell_w = width // cols
    cells = []
    for f in files:
        im = Image.open(f).convert('RGB')
        if crop:
            x, y, w, h = crop
            im = im.crop((x, y, x + w, y + h))
        sc = cell_w / im.width
        im = im.resize((cell_w, max(1, round(im.height * sc))), Image.LANCZOS)
        cells.append((os.path.basename(f), im))
    rows = [cells[i:i + cols] for i in range(0, len(cells), cols)]
    heights = [max(c[1].height for c in r) + 18 for r in rows]
    sheet = Image.new('RGB', (cell_w * cols, sum(heights)), (12, 12, 14))
    d = ImageDraw.Draw(sheet)
    y = 0
    for r, hgt in zip(rows, heights):
        for k, (name, im) in enumerate(r):
            sheet.paste(im, (k * cell_w, y + 18))
            d.text((k * cell_w + 6, y + 3), name, fill=(200, 200, 210))
        y += hgt
    sheet.save(out)
    print(out, sheet.size)
    return 0


sys.exit(main())
