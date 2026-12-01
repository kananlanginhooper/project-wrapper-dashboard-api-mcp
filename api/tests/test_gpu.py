import io
import json

from app.api.routes import gpu
from app.core.config import get_settings

STATUS = {
    "at": 1796135537,
    "reservation": {"until": "2026-12-02T20:00-05:00", "for": "glyphlang", "mode": "fill", "fill_idle_s": 30},
    "gpus": [
        {
            "gpu": "tug-gpu0",
            "host": "tug",
            "model": "qwen3.6:27b",
            "ctx": 16384,
            "model_since": "2026-12-01 09:00:00-05:00",
            "last_seen": "2026-12-01 09:32:17-05:00",
        }
    ],
    "work": [
        {
            "queue": "priority",
            "model": "qwen3.6:27b",
            "priority": 30,
            "state": "ready",
            "n": 12,
            "oldest": "2026-12-01 09:10:00-05:00",
        }
    ],
    "dashboard_order": {"recovery": 10},
    "studies": [
        {
            "queue": "standard",
            "study": "c1-run19",
            "dashboard": "copilot",
            "ready": 300,
            "running": 2,
            "paused": 0,
            "oldest_ready": "2026-12-01T09:00:00-05:00",
            "top_priority": 10,
            "models": ["qwen3:14b"],
        }
    ],
    "claims": [
        {
            "gpu": "box-b-gpu0",
            "id": "x1",
            "for": "235B decode",
            "kind": "file",
            "pid": 12,
            "until": 1796200000,
            "at": 1.5,
        },
        {"gpu": "tug-gpu0", "id": "pid-9", "for": "", "kind": "vram", "pid": 9, "at": 2, "name": "python", "mb": 20500},
    ],
    "model_loads": [{"gpu": "tug-gpu0", "model": "x"}],
}


def test_not_configured(client):
    r = client.get("/api/gpu-queues")
    assert r.status_code == 200 and r.headers["cache-control"] == "no-store"
    assert r.json()["configured"] is False


def test_reads_broker_status(client, monkeypatch):
    monkeypatch.setenv("GPU_STATUS_URL", "http://broker.test/status")
    get_settings.cache_clear()
    monkeypatch.setattr(gpu, "urlopen", lambda url, timeout: io.BytesIO(json.dumps(STATUS).encode()))
    body = client.get("/api/gpu-queues").json()
    assert body["error"] == "" and body["at"] == 1796135537
    assert body["reservation"] == {"until": "2026-12-02T20:00-05:00", "holder": "glyphlang", "mode": "fill"}
    assert body["gpus"][0]["model"] == "qwen3.6:27b"
    assert body["depth"][0] == {
        "queue": "priority",
        "model": "qwen3.6:27b",
        "priority": 30,
        "state": "ready",
        "n": 12,
        "oldest": "2026-12-01 09:10:00-05:00",
    }
    assert body["studies"][0]["dashboard"] == "copilot" and body["studies"][0]["models"] == ["qwen3:14b"]
    assert body["claims"][0]["holder"] == "235B decode" and body["claims"][0]["until"] == "1796200000"
    assert body["claims"][1]["kind"] == "vram" and body["claims"][1]["mb"] == 20500
    assert "model_loads" not in body


def test_broker_down_is_a_message(client, monkeypatch):
    monkeypatch.setenv("GPU_STATUS_URL", "http://broker.test/status")
    get_settings.cache_clear()

    def down(url, timeout):
        raise OSError("connection refused")

    monkeypatch.setattr(gpu, "urlopen", down)
    body = client.get("/api/gpu-queues").json()
    assert body["configured"] is True and "connection refused" in body["error"] and body["gpus"] == []
