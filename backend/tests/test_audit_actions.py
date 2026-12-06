"""Every audit action the app writes is a member of the Postgres enum (issue #387: unlisted actions made sheet sharing a 500)."""
from __future__ import annotations

import re
from pathlib import Path

from app.models.audit_log import AuditLog

APP = Path(__file__).resolve().parent.parent / "app"
LITERAL = re.compile(r'"([A-Z]+(?:_[A-Z]+)+)"')


def test_written_audit_actions_are_enum_members() -> None:
    members = set(AuditLog.__table__.c.action.type.enums)
    written: set[str] = set()
    for path in APP.rglob("*.py"):
        for line in path.read_text(encoding="utf-8").splitlines():
            if re.search(r"\baction\b|audit", line):
                written.update(LITERAL.findall(line))
    unknown = {a for a in written if not a.startswith("ERR_")} - members
    assert not unknown, f"audit actions missing from the audit_action enum: {sorted(unknown)}"
