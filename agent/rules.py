"""Attribution-aware intervention matching rules aligned with Section 13.

Translates per-tract `ML.EXPLAIN_PREDICT` feature attributions + structural
guardrails into concrete digital and physical access interventions.
"""
from typing import Any

FEATURE_LABELS = {
    "unserved_bsl_share": "unserved wireline broadband (<25/3 Mbps)",
    "no_internet_share": "households with no home internet",
    "cellular_only_share": "cellular-data-only households",
    "no_device_share": "households lacking a computing device",
    "no_vehicle_share": "zero-vehicle household isolation",
    "poverty_rate": "household poverty rate",
    "uninsured_adults_pct": "uninsured adult share",
    "nearest_safety_net_km": "distance to nearest statutory safety-net clinic",
    "rural_urban_context": "rural vs. urban geographic context",
}

WIRELINE_FEATURES = {"unserved_bsl_share", "no_internet_share"}
DEVICE_FEATURES = {"no_device_share", "cellular_only_share"}
PHYSICAL_FEATURES = {"nearest_safety_net_km", "no_vehicle_share"}
AFFORDABILITY_FEATURES = {"uninsured_adults_pct", "poverty_rate"}


def _parse_attributions(attributions: Any) -> list[tuple[str, float]]:
    """Return (feature_name, signed_attribution) sorted by descending signed impact."""
    parsed: list[tuple[str, float]] = []
    if isinstance(attributions, list):
        for item in attributions:
            if isinstance(item, dict):
                name = str(item.get("feature", item.get("feature_name", ""))).strip()
                if not name:
                    continue
                try:
                    val = float(item.get("attribution", 0.0) or 0.0)
                except (TypeError, ValueError):
                    val = 0.0
                parsed.append((name, val))
    parsed.sort(key=lambda pair: pair[1], reverse=True)
    return parsed


def _sum_positive(parsed: list[tuple[str, float]], features: set[str]) -> float:
    return sum(val for name, val in parsed if name in features and val > 0)


def recommend_intervention(row: dict, thresholds: dict | None = None) -> dict:
    """Match ML.EXPLAIN_PREDICT attributions and connectivity barriers to an intervention tier.

    Uses signed local feature attributions (which drivers push `predicted_checkup_gap_pct_pts`
    upward for *this* tract) combined with hard physical/infrastructure guardrails so
    video-only or tablet-only interventions are never prescribed in offline dead zones.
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
    uninsured = float(row.get("uninsured_adults_pct") or 0)
    predicted_gap = float(row.get("predicted_gap_pts") or row.get("predicted_checkup_gap_pct_pts") or 0)

    clinic_km = row.get("nearest_safety_net_km")
    closure_km = row.get("nearest_closure_km")
    clinic_km = float(clinic_km) if clinic_km is not None else None
    closure_km = float(closure_km) if closure_km is not None else None

    parsed_attrs = _parse_attributions(row.get("top_feature_attributions"))
    positive_attrs = [(k, v) for k, v in parsed_attrs if v > 0]
    primary_driver = positive_attrs[0] if positive_attrs else (parsed_attrs[0] if parsed_attrs else None)

    wireline_attr = _sum_positive(parsed_attrs, WIRELINE_FEATURES)
    device_attr = _sum_positive(parsed_attrs, DEVICE_FEATURES)
    physical_attr = _sum_positive(parsed_attrs, PHYSICAL_FEATURES)
    affordability_attr = _sum_positive(parsed_attrs, AFFORDABILITY_FEATURES)

    wireline_gap = unserved >= t["high_unserved_bsl_share"]
    device_gap = no_device >= t["high_no_device_share"]
    cellular_available_proxy = cellular >= t["high_cellular_only_share"]
    offline_households = no_internet >= t["high_no_internet_share"]
    physical_isolation = (
        (clinic_km is not None and clinic_km >= t["far_from_safety_net_km"])
        or (closure_km is not None and closure_km <= t["near_closure_km"])
        or no_vehicle >= 0.25
        or (physical_attr > 0 and no_vehicle >= 0.15)
    )

    driver_clause = (
        f"ML.EXPLAIN_PREDICT top driver: {FEATURE_LABELS.get(primary_driver[0], primary_driver[0])} "
        f"({primary_driver[1]:+.2f} pts). "
        if primary_driver
        else ""
    )
    attribution_driven = bool(positive_attrs)

    # Guardrail 1: Severe wireline deficit with no usable cellular/device-only path.
    if wireline_gap and (offline_households or not cellular_available_proxy) and not (
        device_gap and device_attr > wireline_attr and cellular_available_proxy
    ):
        intervention = "WIRELINE_LAST_MILE"
        rationale = (
            f"{driver_clause}Prioritize wireline last-mile subsidies: unserved BSL share "
            f"({unserved:.1%}) is high and household connectivity indicators do not support a tablet-only strategy."
        )
        avoid = "Do not treat tablet lending as a substitute for missing network infrastructure."

    # Guardrail 2: Both network and device barriers are elevated (or both drive positive attribution).
    elif wireline_gap and (device_gap or device_attr > 0):
        intervention = "PHASED_WIRELINE_PLUS_DEVICE_SUPPORT"
        rationale = (
            f"{driver_clause}Both wireline infrastructure ({unserved:.1%} unserved BSLs) and device/connectivity "
            f"barriers ({no_device:.1%} no device) elevate the predicted gap. Build last-mile connectivity "
            f"first or in parallel, and deploy devices only where signal is verified."
        )
        avoid = "Do not count a device-only intervention as solved access."

    # Attribution + structural match: Cellular-enabled tablet kits when signal footprint exists.
    elif not wireline_gap and (
        (device_gap and cellular_available_proxy)
        or (device_attr > wireline_attr and device_attr > 0 and (no_device >= 0.08 or cellular >= 0.10))
    ):
        intervention = "CELLULAR_TABLET_KITS"
        rationale = (
            f"{driver_clause}Prioritize cellular-enabled tablet lending kits: wireline unserved share "
            f"is moderate ({unserved:.1%}) while cellular-only ({cellular:.1%}) and no-device ({no_device:.1%}) "
            f"barriers drive the predicted shortfall."
        )
        avoid = "Confirm ongoing cellular service affordability and device support before rollout."

    # Attribution match: Wireline/home-internet driver even below hard 20% threshold.
    elif wireline_attr > max(device_attr, affordability_attr) and (unserved >= 0.14 or no_internet >= 0.15):
        intervention = "WIRELINE_LAST_MILE"
        rationale = (
            f"{driver_clause}Broadband/home-internet barriers are the strongest local model driver "
            f"({unserved:.1%} unserved BSLs, {no_internet:.1%} no home internet). Target last-mile subsidies "
            f"and low-cost broadband adoption."
        )
        avoid = "Verify ISP availability before substituting hardware-only lending."

    # Affordability / clinical access / assisted digital navigation -> Community Telehealth Kiosk.
    elif predicted_gap > 0.5 or affordability_attr > 0 or uninsured >= 0.15 or no_internet >= 0.12:
        intervention = "COMMUNITY_TELEHEALTH_KIOSK"
        rationale = (
            f"{driver_clause}Connectivity infrastructure is not the sole bottleneck; affordability "
            f"({uninsured:.1%} uninsured) and digital-access friction warrant assisted telehealth kiosks "
            f"at county libraries or statutory FQHCs."
        )
        avoid = "Pair kiosk placement with navigator staffing and transportation check."

    else:
        intervention = "TARGETED_AFFORDABILITY_AND_ACCESS_REVIEW"
        rationale = (
            f"{driver_clause}Neither wireline nor device barriers dominate this tract's predicted gap. "
            f"Review affordability, local provider capacity, and preventive navigation before assigning capital funds."
        )
        avoid = "Do not force a fiber-versus-tablet choice without supporting attribution evidence."

    physical_support = None
    if physical_isolation and (offline_households or device_gap or wireline_gap):
        physical_support = (
            "DOUBLE_JEOPARDY_FLAG: pair the digital intervention with physical access planning "
            "(FQHC/community kiosk, weekly mobile health van, or non-emergency transport). "
            "Do not recommend video-only care."
        )

    return {
        "intervention": intervention,
        "rationale": rationale,
        "guardrail": avoid,
        "physical_access_flag": physical_support,
        "attribution_driven": attribution_driven,
        "primary_bqml_driver": (
            {"feature": primary_driver[0], "attribution": round(primary_driver[1], 4)}
            if primary_driver
            else None
        ),
        "thresholds_used": t,
        "top_attribution_feature_names": [name for name, _ in parsed_attrs],
    }
