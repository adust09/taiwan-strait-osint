import json
import math
from pathlib import Path

import pytest

from services import preparedness


DATA_DIR = Path(__file__).resolve().parent.parent / "data" / "preparedness"


class TestPreparednessData:
    def test_committed_shelter_datasets_exist(self):
        assert (DATA_DIR / "tw_shelters.json.gz").exists()
        assert (DATA_DIR / "jp_shelters_index.json").exists()
        assert (DATA_DIR / "preparedness_content.json").exists()

    def test_taiwan_index_covers_all_counties(self):
        index = preparedness.overview()["shelters"]["tw"]
        assert index["total"] > 70000
        assert len(index["counties"]) == 22
        by_name = {c["name"]: c for c in index["counties"]}
        assert by_name["臺北市"]["count"] > 20000
        assert by_name["屏東縣"]["count"] > 1000

    def test_japan_index_has_all_prefectures_and_both_kinds(self):
        index = preparedness.overview()["shelters"]["jp"]
        assert len(index["prefectures"]) == 47
        assert index["total_emergency"] > 100000
        assert index["total_shelter"] > 70000
        by_code = {p["code"]: p for p in index["prefectures"]}
        assert by_code["47"]["emergency"] > 1000
        assert by_code["47"]["shelter"] > 500
        assert all(p.get("bbox") for p in index["prefectures"])

    def test_content_has_bilingual_contacts_and_checklists(self):
        content = preparedness.overview()["content"]
        assert content["languages"] == ["zh-TW", "ja", "en"]
        assert len(content["audiences"]) == 4
        assert len(content["emergency_numbers"]) >= 5
        assert len(content["contacts"]) >= 8
        assert len(content["official_links"]) >= 8
        assert len(content["checklists"]) >= 3
        for contact in content["contacts"]:
            assert contact["name"]["zh-TW"] and contact["name"]["ja"]
            assert contact["audiences"]


class TestShelterQueries:
    def test_taiwan_bbox_returns_air_raid_shelters(self):
        payload = preparedness.shelters_geojson(
            bbox=(121.4, 25.0, 121.6, 25.1), country="tw", limit=100
        )
        assert payload["type"] == "FeatureCollection"
        assert payload["features"]
        assert payload["meta"]["total"] >= len(payload["features"])
        props = payload["features"][0]["properties"]
        assert props["kind"] == "air_raid"
        assert props["type"] == "shelter"
        assert props["country"] == "TW"
        assert 121.4 <= props["lng"] <= 121.6
        assert 25.0 <= props["lat"] <= 25.1

    def test_japan_bbox_returns_emergency_and_shelters(self):
        payload = preparedness.shelters_geojson(
            bbox=(127.6, 26.1, 127.9, 26.4), country="jp", limit=200
        )
        kinds = {f["properties"]["kind"] for f in payload["features"]}
        assert kinds <= {"emergency", "shelter"}
        assert "emergency" in kinds
        assert payload["meta"]["country"] == "jp"
        props = payload["features"][0]["properties"]
        assert props["municipality"].startswith("沖縄県")

    def test_kind_filter_and_limit(self):
        payload = preparedness.shelters_geojson(
            bbox=(127.6, 26.1, 127.9, 26.4), country="jp", kind="shelter", limit=5
        )
        assert len(payload["features"]) <= 5
        assert {f["properties"]["kind"] for f in payload["features"]} == {"shelter"}
        assert payload["meta"]["truncated"] is True

    def test_taiwan_county_filter(self):
        payload = preparedness.shelters_geojson(
            bbox=(120.0, 21.5, 122.0, 25.5), country="tw", county="屏東縣", limit=50
        )
        assert payload["features"]
        assert all(f["properties"]["county"] == "屏東縣" for f in payload["features"])


class TestNearestShelters:
    def test_nearest_in_taipei_returns_taiwan_records_sorted(self):
        payload = preparedness.nearest_shelters(lat=25.047, lng=121.517, limit=5, country="auto")
        assert payload["query"]["country"] == "tw"
        assert payload["results"]
        assert all(r["country"] == "TW" for r in payload["results"])
        distances = [r["distance_km"] for r in payload["results"]]
        assert distances == sorted(distances)
        assert distances[0] < 5

    def test_nearest_in_naha_returns_japan_records(self):
        payload = preparedness.nearest_shelters(lat=26.212, lng=127.681, limit=5, country="auto")
        assert payload["query"]["country"] == "jp"
        assert payload["results"]
        assert all(r["country"] == "JP" for r in payload["results"])
        assert all(r["kind"] in {"emergency", "shelter"} for r in payload["results"])

    def test_nearest_rejects_invalid_coordinates(self):
        with pytest.raises(ValueError):
            preparedness.nearest_shelters(lat=999, lng=0)


class TestOfficialAlertParsing:
    def test_ncdr_filter_drops_test_and_prioritises_air_defence(self):
        payload = {
            "entry": [
                {
                    "id": "a", "title": "低溫", "status": "Actual",
                    "author": {"name": "中央氣象署"}, "category": {"@term": "低溫"},
                    "updated": "2027-01-01T00:00:00+08:00",
                    "summary": {"#text": "cold"}, "link": {"@href": "https://example.test/a"},
                },
                {
                    "id": "b", "title": "防空", "status": "Actual",
                    "author": {"name": "內政部警政署民防指揮管制所"}, "category": {"@term": "防空"},
                    "updated": "2026-12-31T20:00:00+08:00",
                    "summary": {"#text": "air defence"},
                },
                {"id": "c", "title": "TEST", "status": "Test", "category": {"@term": "測試"}},
            ]
        }
        rows = preparedness.parse_ncdr_feed(payload)
        assert [r["id"] for r in rows] == ["b", "a"]
        assert rows[0]["country"] == "TW"
        assert rows[0]["source"] == "NCDR"

    def test_jma_quake_parser(self):
        payload = [
            {
                "eid": "20261231221019", "rdt": "2026-12-31T22:12:00+09:00",
                "ttl": "震源・震度情報", "anm": "熊本県天草・芦北地方",
                "mag": "2.6", "maxi": "1",
            }
        ]
        rows = preparedness.parse_jma_quakes(payload)
        assert len(rows) == 1
        assert rows[0]["country"] == "JP"
        assert rows[0]["title"] == "M2.6 熊本県天草・芦北地方"
        assert "最大震度 1" in rows[0]["summary"]


class TestRouterRegistration:
    def test_router_exposes_preparedness_paths(self):
        from routers.preparedness import router

        paths = {route.path for route in router.routes}
        assert "/api/preparedness/overview" in paths
        assert "/api/preparedness/shelters" in paths
        assert "/api/preparedness/shelters/near" in paths
        assert "/api/preparedness/alerts" in paths

    def test_overview_is_json_serialisable(self):
        payload = preparedness.overview()
        text = json.dumps(payload, ensure_ascii=False)
        assert "zh-TW" in text and "ja" in text


def test_http_overview_shelters_and_near(client):
    overview = client.get("/api/preparedness/overview")
    assert overview.status_code == 200
    assert overview.json()["shelters"]["jp"]["total_emergency"] > 100000

    shelters = client.get(
        "/api/preparedness/shelters",
        params={"w": 127.6, "s": 26.1, "e": 127.9, "n": 26.4, "country": "jp", "limit": 20},
    )
    assert shelters.status_code == 200
    body = shelters.json()
    assert body["type"] == "FeatureCollection"
    assert body["features"]

    near = client.get(
        "/api/preparedness/shelters/near",
        params={"lat": 25.047, "lng": 121.517, "limit": 3},
    )
    assert near.status_code == 200
    near_body = near.json()
    assert near_body["query"]["country"] == "tw"
    results = near_body["results"]
    assert 1 <= len(results) <= 3
    assert all(r["country"] == "TW" for r in results)
    assert all(r["distance_km"] >= 0 for r in results)
    assert all({"id", "name", "address", "lat", "lng", "kind"} <= set(r) for r in results)


def test_large_bbox_samples_taiwan_and_japan_groups_equally():
    payload = preparedness.shelters_geojson(
        bbox=(115.0, 15.0, 135.0, 35.0),
        country="all",
        kind="air_raid,emergency",
        limit=100,
    )
    meta = payload["meta"]
    assert meta["truncated"] is True
    assert meta["returned"] == 100
    assert meta["groups"]["TW:air_raid"] > 70000
    assert meta["groups"]["JP:emergency"] > 30000
    countries = [f["properties"]["country"] for f in payload["features"]]
    assert countries.count("TW") == 50
    assert countries.count("JP") == 50


def test_http_alerts_degrades_safely_when_fetch_raises(client, monkeypatch):
    async def fail(*_args, **_kwargs):
        raise RuntimeError("upstream secret-looking stack detail http://internal.invalid")

    monkeypatch.setattr(preparedness, "fetch_official_alerts", fail)
    response = client.get("/api/preparedness/alerts")
    assert response.status_code == 200
    body = response.json()
    assert body["alerts"] == []
    assert body["errors"] == ["alerts_unavailable"]
    assert "internal.invalid" not in response.text
