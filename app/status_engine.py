"""Automatic test result status calculation and color coding."""

from typing import Optional, Tuple

STATUS_COLORS = {
    "Normal": {"bg": "#DFF6DD", "fg": "#107C10", "hex": "#107C10"},     # Green
    "High": {"bg": "#FDE7E9", "fg": "#D13438", "hex": "#D13438"},       # Red
    "Low": {"bg": "#FFF4CE", "fg": "#D83B01", "hex": "#D83B01"},        # Orange
    "Critical": {"bg": "#A4262C", "fg": "#FFFFFF", "hex": "#8B0000"},   # Dark Red
}


def calculate_status(
    result_value: Optional[float],
    normal_min: Optional[float],
    normal_max: Optional[float],
    critical_low: Optional[float] = None,
    critical_high: Optional[float] = None,
    qualitative_value: Optional[str] = None,
) -> str:
    """Calculate Normal / High / Low / Critical status from numeric or qualitative values.

    Rules:
    - If critical thresholds exist and value breaches them (or exceeds normal range by >=50% span), Status = Critical.
    - Else if ResultValue > NormalMax: Status = High.
    - Else if ResultValue < NormalMin: Status = Low.
    - Else: Status = Normal.
    - For qualitative-only entries (e.g., 'N' = Normal, 'P' = Positive, '1/320' = High): map appropriately.
    """
    if result_value is not None:
        if critical_high is not None and result_value >= critical_high:
            return "Critical"
        if critical_low is not None and result_value <= critical_low:
            return "Critical"

        if normal_max is not None and result_value > normal_max:
            # Only apply generic extreme-deviation heuristic when no explicit critical_high is configured
            if critical_high is None and normal_min is not None and (normal_max - normal_min) > 0:
                span = normal_max - normal_min
                if result_value >= normal_max + span * 2.0:
                    return "Critical"
            return "High"

        if normal_min is not None and result_value < normal_min:
            if critical_low is None and normal_max is not None and (normal_max - normal_min) > 0:
                span = normal_max - normal_min
                if result_value <= normal_min - span * 1.5:
                    return "Critical"
            return "Low"

        return "Normal"

    if qualitative_value:
        q = qualitative_value.strip().upper()
        if q in {"N", "NORMAL", "NEG", "NEGATIVE", "-"}:
            return "Normal"
        if q in {"P", "POS", "POSITIVE", "+"} or "/" in q:
            return "High"
        if "CRITICAL" in q or "URGENT" in q:
            return "Critical"

    return "Normal"


def get_status_style(status: str) -> Tuple[str, str, str]:
    info = STATUS_COLORS.get(status, STATUS_COLORS["Normal"])
    return info["bg"], info["fg"], info["hex"]
