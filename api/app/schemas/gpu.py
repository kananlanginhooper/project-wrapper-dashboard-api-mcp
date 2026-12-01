from pydantic import BaseModel, Field


class Reservation(BaseModel):
    """Who holds the priority slot, until when (mode fill: others run on idle GPUs; exclusive: nothing else runs)."""

    until: str
    holder: str = Field(default="", validation_alias="for")
    mode: str = "fill"


class Gpu(BaseModel):
    """One GPU and the model its Ollama has loaded."""

    gpu: str
    host: str = ""
    model: str | None = None
    ctx: int | None = None
    model_since: str | None = None
    last_seen: str | None = None


class Depth(BaseModel):
    """Items waiting, running or paused: one row per queue, model, priority level and state."""

    queue: str
    model: str
    priority: int
    state: str = Field(description="ready, claimed (running) or paused")
    n: int
    oldest: str | None = None


class GpuQueues(BaseModel):
    configured: bool = Field(description="False when GPU_STATUS_URL isn't set")
    error: str = Field(default="", description="Why the broker couldn't be read; the rest is then empty")
    at: int | None = Field(default=None, description="The broker's clock (Unix seconds)")
    reservation: Reservation | None = None
    gpus: list[Gpu] = Field(default_factory=list)
    depth: list[Depth] = Field(default_factory=list)
    dashboard_order: dict[str, int] = Field(default_factory=dict, description="Ranks standard and backup work")
