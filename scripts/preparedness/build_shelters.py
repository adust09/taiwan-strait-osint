#!/usr/bin/env python3
"""Build compact shelter datasets for the preparedness layer.

Inputs (not shipped):
  --jp-api   checkout of https://github.com/motohasystem/jp-shelter-api (docs/api/v0)
  --tw-npa   checkout/download of kiang/npa.gov.tw docs/json (fallback for counties)
  --tw-official  directory with official county open-data exports (optional)

Outputs gzip-compressed JSON under backend/data/preparedness/.
Source URLs and licences are recorded in the generated index files.
"""
from __future__ import annotations

import argparse
import csv
import gzip
import json
import math
import re
from pathlib import Path

PREFECTURES = {
    "01": "北海道", "02": "青森県", "03": "岩手県", "04": "宮城県", "05": "秋田県",
    "06": "山形県", "07": "福島県", "08": "茨城県", "09": "栃木県", "10": "群馬県",
    "11": "埼玉県", "12": "千葉県", "13": "東京都", "14": "神奈川県", "15": "新潟県",
    "16": "富山県", "17": "石川県", "18": "福井県", "19": "山梨県", "20": "長野県",
    "21": "岐阜県", "22": "静岡県", "23": "愛知県", "24": "三重県", "25": "滋賀県",
    "26": "京都府", "27": "大阪府", "28": "兵庫県", "29": "奈良県", "30": "和歌山県",
    "31": "鳥取県", "32": "島根県", "33": "岡山県", "34": "広島県", "35": "山口県",
    "36": "徳島県", "37": "香川県", "38": "愛媛県", "39": "高知県", "40": "福岡県",
    "41": "佐賀県", "42": "長崎県", "43": "熊本県", "44": "大分県", "45": "宮崎県",
    "46": "鹿児島県", "47": "沖縄県",
}

# GSI hazard flags in the order used by the shelter CSV.
JP_HAZARDS = [
    "洪水", "崖崩れ、土石流及び地滑り", "高潮", "地震", "津波",
    "大規模な火事", "内水氾濫", "火山現象",
]

TW_COUNTIES = [
    "南投縣", "嘉義市", "嘉義縣", "基隆市", "宜蘭縣", "屏東縣", "彰化縣", "新北市",
    "新竹市", "新竹縣", "桃園市", "澎湖縣", "臺中市", "臺北市", "臺南市", "臺東縣",
    "花蓮縣", "苗栗縣", "連江縣", "金門縣", "雲林縣", "高雄市",
]


def _num(value: object) -> float | None:
    if value is None:
        return None
    text = str(value).strip().replace("人", "").replace(",", "").replace("，", "")
    if not text:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _coord_pair(value: object) -> tuple[float, float] | None:
    """Parse 'lat,lng' (also full-width comma / spaces) into (lat, lng)."""
    if value is None:
        return None
    parts = re.split(r"[,，\s]+", str(value).strip())
    nums = []
    for part in parts:
        try:
            nums.append(float(part))
        except ValueError:
            pass
    if len(nums) < 2:
        return None
    return nums[0], nums[1]


def _valid_tw(lat: float, lng: float) -> bool:
    return 21.0 <= lat <= 26.5 and 118.0 <= lng <= 123.0


def _valid_jp(lat: float, lng: float) -> bool:
    return 24.0 <= lat <= 46.0 and 122.0 <= lng <= 146.0


def _tw_record(rec: dict, county: str, source: str) -> dict | None:
    lat = _num(rec.get("lat"))
    lng = _num(rec.get("lng"))
    if lat is None or lng is None or not _valid_tw(lat, lng):
        return None
    name = str(rec.get("name") or "").strip()
    category = str(rec.get("category") or "").strip()
    address = str(rec.get("address") or "").strip()
    raw_id = str(rec.get("id") or "").strip()
    out = {
        "id": f"tw:{county}:{raw_id}" if raw_id else f"tw:{county}:{rec.get('index', '')}",
        "k": "air_raid",
        "n": name or category or address,
        "a": address,
        "c": county,
        "la": round(lat, 6),
        "lo": round(lng, 6),
    }
    if category and category != out["n"]:
        out["cat"] = category
    if rec.get("capacity") is not None:
        out["cap"] = rec["capacity"]
    if rec.get("floor"):
        out["fl"] = str(rec["floor"])
    if rec.get("note"):
        out["no"] = str(rec["note"])
    out["src"] = source
    return out


def load_npa(root: Path) -> dict[str, list[dict]]:
    by_county: dict[str, list[dict]] = {}
    for county in TW_COUNTIES:
        path = root / f"{county}.json"
        if not path.exists():
            continue
        payload = json.loads(path.read_text(encoding="utf-8"))
        rows = []
        for index, feature in enumerate(payload.get("features") or []):
            props = feature.get("properties") or {}
            geom = feature.get("geometry") or {}
            coords = geom.get("coordinates") if geom.get("type") == "Point" else None
            lat = lng = None
            if isinstance(coords, list) and len(coords) >= 2:
                try:
                    lng, lat = float(coords[0]), float(coords[1])
                except (TypeError, ValueError):
                    lng = lat = None
            if lng is None or lat is None:
                pair = _coord_pair(props.get("緯經度") or props.get("經緯度") or props.get("經緯度"))
                if pair:
                    lat, lng = pair
                else:
                    lat = _num(props.get("緯度"))
                    lng = _num(props.get("經度"))
                    if lat is not None and lng is not None and lat < 30 and lng > 100:
                        pass  # expected
                    elif lat is not None and lng is not None:
                        lat, lng = lng, lat
            name = str(props.get("建築物名稱") or props.get("類別") or "").strip()
            address = str(props.get("地址") or props.get("座落") or props.get("placemark_address") or "").strip()
            rec = {
                "id": str(props.get("電腦編號") or props.get("編號") or "").strip(),
                "index": index,
                "name": name,
                "category": str(props.get("類別") or "").strip(),
                "address": address,
                "lat": lat,
                "lng": lng,
                "capacity": _num(props.get("可容納人數") or props.get("分配容量") or props.get("容量") or props.get("新計算容量") or props.get("容量 （自動計算）")),
                "floor": props.get("地下樓層數") or props.get("避難樓層") or props.get("地下避難樓層") or props.get("避難所在之地下樓層數") or props.get("地下樓 層數") or "",
                "note": props.get("備註") or props.get("備考") or "",
            }
            if lat is None or lng is None:
                continue
            item = _tw_record(rec, county, "npa-map")
            if item:
                rows.append(item)
        by_county[county] = rows
    return by_county


def read_csv_rows(path: Path) -> list[dict]:
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


def load_official(official_root: Path) -> dict[str, list[dict]]:
    """Normalize the county open-data exports we can parse reliably."""
    by_county: dict[str, list[dict]] = {}
    if not official_root.exists():
        return by_county

    # Taipei (CSV, same columns as the NPA map)
    p = official_root / "151681.csv"
    if p.exists():
        rows = []
        for index, r in enumerate(read_csv_rows(p)):
            pair = _coord_pair(r.get("緯經度"))
            lat, lng = pair if pair else (None, None)
            rec = {
                "id": r.get("電腦編號") or "",
                "index": index,
                "name": r.get("建築物名稱") or r.get("類別") or "",
                "category": r.get("類別") or "",
                "address": r.get("地址") or "",
                "lat": lat, "lng": lng,
                "capacity": _num(r.get("可容納人數")),
                "floor": r.get("地下樓層數") or "",
                "note": r.get("備註") or "",
            }
            item = _tw_record(rec, "臺北市", "taipei-open-data")
            if item:
                rows.append(item)
        by_county["臺北市"] = rows

    # New Taipei (CSV; the latitude column holds longitude, and vice versa)
    p = official_root / "123701.csv"
    if p.exists():
        rows = []
        for index, r in enumerate(read_csv_rows(p)):
            lng = _num(r.get("latitude"))
            lat = _num(r.get("longitude"))
            if lat is not None and lng is not None and not _valid_tw(lat, lng):
                lat, lng = lng, lat
            rec = {
                "id": r.get("number") or "",
                "index": index,
                "name": r.get("category") or "",
                "category": r.get("category") or "",
                "address": r.get("address") or "",
                "lat": lat, "lng": lng,
                "capacity": _num(r.get("capacity")),
                "floor": r.get("floor") or "",
                "note": r.get("note") or "",
            }
            item = _tw_record(rec, "新北市", "newtaipei-open-data")
            if item:
                rows.append(item)
        by_county["新北市"] = rows

    # Taoyuan (CSV with split address parts)
    p = official_root / "151818.csv"
    if p.exists():
        rows = []
        for index, r in enumerate(read_csv_rows(p)):
            addr_parts = [
                r.get("地址_路") or "", r.get("地址_街") or "", r.get("地址_段") or "",
                r.get("地址_巷") or "", r.get("地址_弄") or "", r.get("地址_號") or "",
                r.get("地址_之號") or "", r.get("地址_樓") or "", r.get("地址_其他") or "",
            ]
            addr = "".join(x.strip() for x in addr_parts if x and x.strip() and x.strip() != "N/A")
            lat = _num(r.get("緯度"))
            lng = _num(r.get("經度"))
            rec = {
                "id": "",
                "index": index,
                "name": r.get("建築物名稱") or "",
                "category": "",
                "address": addr,
                "lat": lat, "lng": lng,
                "capacity": _num(r.get("可容納人數")),
                "floor": r.get("地下樓層數") or "",
                "note": r.get("備註") or "",
            }
            item = _tw_record(rec, "桃園市", "taoyuan-open-data")
            if item:
                rows.append(item)
        by_county["桃園市"] = rows

    # Changhua (CSV)
    p = official_root / "151769.csv"
    if p.exists():
        rows = []
        for index, r in enumerate(read_csv_rows(p)):
            addr = "".join(
                x.strip() for x in [
                    r.get("地址(街道名稱)") or "", r.get("地址(巷)") or "", r.get("地址(弄)") or "",
                    r.get("地址(號)") or "", r.get("地址(附號)") or "",
                ] if x and x.strip()
            )
            rec = {
                "id": r.get("電腦編號") or "",
                "index": index,
                "name": r.get("建築物名稱") or "",
                "category": "",
                "address": addr,
                "lat": _num(r.get("緯度")),
                "lng": _num(r.get("經度")),
                "capacity": _num(r.get("容量人數")),
                "floor": r.get("地下避難樓層") or "",
                "note": r.get("備註") or "",
            }
            item = _tw_record(rec, "彰化縣", "changhua-open-data")
            if item:
                rows.append(item)
        by_county["彰化縣"] = rows

    # Pingtung (JSON; replaces an almost-empty fallback record set)
    p = official_root / "151578.json"
    if p.exists():
        rows = []
        data = json.loads(p.read_text(encoding="utf-8"))
        for index, r in enumerate(data if isinstance(data, list) else []):
            pair = _coord_pair(r.get("LatitudeAndLongitude"))
            lat, lng = pair if pair else (None, None)
            rec = {
                "id": r.get("SerialNum") or "",
                "index": index,
                "name": r.get("BuildingName") or r.get("Category") or "",
                "category": r.get("Category") or "",
                "address": r.get("Address") or "",
                "lat": lat, "lng": lng,
                "capacity": _num(r.get("Capacity")),
                "floor": r.get("BasementLevelsNum") or "",
                "note": r.get("Notes") or "",
            }
            item = _tw_record(rec, "屏東縣", "pingtung-open-data")
            if item:
                rows.append(item)
        by_county["屏東縣"] = rows

    return by_county


def build_tw(npa_root: Path, official_root: Path, out_dir: Path) -> dict:
    records_by_county = load_npa(npa_root)
    official = load_official(official_root)
    used = {}
    for county, rows in official.items():
        if rows:
            records_by_county[county] = rows
            used[county] = "official-open-data"
    for county in TW_COUNTIES:
        used.setdefault(county, "npa-map")

    all_records: list[dict] = []
    counties_meta = []
    seen_ids: set[str] = set()
    for county in TW_COUNTIES:
        rows = []
        for ordinal, rec in enumerate(records_by_county.get(county, [])):
            key = rec.get("id") or f"tw:{county}:row-{ordinal}"
            if key in seen_ids:
                key = f"{key}:{ordinal}"
            seen_ids.add(key)
            rec["id"] = key
            rows.append(rec)
        all_records.extend(rows)
        counties_meta.append({
            "name": county,
            "count": len(rows),
            "source": used.get(county, "npa-map"),
        })

    out_dir.mkdir(parents=True, exist_ok=True)
    with gzip.open(out_dir / "tw_shelters.json.gz", "wt", encoding="utf-8", compresslevel=6) as handle:
        json.dump({"type": "air_raid", "records": all_records}, handle, ensure_ascii=False, separators=(",", ":"))
    index = {
        "schema": 1,
        "source": {
            "title": "全國防空避難設施（地方政府開放資料・內政部警政署防空避難專區）",
            "source_page": "https://adr.npa.gov.tw/adr-web/ShelterInfo.html",
            "open_data_index": "https://data.gov.tw/applications/136114",
            "fallback_dataset": "https://github.com/kiang/npa.gov.tw (MIT; data from NPA public map)",
            "license_note": "地方政府開放資料依政府資料開放授權條款第1版；部分縣市經 NPA 公開地圖備份整理，授權狀態請以原始資料集為準。",
            "generated_at": "2026-12-31",
            "note": "座標為公開登錄點位，不代表入口、目前開放狀態或可用容量。平時不可擅自進入私有建築。",
        },
        "total": len(all_records),
        "counties": counties_meta,
    }
    (out_dir / "tw_shelters_index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")
    return index


def _jp_record(props: dict, kind: str, hazard_mask: int | None) -> dict | None:
    name = str(props.get("施設・場所名") or "").strip()
    address = str(props.get("住所") or "").strip()
    municipality = str(props.get("都道府県名及び市町村名") or "").strip()
    if not name and not address:
        return None
    out = {
        "id": str(props.get("共通ID") or "").strip(),
        "k": kind,
        "n": name or address,
        "a": address,
        "m": municipality,
        "la": None,
        "lo": None,
        "h": hazard_mask,
    }
    return out


def build_jp(api_root: Path, out_dir: Path) -> dict:
    out_root = out_dir / "jp_shelters"
    out_root.mkdir(parents=True, exist_ok=True)
    by_pref: dict[str, dict] = {code: {"p": code, "name": name, "e": [], "s": []} for code, name in PREFECTURES.items()}
    seen: set[str] = set()
    for kind, source_dir, bucket in [
        ("emergency", api_root / "emergency", "e"),
        ("shelter", api_root / "evacuation", "s"),
    ]:
        for path in sorted(source_dir.glob("*.json")):
            code = path.name[:2]
            if code not in by_pref:
                continue
            try:
                payload = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, UnicodeDecodeError, json.JSONDecodeError):
                continue
            for feature in payload.get("features") or []:
                props = feature.get("properties") or {}
                if kind == "emergency":
                    mask = 0
                    for bit, hazard in enumerate(JP_HAZARDS):
                        if str(props.get(hazard) or "").strip() == "1":
                            mask |= 1 << bit
                else:
                    mask = None
                rec = _jp_record(props, kind, mask)
                if not rec:
                    continue
                geom = feature.get("geometry") or {}
                coords = geom.get("coordinates") if geom.get("type") == "Point" else None
                if not (isinstance(coords, list) and len(coords) >= 2):
                    continue
                try:
                    lng, lat = float(coords[0]), float(coords[1])
                except (TypeError, ValueError):
                    continue
                if not _valid_jp(lat, lng):
                    continue
                rid = rec["id"] or f"{code}-{kind}-{len(by_pref[code][bucket])}"
                if rid in seen:
                    continue
                seen.add(rid)
                rec["id"] = rid
                rec["la"] = round(lat, 6)
                rec["lo"] = round(lng, 6)
                if kind == "shelter":
                    accepted = str(props.get("受入対象者") or "").strip()
                    note = str(props.get("備考") or "").strip()
                    if accepted:
                        rec["ac"] = accepted
                    if note:
                        rec["no"] = note
                by_pref[code][bucket].append(rec)

    prefectures_meta = []
    for code in sorted(PREFECTURES):
        payload = by_pref[code]
        with gzip.open(out_root / f"{code}.json.gz", "wt", encoding="utf-8", compresslevel=6) as handle:
            json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
        coords = [
            (row["la"], row["lo"])
            for row in (*payload["e"], *payload["s"])
            if row.get("la") is not None and row.get("lo") is not None
        ]
        bbox = None
        if coords:
            lats = [c[0] for c in coords]
            lngs = [c[1] for c in coords]
            bbox = [round(min(lngs), 3), round(min(lats), 3), round(max(lngs), 3), round(max(lats), 3)]
        prefectures_meta.append({
            "code": code,
            "name": PREFECTURES[code],
            "emergency": len(payload["e"]),
            "shelter": len(payload["s"]),
            "bbox": bbox,
        })

    last_updated = "2026-12-01"
    last_path = api_root / "last-updated.json"
    if last_path.exists():
        try:
            last_updated = str(json.loads(last_path.read_text(encoding="utf-8")).get("updatedAt") or last_updated)[:10]
        except Exception:
            pass

    index = {
        "schema": 1,
        "source": {
            "title": "指定緊急避難場所・指定避難所（国土地理院）",
            "source_page": "https://www.gsi.go.jp/bousaichiri/hinanbasho.html",
            "download_page": "https://hinanmap.gsi.go.jp/hinanjocp/hinanbasho/koukaidate.html",
            "mirror": "https://github.com/motohasystem/jp-shelter-api (MIT; monthly conversion of GSI data)",
            "license": "国土地理院コンテンツ利用規約（出典明記）",
            "updated_at": last_updated,
            "generated_at": "2026-12-31",
            "disclaimer": "指定緊急避難場所・指定避難所は市町村長が指定したもので、最新でない場合や未掲載の場合があります。開設状況・受入可否は自治体の発表をご確認ください。国籍別の施設ではありません。",
        },
        "hazards": JP_HAZARDS,
        "prefectures": prefectures_meta,
        "total_emergency": sum(p["emergency"] for p in prefectures_meta),
        "total_shelter": sum(p["shelter"] for p in prefectures_meta),
    }
    (out_dir / "jp_shelters_index.json").write_text(json.dumps(index, ensure_ascii=False, indent=2), encoding="utf-8")
    return index


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--jp-api", type=Path, required=True)
    parser.add_argument("--tw-npa", type=Path, required=True)
    parser.add_argument("--tw-official", type=Path, default=Path("/nonexistent"))
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    tw = build_tw(args.tw_npa, args.tw_official, args.out)
    jp = build_jp(args.jp_api, args.out)
    print(json.dumps({
        "tw_total": tw["total"],
        "tw_counties": sum(1 for c in tw["counties"] if c["count"] > 0),
        "jp_emergency": jp["total_emergency"],
        "jp_shelter": jp["total_shelter"],
        "jp_prefectures": len(jp["prefectures"]),
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
