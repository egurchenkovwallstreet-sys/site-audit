from __future__ import annotations

from app.models.entities import Finding


def dedupe_findings(findings: list[Finding]) -> list[Finding]:
    """Один пункт на (type, penalty_code, title) — при гонке воркеров бывают дубли в БД."""
    seen: set[tuple[str, str | None, str]] = set()
    out: list[Finding] = []
    for f in findings:
        key = (f.type, f.penalty_code, f.title)
        if key in seen:
            continue
        seen.add(key)
        out.append(f)
    return out