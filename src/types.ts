export type CameraType =
  | 'ANPR'
  | 'Fixed Speed'
  | 'Average Speed'
  | 'Red Light & Speed'
  | 'Interceptor Van';

export interface SpeedCamera {
  id: string;
  name: string;
  highway: string;
  state: string;
  lat: number;
  lng: number;
  speedLimit: number; // km/h
  type: CameraType;
  direction: string;
  verified: boolean;
  source: 'curated' | 'osm' | 'community';
  reports?: number;
}

export interface SimRoute {
  id: string;
  name: string;
  highway: string;
  description: string;
  waypoints: [number, number][];
}

export interface NearbyCamera extends SpeedCamera {
  distanceMeters: number;
  bearingDeg: number;
  isAhead: boolean;
}
