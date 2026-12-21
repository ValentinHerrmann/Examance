"""Helpers shared by Alembic migrations (issue #481). Frozen: released migrations depend on this exact behaviour, so never change a function here; add a new one instead."""
from __future__ import annotations

import json
import zlib
from typing import Any

import sqlalchemy as sa

from alembic import op


def without_tables(
    payload: bytes, label: dict[str, Any], tables: tuple[str, ...]
) -> tuple[bytes, dict[str, Any]] | None:
    """A trash payload and label without *tables*' rows, or None when it holds none of them (pure, tested)."""
    doc = json.loads(zlib.decompress(payload))
    rows = doc.get("rows", {})
    if not any(name in rows for name in tables):
        return None
    for name in tables:
        rows.pop(name, None)
    counts = {k: v for k, v in (label.get("counts") or {}).items() if k not in tables}
    return zlib.compress(json.dumps(doc, separators=(",", ":")).encode()), {**label, "counts": counts}


def strip_trash(tables: tuple[str, ...]) -> None:
    """Drop *tables*' rows from the course and student trash entries that carry them, so no entry outlives its table."""
    conn = op.get_bind()
    trash = sa.table(
        "trash_items",
        sa.column("id", sa.Uuid()),
        sa.column("kind", sa.String()),
        sa.column("label", sa.JSON()),
        sa.column("payload", sa.LargeBinary()),
    )
    found = conn.execute(
        sa.select(trash.c.id, trash.c.label, trash.c.payload).where(
            trash.c.kind.in_(("course", "roster_student"))
        )
    ).all()
    for row_id, label, payload in found:
        stripped = without_tables(payload, label or {}, tables)
        if stripped is not None:
            conn.execute(
                trash.update()
                .where(trash.c.id == row_id)
                .values(payload=stripped[0], label=stripped[1])
            )
