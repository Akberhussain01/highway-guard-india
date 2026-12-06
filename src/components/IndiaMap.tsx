import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { SpeedCamera } from '../types';

export type MapTheme = 'dark' | 'street' | 'satellite';

interface IndiaMapProps {
  cameras: SpeedCamera[];
  vehiclePos: { lat: number; lng: number; heading: number } | null;
  followVehicle: boolean;
  mapTheme: MapTheme;
  activeRouteWaypoints?: [number, number][];
  highlightedCameraId?: string | null;
  pinMode: boolean;
  onMapClickForPin: (lat: number, lng: number) => void;
  onSelectCamera: (cam: SpeedCamera) => void;
  flyToTarget: { lat: number; lng: number; zoom?: number; seq: number } | null;
}

const TILE_LAYERS: Record<MapTheme, { url: string; attribution: string }> = {
  dark: {
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    attribution: '&copy; OpenStreetMap &copy; CARTO',
  },
  street: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap contributors',
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: 'Tiles &copy; Esri',
  },
};

function createCameraIcon(cam: SpeedCamera, isHighlighted: boolean): L.DivIcon {
  const badgeColor =
    cam.source === 'community'
      ? '#a855f7'
      : cam.type === 'Interceptor Van'
      ? '#f59e0b'
      : cam.type === 'ANPR'
      ? '#38bdf8'
      : '#ef4444';

  const ringClass = isHighlighted ? 'cam-marker-ring active' : 'cam-marker-ring';

  return L.divIcon({
    className: 'custom-cam-icon',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `
      <div class="${ringClass}" style="--cam-color: ${badgeColor}">
        <div class="cam-marker-core" style="border-color: ${badgeColor}">
          <span>${cam.speedLimit}</span>
        </div>
      </div>
    `,
  });
}

function createVehicleIcon(heading: number): L.DivIcon {
  return L.divIcon({
    className: 'custom-vehicle-icon',
    iconSize: [42, 42],
    iconAnchor: [21, 21],
    html: `
      <div class="vehicle-pulse"></div>
      <div class="vehicle-arrow" style="transform: rotate(${heading}deg)">
        <svg viewBox="0 0 24 24" width="26" height="26" fill="none">
          <path d="M12 2L20 20L12 16L4 20L12 2Z" fill="#22c55e" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
        </svg>
      </div>
    `,
  });
}

export function IndiaMap({
  cameras,
  vehiclePos,
  followVehicle,
  mapTheme,
  activeRouteWaypoints,
  highlightedCameraId,
  pinMode,
  onMapClickForPin,
  onSelectCamera,
  flyToTarget,
}: IndiaMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.Polyline | null>(null);
  const vehicleMarkerRef = useRef<L.Marker | null>(null);
  const radarCircleRef = useRef<L.Circle | null>(null);

  const pinModeRef = useRef(pinMode);
  pinModeRef.current = pinMode;

  const onPinRef = useRef(onMapClickForPin);
  onPinRef.current = onMapClickForPin;

  const onSelectRef = useRef(onSelectCamera);
  onSelectRef.current = onSelectCamera;

  // Initialize Leaflet map centered on India
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [21.5, 78.9],
      zoom: 5,
      minZoom: 4,
      maxZoom: 18,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const tile = L.tileLayer(TILE_LAYERS.dark.url, {
      attribution: TILE_LAYERS.dark.attribution,
      maxZoom: 19,
    }).addTo(map);

    const markersLayer = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (pinModeRef.current) {
        onPinRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    mapRef.current = map;
    tileLayerRef.current = tile;
    markersLayerRef.current = markersLayer;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update map cursor for pinMode
  useEffect(() => {
    if (!containerRef.current) return;
    containerRef.current.style.cursor = pinMode ? 'crosshair' : '';
  }, [pinMode]);

  // Switch tile layer theme
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
    }
    const cfg = TILE_LAYERS[mapTheme];
    tileLayerRef.current = L.tileLayer(cfg.url, {
      attribution: cfg.attribution,
      maxZoom: 19,
    }).addTo(map);
  }, [mapTheme]);

  // Render camera markers
  useEffect(() => {
    const layer = markersLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    for (const cam of cameras) {
      const isHighlighted = cam.id === highlightedCameraId;
      const marker = L.marker([cam.lat, cam.lng], {
        icon: createCameraIcon(cam, isHighlighted),
        zIndexOffset: isHighlighted ? 600 : 100,
      });

      marker.bindPopup(
        `<div class="cam-popup">
          <div class="cam-popup-title">${cam.name}</div>
          <div class="cam-popup-meta">${cam.highway} • ${cam.state}</div>
          <div class="cam-popup-badges">
            <span class="pill-limit">Limit ${cam.speedLimit} km/h</span>
            <span class="pill-type">${cam.type}</span>
          </div>
          <div class="cam-popup-dir">Direction: ${cam.direction}</div>
        </div>`
      );

      marker.on('click', () => {
        onSelectRef.current(cam);
      });

      marker.addTo(layer);
    }
  }, [cameras, highlightedCameraId]);

  // Render active simulation route polyline
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (routeLayerRef.current) {
      routeLayerRef.current.remove();
      routeLayerRef.current = null;
    }

    if (activeRouteWaypoints && activeRouteWaypoints.length > 1) {
      routeLayerRef.current = L.polyline(activeRouteWaypoints, {
        color: '#38bdf8',
        weight: 5,
        opacity: 0.75,
        dashArray: '10 6',
      }).addTo(map);
    }
  }, [activeRouteWaypoints]);

  // Update vehicle marker & 1.2km radar ring
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!vehiclePos) {
      if (vehicleMarkerRef.current) {
        vehicleMarkerRef.current.remove();
        vehicleMarkerRef.current = null;
      }
      if (radarCircleRef.current) {
        radarCircleRef.current.remove();
        radarCircleRef.current = null;
      }
      return;
    }

    const latlng: L.LatLngExpression = [vehiclePos.lat, vehiclePos.lng];

    if (!vehicleMarkerRef.current) {
      vehicleMarkerRef.current = L.marker(latlng, {
        icon: createVehicleIcon(vehiclePos.heading),
        zIndexOffset: 1000,
      }).addTo(map);
    } else {
      vehicleMarkerRef.current.setLatLng(latlng);
      vehicleMarkerRef.current.setIcon(createVehicleIcon(vehiclePos.heading));
    }

    if (!radarCircleRef.current) {
      radarCircleRef.current = L.circle(latlng, {
        radius: 1200,
        color: '#22c55e',
        fillColor: '#22c55e',
        fillOpacity: 0.08,
        weight: 1.5,
        dashArray: '4 4',
      }).addTo(map);
    } else {
      radarCircleRef.current.setLatLng(latlng);
    }

    if (followVehicle) {
      map.panTo(latlng, { animate: true, duration: 0.45 });
    }
  }, [vehiclePos, followVehicle]);

  // Handle explicit flyTo requests
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !flyToTarget) return;
    map.flyTo([flyToTarget.lat, flyToTarget.lng], flyToTarget.zoom ?? 12, {
      duration: 0.9,
    });
  }, [flyToTarget]);

  return <div ref={containerRef} className="india-map-container" />;
}
