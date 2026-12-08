"""Google Maps Routes API Tool for Rural Drive Time & Healthcare Transit Access.

This tool resolves the fundamental limitation of BigQuery GIS ST_DISTANCE (which calculates
straight-line Euclidean distance across mountain ridges and unbridged rivers) by querying the
Google Maps Routes API v2 to calculate:
  - Real road driving distance (km / miles)
  - Actual highway/rural road travel duration (minutes)
  - Terrain detour ratio (road_distance_km / straight_line_km)
  - Rural healthcare isolation & double-jeopardy triggers (e.g. drive time > 45 mins)
"""

from __future__ import annotations

import json
import logging
import math
import os
from dataclasses import asdict, dataclass
from typing import Any, Dict, List, Optional
import urllib.request
import urllib.error

logger = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Data Models
# ---------------------------------------------------------------------------

@dataclass
class RouteMetrics:
    origin_coords: tuple[float, float]
    destination_coords: tuple[float, float]
    straight_line_km: float
    road_distance_km: float
    road_distance_miles: float
    drive_time_minutes: float
    detour_ratio: float
    is_terrain_bottleneck: bool
    is_excessive_transit_time: bool
    is_stub: bool
    summary: str

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


@dataclass
class FacilityDriveComparison:
    tract_geoid: str
    destination_name: str
    facility_type: str
    straight_line_km: float
    road_distance_km: float
    drive_time_minutes: float
    detour_ratio: float
    transit_severity: str
    recommended_transit_support: str
    rationale: str
    is_stub: bool = False

    def to_dict(self) -> Dict[str, Any]:
        return asdict(self)


# ---------------------------------------------------------------------------
# Haversine Calculation Helper
# ---------------------------------------------------------------------------

def calculate_haversine_distance_km(
    lat1: float, lon1: float, lat2: float, lon2: float
) -> float:
    """Calculates great-circle distance between two points in kilometers."""
    radius_km = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2.0) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlon / 2.0) ** 2
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))
    return round(radius_km * c, 2)


# ---------------------------------------------------------------------------
# Environment Helper
# ---------------------------------------------------------------------------

def _load_dotenv_fallback() -> None:
    """Loads key=value pairs from repo root or agent .env if not already in os.environ."""
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [
        os.path.join(here, ".env"),
        os.path.join(os.path.dirname(here), ".env"),
    ]
    for path in candidates:
        if not os.path.isfile(path):
            continue
        try:
            with open(path, encoding="utf-8") as f:
                for raw_line in f:
                    line = raw_line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    key, _, val = line.partition("=")
                    key = key.strip()
                    val = val.strip().strip('"').strip("'")
                    if key and val and key not in os.environ:
                        os.environ[key] = val
        except OSError:
            pass


# ---------------------------------------------------------------------------
# Routes API Client
# ---------------------------------------------------------------------------

class GoogleMapsRoutesClient:
    """Client for Google Maps Routes API v2 (computeRoutes)."""

    ROUTES_ENDPOINT = "https://routes.googleapis.com/directions/v2:computeRoutes"

    def __init__(self, api_key: Optional[str] = None, force_stub: bool = False):
        _load_dotenv_fallback()
        self.api_key = api_key or os.getenv("GOOGLE_MAPS_API_KEY") or os.getenv("MAPS_API_KEY")
        self.force_stub = force_stub

    def compute_driving_metrics(
        self,
        origin_lat: float,
        origin_lng: float,
        dest_lat: float,
        dest_lng: float,
    ) -> RouteMetrics:
        """Computes true road route driving distance and duration."""
        straight_km = calculate_haversine_distance_km(
            origin_lat, origin_lng, dest_lat, dest_lng
        )

        if not self.force_stub and self.api_key:
            try:
                metrics = self._call_routes_api(
                    origin_lat, origin_lng, dest_lat, dest_lng, straight_km
                )
                if metrics:
                    return metrics
            except Exception as e:
                logger.warning("Routes API call failed (%s). Falling back to physics stub.", e)

        # Realistic physics-based offline stub
        return self._compute_stub_metrics(origin_lat, origin_lng, dest_lat, dest_lng, straight_km)

    def _call_routes_api(
        self,
        origin_lat: float,
        origin_lng: float,
        dest_lat: float,
        dest_lng: float,
        straight_km: float,
    ) -> Optional[RouteMetrics]:
        headers = {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": self.api_key,
            "X-Goog-FieldMask": "routes.duration,routes.distanceMeters,routes.description",
        }
        payload = {
            "origin": {"location": {"latLng": {"latitude": origin_lat, "longitude": origin_lng}}},
            "destination": {"location": {"latLng": {"latitude": dest_lat, "longitude": dest_lng}}},
            "travelMode": "DRIVE",
            "routingPreference": "TRAFFIC_UNAWARE",
            "computeAlternativeRoutes": False,
        }

        data_bytes = json.dumps(payload).encode("utf-8")
        req = urllib.request.Request(self.ROUTES_ENDPOINT, data=data_bytes, headers=headers, method="POST")

        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))

        routes = data.get("routes", [])
        if not routes:
            return None

        primary = routes[0]
        distance_meters = float(primary.get("distanceMeters", 0.0))
        duration_raw = primary.get("duration", "0s").rstrip("s")
        duration_seconds = float(duration_raw) if duration_raw else 0.0

        road_km = round(distance_meters / 1000.0, 2)
        road_miles = round(road_km * 0.621371, 2)
        drive_mins = round(duration_seconds / 60.0, 1)
        detour_ratio = round(road_km / max(straight_km, 0.1), 2)

        is_bottleneck = detour_ratio >= 1.50
        is_excessive = drive_mins >= 45.0

        summary = (
            f"Road drive time: {drive_mins} mins ({road_km} km / {road_miles} mi) "
            f"vs straight-line {straight_km} km (Detour ratio: {detour_ratio:.2f}x)."
        )

        return RouteMetrics(
            origin_coords=(origin_lat, origin_lng),
            destination_coords=(dest_lat, dest_lng),
            straight_line_km=straight_km,
            road_distance_km=road_km,
            road_distance_miles=road_miles,
            drive_time_minutes=drive_mins,
            detour_ratio=detour_ratio,
            is_terrain_bottleneck=is_bottleneck,
            is_excessive_transit_time=is_excessive,
            is_stub=False,
            summary=summary,
        )

    def _compute_stub_metrics(
        self,
        origin_lat: float,
        origin_lng: float,
        dest_lat: float,
        dest_lng: float,
        straight_km: float,
    ) -> RouteMetrics:
        """Models rural highway curvature and terrain barriers deterministically."""
        # Rural roads typically require 1.30x to 1.65x straight-line distance due to topology
        detour_ratio = 1.42 if straight_km < 30 else 1.35
        road_km = round(straight_km * detour_ratio, 2)
        road_miles = round(road_km * 0.621371, 2)

        # Average rural speed ~ 65 km/h (~40 mph) accounting for non-interstate roads
        avg_speed_kmh = 60.0
        drive_mins = round((road_km / avg_speed_kmh) * 60.0, 1)

        is_bottleneck = detour_ratio >= 1.50
        is_excessive = drive_mins >= 45.0

        summary = (
            f"[Modeled/Stub] Road drive time: {drive_mins} mins ({road_km} km / {road_miles} mi) "
            f"vs straight-line {straight_km} km (Detour ratio: {detour_ratio:.2f}x)."
        )

        return RouteMetrics(
            origin_coords=(origin_lat, origin_lng),
            destination_coords=(dest_lat, dest_lng),
            straight_line_km=straight_km,
            road_distance_km=road_km,
            road_distance_miles=road_miles,
            drive_time_minutes=drive_mins,
            detour_ratio=detour_ratio,
            is_terrain_bottleneck=is_bottleneck,
            is_excessive_transit_time=is_excessive,
            is_stub=True,
            summary=summary,
        )


# ---------------------------------------------------------------------------
# Healthcare Transit Evaluator
# ---------------------------------------------------------------------------

def evaluate_healthcare_transit_access(
    tract_geoid: str,
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    destination_name: str = "Nearest Statutory Safety-Net Clinic / FQHC",
    facility_type: str = "Safety-Net Clinic",
    no_vehicle_share: float = 0.0,
    api_key: Optional[str] = None,
    force_stub: bool = False,
) -> FacilityDriveComparison:
    """Evaluates whether rural road geography creates a transit barrier requiring mobile care or NEMT."""
    client = GoogleMapsRoutesClient(api_key=api_key, force_stub=force_stub)
    metrics = client.compute_driving_metrics(origin_lat, origin_lng, dest_lat, dest_lng)

    # Determine severity
    if metrics.drive_time_minutes >= 45.0 or (metrics.drive_time_minutes >= 30.0 and no_vehicle_share >= 0.12):
        severity = "CRITICAL_ISOLATION"
        support = "Mobile Physical Health Clinic Van & Subsidized Non-Emergency Medical Transport (NEMT)"
        rationale = (
            f"Tract {tract_geoid} is in a rural transit isolation zone. Drive time to {destination_name} is "
            f"{metrics.drive_time_minutes:.1f} minutes ({metrics.road_distance_km:.1f} km road distance; "
            f"{metrics.detour_ratio:.2f}x terrain detour). With a {no_vehicle_share:.1%} household vehicle deficit, "
            f"relying on patient self-travel to clinic is non-viable. Dispatched mobile health vans are essential."
        )
    elif metrics.is_terrain_bottleneck or metrics.drive_time_minutes >= 25.0:
        severity = "MODERATE_TERRAIN_DELAY"
        support = "Community Telehealth Kiosk (Library/County Health Office) + Transit Ride Vouchers"
        rationale = (
            f"Tract {tract_geoid} faces significant highway transit delays ({metrics.drive_time_minutes:.1f} mins drive, "
            f"{metrics.detour_ratio:.2f}x detour ratio around natural geography). "
            f"Establishing a local community telehealth booth avoids the ~1 hour round-trip drive."
        )
    else:
        severity = "MANAGEABLE_TRANSIT"
        support = "Standard Virtual Care / Local In-Person Clinic Visits"
        rationale = (
            f"Drive time to {destination_name} is manageable ({metrics.drive_time_minutes:.1f} mins, "
            f"{metrics.road_distance_km:.1f} km). Telehealth tablet kits and standard clinic access suffice."
        )

    return FacilityDriveComparison(
        tract_geoid=tract_geoid,
        destination_name=destination_name,
        facility_type=facility_type,
        straight_line_km=metrics.straight_line_km,
        road_distance_km=metrics.road_distance_km,
        drive_time_minutes=metrics.drive_time_minutes,
        detour_ratio=metrics.detour_ratio,
        transit_severity=severity,
        recommended_transit_support=support,
        rationale=rationale,
        is_stub=metrics.is_stub,
    )


# ---------------------------------------------------------------------------
# ADK / Agent Callable Tool Function
# ---------------------------------------------------------------------------

def calculate_real_drive_time_and_road_distance(
    origin_lat: float,
    origin_lng: float,
    dest_lat: float,
    dest_lng: float,
    tract_geoid: str = "",
    destination_name: str = "Nearest Safety-Net Facility",
    no_vehicle_share: float = 0.0,
    force_stub: bool = False,
) -> str:
    """Agent tool to calculate real road drive time and road distance via Google Maps Routes API.

    Overcomes straight-line ST_DISTANCE blindspots across river crossings, bayous, and ridges.

    Args:
        origin_lat: Latitude of census tract centroid or patient location.
        origin_lng: Longitude of census tract centroid or patient location.
        dest_lat: Latitude of hospital or safety-net clinic.
        dest_lng: Longitude of hospital or safety-net clinic.
        tract_geoid: Optional census tract GEOID.
        destination_name: Name of destination facility.
        no_vehicle_share: Fraction of households lacking a vehicle (0.0 to 1.0).
        force_stub: Force physics-modeled stub without network calls.

    Returns:
        JSON string containing road distance, drive time in minutes, terrain detour ratio, and transit access recommendations.
    """
    report = evaluate_healthcare_transit_access(
        tract_geoid=tract_geoid,
        origin_lat=origin_lat,
        origin_lng=origin_lng,
        dest_lat=dest_lat,
        dest_lng=dest_lng,
        destination_name=destination_name,
        no_vehicle_share=no_vehicle_share,
        force_stub=force_stub,
    )
    return json.dumps(report.to_dict(), indent=2)
