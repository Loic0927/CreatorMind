"""Source snapshots for the Summary UI contract (whitespace-insensitive, so formatting changes don't matter)."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def _compact(relative_path: str) -> str:
    source = (ROOT / relative_path).read_text(encoding="utf-8")
    return re.sub(r"\s+", "", source)


def _assert_mobile_summary_card(source: str) -> None:
    assert "constsummarySections=analysis?.summary?parseSummary(analysis.summary):null;" in source
    assert (
        '{analysis?.summary?(<Cardtitle="Summary">'
        "{summarySections?(<Summarysection={summarySections}/>)"
        ":(<Textstyle={styles.body}>{analysis.summary}</Text>)}</Card>"
    ) in source


def test_tiktok_mobile_summary_source_snapshot_renders_sections_and_raw_fallback():
    _assert_mobile_summary_card(_compact("mobile/src/screens/TikTokTrackingReport.tsx"))
