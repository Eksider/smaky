"""Download ring photos and data from Ukrainian jewellery shops, in the same format as the
hand-made archives (index.csv + images/), so tools/build_catalog.py can take them as they are.

Usage:
    python -I tools/fetch_shops.py --out "D:\\Каблучка\\web" --per-shop 100 --known data/rings/catalog.json
    python -I tools/fetch_shops.py --kind engagement --out "D:\\Заручини" --per-shop 110 --max-price 0

--kind engagement reads the shops' "for engagement" sections instead of all rings and leaves
out wedding bands. --max-price 0 takes rings at any price.

Polite by design: one request at a time, a pause between requests (longer where robots.txt asks),
only catalogue listing pages and the pictures from them. Rings already in the catalog are skipped.
Prices are saved for reference only; the app never shows them.
"""
import argparse
import csv
import html
import io
import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
MAX_PAGES = 40


def get(url, binary=False, tries=3):
    for k in range(tries):
        try:
            safe = urllib.parse.quote(url, safe=":/?=&%#+,;@~")  # some picture names have Cyrillic letters
            req = urllib.request.Request(safe, headers={'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9'})
            with urllib.request.urlopen(req, timeout=40) as r:
                data = r.read(40_000_000)
                return data if binary else data.decode('utf-8', 'replace')
        except Exception as e:  # network hiccup: wait and retry
            if k == tries - 1:
                print('   fail', url[:90], e)
                return None
            time.sleep(5 * (k + 1))


def num(s):
    s = re.sub(r'[^\d.,]', '', s or '').replace(',', '.')
    try:
        return int(float(s)) if s else 0
    except ValueError:
        return 0


def text(s):
    return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', ' ', s or ''))).strip()


# ---------- one parser per shop: html page -> list of items ----------

def p_zarina(page):
    out = []
    for b in re.split(r'<li data-product="', page)[1:]:
        u = re.search(r'class="product-item-link"\s+href="([^"]+)"[^>]*>(.*?)</a>', b, re.S)
        img = re.search(r'src="(https://zarina\.ua/media/catalog/product/cache/[0-9a-f]+/([^"]+?)\.(jpg|jpeg|png))"', b)
        if not u or not img:
            continue
        name = text(u.group(2))
        prices = dict((t, num(a)) for a, t in re.findall(r'data-price-amount="([\d.]+)"\s+data-price-type="(\w+)"', b))
        tail = re.search(r'((?:\s+\S*\d\S*)+)$', name)
        out.append({'sku': tail.group(1).strip() if tail else u.group(1).rstrip('/').rsplit('/', 1)[-1], 'name': name, 'url': u.group(1),
                    'price': prices.get('finalPrice', 0), 'old': prices.get('oldPrice', 0),
                    'img': f'https://zarina.ua/media/mf_webp/{img.group(3)}/media/catalog/product/{img.group(2)}.webp',
                    'img2': img.group(1).replace(re.search(r'/cache/[0-9a-f]+/', img.group(1)).group(0), '/cache/a6c52857580bce6f0c970cda33e4ab72/')})
    return out


def p_zolotiyvik(page):
    out = []
    for b in re.split(r'<li class="item product product-item">', page)[1:]:
        u = re.search(r'<a href="(https://zolotiyvik\.ua/ua/[^"]+\.html)"', b)
        img = re.search(r'<img class="product-image-photo[^"]*"\s+alt="([^"]*)"[^>]*?\ssrcset="(https://zolotiyvik\.ua/media/catalog/product/cache/[0-9a-f]+/([^" ]+))', b)
        if not u or not img:
            continue
        name = text(img.group(1))
        prices = dict((t, num(a)) for a, t in re.findall(r'data-price-amount="([\d.]+)"\s+data-price-type="(\w+)"', b))
        sku = re.search(r'Артикул[:\s]*([^\s()]+)', name)
        out.append({'sku': sku.group(1) if sku else u.group(1).rsplit('/', 1)[-1], 'name': name, 'url': u.group(1),
                    'price': prices.get('finalPrice', 0), 'old': prices.get('oldPrice', 0),
                    'img': 'https://zolotiyvik.ua/media/catalog/product/' + img.group(3)})
    return out


def p_aurum(page):
    out = []
    for b in re.split(r'<article class="product-preview', page)[1:]:
        u = re.search(r'<a href="(/ua/p/[^"]+)">\s*<h2 class="name">(.*?)</h2>', b, re.S)
        img = re.search(r'src="(/upload/resize_cache/iblock/[0-9a-f]+/767_767_1/[a-z0-9]+?)(?:350350)?\.(jpg|jpeg|png)"', b)
        if not u or not img:
            continue
        name = text(u.group(2))
        sku = re.search(r'(\d{5,})/?$', u.group(1).rstrip('/')) or re.search(r'(\d{5,})\s*$', name)
        out.append({'sku': sku.group(1) if sku else u.group(1), 'name': name, 'url': 'https://aurum.in.ua' + u.group(1),
                    'price': num((re.search(r'class="price-new">([^<]+)', b) or [None, ''])[1]),
                    'old': num((re.search(r'class="price-old">([^<]+)', b) or [None, ''])[1]),
                    'img': f'https://aurum.in.ua{img.group(1)}.{img.group(2)}'})
    return out


def p_ukrzoloto(page):
    out = []
    for b in re.split(r'<div class="product-card__content"', page)[1:]:
        u = re.search(r'<a href="(https://ukrzoloto\.ua/uk/product/[^"]+)"[^>]*data-sku="([^"]+)"', b)
        img = re.search(r'src="(https://img\.ukrzoloto\.ua/images/pr/)\d+_\d+(/[^"]+\.jpg)"', b)
        title = re.search(r'<div class="title">(.*?)</div>', b, re.S)
        if not u or not img or not title:
            continue
        out.append({'sku': u.group(2), 'name': text(title.group(1)), 'url': u.group(1),
                    'price': num((re.search(r'price__current"><span>([^<]+)', b) or [None, ''])[1]),
                    'old': num((re.search(r'price__old"><span>([^<]+)', b) or [None, ''])[1]),
                    'img': img.group(1) + '520_520' + img.group(2)})
    return out


def p_sova(page):
    out = []
    for m in re.finditer(r'<script type="application/ld\+json">(.*?)</script>', page, re.S):
        try:
            j = json.loads(m.group(1))
        except ValueError:
            continue
        if j.get('@type') != 'ItemList':
            continue
        for x in j.get('itemListElement', []):
            img = x.get('image') or ''
            if not x.get('url') or 'img.sovajewels.com' not in img:
                continue
            out.append({'sku': str(x.get('sku') or ''), 'name': text(x.get('name')), 'url': x['url'],
                        'price': num(str((x.get('offers') or {}).get('price', ''))), 'old': 0,
                        'img': re.sub(r'/\d+x\d+q\d+-', '/1000x1000q100-', img)})
    return out


SHOPS = {
    'zarina': ('https://zarina.ua/catalog/kolca?p={n}', p_zarina, 3.5),
    'zolotiyvik': ('https://zolotiyvik.ua/ua/kolca/?p={n}', p_zolotiyvik, 2.0),
    'aurum': ('https://aurum.in.ua/ua/c/koltsa/?PAGEN_2={n}', p_aurum, 2.0),
    'ukrzoloto': ('https://ukrzoloto.ua/uk/catalog/kabluchky/?page={n}', p_ukrzoloto, 2.0),
    'sova': ('https://sovajewels.com/ua/koltsa/?page={n}', p_sova, 2.0),
}

# Engagement rings: each shop's own "for engagement" section, same page layout as the ring catalogue.
ENGAGEMENT = {
    'zarina': 'https://zarina.ua/catalog/kolca/obruchalnie?p={n}',
    'zolotiyvik': 'https://zolotiyvik.ua/ua/kolca/l/tip_izdeliya:pomolvochnye/?p={n}',
    'aurum': 'https://aurum.in.ua/ua/c/koltsa/f/tip-izdeliya:pomolvochnye/?PAGEN_2={n}',
    'ukrzoloto': 'https://ukrzoloto.ua/uk/catalog/kabluchky/f/typ-dlia-zaruchyn/?page={n}',
    'sova': 'https://sovajewels.com/ua/koltsa/f/vid_izdeliya-is-na_zaruchuni/?page={n}',
}
BAND = re.compile(r'обручк', re.I)

RING = re.compile(r'каблучк|обручк|перстен|печатк|кільц', re.I)
SKIP = re.compile(r'чоловіч|дитяч|комплект|набір|сертифікат|подарунков|кольє|сережк|браслет', re.I)


def slug(url):
    return url.rstrip('/').rsplit('/', 1)[-1].lower()


def norm_sku(store, sku):
    return store, re.sub(r'\W', '', sku.lower())


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', required=True)
    ap.add_argument('--per-shop', type=int, default=100)
    ap.add_argument('--shops', default=','.join(SHOPS))
    ap.add_argument('--max-price', type=int, default=100000, help='skip dearer rings; 0 means no limit')
    ap.add_argument('--known', help='catalog.json whose rings are skipped')
    ap.add_argument('--kind', choices=['rings', 'engagement'], default='rings')
    a = ap.parse_args()

    known_urls, known_keys = set(), set()
    if a.known and Path(a.known).exists():
        for x in json.loads(Path(a.known).read_text('utf-8'))['items']:
            known_urls.add(slug(x.get('url', '')))
    root = Path(a.out)
    for d in root.glob('*/index.csv'):  # earlier runs
        for r in csv.DictReader(open(d, encoding='utf-8-sig')):
            known_urls.add(slug(r['url']))
            known_keys.add(norm_sku(r['store'], r['sku']))

    for store in a.shops.split(','):
        tmpl, parse, pause = SHOPS[store]
        if a.kind == 'engagement':
            tmpl = ENGAGEMENT[store]
        d = root / store
        (d / 'images').mkdir(parents=True, exist_ok=True)
        idx = d / 'index.csv'
        rows = list(csv.DictReader(open(idx, encoding='utf-8-sig'))) if idx.exists() else []
        got, empty = 0, 0
        print(f'== {store}: have {len(rows)}')
        for n in range(1, MAX_PAGES + 1):
            if got >= a.per_shop:
                break
            page = get(tmpl.format(n=n))
            if page is None and n == 1:  # some shops only serve page 1 without the page parameter
                page = get(tmpl.split('?')[0])
            time.sleep(pause)
            items = parse(page) if page else []
            print(f'  page {n}: {len(items)} on page')
            if not items:
                empty += 1
                if empty >= 2:
                    break
                continue
            for it in items:
                if got >= a.per_shop:
                    break
                key = norm_sku(store, it['sku'])
                if (not RING.search(it['name']) or SKIP.search(it['name']) or not it['price'] or (a.max_price and it['price'] > a.max_price)
                        or (a.kind == 'engagement' and BAND.search(it['name']))
                        or slug(it['url']) in known_urls or key in known_keys):
                    continue
                raw = get(it['img'], binary=True) or (get(it['img2'], binary=True) if it.get('img2') else None)
                time.sleep(pause)
                try:
                    im = Image.open(io.BytesIO(raw or b''))
                    im.verify()
                    w, h = Image.open(io.BytesIO(raw)).size
                    if min(w, h) < 300:
                        raise ValueError('too small')
                except Exception as e:
                    print('   bad picture', it['img'][:80], e)
                    continue
                ext = {'JPEG': 'jpg', 'PNG': 'png', 'WEBP': 'webp'}.get(im.format, 'jpg')
                fname = f'{store}_{re.sub(r"[^A-Za-z0-9-]", "_", it["sku"])[:40]}.{ext}'
                (d / 'images' / fname).write_bytes(raw)
                rows.append({'store': store, 'sku': it['sku'], 'name': it['name'], 'price_uah': it['price'],
                             'old_price_uah': it['old'] if it['old'] > it['price'] else '', 'url': it['url'], 'file': fname,
                             'image_source_url': it['img'], 'width_px': w, 'height_px': h})
                known_urls.add(slug(it['url']))
                known_keys.add(key)
                got += 1
            with open(idx, 'w', encoding='utf-8-sig', newline='') as f:  # save after every page
                wr = csv.DictWriter(f, fieldnames=['store', 'sku', 'name', 'price_uah', 'old_price_uah', 'url', 'file',
                                                   'image_source_url', 'width_px', 'height_px'])
                wr.writeheader()
                wr.writerows(rows)
        print(f'== {store}: +{got}, total {len(rows)}')


if __name__ == '__main__':
    sys.exit(main())
