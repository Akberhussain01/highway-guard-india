import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Compass,
  Crosshair,
  Layers,
  Navigation,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Square,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { IndiaMap, MapTheme } from './components/IndiaMap';
import {
  INDIAN_HIGHWAY_CAMERAS,
  SIMULATION_ROUTES,
} from './data/indianCameras';
import { CameraType, NearbyCamera, SpeedCamera } from './types';
import { playRadarBeep, speakAlert } from './utils/alerts';
import {
  formatDistance,
  getNearbyCameras,
  haversineDistance,
  interpolateRoute,
} from './utils/geo';

export default function App() {
  const [cameras, setCameras] = useState<SpeedCamera[]>(INDIAN_HIGHWAY_CAMERAS);
  const [apiConnected, setApiConnected] = useState<boolean>(false);
  const [osmStatus, setOsmStatus] = useState<'idle' | 'loading' | 'done' | 'error'>(
    'idle'
  );
  const [osmAddedCount, setOsmAddedCount] = useState(0);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mapTheme, setMapTheme] = useState<MapTheme>('dark');
  const [followVehicle, setFollowVehicle] = useState(true);
  const [voiceEnabled, setVoiceEnabled] = useState(true);

  const [searchQuery, setSearchQuery] = useState('');
  const [highwayFilter, setHighwayFilter] = useState('ALL');

  // Driving mode: 'idle' | 'gps' | 'sim'
  const [driveMode, setDriveMode] = useState<'idle' | 'gps' | 'sim'>('idle');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [vehiclePos, setVehiclePos] = useState<{
    lat: number;
    lng: number;
    heading: number;
  } | null>(null);
  const [currentSpeedKmh, setCurrentSpeedKmh] = useState(0);

  // Simulation controls
  const [selectedRouteId, setSelectedRouteId] = useState(SIMULATION_ROUTES[0].id);
  const [simSpeedKmh, setSimSpeedKmh] = useState(95);
  const simProgressRef = useRef(0);

  // Pin / Report camera modal
  const [pinMode, setPinMode] = useState(false);
  const [draftPin, setDraftPin] = useState<{ lat: number; lng: number } | null>(
    null
  );
  const [pinName, setPinName] = useState('');
  const [pinHighway, setPinHighway] = useState('');
  const [pinLimit, setPinLimit] = useState(80);
  const [pinType, setPinType] = useState<CameraType>('ANPR');

  // Interactive API Explorer modal
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<string>('');
  const [apiTestLoading, setApiTestLoading] = useState(false);

  const [flyToTarget, setFlyToTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    seq: number;
  } | null>(null);

  const alertedCameraIdsRef = useRef<Record<string, number>>({});
  const gpsWatchIdRef = useRef<number | null>(null);
  const lastGpsPointRef = useRef<{
    lat: number;
    lng: number;
    time: number;
  } | null>(null);

  // Fetch cameras from backend API on mount
  const loadCamerasFromApi = useCallback(async () => {
    try {
      const res = await fetch('/api/cameras');
      if (!res.ok) throw new Error('API error');
      const data = (await res.json()) as { cameras?: SpeedCamera[] };
      if (Array.isArray(data.cameras)) {
        setCameras(data.cameras);
        setApiConnected(true);
      }
    } catch {
      setApiConnected(false);
    }
  }, []);

  useEffect(() => {
    loadCamerasFromApi();
  }, [loadCamerasFromApi]);

  const highways = useMemo(() => {
    const set = new Set(cameras.map((c) => c.highway));
    return ['ALL', ...Array.from(set).sort()];
  }, [cameras]);

  const filteredCameras = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cameras.filter((c) => {
      if (highwayFilter !== 'ALL' && c.highway !== highwayFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.highway.toLowerCase().includes(q) ||
        c.state.toLowerCase().includes(q)
      );
    });
  }, [cameras, highwayFilter, searchQuery]);

  const activeSimRoute = useMemo(
    () =>
      SIMULATION_ROUTES.find((r) => r.id === selectedRouteId) ??
      SIMULATION_ROUTES[0],
    [selectedRouteId]
  );

  // Compute nearby cameras sorted by distance when driving
  const nearbyCameras: NearbyCamera[] = useMemo(() => {
    if (!vehiclePos) return [];
    return getNearbyCameras(
      vehiclePos.lat,
      vehiclePos.lng,
      vehiclePos.heading,
      cameras,
      30000
    );
  }, [vehiclePos, cameras]);

  // Closest upcoming camera (prefer ahead, fallback to closest within 1.5km)
  const nextCamera: NearbyCamera | null = useMemo(() => {
    if (nearbyCameras.length === 0) return null;
    const ahead = nearbyCameras.find((c) => c.isAhead);
    return ahead ?? nearbyCameras[0];
  }, [nearbyCameras]);

  const alertLevel: 'none' | 'early' | 'critical' = useMemo(() => {
    if (!nextCamera || driveMode === 'idle') return 'none';
    if (nextCamera.distanceMeters <= 800) return 'critical';
    if (nextCamera.distanceMeters <= 1500) return 'early';
    return 'none';
  }, [nextCamera, driveMode]);

  const isOverspeeding =
    nextCamera !== null &&
    alertLevel !== 'none' &&
    currentSpeedKmh > nextCamera.speedLimit;

  // Trigger audio + voice alert with cooldown per camera
  useEffect(() => {
    if (!voiceEnabled || alertLevel === 'none' || !nextCamera) return;

    const now = Date.now();
    const lastAlerted = alertedCameraIdsRef.current[nextCamera.id] ?? 0;
    const cooldownMs = alertLevel === 'critical' ? 14000 : 25000;

    if (now - lastAlerted < cooldownMs) return;
    alertedCameraIdsRef.current[nextCamera.id] = now;

    const urgent = isOverspeeding || alertLevel === 'critical';
    playRadarBeep(urgent);

    const distText =
      nextCamera.distanceMeters < 1000
        ? `${Math.round(nextCamera.distanceMeters / 50) * 50} meters`
        : `${(nextCamera.distanceMeters / 1000).toFixed(1)} kilometers`;

    if (isOverspeeding) {
      speakAlert(
        `Slow down! ${nextCamera.type} camera in ${distText}. Speed limit is ${nextCamera.speedLimit} kilometers per hour.`
      );
    } else {
      speakAlert(
        `Caution, ${nextCamera.type} camera ahead in ${distText}. Speed limit ${nextCamera.speedLimit}.`
      );
    }
  }, [alertLevel, isOverspeeding, nextCamera, voiceEnabled]);

  const stopDriving = useCallback(() => {
    if (gpsWatchIdRef.current !== null && 'geolocation' in navigator) {
      navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      gpsWatchIdRef.current = null;
    }
    setDriveMode('idle');
    setCurrentSpeedKmh(0);
    setGpsError(null);
  }, []);

  const startGpsDrive = useCallback(() => {
    stopDriving();
    if (!('geolocation' in navigator)) {
      setGpsError('Geolocation is not supported in this browser.');
      return;
    }
    setGpsError(null);
    setDriveMode('gps');
    setFollowVehicle(true);

    gpsWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, speed, heading } = pos.coords;
        const computedHeading = heading ?? 0;
        let computedSpeedKmh = speed !== null ? Math.round(speed * 3.6) : 0;

        if (lastGpsPointRef.current && speed === null) {
          const dtSec = (pos.timestamp - lastGpsPointRef.current.time) / 1000;
          const distM = haversineDistance(
            lastGpsPointRef.current.lat,
            lastGpsPointRef.current.lng,
            latitude,
            longitude
          );
          if (dtSec > 0.5 && distM > 2) {
            computedSpeedKmh = Math.round((distM / dtSec) * 3.6);
          }
        }

        lastGpsPointRef.current = {
          lat: latitude,
          lng: longitude,
          time: pos.timestamp,
        };

        setVehiclePos({
          lat: latitude,
          lng: longitude,
          heading: computedHeading,
        });
        setCurrentSpeedKmh(computedSpeedKmh);
      },
      (err) => {
        setGpsError(
          err.code === 1
            ? 'Location permission denied. Enable GPS or use Demo Drive Simulator.'
            : 'Unable to acquire GPS fix. Try Demo Drive Simulator.'
        );
        setDriveMode('idle');
      },
      { enableHighAccuracy: true, maximumAge: 1000, timeout: 10000 }
    );
  }, [stopDriving]);

  const startSimulation = useCallback(() => {
    stopDriving();
    simProgressRef.current = 0;
    alertedCameraIdsRef.current = {};
    const initial = interpolateRoute(activeSimRoute.waypoints, 0);
    setVehiclePos(initial);
    setCurrentSpeedKmh(simSpeedKmh);
    setDriveMode('sim');
    setFollowVehicle(true);
    setFlyToTarget({
      lat: initial.lat,
      lng: initial.lng,
      zoom: 12,
      seq: Date.now(),
    });
  }, [activeSimRoute, simSpeedKmh, stopDriving]);

  // Simulation tick loop
  useEffect(() => {
    if (driveMode !== 'sim') return;

    const interval = setInterval(() => {
      const speedFactor = (simSpeedKmh / 100) * 0.0045;
      simProgressRef.current += speedFactor;
      if (simProgressRef.current >= 1) {
        simProgressRef.current = 0;
        alertedCameraIdsRef.current = {};
      }
      const next = interpolateRoute(
        activeSimRoute.waypoints,
        simProgressRef.current
      );
      setVehiclePos(next);
      setCurrentSpeedKmh(simSpeedKmh);
    }, 350);

    return () => clearInterval(interval);
  }, [driveMode, activeSimRoute, simSpeedKmh]);

  useEffect(() => {
    return () => {
      if (gpsWatchIdRef.current !== null && 'geolocation' in navigator) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
      }
    };
  }, []);

  const handleSyncOsm = async () => {
    setOsmStatus('loading');
    try {
      const res = await fetch('/api/sync-osm', { method: 'POST' });
      if (!res.ok) throw new Error('Sync failed');
      const data = (await res.json()) as { added?: number };
      setOsmAddedCount(data.added ?? 0);
      await loadCamerasFromApi();
      setOsmStatus('done');
    } catch {
      setOsmStatus('error');
    }
  };

  const handleMapClickForPin = (lat: number, lng: number) => {
    setPinMode(false);
    setDraftPin({ lat, lng });
    setPinName('');
    setPinHighway(
      highwayFilter !== 'ALL' ? highwayFilter : 'National Highway'
    );
    setPinLimit(80);
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftPin) return;

    const payload = {
      name: pinName.trim() || 'Reported Highway Camera',
      highway: pinHighway.trim() || 'National Highway',
      state: 'Community Report',
      lat: draftPin.lat,
      lng: draftPin.lng,
      speedLimit: pinLimit,
      type: pinType,
      direction: 'Both Directions',
    };

    try {
      const res = await fetch('/api/cameras', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error('Failed to save');
      const data = (await res.json()) as { camera: SpeedCamera };
      setCameras((prev) => [data.camera, ...prev]);
    } catch {
      // Offline fallback
      setCameras((prev) => [
        {
          id: `comm-${Date.now()}`,
          ...payload,
          verified: false,
          source: 'community',
          reports: 1,
        },
        ...prev,
      ]);
    }
    setDraftPin(null);
  };

  const handleConfirmCamera = async (
    e: React.MouseEvent,
    camId: string
  ) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/cameras/${camId}/confirm`, {
        method: 'POST',
      });
      if (!res.ok) return;
      const data = (await res.json()) as { camera: SpeedCamera };
      setCameras((prev) =>
        prev.map((c) => (c.id === camId ? data.camera : c))
      );
    } catch {
      // Ignore if offline
    }
  };

  const testApiEndpoint = async (url: string, method = 'GET') => {
    setApiTestLoading(true);
    try {
      const res = await fetch(url, { method });
      const json = await res.json();
      setApiTestResult(JSON.stringify(json, null, 2));
    } catch (err) {
      setApiTestResult(JSON.stringify({ error: String(err) }, null, 2));
    } finally {
      setApiTestLoading(false);
    }
  };

  const cycleMapTheme = () => {
    setMapTheme((prev) =>
      prev === 'dark' ? 'street' : prev === 'street' ? 'satellite' : 'dark'
    );
  };

  return (
    <div className="app-shell">
      {!sidebarOpen && (
        <button
          className="sidebar-toggle"
          onClick={() => setSidebarOpen(true)}
          title="Open Dashboard"
        >
          <ChevronRight size={16} />
          HighwayGuard India
        </button>
      )}

      <aside className={`sidebar ${sidebarOpen ? '' : 'collapsed'}`}>
        <div className="sidebar-header">
          <div className="brand">
            <div className="brand-icon">
              <Camera size={19} />
            </div>
            <div>
              <div className="brand-title">HighwayGuard India</div>
              <div className="brand-sub" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <CheckCircle2
                  size={11}
                  color={apiConnected ? '#22c55e' : '#f59e0b'}
                />
                <span>{apiConnected ? 'API Connected' : 'Local Mode'}</span>
              </div>
            </div>
          </div>
          <button
            className="icon-btn"
            onClick={() => setSidebarOpen(false)}
            title="Collapse sidebar"
          >
            <ChevronLeft size={16} />
          </button>
        </div>

        <div className="drive-controls">
          <div className="btn-row">
            <button
              className={`primary-btn gps ${driveMode === 'gps' ? 'stop' : ''}`}
              onClick={driveMode === 'gps' ? stopDriving : startGpsDrive}
            >
              {driveMode === 'gps' ? (
                <>
                  <Square size={14} /> Stop GPS
                </>
              ) : (
                <>
                  <Navigation size={14} /> Live GPS
                </>
              )}
            </button>

            <button
              className={`primary-btn sim ${driveMode === 'sim' ? 'stop' : ''}`}
              onClick={driveMode === 'sim' ? stopDriving : startSimulation}
            >
              {driveMode === 'sim' ? (
                <>
                  <Square size={14} /> Stop Demo
                </>
              ) : (
                <>
                  <Play size={14} /> Demo Drive
                </>
              )}
            </button>
          </div>

          {gpsError && (
            <div
              style={{
                fontSize: 11,
                color: '#fca5a5',
                background: 'rgba(127, 29, 29, 0.45)',
                padding: '7px 10px',
                borderRadius: 8,
              }}
            >
              {gpsError}
            </div>
          )}

          <div className="sim-panel">
            <label>
              <span>Test Highway Route (Simulator)</span>
              <span>{activeSimRoute.highway}</span>
            </label>
            <select
              className="select-input"
              value={selectedRouteId}
              onChange={(e) => {
                setSelectedRouteId(e.target.value);
                if (driveMode === 'sim') {
                  simProgressRef.current = 0;
                }
              }}
            >
              {SIMULATION_ROUTES.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>

            <label>
              <span>Simulated Vehicle Speed</span>
              <span
                style={{
                  color: simSpeedKmh > 100 ? '#f87171' : '#38bdf8',
                  fontWeight: 700,
                }}
              >
                {simSpeedKmh} km/h
              </span>
            </label>
            <input
              type="range"
              min={40}
              max={150}
              step={5}
              value={simSpeedKmh}
              onChange={(e) => setSimSpeedKmh(Number(e.target.value))}
              className="speed-slider"
            />
          </div>
        </div>

        <div className="search-box">
          <div className="search-input-wrap">
            <Search size={14} />
            <input
              className="text-input"
              placeholder="Search city, highway, camera..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
          </div>

          <select
            className="select-input"
            value={highwayFilter}
            onChange={(e) => setHighwayFilter(e.target.value)}
          >
            {highways.map((h) => (
              <option key={h} value={h}>
                {h === 'ALL' ? 'All Indian Highways & Expressways' : h}
              </option>
            ))}
          </select>

          <div className="stats-strip">
            <span>
              Showing <strong>{filteredCameras.length}</strong> cameras
            </span>
            <button
              className="icon-btn"
              onClick={handleSyncOsm}
              disabled={osmStatus === 'loading'}
              style={{ padding: '4px 8px', fontSize: 11 }}
              title="Sync live OpenStreetMap speed_camera nodes across India via API"
            >
              <RefreshCw size={12} />
              {osmStatus === 'loading'
                ? 'Syncing...'
                : osmStatus === 'done'
                ? `Synced (+${osmAddedCount})`
                : 'Sync OSM India'}
            </button>
          </div>
        </div>

        <div className="camera-list">
          {(driveMode !== 'idle' && nearbyCameras.length > 0
            ? nearbyCameras
            : filteredCameras
          ).map((cam) => {
            const nearby = 'distanceMeters' in cam ? (cam as NearbyCamera) : null;
            const isHighlighted = nextCamera?.id === cam.id && alertLevel !== 'none';
            return (
              <div
                key={cam.id}
                className={`camera-card ${isHighlighted ? 'highlighted' : ''}`}
                onClick={() => {
                  setFollowVehicle(false);
                  setFlyToTarget({
                    lat: cam.lat,
                    lng: cam.lng,
                    zoom: 13,
                    seq: Date.now(),
                  });
                }}
              >
                <div className="camera-card-top">
                  <div className="camera-name">{cam.name}</div>
                  <div className="speed-badge">{cam.speedLimit}</div>
                </div>
                <div className="camera-meta">
                  <span>{cam.highway}</span>
                  <span>•</span>
                  <span>{cam.state}</span>
                </div>
                <div className="camera-meta" style={{ justifyContent: 'space-between' }}>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <span className="tag">{cam.type}</span>
                    {nearby && (
                      <span className={`tag ${nearby.isAhead ? 'ahead' : ''}`}>
                        {nearby.isAhead ? 'Ahead • ' : ''}
                        {formatDistance(nearby.distanceMeters)}
                      </span>
                    )}
                    {cam.source === 'community' && (
                      <span className="tag" style={{ color: '#c084fc' }}>
                        Community
                      </span>
                    )}
                  </div>
                  <button
                    className="icon-btn"
                    style={{ padding: '2px 7px', fontSize: 10 }}
                    onClick={(e) => handleConfirmCamera(e, cam.id)}
                    title="Confirm camera is active"
                  >
                    <ThumbsUp size={10} /> {cam.reports ?? 1}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </aside>

      {/* Main Map Area */}
      <IndiaMap
        cameras={filteredCameras}
        vehiclePos={vehiclePos}
        followVehicle={followVehicle}
        mapTheme={mapTheme}
        activeRouteWaypoints={
          driveMode === 'sim' ? activeSimRoute.waypoints : undefined
        }
        highlightedCameraId={alertLevel !== 'none' ? nextCamera?.id : null}
        pinMode={pinMode}
        onMapClickForPin={handleMapClickForPin}
        onSelectCamera={(cam) => {
          setFlyToTarget({
            lat: cam.lat,
            lng: cam.lng,
            zoom: 13,
            seq: Date.now(),
          });
        }}
        flyToTarget={flyToTarget}
      />

      {/* Top-Right Driver HUD */}
      <div className="hud-container">
        <div className="hud-toolbar">
          <button
            className={`icon-btn ${apiModalOpen ? 'active' : ''}`}
            onClick={() => {
              setApiModalOpen(true);
              testApiEndpoint('/api/health');
            }}
            title="View & test REST API endpoints"
          >
            <Code2 size={14} />
            API
          </button>

          <button
            className={`icon-btn ${pinMode ? 'danger' : ''}`}
            onClick={() => setPinMode((v) => !v)}
            title="Click anywhere on the India map to report a speed camera"
          >
            <Plus size={14} />
            {pinMode ? 'Click Map to Pin...' : 'Report Camera'}
          </button>

          <button
            className={`icon-btn ${followVehicle ? 'active' : ''}`}
            onClick={() => setFollowVehicle((v) => !v)}
            title="Auto-follow vehicle"
          >
            <Crosshair size={14} />
            Follow
          </button>

          <button
            className="icon-btn"
            onClick={() => {
              setFollowVehicle(false);
              setFlyToTarget({
                lat: 21.5,
                lng: 78.9,
                zoom: 5,
                seq: Date.now(),
              });
            }}
            title="Reset view to All India"
          >
            <Compass size={14} />
            India
          </button>

          <button
            className="icon-btn"
            onClick={cycleMapTheme}
            title="Switch map style (Dark / Street / Satellite)"
          >
            <Layers size={14} />
            {mapTheme.charAt(0).toUpperCase() + mapTheme.slice(1)}
          </button>

          <button
            className={`icon-btn ${voiceEnabled ? 'active' : ''}`}
            onClick={() => setVoiceEnabled((v) => !v)}
            title="Toggle voice & radar alerts"
          >
            {voiceEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
        </div>

        <div className="hud-speedometer">
          <div className="speed-readout">
            <div
              className={`speed-value ${isOverspeeding ? 'overspeed' : ''}`}
            >
              {currentSpeedKmh}
            </div>
            <div className="speed-unit">KM/H</div>
          </div>

          <div className="next-cam-box">
            <div className="next-cam-label">
              {driveMode === 'idle'
                ? 'Radar Standby'
                : nextCamera
                ? `Next ${nextCamera.type}`
                : 'No Camera Within 30 km'}
            </div>
            <div className="next-cam-dist">
              {driveMode === 'idle'
                ? 'Start GPS or Demo'
                : nextCamera
                ? formatDistance(nextCamera.distanceMeters)
                : 'Clear Road'}
            </div>
            <div className="next-cam-name">
              {nextCamera
                ? `${nextCamera.name} (Limit ${nextCamera.speedLimit})`
                : 'Select a highway or start driving'}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Slow-Down Alert Banner */}
      {alertLevel !== 'none' && nextCamera && (
        <div
          className={`slowdown-banner ${
            isOverspeeding || alertLevel === 'critical' ? 'critical' : 'warning'
          }`}
        >
          {isOverspeeding ? (
            <ShieldAlert size={32} />
          ) : (
            <AlertTriangle size={30} />
          )}
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-0.01em' }}>
              {isOverspeeding
                ? `SLOW DOWN! OVER LIMIT (${currentSpeedKmh} / ${nextCamera.speedLimit} km/h)`
                : `SPEED CAMERA AHEAD — ${formatDistance(
                    nextCamera.distanceMeters
                  )}`}
            </div>
            <div style={{ fontSize: 12, opacity: 0.92 }}>
              {nextCamera.name} • {nextCamera.highway} • Limit{' '}
              <strong>{nextCamera.speedLimit} km/h</strong>
            </div>
          </div>
          <div className="speed-badge" style={{ width: 42, height: 42, fontSize: 14 }}>
            {nextCamera.speedLimit}
          </div>
        </div>
      )}

      {/* Report Camera Modal */}
      {draftPin && (
        <div className="modal-backdrop" onClick={() => setDraftPin(null)}>
          <form
            className="modal-card"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSavePin}
          >
            <div style={{ fontSize: 16, fontWeight: 800 }}>
              Report Highway Speed Camera
            </div>
            <div style={{ fontSize: 12, color: '#94a3b8' }}>
              Location: {draftPin.lat.toFixed(5)}, {draftPin.lng.toFixed(5)}
            </div>

            <input
              className="text-input"
              placeholder="Camera / Toll / Junction Name"
              value={pinName}
              onChange={(e) => setPinName(e.target.value)}
              required
            />

            <input
              className="text-input"
              placeholder="Highway (e.g. NH-48, Yamuna Expy)"
              value={pinHighway}
              onChange={(e) => setPinHighway(e.target.value)}
              required
            />

            <div className="btn-row">
              <select
                className="select-input"
                value={pinType}
                onChange={(e) => setPinType(e.target.value as CameraType)}
              >
                <option value="ANPR">ANPR Camera</option>
                <option value="Fixed Speed">Fixed Speed</option>
                <option value="Average Speed">Average Speed</option>
                <option value="Interceptor Van">Interceptor Van</option>
                <option value="Red Light & Speed">Red Light &amp; Speed</option>
              </select>

              <select
                className="select-input"
                value={pinLimit}
                onChange={(e) => setPinLimit(Number(e.target.value))}
              >
                {[40, 50, 60, 70, 80, 90, 100, 120].map((lim) => (
                  <option key={lim} value={lim}>
                    Limit {lim} km/h
                  </option>
                ))}
              </select>
            </div>

            <div className="btn-row" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="icon-btn"
                style={{ justifyContent: 'center' }}
                onClick={() => setDraftPin(null)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-btn sim">
                Save to API
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Interactive API Explorer Modal */}
      {apiModalOpen && (
        <div className="modal-backdrop" onClick={() => setApiModalOpen(false)}>
          <div
            className="modal-card"
            style={{ maxWidth: 620, maxHeight: '85vh', overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <div style={{ fontSize: 16, fontWeight: 800 }}>
                  HighwayGuard India REST API
                </div>
                <div style={{ fontSize: 12, color: '#94a3b8' }}>
                  Easy-to-use JSON endpoints on <code>http://localhost:3001/api</code>
                </div>
              </div>
              <button className="icon-btn" onClick={() => setApiModalOpen(false)}>
                Close
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {[
                { label: 'Health Check', method: 'GET', path: '/api/health' },
                { label: 'All India Cameras', method: 'GET', path: '/api/cameras' },
                {
                  label: 'Nearby Radar (Mumbai–Pune 25km)',
                  method: 'GET',
                  path: '/api/cameras?lat=18.83&lng=73.28&radiusKm=25',
                },
                {
                  label: 'Filter by Highway',
                  method: 'GET',
                  path: '/api/cameras?q=Yamuna',
                },
              ].map((ep) => (
                <div
                  key={ep.path}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    background: 'rgba(30,41,59,0.75)',
                    padding: '8px 10px',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                >
                  <div>
                    <span style={{ color: '#38bdf8', fontWeight: 700, marginRight: 8 }}>
                      {ep.method}
                    </span>
                    <code>{ep.path}</code>
                    <div style={{ fontSize: 11, color: '#94a3b8' }}>{ep.label}</div>
                  </div>
                  <button
                    className="icon-btn active"
                    onClick={() => testApiEndpoint(ep.path, ep.method)}
                    disabled={apiTestLoading}
                  >
                    Test Live
                  </button>
                </div>
              ))}
            </div>

            <div style={{ fontSize: 11, color: '#94a3b8' }}>
              <strong>POST /api/cameras</strong> — Report new camera (body:{' '}
              <code>{'{ name, highway, lat, lng, speedLimit, type }'}</code>)
              <br />
              <strong>POST /api/cameras/:id/confirm</strong> — Upvote/verify camera
              <br />
              <strong>POST /api/sync-osm</strong> — Pull live OpenStreetMap India cameras
            </div>

            <pre
              style={{
                background: '#020617',
                border: '1px solid rgba(148,163,184,0.2)',
                borderRadius: 10,
                padding: 12,
                fontSize: 11,
                maxHeight: 220,
                overflow: 'auto',
                color: '#a7f3d0',
                fontFamily: 'JetBrains Mono, monospace',
              }}
            >
              {apiTestLoading
                ? 'Fetching...'
                : apiTestResult || 'Click "Test Live" on any endpoint above.'}
            </pre>
          </div>
        </div>
      )}
    </div>
  );
}
