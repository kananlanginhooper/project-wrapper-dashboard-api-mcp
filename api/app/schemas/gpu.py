from pydantic import BaseModel, Field, field_validator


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


class Study(BaseModel):
    """Open work for one queue + study + dashboard."""

    queue: str
    study: str
    dashboard: str | None = None
    ready: int = 0
    running: int = 0
    paused: int = 0
    oldest_ready: str | None = None
    top_priority: int | None = None
    models: list[str] = Field(default_factory=list)


class Claim(BaseModel):
    """A GPU held outside the queue: a gpuq claim file (kind "file") or a process holding VRAM without one ("vram")."""

    gpu: str
    id: str = ""
    holder: str = Field(default="", validation_alias="for", description="Why: the claim's own words")
    kind: str = "file"
    pid: int | None = None
    until: str | None = Field(default=None, description="ISO time, or epoch seconds as text, as the claim wrote it")
    at: float | None = Field(default=None, description="When the claim started (epoch seconds)")
    name: str | None = Field(default=None, description="The process holding VRAM (kind vram)")
    mb: int | None = None

    @field_validator("until", mode="before")
    @classmethod
    def _until_text(cls, v):
        return None if v is None else str(v)


class GpuQueues(BaseModel):
    configured: bool = Field(description="False when GPU_STATUS_URL isn't set")
    error: str = Field(default="", description="Why the broker couldn't be read; the rest is then empty")
    at: int | None = Field(default=None, description="The broker's clock (Unix seconds)")
    reservation: Reservation | None = None
    gpus: list[Gpu] = Field(default_factory=list)
    depth: list[Depth] = Field(default_factory=list)
    studies: list[Study] = Field(default_factory=list, description="Whose work is open, per queue + study")
    claims: list[Claim] = Field(default_factory=list, description="GPUs held outside the queue; a GPU not listed isn't")
    dashboard_order: dict[str, int] = Field(default_factory=dict, description="Ranks standard and backup work")
