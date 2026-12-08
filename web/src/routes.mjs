/**
 * Google Maps Routes API v2 helper for real road driving distance, duration,
 * terrain detour ratio, and encoded polyline geometry.
 *
 * Mirrors the transit severity logic in `agent/routes_tool.py` and falls back
 * to a deterministic physics-based rural detour model when no API key is set
 * or when the Routes API is unreachable.
 */

import { CONFIG } from './config.mjs';

const ROUTES_ENDPOINT = 'https://routes.googleapis.com/directions/v2:computeRoutes';

/**
 * Great-circle (Haversine) distance in kilometers between two lat/lng points.
 */
export function calculateHaversineKm(lat1, lon1, lat2, lon2) {
  const radiusKm = 6371.0;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Number((radiusKm * c).toFixed(2));
}

function validatePoint(point, name) {
  if (!point || typeof point !== 'object') {
    const err = new Error(`Missing ${name} coordinates`);
    err.status = 400;
    throw err;
  }
  const lat = Number(point.lat);
  const lng = Number(point.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    const err = new Error(`Invalid ${name} lat/lng coordinates`);
    err.status = 400;
    throw err;
  }
  return {
    lat,
    lng,
    label: point.label ? String(point.label) : name,
    kind: point.kind ? String(point.kind) : 'point',
    id: point.id != null ? String(point.id) : null,
  };
}

function classifyTransitAccess({ driveTimeMinutes, detourRatio, noVehicleShare }) {
  if (driveTimeMinutes >= 45 || (driveTimeMinutes >= 30 && noVehicleShare >= 0.12)) {
    return {
      transitSeverity: 'CRITICAL_ISOLATION',
      recommendedSupport: 'Mobile Physical Health Clinic Van & Subsidized NEMT',
    };
  }
  if (detourRatio >= 1.5 || driveTimeMinutes >= 25) {
    return {
      transitSeverity: 'MODERATE_TERRAIN_DELAY',
      recommendedSupport: 'Community Telehealth Kiosk + Transit Ride Vouchers',
    };
  }
  return {
    transitSeverity: 'MANAGEABLE_TRANSIT',
    recommendedSupport: 'Standard Virtual Care / Local In-Person Clinic Visits',
  };
}

function buildStubMetrics(origin, destination, straightLineKm, noVehicleShare) {
  const detourRatio = straightLineKm < 30 ? 1.42 : 1.35;
  const roadDistanceKm = Number((straightLineKm * detourRatio).toFixed(2));
  const roadDistanceMiles = Number((roadDistanceKm * 0.621371).toFixed(2));
  const driveTimeMinutes = Number(((roadDistanceKm / 60.0) * 60.0).toFixed(1));
  const isTerrainBottleneck = detourRatio >= 1.5;
  const isExcessiveTransitTime = driveTimeMinutes >= 45;
  const { transitSeverity, recommendedSupport } = classifyTransitAccess({
    driveTimeMinutes,
    detourRatio,
    noVehicleShare,
  });

  return {
    origin,
    destination,
    straightLineKm,
    roadDistanceKm,
    roadDistanceMiles,
    driveTimeMinutes,
    detourRatio,
    isTerrainBottleneck,
    isExcessiveTransitTime,
    transitSeverity,
    recommendedSupport,
    encodedPolyline: null,
    routeDescription: 'Modeled rural highway detour estimate (Routes API key not configured or unavailable)',
    isStub: true,
  };
}

/**
 * Compute real road driving distance, duration, detour ratio, and polyline
 * between two map objects (`origin` and `destination`).
 */
export async function computeRouteMetrics({
  origin: rawOrigin,
  destination: rawDestination,
  noVehicleShare = 0,
  apiKey = CONFIG.routesApiKey || CONFIG.googleMapsApiKey,
  forceStub = false,
  fetchFn = fetch,
} = {}) {
  const origin = validatePoint(rawOrigin, 'origin');
  const destination = validatePoint(rawDestination, 'destination');
  const safeNoVehicle = Number.isFinite(Number(noVehicleShare)) ? Math.max(0, Math.min(1, Number(noVehicleShare))) : 0;
  const straightLineKm = calculateHaversineKm(origin.lat, origin.lng, destination.lat, destination.lng);

  if (!forceStub && apiKey) {
    try {
      const resp = await fetchFn(ROUTES_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters,routes.description,routes.polyline.encodedPolyline',
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
          destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_UNAWARE',
          computeAlternativeRoutes: false,
        }),
      });

      if (resp.ok) {
        const data = await resp.json();
        const primary = data?.routes?.[0];
        if (primary) {
          const distanceMeters = Number(primary.distanceMeters || 0);
          const durationSec = Number(String(primary.duration || '0s').replace(/s$/, '')) || 0;
          const roadDistanceKm = Number((distanceMeters / 1000).toFixed(2));
          const roadDistanceMiles = Number((roadDistanceKm * 0.621371).toFixed(2));
          const driveTimeMinutes = Number((durationSec / 60).toFixed(1));
          const detourRatio = Number((roadDistanceKm / Math.max(straightLineKm, 0.1)).toFixed(2));
          const isTerrainBottleneck = detourRatio >= 1.5;
          const isExcessiveTransitTime = driveTimeMinutes >= 45;
          const { transitSeverity, recommendedSupport } = classifyTransitAccess({
            driveTimeMinutes,
            detourRatio,
            noVehicleShare: safeNoVehicle,
          });

          return {
            origin,
            destination,
            straightLineKm,
            roadDistanceKm,
            roadDistanceMiles,
            driveTimeMinutes,
            detourRatio,
            isTerrainBottleneck,
            isExcessiveTransitTime,
            transitSeverity,
            recommendedSupport,
            encodedPolyline: primary.polyline?.encodedPolyline || null,
            routeDescription: primary.description || 'Google Maps Routes API v2',
            isStub: false,
          };
        }
      }
    } catch (err) {
      console.warn('[routes] Google Maps Routes API call failed, using physics stub:', err.message);
    }
  }

  return buildStubMetrics(origin, destination, straightLineKm, safeNoVehicle);
}
