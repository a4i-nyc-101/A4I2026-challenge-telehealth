"""Simple ADK Agent for testing the Google Maps Routes API tool on Cloud Run.

Exposes `calculate_real_drive_time_and_road_distance` so planners can verify
real road drive time vs. straight-line ST_DISTANCE on rural highways.
"""

from __future__ import annotations

import os
from google.adk.agents import Agent

try:
    # When deployed standalone via routes_agent/Dockerfile
    from .routes_tool import calculate_real_drive_time_and_road_distance
except ImportError:
    # When imported from the repository root
    from agent.routes_tool import calculate_real_drive_time_and_road_distance


MODEL_NAME = os.getenv("ADK_MODEL", "gemini-2.5-flash")

INSTRUCTION = """You are a Rural Healthcare Transit & Routes Testing Assistant for the
Agents for Impact 2026 Digital Connectivity & Telehealth Access Equity project.

Your purpose is to test and demonstrate real road driving times and road distances
using the `calculate_real_drive_time_and_road_distance` tool (powered by Google Maps
Routes API v2) instead of straight-line ST_DISTANCE kilometers.

Guidelines:
- Whenever a user provides origin and destination coordinates (or asks to test a
  sample rural route), ALWAYS call `calculate_real_drive_time_and_road_distance`
  with `force_stub=False`.
- If the user asks for a quick demo or doesn't supply coordinates, test the sample
  Mississippi Delta route:
    * origin_lat=33.565, origin_lng=-90.551 (Sunflower County, MS)
    * dest_lat=33.743, dest_lng=-90.724 (Bolivar County Regional Health Center)
    * tract_geoid="28133950100"
    * destination_name="Bolivar County Regional Health Center"
    * no_vehicle_share=0.18
- Clearly report:
    1. Whether the result came from the LIVE Google Maps Routes API or the offline stub (`is_stub`).
    2. Straight-line km vs. actual road km and terrain detour ratio.
    3. Real road drive time in minutes.
    4. Transit severity and recommended rural intervention (e.g., Mobile Clinic Van / NEMT vs. Telehealth Kiosk).
"""

root_agent = Agent(
    name="routes_test_agent",
    model=MODEL_NAME,
    description=(
        "Tests Google Maps Routes API real road drive time and terrain detour "
        "calculations for rural healthcare transit planning."
    ),
    instruction=INSTRUCTION,
    tools=[calculate_real_drive_time_and_road_distance],
)
