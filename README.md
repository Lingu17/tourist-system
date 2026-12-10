<p align="center">
  <img src="docs/assets/readme-hero.svg" alt="Smart Trip Planner — Name a city. Get a plan. Ask, locate, forecast, explore." width="1200" />
</p>

<p align="center">
  <strong>A multi-agent travel assistant built on open data.</strong><br />
  Type where you are going in plain words and get the location on a map, a 7-day forecast, practical travel tips and places worth visiting.
</p>

<p align="center">
  <a href="https://tourist-system.onrender.com"><img src="https://img.shields.io/badge/Live%20demo-Plan%20a%20trip-22c55e?style=for-the-badge" alt="Open the live Smart Trip Planner" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-Flask-000000?style=flat-square" alt="Python and Flask" />
  <img src="https://img.shields.io/badge/Maps-OpenStreetMap-7EBC6F?style=flat-square" alt="OpenStreetMap" />
  <img src="https://img.shields.io/badge/Weather-Open--Meteo-0EA5E9?style=flat-square" alt="Open-Meteo" />
  <img src="https://img.shields.io/badge/API%20keys-none%20required-111827?style=flat-square" alt="No API keys required" />
  <img src="https://img.shields.io/badge/Map-Leaflet-199900?style=flat-square" alt="Leaflet map" />
  <img src="https://img.shields.io/badge/Hosting-Render-46E3B7?style=flat-square" alt="Hosted on Render" />
  <img src="https://img.shields.io/badge/Tests-30%20passing-0A9EDC?style=flat-square" alt="30 tests passing" />
</p>

<p align="center">
  <a href="#the-product">Product</a> ·
  <a href="#engineering-decisions">Engineering</a> ·
  <a href="#architecture">Architecture</a> ·
  <a href="#run-locally">Run locally</a> ·
  <a href="#creator">Creator</a>
</p>

> The live demo runs on Render's free plan. If it has been idle, the first request can take up to a minute while the service wakes up.

---

## About

A trip planner that starts from one sentence. Type something like "I'm going to Mysuru next week" and it finds the place, shows it on a map, gives the 7-day forecast with local time, sunrise and sunset, and lists nearby attractions with distances and walking directions.

It then turns that into a plan you can use. Attractions are spread over the days of your trip with outdoor places on the driest days, and each day is ordered as a walking route. You also get a packing list built from the forecast, a trip budget per person, the time difference from home, daylight hours, a countdown, a calendar file, saved trips, "visited" ticks and an offline trip sheet. Travel tips suggest an umbrella, sunscreen or warm layers when the weather calls for it.

**Who it's for:** travellers planning a city visit or weekend trip.

**Data:** free public services (OpenStreetMap Nominatim and Overpass, Open-Meteo, MET Norway, Wikipedia), so no API key is needed.

## The product

Planning a day trip usually means four tabs: a map, a forecast, a list of things to see and a note of what to pack.

**Smart Trip Planner answers all of it from one sentence.** Write *"I'm going to Mysuru, let's plan my trip"* and a set of small, cooperating agents find the place, check the week's weather, list nearby attractions and turn the forecast into everyday advice, using only free, open APIs and no keys.

| Capability | What you can do |
| :--- | :--- |
| **Plain-language requests** | Ask naturally: "I'm going to Mysuru", "What is the weather in Goa?", "Things to do in New York". |
| **Interactive map** | The destination and every attraction appear as numbered pins on an OpenStreetMap (Leaflet) map; hovering a place pans to it. |
| **7-day forecast** | Daily highs, lows, conditions and rain chance, plus current temperature, wind and today's rain chance. |
| **Local time, sunrise and sunset** | See the destination's local time and today's daylight hours. |
| **Travel tips for today** | Umbrella alerts, what to wear for the temperature, strong-wind warnings and the golden-hour time for photos. |
| **Best day to go out** | Picks the driest, comfortable day of the week for outdoor sightseeing. |
| **Attractions with distances** | Up to eight named sights within 5 km, with their type, distance from the centre and a link to OpenStreetMap or Wikipedia. |
| **One-tap directions** | Walking directions from the city centre to any attraction. |
| **°C / °F toggle** | Switch units instantly; the choice is remembered. |
| **Recent searches and shareable links** | The last five trips are one click away, and every plan has a URL (`?q=...`) you can share. |
| **Copy or print the plan** | Copy a plain-text itinerary (forecast, places, tips) or print a clean page. |
| **Suggestion chips** | Start with ready-made example questions. |
| **Resilient data sources** | Every source has a fallback (Open-Meteo geocoding, an Overpass mirror, Wikipedia, MET Norway) and responses are cached for 10 minutes. |
| **Clear failures** | Unknown places, empty or oversized messages and API errors return a readable message instead of a crash. |

### Plan your days

Once a destination is found, the planner turns it into a trip you can actually take. Everything is saved in your browser.

| # | Tool | What it does |
| :--- | :--- | :--- |
| 1 | **Day-by-day itinerary** | Choose a start date, 1–7 days and travellers; attractions are spread over the days, with outdoor sights on the driest days. |
| 2 | **Walking route** | Each day is ordered nearest-first from the city centre, with the distance and walking time of every leg and an estimate of hours needed. |
| 3 | **Packing list** | Generated from the forecast and trip length (umbrella, sunscreen, warm layers, laundry bag), with options for kids or work; tick items off as you pack. |
| 4 | **Trip budget** | Stay, food, local transport, tickets and extras in ₹, $, €, £ or ¥, with the total, per-person share and cost per day. |
| 5 | **Departure countdown** | Days left until the trip starts. |
| 6 | **Time difference** | How far the destination's clock is ahead of or behind yours. |
| 7 | **Daylight planner** | Hours of daylight on the first day, when to start and when to head back (earlier on hot days). |
| 8 | **Add to calendar** | An all-day `.ics` event for the whole trip with a packing reminder the day before. |
| 9 | **Saved trips & visited places** | Star a trip to reopen it later with its dates, and tick attractions as visited. |
| 10 | **Offline trip sheet** | Download forecast, itinerary, packing list and budget as a plain-text file for when you have no signal. |

The logic is in [`static/js/trip-tools.js`](backend/static/js/trip-tools.js) and is unit-tested with `npm test` (Node 20+, no install).

### A workflow you can follow

**Ask → extract the place → geocode → forecast + attractions in parallel → map, tips and reply → share or print**

**"I'm going to Mysuru" → set 2 days from Friday → outdoor sights land on the dry day → tick the packing list → check the budget per person → add to calendar → download the trip sheet**

```text
You:  What is the weather in Mysuru?
Bot:  In Mysuru it's currently 29.6°C with a chance of 0% to rain.
```

*A real reply from a local run on 10 December 2026. Values are live from Open-Meteo.*

## Engineering decisions

| Engineering problem | Implementation | Inspect the code |
| :--- | :--- | :--- |
| One request needs several data sources | Each source has its own agent (`GeocodingAgent`, `WeatherAgent`, `PlacesAgent`); `TourismAgent` orchestrates them and runs weather and places in parallel. | [`agents.py`](backend/agents.py) |
| Users don't type clean city names | The place is taken after the last "to / in / at / for" that is followed by a real word, trimmed at punctuation and conjunctions, then stripped of stop words. | [`_extract_place`](backend/agents.py) |
| Some servers are blocked by Nominatim (HTTP 403) | Geocoding falls back to Open-Meteo's keyless geocoder. | [`GeocodingAgent`](backend/agents.py) |
| Overpass is often at capacity | Short timeouts, a mirror, then nearby Wikipedia landmarks filtered by their description. | [`PlacesAgent`](backend/agents.py) |
| Repeated questions hammer free APIs | A thread-safe 10-minute TTL cache wraps every HTTP call. | [`TTLCache`](backend/agents.py) |
| The UI needs data, older clients need text | `POST /api/plan` returns structured JSON; the original `POST /api/query` still returns `{"reply"}`. | [`app.py`](backend/app.py) |
| Public APIs require an identifying client | Every request sends a descriptive `User-Agent` with the project URL, plus a contact address when `CONTACT_EMAIL` is set. | [`client_headers`](backend/agents.py) |
| API text is shown in the page | The front end builds the DOM with `textContent`, never `innerHTML`. | [`app.js`](backend/static/js/app.js) |

## Architecture

```mermaid
flowchart LR
    UI[Chat + map page<br/>templates/index.html, static/js/app.js] -->|POST /api/plan| API[Flask app]
    API --> T[TourismAgent<br/>intent + place extraction]
    T --> G[GeocodingAgent<br/>Nominatim → Open-Meteo geocoding]
    T --> W[WeatherAgent<br/>Open-Meteo 7-day → MET Norway]
    T --> P[PlacesAgent<br/>Overpass → mirror → Wikipedia]
    G & W & P -.-> C[(10-min TTL cache)]
    T -->|place, forecast, places, reply| UI
    UI --> M[Leaflet map, tips, forecast cards]
```

- **Backend:** Flask ([`backend/app.py`](backend/app.py)) with routes `GET /`, `POST /api/plan`, `POST /api/query` and `GET /healthz`; the agents live in [`backend/agents.py`](backend/agents.py).
- **Frontend:** a server-rendered page with vanilla JavaScript ([`backend/static/js/app.js`](backend/static/js/app.js)), Leaflet for the map and a light, responsive stylesheet.
- **Data:** no database and no API keys; everything comes from OpenStreetMap, Open-Meteo, MET Norway and Wikipedia.

<details>
<summary><strong>Scope and known limitations</strong></summary>

- Intent detection and place extraction are keyword rules, not a language model, so unusual phrasing can pick the wrong words as the place.
- Attractions come from OpenStreetMap tags within 5 km, so coverage depends on map data. When Overpass is busy the Wikipedia fallback returns fewer, landmark-only results.
- Travel tips are simple rules on temperature, rain and wind, not personalised advice.
- The MET Norway fallback gives the current temperature only (no daily forecast or rain chance).

</details>

## Run locally

```bash
git clone https://github.com/Lingu17/tourist-system.git
cd tourist-system/backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python app.py
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000).

**API:**

```bash
curl -X POST http://127.0.0.1:5000/api/plan \
  -H "Content-Type: application/json" \
  -d '{"message": "I am going to Mysuru, what is the weather?"}'
```

**Tests** (offline; the public APIs are stubbed):

```bash
pip install -r requirements-dev.txt
python -m pytest
```

**Front-end tests** (from the repository root, Node 20+):

```bash
npm test
```

**Configuration:** `CONTACT_EMAIL` (optional contact sent to the public APIs), `PORT` (default 5000; when it is set, `python app.py` listens on all interfaces as hosting platforms require) and `FLASK_DEBUG=1` for auto-reload during development.

**Production:** the app is served with Gunicorn on Render, for example `gunicorn app:app` with `backend` as the root directory.

## Project map

```text
tourist-system/
├── package.json           npm test for the front-end trip tools
└── backend/
    ├── app.py                 Flask routes and input validation
    ├── agents.py              Geocoding, weather and places agents, cache, orchestrator
    ├── requirements.txt       flask, requests, gunicorn
    ├── requirements-dev.txt   pytest
    ├── tests/test_app.py      31 offline tests for parsing, intents, fallbacks and the API
    ├── tests/js/              node:test suite for the trip tools
    ├── templates/index.html   Chat, forecast, tips and map layout
    └── static/                css/styles.css, js/app.js, js/trip-tools.js
```

## Creator

**Lingraj Malipatil** · [GitHub @Lingu17](https://github.com/Lingu17) · [LinkedIn](https://www.linkedin.com/in/lingraj-malipatil-a2735a241/)

---

<p align="center"><strong>Smart Trip Planner</strong><br />Name a city. Get a plan.</p>
