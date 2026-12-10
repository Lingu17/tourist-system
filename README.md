<p align="center">
  <img src="docs/assets/readme-hero.svg" alt="Smart Trip Planner — Name a city. Get a plan. Ask, locate, forecast, explore." width="1200" />
</p>

<p align="center">
  <strong>A multi-agent travel assistant built on open data.</strong><br />
  Type where you are going in plain words and get the location, today's weather and places worth visiting.
</p>

<p align="center">
  <a href="https://tourist-system.onrender.com"><img src="https://img.shields.io/badge/Live%20demo-Plan%20a%20trip-22c55e?style=for-the-badge" alt="Open the live Smart Trip Planner" /></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Python-Flask-000000?style=flat-square" alt="Python and Flask" />
  <img src="https://img.shields.io/badge/Maps-OpenStreetMap-7EBC6F?style=flat-square" alt="OpenStreetMap" />
  <img src="https://img.shields.io/badge/Weather-Open--Meteo-0EA5E9?style=flat-square" alt="Open-Meteo" />
  <img src="https://img.shields.io/badge/API%20keys-none%20required-111827?style=flat-square" alt="No API keys required" />
  <img src="https://img.shields.io/badge/Hosting-Render-46E3B7?style=flat-square" alt="Hosted on Render" />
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

## The product

Planning a day trip usually means three tabs: a map to find the place, a forecast, and a list of things to see.

**Smart Trip Planner answers all three from one sentence.** Write *"I'm going to Mysuru, let's plan my trip"* and a set of small, cooperating agents find the place, check the weather and list nearby attractions, using only free, open APIs.

| Capability | What you can do |
| :--- | :--- |
| **Plain-language requests** | Ask naturally: "I'm going to Mysuru", "What is the weather in Goa?", "Places to visit in Paris and the temperature". |
| **Place lookup** | The destination is geocoded with OpenStreetMap Nominatim, including its full display name. |
| **Weather** | Current temperature and the day's highest chance of rain from Open-Meteo, in the destination's time zone, with MET Norway as a temperature fallback. |
| **Attractions** | Up to five named attractions and parks within 5 km, from the Overpass API, or nearby Wikipedia landmarks when Overpass is busy. |
| **Intent-aware replies** | Ask for weather only, places only, or both; a bare city name defaults to places. |
| **Clear failures** | Unknown places, empty or oversized messages, empty results and API errors return a readable message instead of a crash. |

### A workflow you can follow

**Ask → extract the place → geocode → forecast → find attractions → reply**

```text
You:  What is the weather in Mysuru?
Bot:  In Mysuru it's currently 26.1°C with a chance of 100% to rain.
```

*A real reply from a local run on 18 October 2026. Values are live from Open-Meteo; a places request appends up to five attractions on separate lines.*

## Engineering decisions

| Engineering problem | Implementation | Inspect the code |
| :--- | :--- | :--- |
| One request needs three different data sources | Each source has its own agent (`GeocodingAgent`, `WeatherAgent`, `PlacesAgent`); a `TourismAgent` orchestrates them. | [`backend/app.py`](backend/app.py) |
| Users don't type clean city names | The place is cut from the text after "to", trimmed at punctuation and conjunctions, then stripped of stop words like "going", "trip" and "weather". | [`_extract_place`](backend/app.py#L327) |
| Users ask for different things | Keyword intent detection decides between weather, places or both, and defaults to places for a bare city name. | [`handle_request`](backend/app.py#L239) |
| Free public APIs are slow or down sometimes | Each source has a fallback (an Overpass mirror, then Wikipedia; MET Norway for weather), calls have short timeouts and run in parallel, and failures are logged with the HTTP status and turned into a friendly reply. | [`WeatherAgent`](backend/app.py#L44), [`PlacesAgent`](backend/app.py#L101) |
| Public APIs require an identifying client | Every request sends a descriptive `User-Agent` with a contact address, as the Nominatim and Overpass usage policies ask. | [`client_headers`](backend/app.py#L23) |

## Architecture

```mermaid
flowchart LR
    UI[Chat page<br/>templates/index.html] -->|POST /api/query| API[Flask app]
    API --> T[TourismAgent<br/>intent + place extraction]
    T --> G[GeocodingAgent<br/>Nominatim]
    T --> W[WeatherAgent<br/>Open-Meteo, MET Norway]
    T --> P[PlacesAgent<br/>Overpass API, Wikipedia]
    G & W & P --> T
    T -->|reply| UI
```

- **Backend:** one Flask app ([`backend/app.py`](backend/app.py)) with the agents and three routes: `GET /` (chat page), `POST /api/query` (agent reply) and `GET /healthz` (health check).
- **Frontend:** a server-rendered chat page ([`backend/templates/index.html`](backend/templates/index.html)) with its stylesheet in [`backend/static/css`](backend/static/css).
- **Data:** no database and no API keys; everything comes from public OpenStreetMap, Open-Meteo, MET Norway and Wikipedia services.

<details>
<summary><strong>Scope and known limitations</strong></summary>

- Intent detection and place extraction are keyword rules, not a language model, so unusual phrasing can pick the wrong words as the place.
- Attractions are limited to OpenStreetMap nodes tagged as attractions or parks within 5 km, so coverage depends on map data. The Wikipedia fallback keeps articles whose short description names a sight (palace, museum, temple, park...), so it can miss places or include a few less touristy ones.
- Weather is the current temperature plus the day's peak rain probability, not a multi-day forecast.
- Public APIs have rate limits; heavy use should add caching.
- On the hosted demo, Open-Meteo calls currently fail, so replies give the MET Norway temperature without a rain chance. Local runs include it.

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

Open [http://127.0.0.1:5000](http://127.0.0.1:5000). Before heavy use, set the `CONTACT_EMAIL` environment variable to your own address; the public APIs use it to identify the client.

**API:**

```bash
curl -X POST http://127.0.0.1:5000/api/query \
  -H "Content-Type: application/json" \
  -d '{"message": "I am going to Mysuru, what is the weather?"}'
```

**Tests** (offline; the public APIs are stubbed):

```bash
pip install -r requirements-dev.txt
python -m pytest
```

**Configuration:** `CONTACT_EMAIL` (identifies the client to public APIs), `PORT` (default 5000) and `FLASK_DEBUG=1` for auto-reload during development.

**Production:** the app is served with Gunicorn on Render, for example `gunicorn app:app` with `backend` as the root directory.

## Project map

```text
tourist-system/
└── backend/
    ├── app.py                 Agents, intent detection, Flask routes
    ├── requirements.txt       flask, requests, gunicorn
    ├── requirements-dev.txt   pytest
    ├── tests/test_app.py      Offline tests for place extraction, intents and the API
    ├── templates/index.html   Chat interface
    └── static/css/styles.css  Styles
```

## Creator

**Lingraj Malipatil** · [GitHub @Lingu17](https://github.com/Lingu17) · [LinkedIn](https://www.linkedin.com/in/lingraj-malipatil-a2735a241/)

---

<p align="center"><strong>Smart Trip Planner</strong><br />Name a city. Get a plan.</p>
