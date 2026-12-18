"""The public maintenance status body (#130), shared by the public and the admin maintenance routers."""
from __future__ import annotations

from app.schemas.maintenance import MaintenanceStatus
from app.services import maintenance


def status_of(state: maintenance.WindowState | None) -> MaintenanceStatus:
    now = maintenance.now_utc()
    phase = state.phase(now) if state is not None else "none"
    if state is None or phase == "none":
        return MaintenanceStatus(phase="none", server_time=now)
    return MaintenanceStatus(
        phase=phase,
        kind=state.kind,  # type: ignore[arg-type]
        downtime_class=state.downtime_class,  # type: ignore[arg-type]
        revision=state.revision,
        first_warning_at=state.first_warning_at,
        second_warning_at=state.second_warning_at,
        starts_at=state.starts_at,
        server_time=now,
    )
