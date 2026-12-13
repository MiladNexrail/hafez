"""Build the app data from Ganjoor source files + explanation files.

Writes:
  data/index.js            -> window.LIBRARY: collections and their item lists (small, loaded at start)
  data/<collection>/<id>.json  -> one file per piece (text, explanations, recitations), loaded on demand

Run:  python tools/build_data.py   (from the hafez-app folder)
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TOOLS = ROOT / "tools"
SRC = TOOLS / "source"
EXPL = TOOLS / "explanations"
DATA = ROOT / "data"

FA_DIGITS = str.maketrans("0123456789", "۰۱۲۳۴۵۶۷۸۹")
HARAKAT = re.compile("[ً-ٰٟۡ]")

# Hand-picked voices for the first three ghazals; others use Ganjoor's first three with timing files
HAFEZ_RECITATIONS = {1: [2840, 338, 2935], 3: [2842, 348, 2945], 255: [4520, 932, 3647]}

COLLECTIONS = [
    {
        "id": "hafez",
        "title": "دیوان حافظ",
        "subtitle": "غزل‌ها با خوانش و شرح بیت به بیت",
        "itemLabel": "غزل",
        "featured": [1, 3, 255],
    },
    {
        "id": "mantegh",
        "title": "منطق‌الطیر عطار",
        "subtitle": "حکایت‌های سفر مرغان به سوی سیمرغ، با خوانش و شرح",
        "itemLabel": "حکایت",
        "listBy": "name",
        # in book order; ends with the thirty birds before the Simorgh
        "pieces": [
            "/attar/manteghotteyr/bolbol/sh2",
            "/attar/manteghotteyr/baaz/sh2",
            "/attar/manteghotteyr/porsesh/sh4",
            "/attar/manteghotteyr/hodhod/sh2",
            "/attar/manteghotteyr/ozr-morghan/sh1",
            "/attar/manteghotteyr/ozr-morghan/sh9",
            "/attar/manteghotteyr/ozr-morghan/sh16",
            "/attar/manteghotteyr/ozr-morghan/sh37",
            "/attar/manteghotteyr/ozr-morghan/sh39",
            "/attar/manteghotteyr/ozr-morghan/sh42",
            "/attar/manteghotteyr/ozr-morghan/sh45",
            "/attar/manteghotteyr/ozr-morghan/sh58",
            "/attar/manteghotteyr/ozr-morghan/sh64",
            "/attar/manteghotteyr/ozr-morghan/sh74",
            "/attar/manteghotteyr/ozr-morghan/sh76",
            "/attar/manteghotteyr/ozr-morghan/sh86",
            "/attar/manteghotteyr/ozr-morghan/sh95",
            "/attar/manteghotteyr/vadi-eshgh/sh3",
            "/attar/manteghotteyr/vadi-eshgh/sh4",
            "/attar/manteghotteyr/vadi-marefat/sh3",
            "/attar/manteghotteyr/vadi-esteghna/sh6",
            "/attar/manteghotteyr/vadi-esteghna/sh7",
            "/attar/manteghotteyr/vad-towhid/sh5",
            "/attar/manteghotteyr/vadi-faghr/sh4",
            "/attar/manteghotteyr/vadi-heyrat/sh4",
            "/attar/manteghotteyr/30-morgh/sh3",
            "/attar/manteghotteyr/30-morgh/sh4",
        ],
        "featured": [],
    },
]


def piece_id(path):
    """'/attar/manteghotteyr/ozr-morghan/sh1' -> 'ozr-morghan-sh1'"""
    parts = path.strip("/").split("/")
    return "-".join(parts[-2:])


def fa(n):
    return str(n).translate(FA_DIGITS)


def load_sync(rec_id, src_dir):
    f = src_dir / f"sync{rec_id}.xml"
    if not f.exists():
        return None
    raw = f.read_text(encoding="utf-8")
    if raw.startswith('"'):
        raw = json.loads(raw)
    pairs = re.findall(
        r"<VerseOrder>(-?\d+)</VerseOrder>\s*<AudioMiliseconds>(\d+)</AudioMiliseconds>", raw
    )
    # VerseOrder is the 0-based index of the half-line (mesra); -1 marks the end
    sync = [[int(v), int(ms)] for v, ms in pairs if int(v) >= 0]
    return sync or None


def pick_recitations(poem, src_dir, wanted=None):
    recs_by_id = {r["id"]: r for r in poem.get("recitations", [])}
    ids = wanted or [r["id"] for r in poem.get("recitations", [])[:3]]
    out = []
    for rid in ids:
        r = recs_by_id.get(rid)
        sync = load_sync(rid, src_dir) if r else None
        if r and sync:
            out.append({"id": rid, "artist": r["audioArtist"], "src": r["mp3Url"], "sync": sync})
    return out


def build_hafez(coll):
    out_dir = DATA / coll["id"]
    out_dir.mkdir(parents=True, exist_ok=True)
    items = []
    nums = sorted(int(p.stem[2:]) for p in SRC.glob("sh*.json"))
    for num in nums:
        poem = json.loads((SRC / f"sh{num}.json").read_text(encoding="utf-8"))
        if not poem.get("verses"):
            print(f"  skip ghazal {num}: no text downloaded yet")
            continue
        mesras = [v["text"].strip() for v in sorted(poem["verses"], key=lambda v: v["vOrder"])]
        if len(mesras) % 2:
            print(f"  skip ghazal {num}: odd number of half-lines")
            continue
        ef = EXPL / coll["id"] / f"{num}.json"
        e = json.loads(ef.read_text(encoding="utf-8")) if ef.exists() else None
        if e and len(e["beyts"]) * 2 != len(mesras):
            print(f"  ghazal {num}: explanation count mismatch, ignoring explanations")
            e = None
        beyts = []
        for i in range(0, len(mesras), 2):
            b = {"m1": mesras[i], "m2": mesras[i + 1]}
            if e:
                b.update(e["beyts"][i // 2])
            beyts.append(b)
        recs = pick_recitations(poem, SRC, HAFEZ_RECITATIONS.get(num))
        piece = {
            "id": str(num),
            "num": num,
            "numFa": fa(num),
            "name": e["name"] if e else HARAKAT.sub("", mesras[0]).split("،")[0][:40],
            "intro": e["intro"] if e else "",
            "hasSharh": bool(e),
            "source": f"https://ganjoor.net/hafez/ghazal/sh{num}",
            "beyts": beyts,
            "recitations": recs,
        }
        (out_dir / f"{num}.json").write_text(json.dumps(piece, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        items.append({
            "id": str(num),
            "numFa": fa(num),
            "first": HARAKAT.sub("", mesras[0]),
            "name": piece["name"],
            "beyts": len(beyts),
            "recs": len(recs),
            "sharh": bool(e),
        })
    return items


def build_picked(coll):
    """Hand-picked pieces (e.g. tales from a masnavi), optionally cut short at explanation["end"] beyts."""
    src_dir = SRC / coll["id"]
    out_dir = DATA / coll["id"]
    out_dir.mkdir(parents=True, exist_ok=True)
    items = []
    for n, path in enumerate(coll["pieces"], 1):
        pid = piece_id(path)
        f = src_dir / f"{pid}.json"
        if not f.exists():
            print(f"  skip {pid}: not downloaded")
            continue
        poem = json.loads(f.read_text(encoding="utf-8"))
        verses = [v for v in sorted(poem.get("verses") or [], key=lambda v: v["vOrder"])]
        mesras = [v["text"].strip() for v in verses]
        if not mesras or len(mesras) % 2:
            print(f"  skip {pid}: {len(mesras)} half-lines")
            continue
        ef = EXPL / coll["id"] / f"{pid}.json"
        e = json.loads(ef.read_text(encoding="utf-8")) if ef.exists() else None
        total = len(mesras) // 2
        end = min(int(e.get("end") or total), total) if e else total
        if e and len(e["beyts"]) != end:
            print(f"  {pid}: {len(e['beyts'])} explanations for {end} beyts, ignoring explanations")
            e, end = None, total
        beyts = []
        for i in range(end):
            b = {"m1": mesras[2 * i], "m2": mesras[2 * i + 1]}
            if e:
                b.update(e["beyts"][i])
            beyts.append(b)
        recs = pick_recitations(poem, src_dir, [r["id"] for r in poem.get("recitations", [])])
        for r in recs:
            stop = next((t for m, t in r["sync"] if m == 2 * end), None)
            r["sync"] = [x for x in r["sync"] if x[0] < 2 * end]
            if end < total and stop:
                r["stopMs"] = stop
        title = re.sub(r"^بخش\s*[\d۰-۹]+\s*-\s*", "", poem.get("title", "")).strip()
        name = (e or {}).get("name") or title
        piece = {
            "id": pid, "num": n, "numFa": fa(n), "name": name,
            "intro": (e or {}).get("intro", ""), "hasSharh": bool(e),
            "source": "https://ganjoor.net" + path,
            "beyts": beyts, "recitations": recs,
        }
        (out_dir / f"{pid}.json").write_text(json.dumps(piece, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        items.append({"id": pid, "numFa": fa(n), "first": HARAKAT.sub("", mesras[0]), "name": name,
                      "beyts": len(beyts), "recs": len(recs), "sharh": bool(e)})
    return items


BUILDERS = {"hafez": build_hafez, "mantegh": build_picked}


def main():
    lib = []
    for coll in COLLECTIONS:
        items = BUILDERS[coll["id"]](coll)
        lib.append({**{k: coll[k] for k in ("id", "title", "subtitle", "itemLabel")},
                    "listBy": coll.get("listBy", "first"),
                    "featured": [str(x) for x in coll.get("featured", [])],
                    "items": items})
        print(f"{coll['id']}: {len(items)} items, {sum(i['sharh'] for i in items)} with explanations, "
              f"{sum(1 for i in items if i['recs'])} with recitations")
    js = ("// Generated by tools/build_data.py. Do not edit by hand.\nwindow.LIBRARY = "
          + json.dumps(lib, ensure_ascii=False, separators=(",", ":")) + ";\n")
    (DATA / "index.js").write_text(js, encoding="utf-8")
    old = DATA / "ghazals.js"
    if old.exists():
        old.unlink()


if __name__ == "__main__":
    main()
