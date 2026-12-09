"""Build a photo catalog for «Смаки» from shop exports.

Usage:
    python -I tools/build_catalog.py "D:\\Каблучка" --out data/rings

Each source is a .zip or a folder (zips inside a folder are read too) holding
index.csv with columns store, sku, name, price_uah, old_price_uah, url, file
and the pictures in images/<file>. Archives are read in place, nothing is
extracted. Items repeated across sources (same store + sku, or the same
picture) are kept once, so more archives can simply be added and the
catalog rebuilt: ids stay the same, saved swipes keep working.

Writes <out>/catalog.json, <out>/img/<id>.webp (720px square, white background)
and <out>/hd/<id>.webp (up to 1440px, opened when a photo is zoomed; only when the
shop's picture is big enough to show more detail).
Hand-checked tags live in <out>/manual.json and are merged in on every build:
add / drop (tags), metal, label, skip, gone (shop page removed, set by
tools/check_links.py: no shop link),
and eye (stone size, stone shape, width and look tagged from the photo; they
replace what the shop's name suggested). Items without eye tags are listed at
the end: tag them with tools/eye_tags.py.
"""
import argparse
import colorsys
import csv
import hashlib
import io
import json
import re
import sys
import zipfile
from pathlib import Path

from PIL import Image, ImageChops, ImageOps

Image.MAX_IMAGE_PIXELS = 60_000_000
SIZE = 720   # card and grid pictures
HD = 1440    # zoomed photo, made only from shop pictures at least HD_MIN wide
HD_MIN = 1000

STORES = {'zarina': 'Zarina', 'zolotiyvik': 'Золотий Вік', 'aurum': 'Aurum', 'ukrzoloto': 'Ukrzoloto', 'sova': 'SOVA'}

# tag -> group; the order of groups is the order of bars in the taste profile
GROUPS = {
    'Метал': ['срібло', 'біле золото', 'червоне золото', 'жовте золото', 'комбіноване золото', 'кераміка'],
    'Розмір каменю': ['велике каміння', 'середнє каміння', 'дрібне каміння', 'без каміння'],
    'Камінь': ['діаманти', 'фіаніти', 'перли', 'кольоровий камінь'],
    'Колір каменю': ['прозорий', 'синій', 'зелений', 'червоний', 'рожевий', 'фіолетовий', 'чорний', 'жовтий', 'бурштиновий', 'перламутровий',
                     'різнокольоровий'],
    'Форма каменю': ['круглий камінь', 'овальний камінь', 'камінь-крапля', 'квадратний камінь', 'прямокутний камінь', 'камінь-маркіз',
                     'камінь-серце'],
    'Ширина': ['тонка', 'середня ширина', 'масивна'],
    'Тип': ['обручка', 'каблучка', 'печатка', 'фалангова', 'на заручини'],
    'Оправа': ['солітер', 'ореол', 'доріжка', 'паве', 'кластер'],
    'Форма': ['гладка класика', 'переплетення', 'геометрія', 'ажурна', 'відкрита', 'фігурна', 'серце', 'змія', 'квіти й листя', 'ланцюжок'],
    'Оздоблення': ['фактурна', 'алмазна грань', 'емаль', 'підвіс', 'рухливі елементи'],
    'Характер': ['мінімалізм', 'ефектна', 'вінтаж', 'етно'],
}
GROUP_OF = {t: g for g, ts in GROUPS.items() for t in ts}
# Tagged by eye from the photo (manual.json "eye"): these groups replace what the name suggested.
EYE_GROUPS = {'Розмір каменю', 'Форма каменю', 'Ширина'}

STONES = [  # name stem -> colour
    ('топаз', 'синій'), ('сапфір', 'синій'), ('лазурит', 'синій'), ('смарагд', 'зелений'), ('рубін', 'червоний'),
    ('гранат', 'червоний'), ('аметист', 'фіолетовий'), ('онікс', 'чорний'), ('рожевим кварц', 'рожевий'), ('рожевим опал', 'рожевий'),
    ('кварц', 'рожевий'), ('турмалін', 'рожевий'), ('бурштин', 'бурштиновий'), ('танзаніт', 'синій'), ('аквамарин', 'синій'),
    ('бірюз', 'синій'), ('хризоліт', 'зелений'), ('празіоліт', 'зелений'), ('нефрит', 'зелений'), ('цитрин', 'жовтий'),
    ('морганіт', 'рожевий'), ('корал', 'червоний'), ('родоліт', 'червоний'), ('шпінел', 'червоний'), ('агат', None), ('опал', None),
    ('перламутр', 'перламутровий'), ('емеральд', 'зелений'),
]


TINTS = [('рожев', 'рожевий'), ('блакитн', 'синій'), ('голуб', 'синій'), ('син', 'синій'), ('зелен', 'зелений'),
         ('чорн', 'чорний'), ('жовт', 'жовтий'), ('лимон', 'жовтий'), ('червон', 'червоний'), ('фіолет', 'фіолетовий'),
         ('бузков', 'фіолетовий'), ('коньячн', 'бурштиновий'), ('шампан', 'бурштиновий'), ('коричн', 'бурштиновий')]


def auto_tags(name):
    n = name.lower().replace('діамат', 'діамант').replace('дорожк', 'доріжк')
    t = []
    if 'комбінов' in n or 'комбінац' in n:
        t.append('комбіноване золото')
    elif 'кераміч' in n or 'керамік' in n:
        t.append('кераміка')
    elif 'срібл' in n or 'срібн' in n:
        t.append('срібло')
    elif 'біл' in n and 'золот' in n:
        t.append('біле золото')
    elif ('червон' in n or 'рожев' in n and 'золот' in n) and 'золот' in n:
        t.append('червоне золото')
    elif ('жовт' in n or 'лимон' in n) and 'золот' in n:
        t.append('жовте золото')
    if 'діамант' in n:
        t.append('діаманти')
    if 'фіаніт' in n:
        t.append('фіаніти')
    if 'перл' in n:
        t += ['перли', 'перламутровий']
    # "рожевими топазами", "чорним діамантом": a colour word in front of a stone beats the stone's usual colour
    tinted = {}
    for adj, word in re.findall(r'(\w+)\s+(?=(\w+))', n):
        col = next((c for a, c in TINTS if adj.startswith(a)), None)
        if col:
            tinted[word] = col
    def tint(stem, usual):
        return next((c for w, c in tinted.items() if w.startswith(stem)), usual)
    found = [(s, tint(s, c)) for s, c in STONES if s in n]
    if found:
        t.append('кольоровий камінь')
        t += [c for s, c in found if c]
    for stem in ('діамант', 'фіаніт'):
        c = tint(stem, None)
        if c:
            t.append(c)
    if 'без вставки' in n:
        t.append('без каміння')
    if 'печатк' in n or 'перстень' in n:
        t.append('печатка')
    elif 'обручк' in n:
        t.append('обручка')
    else:
        t.append('каблучка')
    if 'фаланг' in n:
        t.append('фалангова')
    if 'заручин' in n or 'помолвоч' in n:
        t.append('на заручини')
    for stem, tag in [('доріжк', 'доріжка'), ('масивн', 'масивна'), ('широк', 'масивна'), ('тонк', 'тонка'), ('серц', 'серце'), ('сердеч', 'серце'), ('розімкн', 'відкрита'), ('антистрес', 'рухливі елементи'),
                      ('змі', 'змія'), ('підвіс', 'підвіс'), ('рухлив', 'рухливі елементи'), ('емал', 'емаль'),
                      ('алмазн', 'алмазна грань'), ('класичн', 'гладка класика'), ('незамкн', 'відкрита'), ('квіт', 'квіти й листя'),
                      ('гілочк', 'квіти й листя'), ('конюшин', 'квіти й листя'), ('корон', 'фігурна'), ('пантер', 'фігурна'),
                      ('восьминіг', 'фігурна'), ('чорнінн', 'вінтаж'), ('ореол', 'ореол'), ('солітер', 'солітер'),
                      ('переплет', 'переплетення'), ('подвійн', 'переплетення'), ('ажурн', 'ажурна'), ('геометр', 'геометрія'),
                      ('бантик', 'фігурна'), ('метелик', 'фігурна'), ('зірк', 'фігурна'), ('безкінечн', 'фігурна'), ('ланцюж', 'ланцюжок')]:
        if stem in n and tag not in t:
            t.append(tag)
    return list(dict.fromkeys(t))


def metal_guess(im, name, price):
    """Colour of the metal from the photo: white metals have almost no warm pixels, red gold sits near 25°, yellow near 44°."""
    small = im.resize((180, 180))
    metal = warm = 0
    hues = []
    for r, g, b in small.getdata():
        if min(r, g, b) > 228:
            continue
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if v < 0.18:
            continue
        metal += 1
        if s > 0.16 and (h < 1 / 6 or h > 345 / 360):
            warm += 1
            hues.append(h * 360 if h < 0.5 else h * 360 - 360)
    if not metal:
        return None
    n = name.lower()
    if warm / metal < 0.2:
        return 'срібло' if 'срібл' in n or 'срібн' in n or ('золот' not in n and price and price < 4000) else 'біле золото'
    hues.sort()
    return 'жовте золото' if hues[len(hues) // 2] >= 37 else 'червоне золото'


def clean_label(name):
    s = re.split(r'\.\s*Артикул|\s+-\s+\d|\s*\(', name)[0]
    s = re.sub(r'["«»]', '', s).strip(' .')
    words = []
    for w in s.split():
        if re.search(r'\d', w):  # article numbers and sizes end the readable part
            break
        words.append(w)
    s = ' '.join(words).replace('Євпропейська', 'Європейська').replace('Золоте каблучка', 'Золота каблучка').replace('комбінованного', 'комбінованого').replace('діамат', 'діамант').replace('гранью', 'гранню').replace('дорожкою', 'доріжкою')
    s = re.sub(r'\.\s+(\S)', lambda m: ', ' + m.group(1).lower(), s)
    return s[:1].upper() + s[1:]


def sources(paths):
    for p in map(Path, paths):
        if p.is_dir():
            if (p / 'index.csv').exists():
                yield p.name, (lambda q=p: (q / 'index.csv').read_bytes()), (lambda f, q=p: (q / 'images' / f).read_bytes())
            for z in sorted(p.glob('*.zip')):
                yield from sources([z])
            for sub in sorted(x for x in p.iterdir() if x.is_dir()):
                yield from sources([sub])
        elif p.suffix.lower() == '.zip':
            zf = zipfile.ZipFile(p)
            names = {Path(n).name: n for n in zf.namelist()}
            if 'index.csv' not in names:
                print('  skip (no index.csv):', p.name)
                continue
            yield p.name, (lambda zf=zf, n=names['index.csv']: zf.read(n)), (lambda f, zf=zf, names=names: zf.read(names[f]))


def square(raw):
    """The ring on a white square, at the shop picture's own resolution."""
    im = Image.open(io.BytesIO(raw))
    im = ImageOps.exif_transpose(im)
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im)
    im = im.convert('RGB')
    w, h = im.size
    border = [im.getpixel((x, y)) for x in range(0, w, max(1, w // 40)) for y in (0, h - 1)] + \
             [im.getpixel((x, y)) for y in range(0, h, max(1, h // 40)) for x in (0, w - 1)]
    light = sum(1 for p in border if min(p) > 232) / len(border)
    if light > 0.85:  # studio shot: cut the empty margin, then give every ring the same breathing room
        diff = ImageChops.difference(im, Image.new('RGB', im.size, (255, 255, 255))).convert('L').point(lambda v: 255 if v > 18 else 0)
        box = diff.getbbox()
        if box:
            im = im.crop(box)
        w, h = im.size
        side = int(max(w, h) * 1.16)
        canvas = Image.new('RGB', (side, side), (255, 255, 255))
        canvas.paste(im, ((side - w) // 2, (side - h) // 2))
        im = canvas
    else:  # photo with its own background: centre square
        side = min(w, h)
        im = im.crop(((w - side) // 2, (h - side) // 2, (w - side) // 2 + side, (h - side) // 2 + side))
    return im


STONE_WORDS = ['діамант', 'фіаніт', 'перл', 'камін', 'камен'] + [s for s, _ in STONES]
INSTR = {'синій': 'синім', 'зелений': 'зеленим', 'червоний': 'червоним', 'рожевий': 'рожевим', 'фіолетовий': 'фіолетовим',
         'чорний': 'чорним', 'жовтий': 'жовтим', 'бурштиновий': 'бурштиновим'}


def stone_phrase(tags):
    """' з синім каменем і фіанітами' for the stone tags, '' when there are none."""
    parts = []
    if 'кольоровий камінь' in tags:
        cols = [c for c in tags if c in INSTR]
        parts.append(f'{INSTR[cols[0]]} каменем' if len(cols) == 1 and 'різнокольоровий' not in tags else 'кольоровим камінням')
    if 'перли' in tags:
        parts.append('перлами')
    if 'діаманти' in tags:
        parts.append('діамантами')
    if 'фіаніти' in tags:
        parts.append('фіанітами')
    if not parts:
        return ''
    return ' з ' + (', '.join(parts[:-1]) + ' і ' + parts[-1] if len(parts) > 1 else parts[0])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('src', nargs='+')
    ap.add_argument('--out', required=True)
    ap.add_argument('--id', default='rings')
    ap.add_argument('--name', default='Каблучки')
    ap.add_argument('--force', action='store_true', help='redo pictures that already exist')
    ap.add_argument('--strip', default='', help='comma-separated tags every item of this catalog shares anyway '
                                                '(e.g. "на заручини" for an engagement-only catalog): left out')
    ap.add_argument('--pack', type=int, default=1, choices=[1, 2],
                    help='pictures per served file: 2 only for hosts with a file limit (a claude.ai artifact holds 512)')
    a = ap.parse_args()
    out = Path(a.out)
    (out / 'img').mkdir(parents=True, exist_ok=True)
    (out / 'hd').mkdir(exist_ok=True)
    manual_path = out / 'manual.json'
    manual = json.loads(manual_path.read_text('utf-8')) if manual_path.exists() else {}
    strip = {t.strip() for t in a.strip.split(',') if t.strip()}

    items, seen_key, seen_img, seen_url, no_eye = [], set(), set(), {}, []
    for label, read_csv, read_img in sources(a.src):
        rows = list(csv.DictReader(io.StringIO(read_csv().decode('utf-8-sig'))))
        added = 0
        for r in rows:
            store, sku = r.get('store', '').strip().lower(), r.get('sku', '').strip()
            key = (store, re.sub(r'\W', '', sku.lower()))
            slug = r.get('url', '').rstrip('/').rsplit('/', 1)[-1].lower()
            if not store or not sku or key in seen_key or (slug and seen_url.get((store, slug), label) != label):  # same page in another source
                continue
            try:
                raw = read_img(r['file'])
            except (KeyError, FileNotFoundError):
                print('  no picture:', r.get('file'))
                continue
            h = hashlib.sha1(raw).hexdigest()
            if h in seen_img:
                continue
            seen_key.add(key)
            seen_img.add(h)
            seen_url[(store, slug)] = label
            iid = hashlib.sha1(f'{store}|{key[1]}'.encode()).hexdigest()[:8]
            m = manual.get(iid, {})
            if m.get('skip'):
                continue
            dst, hd = out / 'img' / f'{iid}.webp', out / 'hd' / f'{iid}.webp'
            if a.force or not dst.exists() or not hd.exists():
                full = None
                if a.force or not dst.exists():
                    full = square(raw)
                    full.resize((SIZE, SIZE), Image.LANCZOS).save(dst, 'WEBP', quality=80, method=6)
                if a.force or not hd.exists():
                    full = full or square(raw)
                    if full.size[0] >= HD_MIN:
                        side = min(HD, full.size[0])
                        full.resize((side, side), Image.LANCZOS).save(hd, 'WEBP', quality=78, method=5)
            price = int(float(r.get('price_uah') or 0))
            old = int(float(r.get('old_price_uah') or 0))
            tags = [t for t in auto_tags(r['name']) if t not in strip]
            for t in m.get('drop', []):
                if t in tags:
                    tags.remove(t)
            if m.get('metal'):
                tags = [t for t in tags if GROUP_OF.get(t) != 'Метал']
                tags.insert(0, m['metal'])
            elif not any(GROUP_OF.get(t) == 'Метал' for t in tags):
                g = metal_guess(Image.open(dst).convert('RGB'), r['name'], price)
                if g:
                    tags.insert(0, g)
            for t in m.get('add', []):
                if t not in tags:
                    tags.append(t)
            eye = m.get('eye', [])
            if eye:  # stone size, stone shape and width as the photo shows them
                kept = [t for t in tags if GROUP_OF.get(t) not in EYE_GROUPS]
                tags = kept + [t for t in eye if t not in kept]
                if 'без каміння' in tags and any(GROUP_OF.get(t) == 'Камінь' for t in tags):
                    tags[tags.index('без каміння')] = 'дрібне каміння'  # the shop lists stones too small to see in the photo
            elif not any(GROUP_OF.get(t) == 'Камінь' for t in tags):
                tags.append('без каміння')
            elif any(GROUP_OF.get(t) == 'Камінь' for t in tags) and 'без каміння' in tags:
                tags.remove('без каміння')
            if 'без каміння' in tags:
                tags = [t for t in tags if GROUP_OF.get(t) != 'Колір каменю']
            elif ('діаманти' in tags or 'фіаніти' in tags) and not any(GROUP_OF.get(t) == 'Колір каменю' for t in tags):
                tags.append('прозорий')
            unknown = [t for t in tags if t not in GROUP_OF]
            if unknown:
                print('  unknown tags', iid, unknown)
            order = list(GROUP_OF)
            tags = sorted(dict.fromkeys(tags), key=lambda t: order.index(t) if t in order else 999)
            # Price stays in the data for reference only: the app never shows it or learns from it,
            # so it cannot sway what someone picks.
            title = m.get('label') or clean_label(r['name'])
            if not m.get('label') and not any(w in title.lower() for w in STONE_WORDS):
                title += stone_phrase(tags)  # shops often just say "Каблучка срібна": say what the photo shows
            items.append({
                'id': iid, 'n': len(items) + 1, 'src': f'{out.as_posix()}/img/{iid}.webp',
                'label': title, 'price': price, 'old': old if old > price else 0,
                'store': STORES.get(store, store.title()),
                'url': r.get('url', '') if r.get('url', '').startswith('https://') and not m.get('gone') else '',
                'tags': tags,
            })
            if hd.exists():
                items[-1]['hd'] = f'{out.as_posix()}/hd/{iid}.webp'
            if not eye:
                no_eye.append(items[-1]['n'])
            added += 1
        print(f'{label}: {added} new of {len(rows)}')

    keep = {f'{x["id"]}.webp' for x in items}
    for f in [*(out / 'img').glob('*.webp'), *(out / 'hd').glob('*.webp')]:
        if f.name not in keep:
            f.unlink()
    # --pack 2: two pictures side by side in one file, the page shows one half (object-position).
    # Only for hosts that limit the number of files; single pictures in img/ are served otherwise.
    px, keep_px = out / 'px', set()
    if a.pack == 2:
        px.mkdir(exist_ok=True)
        for i in range(0, len(items) - 1, 2):
            pair = items[i:i + 2]
            name = 'p' + hashlib.sha1('|'.join(x['id'] for x in pair).encode()).hexdigest()[:9]
            dst = px / f'{name}.webp'
            if a.force or not dst.exists():
                sheet = Image.new('RGB', (1440, 720), 'white')
                for k, x in enumerate(pair):
                    sheet.paste(Image.open(out / 'img' / f'{x["id"]}.webp').convert('RGB').resize((720, 720)), (720 * k, 0))
                sheet.save(dst, 'WEBP', quality=82, method=6)
            keep_px.add(dst.name)
            for k, x in enumerate(pair):
                x['src'], x['pos'] = f'{out.as_posix()}/px/{name}.webp', k
    for f in px.glob('*.webp'):
        if f.name not in keep_px:
            f.unlink()
    if px.exists() and not any(px.iterdir()):
        px.rmdir()
    used = {t for x in items for t in x['tags']}
    cat = {
        'id': a.id, 'name': a.name, 'v': 1,
        'quiet': ['каблучка', 'прозорий'],  # learned from, left out of the taste profile
        'groups': {t: g for t, g in GROUP_OF.items() if t in used},
        'order': list(GROUPS),
        'items': items,
    }
    (out / 'catalog.json').write_text(json.dumps(cat, ensure_ascii=False, separators=(',', ':')), 'utf-8')
    served = list(px.glob('*.webp')) + [out / 'img' / f'{x["id"]}.webp' for x in items if '/img/' in x['src']]
    hds = [out / 'hd' / f'{x["id"]}.webp' for x in items if 'hd' in x]
    print(f'{len(items)} items in {len(served)} picture files, {sum(f.stat().st_size for f in served) / 1e6:.1f} MB;'
          f' {len(hds)} zoom pictures, {sum(f.stat().st_size for f in hds) / 1e6:.1f} MB -> {out}')
    if no_eye:
        print(f'WARNING: {len(no_eye)} items have no eye tags (stone size and width come from the name only): '
              f'{", ".join(map(str, no_eye[:40]))}{" ..." if len(no_eye) > 40 else ""}')
        print(f'  python -I tools/eye_tags.py sheets {out} <folder>   then   python -I tools/eye_tags.py merge {out} <codes.txt>')


if __name__ == '__main__':
    sys.exit(main())
