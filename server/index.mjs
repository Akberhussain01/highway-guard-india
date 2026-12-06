import express from 'express';
import cors from 'cors';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const IS_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = IS_VERCEL ? '/tmp' : path.join(__dirname, 'data');
const CAMERAS_FILE = path.join(DATA_DIR, 'cameras.json');
const PORT = Number(process.env.PORT || 3001);

const app = express();
app.use(cors());
app.use(express.json());

// Haversine distance in meters
function haversineMeters(lat1, lng1, lat2, lng2) {
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Initial curated India highway cameras (seeded on first run)
const SEED_CAMERAS = [
  { id: 'mpe-1', name: 'Kalamboli Entry Gantry ANPR', highway: 'Mumbai–Pune Expy', state: 'Maharashtra', lat: 19.0315, lng: 73.1032, speedLimit: 100, type: 'ANPR', direction: 'Pune-bound & Mumbai-bound', verified: true, source: 'curated', reports: 42 },
  { id: 'mpe-2', name: 'Khalapur Toll Plaza Speed Trap', highway: 'Mumbai–Pune Expy', state: 'Maharashtra', lat: 18.8318, lng: 73.2845, speedLimit: 80, type: 'Average Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 88 },
  { id: 'mpe-3', name: 'Khopoli Exit / Ghat Section Start', highway: 'Mumbai–Pune Expy', state: 'Maharashtra', lat: 18.7852, lng: 73.3441, speedLimit: 60, type: 'Fixed Speed', direction: 'Ghat Section (Both)', verified: true, source: 'curated', reports: 114 },
  { id: 'mpe-4', name: 'Lonavala Khandala Tunnel Zone', highway: 'Mumbai–Pune Expy', state: 'Maharashtra', lat: 18.7557, lng: 73.3894, speedLimit: 60, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 97 },
  { id: 'mpe-5', name: 'Urse Toll / Somatane Phata Gantry', highway: 'Mumbai–Pune Expy', state: 'Maharashtra', lat: 18.7042, lng: 73.6548, speedLimit: 100, type: 'Average Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 63 },
  { id: 'yex-1', name: 'Zero Point Greater Noida ANPR', highway: 'Yamuna Expy', state: 'Uttar Pradesh', lat: 28.4412, lng: 77.5236, speedLimit: 100, type: 'ANPR', direction: 'Agra-bound', verified: true, source: 'curated', reports: 76 },
  { id: 'yex-2', name: 'Jewar Toll Plaza Speed Radar', highway: 'Yamuna Expy', state: 'Uttar Pradesh', lat: 28.1289, lng: 77.5681, speedLimit: 100, type: 'Average Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 105 },
  { id: 'yex-3', name: 'Mathura Mant Toll Gantry', highway: 'Yamuna Expy', state: 'Uttar Pradesh', lat: 27.6415, lng: 77.7219, speedLimit: 100, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 58 },
  { id: 'yex-4', name: 'Agra Khandauli Exit Radar', highway: 'Yamuna Expy', state: 'Uttar Pradesh', lat: 27.2741, lng: 77.9685, speedLimit: 80, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 49 },
  { id: 'ne4-1', name: 'Sohna Alipur Entry Gantry', highway: 'NE-4 (Delhi–Mumbai Expy)', state: 'Haryana', lat: 28.2512, lng: 77.0684, speedLimit: 120, type: 'ANPR', direction: 'Dausa-bound', verified: true, source: 'curated', reports: 61 },
  { id: 'ne4-2', name: 'Nuh–Ferozepur Jhirka Corridor', highway: 'NE-4 (Delhi–Mumbai Expy)', state: 'Haryana', lat: 27.7985, lng: 76.9491, speedLimit: 120, type: 'Average Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 44 },
  { id: 'ne4-3', name: 'Dausa Bhandarej Interchange', highway: 'NE-4 (Delhi–Mumbai Expy)', state: 'Rajasthan', lat: 26.8854, lng: 76.3318, speedLimit: 120, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 53 },
  { id: 'ne4-4', name: 'Sawai Madhopur Kushtala Radar', highway: 'NE-4 (Delhi–Mumbai Expy)', state: 'Rajasthan', lat: 25.9912, lng: 76.3421, speedLimit: 120, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 31 },
  { id: 'ne4-5', name: 'Kota Chechat Corridor Camera', highway: 'NE-4 (Delhi–Mumbai Expy)', state: 'Rajasthan', lat: 24.7751, lng: 75.8814, speedLimit: 120, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 27 },
  { id: 'ne4-6', name: 'Ratlam Jaora Interchange ANPR', highway: 'NE-4 (Delhi–Mumbai Expy)', state: 'Madhya Pradesh', lat: 23.4312, lng: 75.0842, speedLimit: 120, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 22 },
  { id: 'bme-1', name: 'Kengeri NICE Junction Entry', highway: 'Bengaluru–Mysuru Expy', state: 'Karnataka', lat: 12.8992, lng: 77.4821, speedLimit: 80, type: 'ANPR', direction: 'Mysuru-bound', verified: true, source: 'curated', reports: 92 },
  { id: 'bme-2', name: 'Bidadi Bypass Speed Gantry', highway: 'Bengaluru–Mysuru Expy', state: 'Karnataka', lat: 12.7965, lng: 77.3832, speedLimit: 100, type: 'Average Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 118 },
  { id: 'bme-3', name: 'Ramanagara–Channapatna AI Radar', highway: 'Bengaluru–Mysuru Expy', state: 'Karnataka', lat: 12.6914, lng: 77.2415, speedLimit: 100, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 134 },
  { id: 'bme-4', name: 'Mandya Bypass Speed Trap', highway: 'Bengaluru–Mysuru Expy', state: 'Karnataka', lat: 12.5218, lng: 76.8951, speedLimit: 100, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 86 },
  { id: 'bme-5', name: 'Srirangapatna Exit ANPR', highway: 'Bengaluru–Mysuru Expy', state: 'Karnataka', lat: 12.4184, lng: 76.6942, speedLimit: 80, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 67 },
  { id: 'nh48-1', name: 'Dhaula Kuan–IGI Airport Tunnel', highway: 'NH-48 (Delhi–Jaipur)', state: 'Delhi', lat: 28.5672, lng: 77.1489, speedLimit: 70, type: 'Fixed Speed', direction: 'Gurugram-bound', verified: true, source: 'curated', reports: 141 },
  { id: 'nh48-2', name: 'Ambience Mall / Sirhaul Border', highway: 'NH-48 (Delhi–Jaipur)', state: 'Haryana', lat: 28.5048, lng: 77.0955, speedLimit: 80, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 129 },
  { id: 'nh48-3', name: 'Kherki Daula Toll Approach', highway: 'NH-48 (Delhi–Jaipur)', state: 'Haryana', lat: 28.3976, lng: 76.9818, speedLimit: 80, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 94 },
  { id: 'nh48-4', name: 'Manesar–Dharuhera Flyover', highway: 'NH-48 (Delhi–Jaipur)', state: 'Haryana', lat: 28.2541, lng: 76.8194, speedLimit: 90, type: 'Interceptor Van', direction: 'Jaipur-bound', verified: true, source: 'curated', reports: 52 },
  { id: 'nh48-5', name: 'Behror–Kotputli Highway Radar', highway: 'NH-48 (Delhi–Jaipur)', state: 'Rajasthan', lat: 27.8872, lng: 76.2804, speedLimit: 90, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 46 },
  { id: 'orr-1', name: 'Gachibowli–Narsingi ORR Gantry', highway: 'Hyderabad ORR', state: 'Telangana', lat: 17.3941, lng: 78.3489, speedLimit: 120, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 112 },
  { id: 'orr-2', name: 'Shamshabad Airport Exit Radar', highway: 'Hyderabad ORR', state: 'Telangana', lat: 17.2584, lng: 78.3951, speedLimit: 100, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 98 },
  { id: 'orr-3', name: 'Patancheru–Kokapet Speed Trap', highway: 'Hyderabad ORR', state: 'Telangana', lat: 17.5082, lng: 78.2681, speedLimit: 120, type: 'Average Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 73 },
  { id: 'orr-4', name: 'Ghatkesar Interchange ANPR', highway: 'Hyderabad ORR', state: 'Telangana', lat: 17.4481, lng: 78.6742, speedLimit: 120, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 55 },
  { id: 'smm-1', name: 'Nagpur Zero Mile Entry Gantry', highway: 'Samruddhi Mahamarg', state: 'Maharashtra', lat: 21.0512, lng: 78.9984, speedLimit: 120, type: 'ANPR', direction: 'Mumbai-bound', verified: true, source: 'curated', reports: 38 },
  { id: 'smm-2', name: 'Chhatrapati Sambhajinagar Exit', highway: 'Samruddhi Mahamarg', state: 'Maharashtra', lat: 19.9312, lng: 75.3418, speedLimit: 120, type: 'Average Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 47 },
  { id: 'smm-3', name: 'Shirdi Sinnar Corridor Radar', highway: 'Samruddhi Mahamarg', state: 'Maharashtra', lat: 19.7841, lng: 74.3195, speedLimit: 120, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 41 },
  { id: 'ne1-1', name: 'Ahmedabad CTM Toll Gantry', highway: 'NE-1 (Ahmedabad–Vadodara)', state: 'Gujarat', lat: 22.9891, lng: 72.6345, speedLimit: 100, type: 'ANPR', direction: 'Vadodara-bound', verified: true, source: 'curated', reports: 64 },
  { id: 'ne1-2', name: 'Nadiad–Anand Expressway Radar', highway: 'NE-1 (Ahmedabad–Vadodara)', state: 'Gujarat', lat: 22.6682, lng: 72.8841, speedLimit: 100, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 57 },
  { id: 'ne1-3', name: 'Vadodara Dumad Exit ANPR', highway: 'NE-1 (Ahmedabad–Vadodara)', state: 'Gujarat', lat: 22.3694, lng: 73.1792, speedLimit: 80, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 49 },
  { id: 'nh44-1', name: 'Singhu Border–Murthal Speed Zone', highway: 'NH-44 (Delhi–Chandigarh)', state: 'Haryana', lat: 29.0284, lng: 77.0715, speedLimit: 90, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 83 },
  { id: 'nh44-2', name: 'Panipat Elevated Corridor ANPR', highway: 'NH-44 (Delhi–Chandigarh)', state: 'Haryana', lat: 29.3909, lng: 76.9635, speedLimit: 80, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 71 },
  { id: 'nh44-3', name: 'Karnal–Kurukshetra Interceptor', highway: 'NH-44 (Delhi–Chandigarh)', state: 'Haryana', lat: 29.8214, lng: 76.9128, speedLimit: 90, type: 'Interceptor Van', direction: 'Ambala-bound', verified: true, source: 'curated', reports: 62 },
  { id: 'nh44-4', name: 'Ambala–Zirakpur Flyover', highway: 'NH-44 (Delhi–Chandigarh)', state: 'Punjab', lat: 30.6124, lng: 76.8215, speedLimit: 70, type: 'Red Light & Speed', direction: 'Chandigarh-bound', verified: true, source: 'curated', reports: 79 },
  { id: 'cbh-1', name: 'Sriperumbudur Toll Approach', highway: 'NH-48 (Chennai–Bengaluru)', state: 'Tamil Nadu', lat: 12.9674, lng: 79.9419, speedLimit: 80, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 54 },
  { id: 'cbh-2', name: 'Vellore–Krishnagiri Radar', highway: 'NH-48 (Chennai–Bengaluru)', state: 'Tamil Nadu', lat: 12.7185, lng: 78.4126, speedLimit: 90, type: 'Interceptor Van', direction: 'Bengaluru-bound', verified: true, source: 'curated', reports: 43 },
  { id: 'cbh-3', name: 'Hosur–Electronic City Elevated', highway: 'NH-48 (Chennai–Bengaluru)', state: 'Karnataka', lat: 12.8112, lng: 77.6941, speedLimit: 80, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 109 },
  { id: 'ale-1', name: 'Agra–Firozabad Expy Gantry', highway: 'Agra–Lucknow Expy', state: 'Uttar Pradesh', lat: 27.1489, lng: 78.3941, speedLimit: 100, type: 'Average Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 65 },
  { id: 'ale-2', name: 'Etawah–Kannauj Airstrip Zone', highway: 'Agra–Lucknow Expy', state: 'Uttar Pradesh', lat: 26.8621, lng: 79.5412, speedLimit: 100, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 51 },
  { id: 'nh16-1', name: 'Kolkata–Kharagpur Vidyasagar Setu', highway: 'NH-16 (Kolkata–Kharagpur)', state: 'West Bengal', lat: 22.5214, lng: 88.2412, speedLimit: 80, type: 'Fixed Speed', direction: 'Both Directions', verified: true, source: 'curated', reports: 48 },
  { id: 'nh66-1', name: 'Kochi–Thrissur Edappally AI Cam', highway: 'NH-66 / NH-544 (Kerala)', state: 'Kerala', lat: 10.1052, lng: 76.3481, speedLimit: 70, type: 'ANPR', direction: 'Both Directions', verified: true, source: 'curated', reports: 132 }
];

async function readCameras() {
  try {
    const raw = await fs.readFile(CAMERAS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : SEED_CAMERAS;
  } catch {
    await fs.mkdir(DATA_DIR, { recursive: true });
    await fs.writeFile(CAMERAS_FILE, JSON.stringify(SEED_CAMERAS, null, 2));
    return SEED_CAMERAS;
  }
}

async function writeCameras(cameras) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.writeFile(CAMERAS_FILE, JSON.stringify(cameras, null, 2));
}

// Health check
app.get('/api/health', async (_req, res) => {
  const cameras = await readCameras();
  res.json({
    ok: true,
    service: 'HighwayGuard India API',
    totalCameras: cameras.length,
    timestamp: new Date().toISOString(),
  });
});

// List / search / nearby radar query
app.get('/api/cameras', async (req, res) => {
  const { highway, state, q, lat, lng, radiusKm } = req.query;
  let cameras = await readCameras();

  if (highway && highway !== 'ALL') {
    cameras = cameras.filter(
      (c) => c.highway.toLowerCase() === String(highway).toLowerCase()
    );
  }

  if (state) {
    cameras = cameras.filter(
      (c) => c.state.toLowerCase() === String(state).toLowerCase()
    );
  }

  if (q) {
    const term = String(q).trim().toLowerCase();
    cameras = cameras.filter(
      (c) =>
        c.name.toLowerCase().includes(term) ||
        c.highway.toLowerCase().includes(term) ||
        c.state.toLowerCase().includes(term)
    );
  }

  // Optional nearby radar query: ?lat=19.03&lng=73.10&radiusKm=25
  if (lat !== undefined && lng !== undefined) {
    const userLat = Number(lat);
    const userLng = Number(lng);
    const maxMeters = (Number(radiusKm) || 25) * 1000;

    if (Number.isFinite(userLat) && Number.isFinite(userLng)) {
      cameras = cameras
        .map((c) => ({
          ...c,
          distanceMeters: Math.round(
            haversineMeters(userLat, userLng, c.lat, c.lng)
          ),
        }))
        .filter((c) => c.distanceMeters <= maxMeters)
        .sort((a, b) => a.distanceMeters - b.distanceMeters);
    }
  }

  res.json({ count: cameras.length, cameras });
});

// Report a new highway camera
app.post('/api/cameras', async (req, res) => {
  const { name, highway, state, lat, lng, speedLimit, type, direction } =
    req.body ?? {};

  const numLat = Number(lat);
  const numLng = Number(lng);
  const numLimit = Number(speedLimit) || 80;

  if (!name || !Number.isFinite(numLat) || !Number.isFinite(numLng)) {
    return res.status(400).json({
      error: 'name, lat, and lng are required (numeric coordinates).',
    });
  }

  const cameras = await readCameras();
  const newCam = {
    id: `comm-${Date.now()}`,
    name: String(name).trim(),
    highway: String(highway || 'National Highway').trim(),
    state: String(state || 'Community Report').trim(),
    lat: numLat,
    lng: numLng,
    speedLimit: numLimit,
    type: type || 'ANPR',
    direction: direction || 'Both Directions',
    verified: false,
    source: 'community',
    reports: 1,
  };

  cameras.unshift(newCam);
  await writeCameras(cameras);
  res.status(201).json({ camera: newCam });
});

// Confirm / upvote an existing camera
app.post('/api/cameras/:id/confirm', async (req, res) => {
  const { id } = req.params;
  const cameras = await readCameras();
  const idx = cameras.findIndex((c) => c.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Camera not found' });
  }
  cameras[idx].reports = (cameras[idx].reports || 1) + 1;
  if (cameras[idx].reports >= 3) {
    cameras[idx].verified = true;
  }
  await writeCameras(cameras);
  res.json({ camera: cameras[idx] });
});

// Delete a community-reported camera
app.delete('/api/cameras/:id', async (req, res) => {
  const { id } = req.params;
  const cameras = await readCameras();
  const target = cameras.find((c) => c.id === id);
  if (!target) {
    return res.status(404).json({ error: 'Camera not found' });
  }
  const next = cameras.filter((c) => c.id !== id);
  await writeCameras(next);
  res.json({ deleted: id });
});

// Sync live OpenStreetMap speed cameras in India into the API store
app.post('/api/sync-osm', async (_req, res) => {
  try {
    const query = `[out:json][timeout:15];node["highway"="speed_camera"](6.5,68.0,35.6,97.5);out body 150;`;
    const url = `https://overpass-api.de/api/interpreter?data=${encodeURIComponent(
      query
    )}`;
    const response = await fetch(url);
    if (!response.ok) {
      return res
        .status(502)
        .json({ error: `Overpass API error: ${response.status}` });
    }
    const data = await response.json();
    const elements = Array.isArray(data.elements) ? data.elements : [];

    const existing = await readCameras();
    const existingIds = new Set(existing.map((c) => c.id));
    let added = 0;

    for (const el of elements) {
      const osmId = `osm-${el.id}`;
      if (existingIds.has(osmId)) continue;
      const rawLimit = el.tags?.maxspeed ? parseInt(el.tags.maxspeed, 10) : NaN;
      const speedLimit =
        Number.isFinite(rawLimit) && rawLimit > 0 ? rawLimit : 80;

      existing.push({
        id: osmId,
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
        reports: 1,
      });
      existingIds.add(osmId);
      added++;
    }

    if (added > 0) {
      await writeCameras(existing);
    }

    res.json({
      synced: elements.length,
      added,
      totalCameras: existing.length,
    });
  } catch (err) {
    res.status(500).json({ error: String(err) });
  }
});

if (!IS_VERCEL) {
  app.listen(PORT, () => {
    console.log(`HighwayGuard India API listening on http://localhost:${PORT}`);
  });
}

export default app;
