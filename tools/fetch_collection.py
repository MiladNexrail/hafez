"""Download the pieces of a hand-picked collection (text + all recitation timing files) from Ganjoor.

Run:  python tools/fetch_collection.py mantegh
"""
import json
import sys
import time
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_data import COLLECTIONS, SRC, piece_id  # noqa: E402

API = "https://api.ganjoor.net/api"
POEM_Q = ("&catInfo=false&catPoems=false&rhymes=false&recitations=true&images=false"
          "&songs=false&comments=false&verseDetails=true&navigation=false")


def get(url):
    for attempt in range(5):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "poetry-reader/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                body = r.read().decode("utf-8")
                if body.strip():
                    return body
        except Exception:  # noqa: BLE001
            if attempt == 4:
                raise
        time.sleep(5 + attempt * 10)
    raise RuntimeError("empty response: " + url)


def main(cid):
    coll = next(c for c in COLLECTIONS if c["id"] == cid)
    out = SRC / cid
    out.mkdir(parents=True, exist_ok=True)
    for path in coll["pieces"]:
        f = out / f"{piece_id(path)}.json"
        if not f.exists() or not json.loads(f.read_text(encoding="utf-8")).get("verses"):
            f.write_text(get(f"{API}/ganjoor/poem?url={path}{POEM_Q}"), encoding="utf-8")
            time.sleep(1)
        poem = json.loads(f.read_text(encoding="utf-8"))
        for r in poem.get("recitations", []):
            sf = out / f"sync{r['id']}.xml"
            if not sf.exists():
                sf.write_text(get(f"{API}/audio/xml/{r['id']}"), encoding="utf-8")
                time.sleep(0.5)
        print(f"{piece_id(path)}: {len(poem['verses'])} half-lines, {len(poem.get('recitations', []))} recitations", flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
