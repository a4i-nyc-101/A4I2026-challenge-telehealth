"""Test script for Google Maps Routes API tool."""

import json
from routes_tool import (
    GoogleMapsRoutesClient,
    calculate_real_drive_time_and_road_distance,
    evaluate_healthcare_transit_access,
)


def test_routes_tool():
    print("=== Testing Google Maps Routes API Tool ===")
    
    # Example: Rural Mississippi Delta tract to regional safety-net clinic
    # Origin: Sunflower County, MS (33.565, -90.551)
    # Destination: Bolivar Medical Center / FQHC, Cleveland, MS (33.743, -90.724)
    origin_lat, origin_lng = 33.565, -90.551
    dest_lat, dest_lng = 33.743, -90.724
    
    res_json = calculate_real_drive_time_and_road_distance(
        origin_lat=origin_lat,
        origin_lng=origin_lng,
        dest_lat=dest_lat,
        dest_lng=dest_lng,
        tract_geoid="28133950100",
        destination_name="Bolivar County Regional Health Center",
        no_vehicle_share=0.18,
        force_stub=False,
    )
    
    data = json.loads(res_json)
    mode_label = "STUB (offline fallback)" if data.get("is_stub") else "LIVE (Google Maps Routes API)"
    print(f"Execution Mode:             {mode_label}")
    print("\n--- Route & Drive Time Access Analysis ---")
    print(f"Tract GEOID:                {data['tract_geoid']}")
    print(f"Destination:                {data['destination_name']}")
    print(f"Straight-Line Distance:     {data['straight_line_km']} km")
    print(f"Actual Road Distance:       {data['road_distance_km']} km")
    print(f"Real Road Drive Time:       {data['drive_time_minutes']} minutes")
    print(f"Terrain Detour Ratio:       {data['detour_ratio']}x")
    print(f"Transit Severity:           {data['transit_severity']}")
    print(f"Recommended Intervention:   {data['recommended_transit_support']}")
    print(f"Rationale:\n{data['rationale']}")
    
    assert data["drive_time_minutes"] > 0, "Drive time should be > 0"
    assert data["road_distance_km"] >= data["straight_line_km"], "Road distance should be >= straight-line"
    print("\n All Routes tool checks passed successfully!")


if __name__ == "__main__":
    test_routes_tool()
