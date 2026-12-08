"""Transparent intervention matching rules for Mississippi Track 2."""
from typing import Any

def _attr_names(attributions: Any) -> set[str]:
    names = set()
    if isinstance(attributions, list):
        for item in attributions:
            if isinstance(item, dict):
                names.add(str(item.get("feature", item.get("feature_name", ""))))
    return names

def recommend_intervention(row: dict, thresholds: dict | None = None) -> dict:
    """Match connectivity/device barriers to a defensible intervention tier.

    Thresholds are prototype decision rules, not externally validated policy.
    """
    t = {
        "high_unserved_bsl_share": 0.20,
        "high_no_device_share": 0.15,
        "high_cellular_only_share": 0.10,
        "high_no_internet_share": 0.20,
        "far_from_safety_net_km": 25.0,
        "near_closure_km": 25.0,
    }
    if thresholds:
        t.update(thresholds)

    unserved = float(row.get("unserved_bsl_share") or 0)
    no_device = float(row.get("no_device_share") or 0)
    cellular = float(row.get("cellular_only_share") or 0)
    no_internet = float(row.get("no_internet_share") or 0)
    no_vehicle = float(row.get("no_vehicle_share") or 0)
    clinic_km = row.get("nearest_safety_net_km")
    closure_km = row.get("nearest_closure_km")
    clinic_km = float(clinic_km) if clinic_km is not None else None
    closure_km = float(closure_km) if closure_km is not None else None

    wireline_gap = unserved >= t["high_unserved_bsl_share"]
    device_gap = no_device >= t["high_no_device_share"]
    cellular_available_proxy = cellular >= t["high_cellular_only_share"]
    offline_households = no_internet >= t["high_no_internet_share"]
    physical_isolation = (
        (clinic_km is not None and clinic_km >= t["far_from_safety_net_km"])
        or (closure_km is not None and closure_km <= t["near_closure_km"])
        or no_vehicle >= 0.25
    )

    if wireline_gap and (offline_households or not cellular_available_proxy):
        intervention = "WIRELINE_LAST_MILE"
        rationale = (
            "Prioritize wireline last-mile subsidies: unserved BSL share is high, "
            "and household connectivity indicators do not support a tablet-only strategy."
        )
        avoid = "Do not treat tablet lending as a substitute for missing network infrastructure."
    elif device_gap and cellular_available_proxy and not wireline_gap:
        intervention = "CELLULAR_TABLET_KITS"
        rationale = (
            "Prioritize cellular-enabled tablet lending: cellular-data-only households "
            "indicate a connectivity path, while computing-device ownership is a barrier."
        )
        avoid = "Confirm ongoing cellular service affordability and device support before rollout."
    elif wireline_gap and device_gap:
        intervention = "PHASED_WIRELINE_PLUS_DEVICE_SUPPORT"
        rationale = (
            "Both network and device barriers are elevated. Address network availability "
            "first or in parallel; distribute devices only where a usable connection exists."
        )
        avoid = "Do not count a device-only intervention as solved access."
    else:
        intervention = "TARGETED_AFFORDABILITY_AND_ACCESS_REVIEW"
        rationale = (
            "The threshold rules do not establish a dominant wireline or device barrier. "
            "Review affordability, local provider options, and facility access before assigning funds."
        )
        avoid = "Do not force a fiber-versus-tablet choice without supporting evidence."

    physical_support = None
    if physical_isolation and (offline_households or no_device >= t["high_no_device_share"]):
        physical_support = (
            "DOUBLE_JEOPARDY_FLAG: pair the digital intervention with physical access planning "
            "(FQHC/community kiosk, mobile outreach, or non-emergency transport assessment). "
            "Do not recommend video-only care."
        )

    return {
        "intervention": intervention,
        "rationale": rationale,
        "guardrail": avoid,
        "physical_access_flag": physical_support,
        "thresholds_used": t,
        "top_attribution_feature_names": sorted(_attr_names(row.get("top_feature_attributions"))),
    }
