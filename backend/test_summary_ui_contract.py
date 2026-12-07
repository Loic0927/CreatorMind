"""Source snapshots for the Summary UI contract (whitespace-insensitive, so formatting changes don't matter)."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _compact(relative_path: str) -> str:
    source = (ROOT / relative_path).read_text(encoding="utf-8")
    return re.sub(r"\s+", "", source)


def test_tiktok_mobile_summary_prefers_shared_sections_and_keeps_legacy_text_readable():
    source = _compact("mobile/src/screens/TikTokTrackingReport.tsx")
    assert "<PostSummarySectionssummary={analysis.summary_sections}/>" in source
    assert "parseSummary(analysis.summary)" in source
    assert "<Textstyle={styles.body}>{analysis.summary}</Text>" in source
