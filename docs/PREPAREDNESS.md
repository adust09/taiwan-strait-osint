---
title: Taiwan Strait Preparedness Mode
last_updated: 2026-12-31
tags:
  - preparedness
  - taiwan
  - japan
  - shelters
  - osint
---

# Taiwan Strait Preparedness Mode

StraitWatch is a fork of ShadowBroker focused on Taiwan Strait contingency
preparedness for Taiwanese and Japanese users. The default **Civilian** mode is
a read-only preparedness surface; the original ShadowBroker OSINT toolkit is
kept intact under **Analyst** mode rather than deleted.

## Modes

| | Civilian (default) | Analyst |
|---|---|---|
| Entry | Open the app | Mode switch + admin key |
| Purpose | Shelters, official alerts, emergency contacts, checklists | Full ShadowBroker OSINT surface |
| Map layers | Taiwan shelters, Japan shelters, earthquakes, day/night | Every original ShadowBroker layer |
| Panels | Preparedness tabs only | Worldview layers, tools, news, timeline, mesh, AI, voice, etc. |
| Network writes | None | Existing operator-gated features |

The mode switch is a **UI boundary**, not a substitute for deployment security.
Do not expose the backend or admin-enabled frontend to the public internet.
For a public site, use an authenticated reverse proxy or the separate static
`viewer/` deployment; the existing static viewer has not yet been wired to the
new preparedness data.

## Civilian features

- **Shelters**: nearest-shelter lookup from the browser location, region
  shortcuts, and map layers for Taiwan air-defence shelters and Japan's
  designated emergency evacuation sites / designated shelters. The map request
  is viewport-scoped and samples each country/kind group evenly when the
  viewport exceeds the 2,500-feature cap.
- **Official alerts**: live NCDR feed (Taiwan) and JMA earthquake list (Japan),
  with source links and graceful degradation when a feed is unavailable.
- **Emergency contacts**: four audience presets — Taiwanese in Taiwan,
  Japanese in Taiwan, Taiwanese in Japan, Japanese in Japan — including
  emergency numbers, representative offices, 1990/1991, 171/Web171, JNTO and
  Safety tips links.
- **Prepare**: checklists with progress saved locally, official registration
  links, and offline reminders.
- **Languages**: Traditional Chinese (`zh-TW`), Japanese (`ja`) and English
  (`en`). Other original locales remain available for the analyst surface.

## Data sources and provenance

| Data | Records | Source | Licence / notes |
|---|---:|---|---|
| Taiwan air-defence shelters | 80,737 | Local county open-data exports and the NPA 防空避難專區 public map, normalised from `kiang/npa.gov.tw` (MIT repository) | County open data under OGDL v1 where used; NPA map backup has no explicit open licence — verify before redistribution. Point coordinates are registry locations, not entrances. |
| Japan designated emergency evacuation sites | 115,984 | 国土地理院 指定緊急避難場所データ, normalised from `motohasystem/jp-shelter-api` (MIT conversion), snapshot 2026-12-01 | GSI Content Terms of Use (attribution required). |
| Japan designated shelters | 83,450 | Same GSI source | GSI Content Terms of Use. |
| Taiwan alerts | live | `https://alerts.ncdr.nat.gov.tw/JSONAtomFeeds.ashx` | NCDR public feed (Public Domain). |
| Japan earthquakes | live (latest 5) | `https://www.jma.go.jp/bosai/quake/data/list.json` | JMA public data; link to JMA for warnings. |
| Contacts / checklists | static | Japan–Taiwan Exchange Association, Taiwan MOFA/BOCA, NPA, JMA, Cabinet Secretariat, JNTO, Taipei representative offices in Japan | Curated with source links in `backend/data/preparedness/preparedness_content.json`; verify phone numbers before an emergency. |

### Important caveats

- This is **not** an official government service. Follow local authorities.
- Japan's designated shelters are **not nationality-specific**. The 2025
  government reception plan for the Sakishima Islands (8 prefectures, 32
  municipalities) is for Sakishima residents; it does not guarantee reception
  of evacuees from Taiwan.
- Taiwan air-defence shelters are normally private buildings. Do not enter
  without permission outside drills or an order from the Ministry of National
  Defense.
- Shelter opening status, capacity and reachability are not real-time facts.
- The Taiwan shelter snapshot is a mixed county-open-data / NPA-map-backup
  build. Replace it with direct county open-data exports before public
  redistribution where licence certainty is required.

## API

All endpoints are read-only and unauthenticated; the dashboard proxies them
through its existing `/api` route.

- `GET /api/preparedness/overview`
- `GET /api/preparedness/shelters?w=&s=&e=&n=&country=all|tw|jp&kind=air_raid,emergency,shelter&pref=&county=&limit=`
- `GET /api/preparedness/shelters/near?lat=&lng=&limit=&country=auto|all|tw|jp&kind=`
- `GET /api/preparedness/alerts?refresh=true`

The shelter endpoints return a GeoJSON `FeatureCollection` (with a `meta`
object for the collection endpoint) and the nearest endpoint returns
`{ query, results }`.

## Rebuilding the shelter snapshots

Use the builder with a checkout of the JP shelter API mirror and the Taiwan
NPA map backup, plus any downloaded county open-data exports:

```bash
python scripts/preparedness/build_shelters.py \
  --jp-api /path/to/jp-shelter-api/docs/api/v0 \
  --tw-npa /path/to/npa.gov.tw/docs/json \
  --tw-official /path/to/county-open-data \
  --out backend/data/preparedness
```

Generated files are committed so the app works offline for shelters and
contacts. Do not run the builder against an untrusted mirror without checking
the source date and counts.

## Verification

```bash
# Backend data/API tests
cd backend && ../.venv/bin/python -m pytest tests/test_preparedness.py -q

# Frontend unit tests (targeted)
cd frontend && npx vitest run \
  src/__tests__/i18n/i18nProvider.test.tsx \
  src/__tests__/lib/preparednessClient.test.ts \
  src/__tests__/components/PreparednessPanel.test.tsx

# Production build
cd frontend && npm run build
```

## Known limitations

- Offline PWA caching of shelter data and contacts is not implemented yet; the
  UI only saves checklist state locally.
- The 44-year satellite Time Machine and other original tools remain available
  in Analyst mode; some original analyst panels are still English-only.
- The public `viewer/` static bundle does not include the preparedness layers.
- No real-time opening status or capacity availability is available.
