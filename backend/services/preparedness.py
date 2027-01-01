"""Read-only preparedness data: shelters, contacts, checklists and official alerts.

This module backs the civilian mode. It reads committed open-data snapshots and
only makes fixed, outbound requests to official public alert feeds.
"""
from __future__ import annotations

import asyncio
import gzip
import json
import math
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterable

import httpx

DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "preparedness"
TW_PATH = DATA_DIR / "tw_shelters.json.gz"
TW_INDEX_PATH = DATA_DIR / "tw_shelters_index.json"
JP_DIR = DATA_DIR / "jp_shelters"
JP_INDEX_PATH = DATA_DIR / "jp_shelters_index.json"
CONTENT_PATH = DATA_DIR / "preparedness_content.json"

NCDR_FEED_URL = "https://alerts.ncdr.nat.gov.tw/JSONAtomFeeds.ashx"
JMA_QUAKE_URL = "https://www.jma.go.jp/bosai/quake/data/list.json"

_PRIORITY_PREFECTURES = ("47", "46", "40", "45", "44", "43", "42", "41", "35")

# Relevant categories are shown first; other NCDR entries remain available.
_HIGH_PRIORITY_CATEGORIES = (
    "防空", "疏散避難", "電力中斷", "停水", "行動電話中斷", "市話通訊中斷",
    "地震", "海嘯", "颱風", "強風", "道路封閉", "鐵路事故", "火山", "輻射災害",
    "淹水", "土石流及大規模崩塌", "降雨", "水庫放流",
)

_LOCK = threading.RLock()
_TW_RECORDS: list[dict[str, Any]] | None = None
_TW_INDEX: dict[str, Any] | None = None
_JP_INDEX: dict[str, Any] | None = None
_JP_CACHE: dict[str, dict[str, Any]] = {}
_CONTENT: dict[str, Any] | None = None

_ALERT_CACHE: dict[str, Any] = {"at": 0.0, "payload": None}

_HTTP_HEADERS = {
    "User-Agent": "Taiwan-Strait-Preparedness/1.0 (open-source preparedness dashboard)",
    "Accept": "application/json, application/atom+json, */*",
}


def _load_json(path: Path) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def _tw_index() -> dict[str, Any]:
    global _TW_INDEX
    with _LOCK:
        if _TW_INDEX is None:
            _TW_INDEX = _load_json(TW_INDEX_PATH)
        return _TW_INDEX


def _jp_index() -> dict[str, Any]:
    global _JP_INDEX
    with _LOCK:
        if _JP_INDEX is None:
            _JP_INDEX = _load_json(JP_INDEX_PATH)
        return _JP_INDEX


def _content() -> dict[str, Any]:
    global _CONTENT
    with _LOCK:
        if _CONTENT is None:
            _CONTENT = _load_json(CONTENT_PATH)
        return _CONTENT


def _tw_records() -> list[dict[str, Any]]:
    global _TW_RECORDS
    with _LOCK:
        if _TW_RECORDS is None:
            with gzip.open(TW_PATH, "rt", encoding="utf-8") as handle:
                payload = json.load(handle)
            _TW_RECORDS = list(payload.get("records") or [])
        return _TW_RECORDS


def _jp_pref(code: str) -> dict[str, Any]:
    with _LOCK:
        cached = _JP_CACHE.get(code)
        if cached is not None:
            return cached
        path = JP_DIR / f"{code}.json.gz"
        if not path.exists():
            return {"p": code, "name": "", "e": [], "s": []}
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            payload = json.load(handle)
        _JP_CACHE[code] = payload
        return payload


def overview() -> dict[str, Any]:
    return {
        "schema": 1,
        "shelters": {"tw": _tw_index(), "jp": _jp_index()},
        "content": _content(),
        "sources": {
            "ncdr": NCDR_FEED_URL,
            "jma": JMA_QUAKE_URL,
        },
    }


def _bbox_intersects(a: list[float] | None, b: tuple[float, float, float, float]) -> bool:
    if not a or len(a) != 4:
        return False
    w, s, e, n = b
    return not (a[2] < w or a[0] > e or a[3] < s or a[1] > n)


def _pref_codes_for_bbox(bbox: tuple[float, float, float, float], pref: list[str], all_prefs: bool = False) -> list[str]:
    if all_prefs or not pref:
        codes = []
        for entry in _jp_index().get("prefectures") or []:
            if not _bbox_intersects(entry.get("bbox"), bbox):
                continue
            codes.append(str(entry["code"]))
        if not codes:
            codes = list(_PRIORITY_PREFECTURES)
        return codes
    return [code for code in pref if code in {str(p.get("code")) for p in _jp_index().get("prefectures") or []}]


def _iter_jp_records(codes: Iterable[str], kinds: set[str]) -> Iterable[dict[str, Any]]:
    for code in codes:
        payload = _jp_pref(code)
        if "emergency" in kinds:
            yield from payload.get("e") or []
        if "shelter" in kinds:
            yield from payload.get("s") or []


def _iter_tw_records(kinds: set[str], county: str | None = None) -> Iterable[dict[str, Any]]:
    if "air_raid" not in kinds:
        return
    for rec in _tw_records():
        if county and rec.get("c") != county:
            continue
        yield rec


def _feature(rec: dict[str, Any], country: str) -> dict[str, Any]:
    props: dict[str, Any] = {
        "id": rec.get("id"),
        "type": "shelter",
        "name": rec.get("n") or rec.get("a") or "",
        "kind": rec.get("k"),
        "country": country,
        "address": rec.get("a") or "",
        "lat": rec.get("la"),
        "lng": rec.get("lo"),
        "source": rec.get("src") or ("gsi" if country == "JP" else "npa"),
    }
    if rec.get("m"):
        props["municipality"] = rec.get("m")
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
    if rec.get("h") is not None:
        props["hazard_mask"] = rec.get("h")
    if rec.get("ac"):
        props["accepted"] = rec.get("ac")
    return {
        "type": "Feature",
        "id": rec.get("id"),
        "geometry": {"type": "Point", "coordinates": [rec.get("lo"), rec.get("la")]},
        "properties": props,
    }


def _parse_kinds(kind: str | None) -> set[str]:
    allowed = {"air_raid", "emergency", "shelter"}
    if not kind:
        return set(allowed)
    wanted = {part.strip() for part in str(kind).split(",") if part.strip()}
    return wanted & allowed or set(allowed)


def shelters_geojson(
    *,
    bbox: tuple[float, float, float, float],
    country: str = "all",
    kind: str | None = None,
    pref: list[str] | None = None,
    county: str | None = None,
    limit: int = 2500,
) -> dict[str, Any]:
    west, south, east, north = bbox
    if east < west:
        west, east = east, west
    west, east = max(-180.0, min(180.0, west)), max(-180.0, min(180.0, east))
    south, north = max(-90.0, min(90.0, south)), max(-90.0, min(90.0, north))
    limit = max(1, min(int(limit), 5000))
    kinds = _parse_kinds(kind)
    country = (country or "all").lower()

    def in_box(rec: dict[str, Any]) -> bool:
        la, lo = rec.get("la"), rec.get("lo")
        return la is not None and lo is not None and south <= la <= north and west <= lo <= east

    # Collect per country+kind so one dense group (Taiwan's 80k registry)
    # cannot crowd out Japan's shelters at low zoom. Quotas are equal, with
    # spare slots redistributed when a group is smaller than its share.
    buckets: list[tuple[str, str, list[dict[str, Any]]]] = []
    if country in ("all", "tw", "taiwan") and "air_raid" in kinds:
        buckets.append(("TW", "air_raid", [rec for rec in _iter_tw_records({"air_raid"}, county) if in_box(rec)]))
    if country in ("all", "jp", "japan"):
        codes = _pref_codes_for_bbox((west, south, east, north), pref or [])
        if "emergency" in kinds:
            buckets.append(("JP", "emergency", [rec for rec in _iter_jp_records(codes, {"emergency"}) if in_box(rec)]))
        if "shelter" in kinds:
            buckets.append(("JP", "shelter", [rec for rec in _iter_jp_records(codes, {"shelter"}) if in_box(rec)]))

    total = sum(len(records) for _, _, records in buckets)
    quotas = [0] * len(buckets)
    remaining = limit
    while remaining > 0:
        eligible = [i for i, (_, _, records) in enumerate(buckets) if quotas[i] < len(records)]
        if not eligible:
            break
        share = max(1, remaining // len(eligible))
        progressed = False
        for i in eligible:
            if remaining <= 0:
                break
            take = min(share, remaining, len(buckets[i][2]) - quotas[i])
            if take <= 0:
                continue
            quotas[i] += take
            remaining -= take
            progressed = True
        if not progressed:
            break

    features: list[dict[str, Any]] = []
    group_counts: dict[str, int] = {}
    for (group_country, group_kind, records), quota in zip(buckets, quotas):
        group_counts[f"{group_country}:{group_kind}"] = len(records)
        if not records or quota <= 0:
            continue
        if len(records) <= quota:
            selected = records
        else:
            # Deterministic even stride: records are ordered by county or
            # prefecture, so this preserves geographic spread.
            step = len(records) / quota
            selected = [records[min(len(records) - 1, int(i * step))] for i in range(quota)]
        features.extend(_feature(rec, group_country) for rec in selected)

    return {
        "type": "FeatureCollection",
        "features": features,
        "meta": {
            "total": total,
            "returned": len(features),
            "truncated": total > len(features),
            "limit": limit,
            "bbox": [west, south, east, north],
            "country": country,
            "kinds": sorted(kinds),
            "groups": group_counts,
        },
    }


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    radius = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * radius * math.asin(min(1.0, math.sqrt(a)))


def _bbox_distance_km(bbox: list[float] | None, lat: float, lng: float) -> float:
    if not bbox or len(bbox) != 4:
        return 1e9
    w, s, e, n = bbox
    nearest_lat = min(max(lat, s), n)
    nearest_lng = min(max(lng, w), e)
    return _haversine_km(lat, lng, nearest_lat, nearest_lng)


def _nearby_jp_codes(lat: float, lng: float) -> list[str]:
    ranked = []
    for entry in _jp_index().get("prefectures") or []:
        ranked.append((_bbox_distance_km(entry.get("bbox"), lat, lng), str(entry["code"])))
    ranked.sort()
    # The closest few prefectures cover border areas without loading all 47 files.
    close = [code for dist, code in ranked if dist <= 120]
    if not close:
        close = [code for _, code in ranked[:2]]
    return close[:8]


def _nearest_records(lat: float, lng: float, country: str, kinds: set[str], limit: int) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    if country in ("all", "tw", "taiwan"):
        if "air_raid" in kinds:
            for rec in _tw_records():
                la, lo = rec.get("la"), rec.get("lo")
                if la is None or lo is None:
                    continue
                results.append({**rec, "_country": "TW", "_dist": _haversine_km(lat, lng, la, lo)})
    if country in ("all", "jp", "japan"):
        codes = _nearby_jp_codes(lat, lng) if country in ("jp", "japan", "all") else []
        for rec in _iter_jp_records(codes, kinds):
            la, lo = rec.get("la"), rec.get("lo")
            if la is None or lo is None:
                continue
            results.append({**rec, "_country": "JP", "_dist": _haversine_km(lat, lng, la, lo)})
    results.sort(key=lambda item: item["_dist"])
    return results[:limit]


def nearest_shelters(
    *,
    lat: float,
    lng: float,
    limit: int = 10,
    country: str = "auto",
    kind: str | None = None,
) -> dict[str, Any]:
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        raise ValueError("invalid_coordinates")
    limit = max(1, min(int(limit), 30))
    kinds = _parse_kinds(kind)
    selected = (country or "auto").lower()
    if selected not in ("auto", "tw", "taiwan", "jp", "japan", "all"):
        selected = "auto"
    if selected == "auto":
        # Taiwan's main island and outlying islands, including Matsu/Kinmen.
        selected = "tw" if (21.0 <= lat <= 26.5 and 118.0 <= lng <= 123.0) else "jp"
    records = _nearest_records(lat, lng, selected, kinds, limit)
    rows = []
    for rec in records:
        row = {
            "id": rec.get("id"),
            "kind": rec.get("k"),
            "country": rec.get("_country"),
            "name": rec.get("n") or rec.get("a") or "",
            "address": rec.get("a") or "",
            "lat": rec.get("la"),
            "lng": rec.get("lo"),
            "distance_km": round(float(rec.get("_dist", 0.0)), 2),
            "source": rec.get("src") or ("gsi" if rec.get("_country") == "JP" else "npa"),
        }
        for src_key, dst_key in (
            ("m", "municipality"), ("c", "county"), ("cat", "category"),
            ("cap", "capacity"), ("fl", "floor"), ("no", "note"),
            ("h", "hazard_mask"), ("ac", "accepted"),
        ):
            if rec.get(src_key) is not None:
                row[dst_key] = rec.get(src_key)
        rows.append(row)
    return {
        "query": {"lat": lat, "lng": lng, "country": selected, "kinds": sorted(kinds), "limit": limit},
        "results": rows,
    }


def parse_ncdr_feed(payload: dict[str, Any]) -> list[dict[str, Any]]:
    entries = payload.get("entry") or []
    if isinstance(entries, dict):
        entries = [entries]
    alerts: list[dict[str, Any]] = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        if str(entry.get("status") or "").lower() == "test":
            continue
        category = entry.get("category") or {}
        if isinstance(category, dict):
            category = category.get("@term") or category.get("term") or ""
        author = entry.get("author") or {}
        if isinstance(author, dict):
            author = author.get("name") or ""
        link = entry.get("link") or {}
        if isinstance(link, dict):
            link = link.get("@href") or link.get("href") or ""
        summary = entry.get("summary") or {}
        if isinstance(summary, dict):
            summary = summary.get("#text") or summary.get("text") or ""
        alerts.append({
            "id": str(entry.get("id") or ""),
            "country": "TW",
            "source": "NCDR",
            "publisher": str(author or "NCDR"),
            "category": str(category or ""),
            "title": str(entry.get("title") or category or ""),
            "summary": str(summary or ""),
            "updated": str(entry.get("updated") or ""),
            "effective": str(entry.get("effective") or ""),
            "expires": str(entry.get("expires") or ""),
            "url": str(link or "https://alerts.ncdr.nat.gov.tw/"),
            "priority": 0 if str(category) in _HIGH_PRIORITY_CATEGORIES else 1,
        })
    alerts.sort(key=lambda a: (a["priority"], a["updated"]), reverse=False)
    alerts.sort(key=lambda a: a["updated"], reverse=True)
    alerts.sort(key=lambda a: a["priority"])
    return alerts[:20]


def parse_jma_quakes(payload: list[dict[str, Any]]) -> list[dict[str, Any]]:
    if not isinstance(payload, list):
        return []
    rows = []
    for quake in payload[:5]:
        if not isinstance(quake, dict):
            continue
        magnitude = quake.get("mag")
        area = quake.get("anm") or quake.get("en_anm") or ""
        if not area:
            continue
        rows.append({
            "id": f"jma-{quake.get('eid') or quake.get('ctt') or len(rows)}",
            "country": "JP",
            "source": "JMA",
            "publisher": "気象庁",
            "category": "地震",
            "title": f"M{magnitude} {area}" if magnitude else str(area),
            "summary": (
                f"最大震度 {quake.get('maxi')} / {quake.get('ttl') or ''}"
                if quake.get("maxi") else str(quake.get("ttl") or "")
            ).strip(),
            "magnitude": magnitude,
            "max_intensity": quake.get("maxi"),
            "area": area,
            "updated": str(quake.get("rdt") or ""),
            "effective": str(quake.get("at") or ""),
            "expires": "",
            "url": "https://www.jma.go.jp/bosai/quake/",
            "priority": 0,
        })
    return rows


async def _fetch_json(client: httpx.AsyncClient, url: str) -> Any:
    response = await client.get(url, headers=_HTTP_HEADERS)
    response.raise_for_status()
    return response.json()


async def fetch_official_alerts(force: bool = False) -> dict[str, Any]:
    now = time.time()
    cached = _ALERT_CACHE.get("payload")
    if not force and cached is not None and now - float(_ALERT_CACHE.get("at") or 0) < 45:
        return cached

    errors: list[str] = []
    ncdr: list[dict[str, Any]] = []
    jma: list[dict[str, Any]] = []

    async def _load_ncdr(client: httpx.AsyncClient) -> list[dict[str, Any]]:
        payload = await _fetch_json(client, NCDR_FEED_URL)
        if not isinstance(payload, dict):
            raise ValueError("ncdr_unexpected_shape")
        return parse_ncdr_feed(payload)

    async def _load_jma(client: httpx.AsyncClient) -> list[dict[str, Any]]:
        payload = await _fetch_json(client, JMA_QUAKE_URL)
        return parse_jma_quakes(payload if isinstance(payload, list) else [])

    async with httpx.AsyncClient(timeout=8.0, follow_redirects=True) as client:
        ncdr_result, jma_result = await asyncio.gather(
            _load_ncdr(client), _load_jma(client), return_exceptions=True
        )
        if isinstance(ncdr_result, BaseException):
            errors.append("ncdr_unexpected_shape" if str(ncdr_result) == "ncdr_unexpected_shape" else "ncdr_unavailable")
        else:
            ncdr = ncdr_result
        if isinstance(jma_result, BaseException):
            errors.append("jma_unavailable")
        else:
            jma = jma_result

    result = {
        "fetched_at": datetime.now(timezone.utc).isoformat(),
        "alerts": ncdr + jma,
        "counts": {"ncdr": len(ncdr), "jma": len(jma)},
        "errors": errors,
        "sources": {
            "ncdr": NCDR_FEED_URL,
            "jma": JMA_QUAKE_URL,
        },
    }
    _ALERT_CACHE["at"] = now
    _ALERT_CACHE["payload"] = result
    return result
