"""GPU queues: the run broker's status, cut down to what the page shows. Read-only; the broker is never written to."""

import json
from urllib.request import urlopen

from fastapi import APIRouter, Response

from app.core.config import get_settings
from app.schemas.gpu import GpuQueues

router = APIRouter(tags=["gpu"])

TIMEOUT_S = 5


@router.get("/api/gpu-queues", response_model=GpuQueues, summary="What each GPU has loaded and what's queued for it")
def gpu_queues(response: Response) -> GpuQueues:
    response.headers["Cache-Control"] = "no-store"
    url = get_settings().gpu_status_url
    if not url:
        return GpuQueues(configured=False)
    try:
        with urlopen(url, timeout=TIMEOUT_S) as r:  # noqa: S310 - the URL comes from our own settings
            body = json.load(r)
        return GpuQueues(
            configured=True,
            at=body.get("at"),
            reservation=body.get("reservation"),
            gpus=body.get("gpus") or [],
            depth=body.get("work") or [],
            studies=body.get("studies") or [],
            claims=body.get("claims") or [],
            dashboard_order=body.get("dashboard_order") or {},
        )
    except Exception as e:  # down, slow or a changed shape: say so on the page instead of a 500
        return GpuQueues(configured=True, error=f"run broker unreachable: {type(e).__name__}: {e}"[:300])
