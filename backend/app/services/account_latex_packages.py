"""The account-level LaTeX package list as an API body, shared by the packages router and the agent bridge (#361)."""
from __future__ import annotations

from app.models.teacher import Teacher
from app.schemas.latex_packages import AccountLatexPackages, LatexPackageEntry
from app.services.latex_packages import stored_entries


def account_latex_packages(teacher: Teacher) -> AccountLatexPackages:
    """The packages the account adds to every document; also handed to the agent bridge by `/agent/whoami` (issue #361)."""
    return AccountLatexPackages(
        entries=[
            LatexPackageEntry(kind=e.kind, name=e.name, options=e.options)
            for e in stored_entries(teacher.latex_packages)
        ],
        all_subject_packages=teacher.latex_all_subject_packages,
    )
