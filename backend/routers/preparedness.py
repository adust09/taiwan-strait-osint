"""Read-only API for the civilian preparedness mode."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import JSONResponse

from limiter import limiter
from services import preparedness

logger = logging.getLogger(__name__)

router = APIRouter()

_CACHE_HEADERS = {"Cache-Control": "public, max-age=30, stale-while-revalidate=120"}


@router.get("/api/preparedness/overview")
@limiter.limit("120/minute")
async def preparedness_overview(request: Request):
    return JSONResponse(preparedness.overview(), headers=_CACHE_HEADERS)


@router.get("/api/preparedness/shelters")
@limiter.limit("120/minute")
async def preparedness_shelters(
    request: Request,
    w: float = Query(-180.0, ge=-180.0, le=180.0),
    s: float = Query(-90.0, ge=-90.0, le=90.0),
    e: float = Query(180.0, ge=-180.0, le=180.0),
    n: float = Query(90.0, ge=-90.0, le=90.0),
    country: str = Query("all", pattern="^(all|tw|taiwan|jp|japan)$"),
    kind: str | None = Query(None),
    pref: str | None = Query(None),
    county: str | None = Query(None),
    limit: int = Query(2500, ge=1, le=5000),
):
    pref_list = [part.strip() for part in (pref or "").split(",") if part.strip()] if pref else None
    payload = preparedness.shelters_geojson(
        bbox=(w, s, e, n),
        country=country,
        kind=kind,
        pref=pref_list,
        county=county,
        limit=limit,
    )
    return JSONResponse(payload, headers=_CACHE_HEADERS)


@router.get("/api/preparedness/shelters/near")
@limiter.limit("60/minute")
async def preparedness_shelters_near(
    request: Request,
    lat: float = Query(..., ge=-90.0, le=90.0),
    lng: float = Query(..., ge=-180.0, le=180.0),
    limit: int = Query(10, ge=1, le=30),
    country: str = Query("auto", pattern="^(auto|all|tw|taiwan|jp|japan)$"),
    kind: str | None = Query(None),
):
    try:
        payload = preparedness.nearest_shelters(
            lat=lat,
            lng=lng,
            limit=limit,
            country=country,
            kind=kind,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return JSONResponse(payload, headers=_CACHE_HEADERS)


@router.get("/api/preparedness/alerts")
@limiter.limit("60/minute")
async def preparedness_alerts(request: Request, refresh: bool = Query(False)):
    try:
        payload = await preparedness.fetch_official_alerts(force=refresh)
    except Exception as exc:
        # Never surface upstream URLs, library errors or stack text to callers.
        logger.warning("preparedness alerts fetch failed: %s", type(exc).__name__)
        payload = {
            "fetched_at": datetime.now(timezone.utc).isoformat(),
            "alerts": [],
            "counts": {"ncdr": 0, "jma": 0},
            "errors": ["alerts_unavailable"],
            "sources": {
                "ncdr": preparedness.NCDR_FEED_URL,
                "jma": preparedness.JMA_QUAKE_URL,
            },
        }
    return JSONResponse(payload, headers={"Cache-Control": "public, max-age=30, stale-while-revalidate=90"})
