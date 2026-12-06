import { NearbyCamera, SpeedCamera } from '../types';

const EARTH_RADIUS_M = 6371000;

export function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function toDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

/** Haversine distance in meters between two lat/lng coordinates. */
export function haversineDistance(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/** Initial bearing in degrees (0-360) from point 1 to point 2. */
export function calculateBearing(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const lambda1 = toRad(lng1);
  const lambda2 = toRad(lng2);

  const y = Math.sin(lambda2 - lambda1) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(lambda2 - lambda1);
  const theta = Math.atan2(y, x);
  return (toDeg(theta) + 360) % 360;
}

/** Smallest angular difference between two bearings in degrees (0-180). */
export function angleDiff(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/** Find cameras sorted by distance, marking those roughly ahead of vehicle heading. */
export function getNearbyCameras(
  lat: number,
  lng: number,
  headingDeg: number | null,
  cameras: SpeedCamera[],
  maxDistanceMeters = 25000
): NearbyCamera[] {
  const result: NearbyCamera[] = [];
  for (const cam of cameras) {
    const distanceMeters = haversineDistance(lat, lng, cam.lat, cam.lng);
    if (distanceMeters > maxDistanceMeters) continue;
    const bearingDeg = calculateBearing(lat, lng, cam.lat, cam.lng);
    const isAhead =
      headingDeg === null ? true : angleDiff(headingDeg, bearingDeg) <= 65;
    result.push({
      ...cam,
      distanceMeters,
      bearingDeg,
      isAhead,
    });
  }
  result.sort((a, b) => a.distanceMeters - b.distanceMeters);
  return result;
}

export function formatDistance(meters: number): string {
  if (meters < 1000) {
    return `${Math.round(meters)} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

/** Interpolate position along a polyline at normalized progress t in [0, 1]. */
export function interpolateRoute(
  waypoints: [number, number][],
  progress: number
): { lat: number; lng: number; heading: number } {
  if (waypoints.length < 2) {
    const [lat, lng] = waypoints[0] ?? [22.5937, 78.9629];
    return { lat, lng, heading: 0 };
  }

  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const d = haversineDistance(
      waypoints[i][0],
      waypoints[i][1],
      waypoints[i + 1][0],
      waypoints[i + 1][1]
    );
    segLengths.push(d);
    totalLength += d;
  }

  const targetDist = Math.max(0, Math.min(1, progress)) * totalLength;
  let accumulated = 0;

  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (accumulated + segLen >= targetDist || i === segLengths.length - 1) {
      const segT = segLen > 0 ? (targetDist - accumulated) / segLen : 0;
      const [lat1, lng1] = waypoints[i];
      const [lat2, lng2] = waypoints[i + 1];
      return {
        lat: lat1 + (lat2 - lat1) * segT,
        lng: lng1 + (lng2 - lng1) * segT,
        heading: calculateBearing(lat1, lng1, lat2, lng2),
      };
    }
    accumulated += segLen;
  }

  const last = waypoints[waypoints.length - 1];
  return { lat: last[0], lng: last[1], heading: 0 };
}

/** Fetch live speed cameras in India from OpenStreetMap Overpass API. */
export async function fetchOsmIndiaCameras(): Promise<SpeedCamera[]> {
  // Bounding box roughly covering India: 6.5,68.0,35.6,97.5
  const query = `[out:json][timeout:15];node["highway"="speed_camera"](6.5,68.0,35.6,97.5);out body 150;`;
  const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(query)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Overpass API returned ${res.status}`);
  }
  const data = (await res.json()) as {
    elements?: Array<{
      id: number;
      lat: number;
      lon: number;
      tags?: Record<string, string>;
    }>;
  };

  if (!data.elements) return [];

  return data.elements.map((el) => {
    const rawLimit = el.tags?.maxspeed ? parseInt(el.tags.maxspeed, 10) : NaN;
    const speedLimit = Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 80;
    return {
      id: `osm-${el.id}`,
      name: el.tags?.name || el.tags?.ref || `OSM Speed Camera #${el.id}`,
      highway: el.tags?.road || el.tags?.highway_ref || 'India Highway (OSM)',
      state: el.tags?.['addr:state'] || 'India (Live OSM)',
      lat: el.lat,
      lng: el.lon,
      speedLimit,
      type: 'Fixed Speed',
      direction: el.tags?.direction || 'All Directions',
      verified: true,
      source: 'osm',
    };
  });
}
