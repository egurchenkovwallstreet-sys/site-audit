from app.models.entities import Finding
from app.services.finding_dedupe import dedupe_findings


def _f(id: int, penalty_code: str, title: str) -> Finding:
    return Finding(
        id=id,
        scan_id=1,
        type="seo",
        severity="low",
        title=title,
        description="",
        penalty_code=penalty_code,
        min_level=1,
    )


def test_dedupe_keeps_first_by_id_order():
    items = [
        _f(1, "seo_multiple_h1", "H1"),
        _f(2, "seo_multiple_h1", "H1"),
        _f(3, "seo_title_short", "Title"),
    ]
    out = dedupe_findings(items)
    assert len(out) == 2
    assert out[0].id == 1
    assert out[1].id == 3