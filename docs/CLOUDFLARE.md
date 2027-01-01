---
title: Cloudflare Deployment
last_updated: 2027-01-01
tags:
  - cloudflare
  - workers
  - deployment
  - preparedness
---

# Cloudflare Deployment

The public civilian preparedness site is deployed on Cloudflare Workers Static
Assets:

**https://straitwatch.shoukitsuda.workers.dev**

## Architecture

| Piece | Where | Notes |
|---|---|---|
| Civilian UI | Worker Static Assets (`frontend/out`) | Static export of the Next.js app built with `NEXT_PUBLIC_CIVILIAN_ONLY=1`; analyst switch is hidden, live-data polling disabled |
| Shelter snapshots | Static assets under `/data/preparedness` | Generated from committed backend snapshots by `scripts/cloudflare/build_static_data.py`; 22 Taiwan county files, 47 Japan prefecture files, and low-zoom samples |
| Overview / contacts / checklists | `/data/preparedness/overview.json` | Static JSON |
| Live alerts | Worker `GET /api/preparedness/alerts` | Fetches NCDR and JMA in parallel; cached 45s at the edge |
| Compatibility stubs | Worker `/api/basemap-config`, `/api/admin/session`, `/api/ai/timemachine/*`, `/api/layers` | Keep the static UI quiet without a backend |
| Security headers | `frontend/out/_headers` (generated) | CSP, no-referrer, geolocation self-only |

The browser filters/samples the static shelter data client-side for map layers
and nearest-shelter lookup. Low-zoom map views use the precomputed samples;
high-zoom views load only the intersecting county/prefecture files.

### Why not D1 / Containers?

- Workers Free D1 allows 100,000 rows written/day; the full shelter set is
  280,171 rows before indexes. Importing it would exceed the free daily limit.
- Cloudflare Containers require the Workers Paid plan ($5/mo) and are not
  enabled on this account.

The Worker bundle is only ~3 KB gzip and all shelter data is served from free
static assets; the free plan is sufficient.

## Deploy

```bash
cd cloudflare
npm install
npx wrangler login          # once; or set CLOUDFLARE_API_TOKEN
npm run deploy              # runs static export, data generation, wrangler deploy
```

Useful commands:

```bash
npm run build:frontend      # export + static data only (no deploy)
npx wrangler dev --port 8787  # local Miniflare preview
npx wrangler deploy         # worker-only deploy (reuses current frontend/out)
```

The account ID is committed in `cloudflare/wrangler.jsonc` (not a secret). The
OAuth token lives in Wrangler's local config and is never committed.

## Verification

- Local and production Playwright checks cover: civilian-only UI (no analyst
  button), nearest-shelter geolocation, alerts tab, contacts audience switching,
  checklist tab, zero console errors / failed requests.
- Production checks: `GET /api/health` returns `{status:"ok"}`; overview and
  `.json.gz` assets return 200; `/api/preparedness/alerts` returns live NCDR +
  JMA counts.

## Limitations

- Public deployment is civilian-only by design. The full analyst mode and
  FastAPI backend remain in the self-hosted app / PR branch.
- Static snapshot data is regenerated on every deploy; changing backend data
  requires re-running the deploy.
- Offline PWA caching is still not implemented; the browser caches assets
  normally and checklists stay in localStorage.
