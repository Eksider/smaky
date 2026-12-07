"""Check that the shop pages behind catalog items still exist.

Usage:
    python -I tools/check_links.py data/rings [--write]

Opens every shop link of <out>/catalog.json, one shop at a time per thread, with a pause
between requests (3 s for Zarina, as its robots.txt asks, 1 s elsewhere). A page counts as
gone when the shop answers 404/410 or redirects away from the product (to a category or the
home page). Out of stock is not gone: the page is still there.

Prints the gone items. With --write it marks them in <out>/manual.json ("gone": <link>), so
the next build_catalog.py run drops their "У магазині" link; the photo stays in the catalog.
Marked links are checked again on every run, and the mark is cleared when a page is back.
"""
import argparse
import json
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36'
PAUSE = {'Zarina': 3.0}


def check(url):
    """'ok', 'gone' or 'error' with a short reason."""
    safe = urllib.parse.quote(url, safe=":/?=&%#+,;@~")
    req = urllib.request.Request(safe, headers={'User-Agent': UA, 'Accept-Language': 'uk-UA,uk;q=0.9'})
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            final = urllib.parse.urlparse(r.geturl())
            want = urllib.parse.urlparse(safe)
            if final.path.rstrip('/') != want.path.rstrip('/'):
                return 'gone', f'redirect to {final.path[:60] or "/"}'
            return 'ok', str(r.status)
    except urllib.error.HTTPError as e:
        if e.code in (404, 410):
            return 'gone', str(e.code)
        return 'error', str(e.code)
    except Exception as e:  # network trouble: not a verdict about the page
        return 'error', type(e).__name__


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out', type=Path)
    ap.add_argument('--write', action='store_true', help='mark gone pages in manual.json')
    a = ap.parse_args()
    cat = json.loads((a.out / 'catalog.json').read_text('utf-8'))
    manual_path = a.out / 'manual.json'
    manual = json.loads(manual_path.read_text('utf-8')) if manual_path.exists() else {}
    by_store = defaultdict(list)
    for x in cat['items']:
        gone = manual.get(x['id'], {}).get('gone')
        if not x.get('url') and isinstance(gone, str):
            x['url'] = gone  # dropped earlier: see if the page is back
        if x.get('url'):
            by_store[x['store']].append(x)
    results, lock = {}, threading.Lock()

    def run(store, items):
        for i, x in enumerate(items):
            if i:
                time.sleep(PAUSE.get(store, 1.0))
            verdict = check(x['url'])
            if verdict[0] == 'error':  # one retry after a pause
                time.sleep(5)
                verdict = check(x['url'])
            with lock:
                results[x['id']] = verdict
                done = len(results)
            if done % 50 == 0:
                print(f'  {done} checked', flush=True)

    total = sum(map(len, by_store.values()))
    print(f'{total} links in {len(by_store)} shops')
    threads = [threading.Thread(target=run, args=kv) for kv in by_store.items()]
    for t in threads:
        t.start()
    for t in threads:
        t.join()

    gone = [x for x in cat['items'] if results.get(x['id'], ('',))[0] == 'gone']
    errors = [x for x in cat['items'] if results.get(x['id'], ('',))[0] == 'error']
    for x in gone:
        print(f'gone  #{x["n"]} {x["id"]} {x["store"]}: {results[x["id"]][1]}  {x["label"]}')
    for x in errors:
        print(f'error #{x["n"]} {x["id"]} {x["store"]}: {results[x["id"]][1]}  (not changed)')
    print(f'{total - len(gone) - len(errors)} ok, {len(gone)} gone, {len(errors)} could not be checked')
    if a.write:
        for x in cat['items']:
            v = results.get(x['id'], ('',))[0]
            if v == 'gone':
                manual.setdefault(x['id'], {})['gone'] = x['url']
            elif v == 'ok':
                manual.get(x['id'], {}).pop('gone', None)
        manual_path.write_text(json.dumps(manual, ensure_ascii=False, indent=1), 'utf-8')
        print(f'marked in {manual_path}; rebuild the catalog to drop their shop links')


if __name__ == '__main__':
    sys.exit(main())
