#!/usr/bin/env python3
"""Generate static preparedness data for the Cloudflare deployment.

Reads the committed backend snapshots and writes:
  <out>/overview.json
  <out>/tw_counties_index.json
  <out>/jp_prefs_index.json
  <out>/tw/cNN.json.gz
  <out>/jp/NN.json.gz
  <out>/tw_sample.json.gz
  <out>/jp_sample.json.gz
and a Cloudflare `_headers` file next to the asset root.
"""
from __future__ import annotations

import argparse
import gzip
import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
PREP = ROOT / "backend" / "data" / "preparedness"
JP_DIR = PREP / "jp_shelters"

HEADERS = """/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  Permissions-Policy: geolocation=(self), camera=(), microphone=()
  Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; connect-src 'self' https:; font-src 'self' data:; worker-src 'self' blob:; child-src 'self' blob:; frame-src 'self' https:; media-src 'self' blob: https:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
/_next/static/*
  Cache-Control: public, max-age=31536000, immutable
/data/preparedness/*
  Cache-Control: public, max-age=86400
"""


def sample(records: list[dict], count: int) -> list[dict]:
    if len(records) <= count:
        return list(records)
    step = len(records) / count
    return [records[min(len(records) - 1, int(i * step))] for i in range(count)]


def tw_feature(rec: dict) -> dict:
    props = {
        "id": rec.get("id"),
        "type": "shelter",
        "name": rec.get("n") or rec.get("a") or "",
        "kind": "air_raid",
        "country": "TW",
        "address": rec.get("a") or "",
        "lat": rec.get("la"),
        "lng": rec.get("lo"),
        "source": rec.get("src") or "npa",
    }
    if rec.get("c"):
        props["county"] = rec.get("c")
    if rec.get("cat"):
        props["category"] = rec.get("cat")
    if rec.get("cap") is not None:
        props["capacity"] = rec.get("cap")
    if rec.get("fl"):
        props["floor"] = rec.get("fl")
    if rec.get("no"):
        props["note"] = rec.get("no")
    return {
        "type": "Feature",
        "id": rec.get("id"),
        "geometry": {"type": "Point", "coordinates": [rec.get("lo"), rec.get("la")]},
        "properties": props,
    }


def jp_feature(rec: dict, pref_name: str) -> dict:
    props = {
        "id": rec.get("id"),
        "type": "shelter",
        "name": rec.get("n") or rec.get("a") or "",
        "kind": rec.get("k"),
        "country": "JP",
        "address": rec.get("a") or "",
        "lat": rec.get("la"),
        "lng": rec.get("lo"),
        "source": "gsi",
        "municipality": rec.get("m") or "",
        "prefecture": pref_name,
    }
    if rec.get("h") is not None:
        props["hazard_mask"] = rec.get("h")
    if rec.get("ac"):
        props["accepted"] = rec.get("ac")
    if rec.get("no"):
        props["note"] = rec.get("no")
    return {
        "type": "Feature",
        "id": rec.get("id"),
        "geometry": {"type": "Point", "coordinates": [rec.get("lo"), rec.get("la")]},
        "properties": props,
    }


def write_gz(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(path, "wt", encoding="utf-8", compresslevel=6) as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))


def bbox_of(records: list[dict]) -> list[float] | None:
    lats = [r["la"] for r in records if r.get("la") is not None]
    lngs = [r["lo"] for r in records if r.get("lo") is not None]
    if not lats or not lngs:
        return None
    return [round(min(lngs), 3), round(min(lats), 3), round(max(lngs), 3), round(max(lats), 3)]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=ROOT / "frontend" / "out" / "data" / "preparedness")
    args = parser.parse_args()
    out_dir: Path = args.out
    if out_dir.exists():
        shutil.rmtree(out_dir)
    (out_dir / "tw").mkdir(parents=True, exist_ok=True)
    (out_dir / "jp").mkdir(parents=True, exist_ok=True)

    tw_index = json.loads((PREP / "tw_shelters_index.json").read_text(encoding="utf-8"))
    jp_index = json.loads((PREP / "jp_shelters_index.json").read_text(encoding="utf-8"))
    content = json.loads((PREP / "preparedness_content.json").read_text(encoding="utf-8"))
    with gzip.open(PREP / "tw_shelters.json.gz", "rt", encoding="utf-8") as handle:
        tw_payload = json.load(handle)
    tw_records = tw_payload.get("records") or []

    by_county: dict[str, list[dict]] = {}
    for rec in tw_records:
        by_county.setdefault(str(rec.get("c") or ""), []).append(rec)

    counties = []
    for idx, entry in enumerate(tw_index.get("counties") or [], start=1):
        name = str(entry["name"])
        records = by_county.get(name, [])
        file_name = f"tw/c{idx:02d}.json.gz"
        write_gz(out_dir / file_name, {"records": records})
        counties.append({
            "name": name,
            "file": file_name,
            "count": len(records),
            "bbox": bbox_of(records),
        })
    tw_static_index = {
        "total": sum(c["count"] for c in counties),
        "counties": counties,
        "source": tw_index.get("source"),
    }
    (out_dir / "tw_counties_index.json").write_text(
        json.dumps(tw_static_index, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    pref_names = {str(p["code"]): str(p["name"]) for p in jp_index.get("prefectures") or []}
    prefs = []
    jp_emergency_sample: list[dict] = []
    jp_shelter_sample: list[dict] = []
    for entry in jp_index.get("prefectures") or []:
        code = str(entry["code"])
        src = JP_DIR / f"{code}.json.gz"
        dst = out_dir / "jp" / f"{code}.json.gz"
        shutil.copyfile(src, dst)
        prefs.append({
            "code": code,
            "name": pref_names.get(code, str(entry.get("name") or code)),
            "file": f"jp/{code}.json.gz",
            "emergency": int(entry.get("emergency") or 0),
            "shelter": int(entry.get("shelter") or 0),
            "bbox": entry.get("bbox"),
        })
        with gzip.open(src, "rt", encoding="utf-8") as handle:
            payload = json.load(handle)
        for rec in payload.get("e") or []:
            jp_emergency_sample.append(rec)
        for rec in payload.get("s") or []:
            jp_shelter_sample.append(rec)
    jp_static_index = {
        "total_emergency": sum(p["emergency"] for p in prefs),
        "total_shelter": sum(p["shelter"] for p in prefs),
        "prefectures": prefs,
        "hazards": jp_index.get("hazards"),
        "source": jp_index.get("source"),
    }
    (out_dir / "jp_prefs_index.json").write_text(
        json.dumps(jp_static_index, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    tw_sample = sample(tw_records, 2500)
    jp_sample = sample(jp_emergency_sample, 1500) + sample(jp_shelter_sample, 1000)
    tw_fc = {"type": "FeatureCollection", "features": [tw_feature(r) for r in tw_sample]}
    jp_fc = {
        "type": "FeatureCollection",
        "features": [
            jp_feature(r, pref_names.get(str(r.get("id") or "")[1:3], ""))
            for r in jp_sample
        ],
    }
    write_gz(out_dir / "tw_sample.json.gz", tw_fc)
    write_gz(out_dir / "jp_sample.json.gz", jp_fc)

    overview = {
        "schema": 1,
        "mode": "static",
        "shelters": {
            "tw": {**tw_index, "counties": counties, "total": tw_static_index["total"]},
            "jp": {**jp_index, "prefectures": prefs},
        },
        "content": content,
        "sources": {"mode": "static-assets"},
    }
    (out_dir / "overview.json").write_text(
        json.dumps(overview, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )
    headers_path = out_dir.parent.parent / "_headers"
    headers_path.write_text(HEADERS, encoding="utf-8")
    print(json.dumps({
        "out": str(out_dir),
        "tw_counties": len(counties),
        "jp_prefectures": len(prefs),
        "tw_sample": len(tw_fc["features"]),
        "jp_sample": len(jp_fc["features"]),
        "files": sum(1 for _ in out_dir.rglob("*") if _.is_file()),
        "size_bytes": sum(p.stat().st_size for p in out_dir.rglob("*") if p.is_file()),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
