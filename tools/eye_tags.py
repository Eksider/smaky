"""Tag catalog photos by eye: contact sheets to look at, then short codes merged into manual.json.

Usage:
    python -I tools/eye_tags.py sheets data/rings <folder> [--all]
    python -I tools/eye_tags.py merge data/rings <codes.txt>
    python -I tools/build_catalog.py "D:\\Каблучка" --out data/rings

`sheets` draws pages of 30 photos with the catalog number in the corner (only items
without eye tags, or every item with --all). Look at them and write codes into a text
file, any number per line, as <number>:<code>; lines starting with # are skipped:

    12:Brte  40:Ns  41:Smw  57:skip

Code letters, in this order:
    stone size   B large, M medium, S small, N none
    stone shape  (B and M only) r round, o oval, d drop, q square, e rectangle,
                 m marquise, h heart, x none of these
    width        t thin, s medium, w wide
    look         (optional) m minimalist, e eye-catching
    skip         instead of a code: the photo shows a hand or is not the product

`merge` writes the tags into <out>/manual.json under "eye" (or "skip"). Make the
sheets and merge the codes from the same build: numbers follow the catalog order.
Rebuild the catalog afterwards.
"""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

SIZE = {'B': 'велике каміння', 'M': 'середнє каміння', 'S': 'дрібне каміння', 'N': 'без каміння'}
SHAPE = {'r': 'круглий камінь', 'o': 'овальний камінь', 'd': 'камінь-крапля', 'q': 'квадратний камінь',
         'e': 'прямокутний камінь', 'm': 'камінь-маркіз', 'h': 'камінь-серце', 'x': None}
WIDTH = {'t': 'тонка', 's': 'середня ширина', 'w': 'масивна'}
LOOK = {'m': 'мінімалізм', 'e': 'ефектна'}


def tags_of(code):
    """'Brte' -> ['велике каміння', 'круглий камінь', 'тонка', 'ефектна']"""
    t, rest = [SIZE[code[0]]], code[1:]
    if code[0] in 'BM':
        if SHAPE[rest[0]]:
            t.append(SHAPE[rest[0]])
        rest = rest[1:]
    t.append(WIDTH[rest[0]])
    if len(rest) > 1:
        t.append(LOOK[rest[1]])
    if len(rest) > 2:
        raise KeyError(rest[2:])
    return t


def sheets(out, folder, every):
    cat = json.loads((out / 'catalog.json').read_text('utf-8'))
    manual = json.loads((out / 'manual.json').read_text('utf-8')) if (out / 'manual.json').exists() else {}
    items = [x for x in cat['items'] if every or not manual.get(x['id'], {}).get('eye')]
    folder.mkdir(parents=True, exist_ok=True)
    C, COLS, ROWS = 230, 6, 5
    try:
        font = ImageFont.truetype('arial.ttf', 19)
    except OSError:
        font = ImageFont.load_default()
    per = COLS * ROWS
    for s in range(0, len(items), per):
        page = items[s:s + per]
        im = Image.new('RGB', (C * COLS, C * ((len(page) + COLS - 1) // COLS)), (60, 30, 45))
        d = ImageDraw.Draw(im)
        for i, x in enumerate(page):
            t = Image.open(out / 'img' / f"{x['id']}.webp").convert('RGB').resize((C - 4, C - 4))
            px, py = (i % COLS) * C + 2, (i // COLS) * C + 2
            im.paste(t, (px, py))
            d.rectangle([px, py, px + 44, py + 22], fill=(200, 0, 60))
            d.text((px + 3, py + 1), str(x['n']), fill='white', font=font)
        im.save(folder / f'e{s // per + 1:02d}.jpg', quality=85)
    print(f'{len(items)} items on {(len(items) + per - 1) // per} sheets in {folder}')


def merge(out, codes_path):
    cat = json.loads((out / 'catalog.json').read_text('utf-8'))
    by_n = {x['n']: x for x in cat['items']}
    codes = {}
    for line in codes_path.read_text('utf-8').splitlines():
        if line.lstrip().startswith('#'):
            continue
        for tok in line.split():
            n, c = tok.split(':')
            codes[int(n)] = c
    manual_path = out / 'manual.json'
    manual = json.loads(manual_path.read_text('utf-8')) if manual_path.exists() else {}
    bad = []
    for n, c in codes.items():
        x = by_n.get(n)
        if not x:
            bad.append(f'{n} (no such number)')
            continue
        e = manual.setdefault(x['id'], {})
        if c == 'skip':
            e['skip'] = True
        else:
            try:
                e['eye'] = tags_of(c)
            except (KeyError, IndexError):
                bad.append(f'{n}:{c}')
                continue
        e.pop('_', None)
        e['_'] = x['label']  # a readable note, kept last
    manual_path.write_text(json.dumps(manual, ensure_ascii=False, indent=1), 'utf-8')
    print(f'{len(codes) - len(bad)} codes merged, {len(manual)} entries in {manual_path}')
    if bad:
        print('not understood:', ', '.join(bad))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    s = sub.add_parser('sheets')
    s.add_argument('out', type=Path)
    s.add_argument('folder', type=Path)
    s.add_argument('--all', action='store_true', help='every item, not only those without eye tags')
    m = sub.add_parser('merge')
    m.add_argument('out', type=Path)
    m.add_argument('codes', type=Path)
    a = ap.parse_args()
    if a.cmd == 'sheets':
        sheets(a.out, a.folder, a.all)
    else:
        merge(a.out, a.codes)


if __name__ == '__main__':
    main()
