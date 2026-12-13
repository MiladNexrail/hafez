"""Download all Hafez ghazals (text + recitation list) and timing files for up to 3 recitations each.

Run:  python tools/fetch_hafez.py   (safe to re-run; skips files already downloaded)
"""
import json
import time
import urllib.request
from pathlib import Path

SRC = Path(__file__).resolve().parent / "source"
API = "https://api.ganjoor.net/api"
POEM_Q = ("&catInfo=false&catPoems=false&rhymes=false&recitations=true&images=false"
          "&songs=false&comments=false&verseDetails=true&navigation=false")


def get(url):
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "hafez-reader/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.read().decode("utf-8")
        except Exception as e:  # noqa: BLE001
            if attempt == 3:
                raise
            time.sleep(10 + attempt * 20)


def main():
    SRC.mkdir(exist_ok=True)
    n, missing = 1, 0
    while missing < 3:
        f = SRC / f"sh{n}.json"
        if not f.exists() or not json.loads(f.read_text(encoding="utf-8")).get("verses"):
            try:
                txt = get(f"{API}/ganjoor/poem?url=/hafez/ghazal/sh{n}{POEM_Q}")
            except Exception:  # noqa: BLE001  (404 past the last ghazal)
                missing += 1
                n += 1
                continue
            f.write_text(txt, encoding="utf-8")
            time.sleep(1.0)
        missing = 0
        poem = json.loads(f.read_text(encoding="utf-8"))
        # first 3 recitations that have a timing file (Ganjoor lists them best-first)
        for r in poem.get("recitations", [])[:3]:
            sf = SRC / f"sync{r['id']}.xml"
            if not sf.exists():
                try:
                    sf.write_text(get(f"{API}/audio/xml/{r['id']}"), encoding="utf-8")
                except Exception:  # noqa: BLE001
                    pass
                time.sleep(0.5)
        if n % 50 == 0:
            print("fetched up to", n, flush=True)
        n += 1
    print("done; last ghazal number:", n - 4)


if __name__ == "__main__":
    main()
