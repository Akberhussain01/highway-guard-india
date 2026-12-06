# HighwayGuard India

Live India highway speed & ANPR camera detection web app with real-time GPS tracking, simulated expressway driving mode, voice/audio slow-down alerts, and a REST API.

- **Live Website:** https://highway-guard-india.vercel.app
- **Live API Health:** https://highway-guard-india.vercel.app/api/health

## Features

- **Interactive India Map:** Centered on India with Dark HUD, Street, and Satellite map layers, speed-limit camera markers, and a 1.2 km radar ring around your vehicle.
- **Indian Expressways & National Highways:** Preloaded with 46 speed/ANPR cameras across Mumbai–Pune Expy, Yamuna Expy, NE-4 (Delhi–Mumbai), Bengaluru–Mysuru Expy, NH-48, Hyderabad ORR, Samruddhi Mahamarg, NE-1, NH-44, Agra–Lucknow Expy, NH-16, and NH-66.
- **Live GPS & Demo Drive Simulator:**
  - **Live GPS:** Tracks real-time speed and heading via `navigator.geolocation.watchPosition`.
  - **Demo Drive:** Simulates driving along major Indian expressways with an adjustable speed slider (`40–150 km/h`).
- **Slow-Down & Voice Alerts:** Early warning at `1.5 km`, critical red **SLOW DOWN** banner at `< 800 m` or when exceeding the camera's speed limit, plus Web Audio radar chimes and `en-IN` voice warnings.
- **Community Reporting & Live OSM Sync:** Report new cameras on the map, confirm/upvote existing ones, or sync live OpenStreetMap `speed_camera` nodes across India.
- **Built-in API Explorer:** Click **API** in the top-right toolbar to test endpoints live.

## REST API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | API status and total camera count |
| `GET` | `/api/cameras` | List cameras (supports `?highway=`, `?state=`, `?q=`) |
| `GET` | `/api/cameras?lat=18.83&lng=73.28&radiusKm=25` | Nearby radar query sorted by distance |
| `POST` | `/api/cameras` | Report a new camera (`{ name, highway, lat, lng, speedLimit, type }`) |
| `POST` | `/api/cameras/:id/confirm` | Upvote/confirm an existing camera |
| `DELETE` | `/api/cameras/:id` | Delete a camera entry |
| `POST` | `/api/sync-osm` | Sync live OpenStreetMap `speed_camera` nodes in India |

## Local Development

```bash
npm install
npm run dev
```

This starts both the Express API (`http://localhost:3001`) and the Vite frontend (`http://localhost:5173`).

## Deployment

Configured for **Vercel** (`vercel.json` + `api/index.mjs`):

```bash
vercel --prod --yes
```
