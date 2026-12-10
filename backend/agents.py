"""Cooperating agents that turn a sentence into a trip plan using free, open APIs."""

from __future__ import annotations

import logging
import math
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

import requests

log = logging.getLogger("tourist-system")

PROJECT_URL = "https://github.com/Lingu17/tourist-system"


class GeocodingError(Exception):
    pass


def client_headers(contact: str | None = None) -> dict:
    """Descriptive User-Agent required by the Nominatim, Overpass, MET Norway and
    Wikipedia usage policies (Overpass answers 406 without one). The optional
    contact comes from the CONTACT_EMAIL environment variable."""
    ident = f"+{PROJECT_URL}" + (f"; {contact}" if contact else "")
    return {"User-Agent": f"tourism-multi-agent-demo/2.0 ({ident})"}


def describe_error(e: Exception) -> str:
    """HTTP status and the start of the body, so logs say *why* an API refused us."""
    resp = getattr(e, "response", None)
    if resp is None:
        return repr(e)
    body = " ".join(resp.text.split())[:200]
    return f"HTTP {resp.status_code} from {resp.url}: {body}"


class TTLCache:
    """Tiny thread-safe cache so repeated questions don't hammer public APIs."""

    def __init__(self, ttl: float = 600, max_items: int = 512):
        self.ttl, self.max_items = ttl, max_items
        self._data: dict = {}
        self._lock = threading.Lock()

    def get(self, key):
        with self._lock:
            item = self._data.get(key)
            if item and item[0] > time.monotonic():
                return item[1]
            self._data.pop(key, None)
            return None

    def set(self, key, value):
        with self._lock:
            if len(self._data) >= self.max_items:
                self._data.pop(next(iter(self._data)))
            self._data[key] = (time.monotonic() + self.ttl, value)

    def clear(self):
        with self._lock:
            self._data.clear()


CACHE = TTLCache()


def cached_json(method: str, url: str, *, params=None, data=None, headers=None, timeout=(4, 8)):
    key = (method, url, repr(sorted((params or {}).items())), repr(data))
    hit = CACHE.get(key)
    if hit is not None:
        return hit
    resp = requests.request(method, url, params=params, data=data, headers=headers, timeout=timeout)
    resp.raise_for_status()
    payload = resp.json()
    CACHE.set(key, payload)
    return payload


def haversine_km(lat1, lon1, lat2, lon2) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return round(2 * r * math.asin(math.sqrt(a)), 2)


# WMO weather interpretation codes used by Open-Meteo.
WEATHER_CODES = {
    0: ("Clear sky", "☀️"), 1: ("Mainly clear", "🌤️"), 2: ("Partly cloudy", "⛅"), 3: ("Overcast", "☁️"),
    45: ("Fog", "🌫️"), 48: ("Rime fog", "🌫️"), 51: ("Light drizzle", "🌦️"), 53: ("Drizzle", "🌦️"),
    55: ("Dense drizzle", "🌧️"), 61: ("Light rain", "🌦️"), 63: ("Rain", "🌧️"), 65: ("Heavy rain", "🌧️"),
    66: ("Freezing rain", "🌧️"), 67: ("Freezing rain", "🌧️"), 71: ("Light snow", "🌨️"), 73: ("Snow", "🌨️"),
    75: ("Heavy snow", "❄️"), 77: ("Snow grains", "🌨️"), 80: ("Rain showers", "🌦️"), 81: ("Rain showers", "🌧️"),
    82: ("Violent showers", "⛈️"), 85: ("Snow showers", "🌨️"), 86: ("Snow showers", "❄️"),
    95: ("Thunderstorm", "⛈️"), 96: ("Thunderstorm, hail", "⛈️"), 99: ("Thunderstorm, hail", "⛈️"),
}


# MET Norway symbol names (without _day/_night) mapped to the nearest WMO code.
MET_SYMBOLS = {
    "clearsky": 0, "fair": 1, "partlycloudy": 2, "cloudy": 3, "fog": 45,
    "lightrain": 61, "rain": 63, "heavyrain": 65,
    "lightrainshowers": 80, "rainshowers": 81, "heavyrainshowers": 82,
    "lightsleet": 66, "sleet": 66, "heavysleet": 67,
    "lightsleetshowers": 66, "sleetshowers": 66, "heavysleetshowers": 67,
    "lightsnow": 71, "snow": 73, "heavysnow": 75,
    "lightsnowshowers": 85, "snowshowers": 85, "heavysnowshowers": 86,
}


def met_symbol_code(symbol: str | None) -> int | None:
    """WMO code for a MET Norway symbol such as 'lightrainshowers_day'."""
    if not symbol:
        return None
    base = symbol.split("_")[0]
    if "thunder" in base:
        return 95
    return MET_SYMBOLS.get(base)


def describe_code(code) -> dict:
    try:
        key = int(code)
    except (TypeError, ValueError):
        key = -1
    text, icon = WEATHER_CODES.get(key, ("Unknown", "🌡️"))
    return {"description": text, "icon": icon}


# ----------------------------------------------------------------- geocoding
class GeocodingAgent:
    NOMINATIM = "https://nominatim.openstreetmap.org/search"
    OPEN_METEO = "https://geocoding-api.open-meteo.com/v1/search"

    def __init__(self, contact: str | None = None):
        self.headers = client_headers(contact)

    def geocode(self, place: str) -> dict:
        log.info("Geocoding query: %s", place)
        try:
            results = cached_json(
                "GET", self.NOMINATIM, headers=self.headers,
                params={"q": place, "format": "json", "limit": 1, "addressdetails": 1},
            )
            if results:
                r = results[0]
                return {
                    "name": r.get("display_name", place).split(",")[0],
                    "display_name": r.get("display_name", place),
                    "country": r.get("address", {}).get("country", ""),
                    "lat": float(r["lat"]), "lon": float(r["lon"]),
                    "source": "OpenStreetMap Nominatim",
                }
        except (requests.RequestException, ValueError, KeyError) as e:
            log.error("Nominatim failed, trying Open-Meteo geocoding: %s", describe_error(e))

        # Fallback: Nominatim blocks some server IPs; Open-Meteo's geocoder needs no key.
        try:
            data = cached_json("GET", self.OPEN_METEO, headers=self.headers,
                               params={"name": place, "count": 1, "language": "en"})
        except (requests.RequestException, ValueError) as e:
            log.error("Open-Meteo geocoding failed: %s", describe_error(e))
            raise GeocodingError("Geocoding request failed") from e
        results = data.get("results") or []
        if not results:
            raise GeocodingError("Place not found")
        r = results[0]
        parts = [r.get("name"), r.get("admin1"), r.get("country")]
        return {
            "name": r.get("name", place),
            "display_name": ", ".join(p for p in parts if p),
            "country": r.get("country", ""),
            "lat": float(r["latitude"]), "lon": float(r["longitude"]),
            "source": "Open-Meteo geocoding",
        }


# ----------------------------------------------------------------- weather
class WeatherAgent:
    OPEN_METEO = "https://api.open-meteo.com/v1/forecast"
    MET_NORWAY = "https://api.met.no/weatherapi/locationforecast/2.0/compact"

    def __init__(self, contact: str | None = None):
        self.headers = client_headers(contact)

    def get_weather(self, lat: float, lon: float):
        """Back-compatible (temperature, rain_chance) tuple."""
        w = self.get_forecast(lat, lon)
        if not w:
            return None, None
        return w["current"]["temperature"], w.get("rain_chance")

    def get_forecast(self, lat: float, lon: float) -> dict | None:
        try:
            return self._open_meteo(lat, lon)
        except (requests.RequestException, ValueError, KeyError, TypeError, IndexError) as e:
            log.error("Open-Meteo weather failed: %s", describe_error(e))
        try:
            return self._met_norway(lat, lon)
        except (requests.RequestException, ValueError, KeyError, IndexError) as e:
            log.error("MET Norway weather failed: %s", describe_error(e))
            return None

    def _open_meteo(self, lat, lon) -> dict:
        data = cached_json("GET", self.OPEN_METEO, headers=self.headers, params={
            "latitude": lat, "longitude": lon, "current_weather": True,
            "hourly": "precipitation_probability", "forecast_days": 7, "timezone": "auto",
            "daily": "weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset",
        })
        cur = data["current_weather"]
        if cur.get("temperature") is None:
            raise ValueError("Open-Meteo response has no current temperature")
        today = [p for p in (data.get("hourly", {}).get("precipitation_probability") or [])[:24] if p is not None]
        d = data.get("daily", {})
        n = len(d.get("time", []))
        sunrise, sunset = d.get("sunrise") or [None] * n, d.get("sunset") or [None] * n
        daily = [
            {
                "date": d["time"][i],
                "max": d["temperature_2m_max"][i], "min": d["temperature_2m_min"][i],
                "rain_chance": d["precipitation_probability_max"][i],
                "sunrise": sunrise[i], "sunset": sunset[i],
                **describe_code(d["weathercode"][i]),
            }
            for i in range(n)
        ]
        local = datetime.now(timezone.utc) + timedelta(seconds=int(data.get("utc_offset_seconds", 0)))
        return {
            "source": "Open-Meteo",
            "timezone": data.get("timezone", "UTC"),
            "local_time": local.strftime("%a %d %b, %H:%M"),
            "current": {
                "temperature": cur["temperature"], "windspeed": cur.get("windspeed"),
                "is_day": bool(cur.get("is_day", 1)), **describe_code(cur.get("weathercode")),
            },
            "rain_chance": max(today) if today else None,
            "daily": daily,
        }

    def _met_norway(self, lat, lon) -> dict:
        # MET Norway asks for at most 4 decimals and has no rain probability.
        data = cached_json("GET", self.MET_NORWAY, headers=self.headers,
                           params={"lat": round(lat, 4), "lon": round(lon, 4)})
        now = data["properties"]["timeseries"][0]["data"]
        details = now["instant"]["details"]
        symbol = ((now.get("next_1_hours") or now.get("next_6_hours") or {}).get("summary") or {}).get("symbol_code")
        wind = details.get("wind_speed")  # m/s
        return {
            "source": "MET Norway", "timezone": "UTC", "local_time": None,
            "current": {
                "temperature": details["air_temperature"],
                "windspeed": round(wind * 3.6, 1) if isinstance(wind, (int, float)) else None,
                "is_day": not (symbol or "").endswith("_night"),
                **describe_code(met_symbol_code(symbol)),
            },
            "rain_chance": None, "daily": [],
        }


# ----------------------------------------------------------------- places
class PlacesAgent:
    OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"]
    WIKIPEDIA = "https://en.wikipedia.org/w/api.php"
    SIGHT_WORDS = re.compile(
        r"\b(palace|museum|gallery|zoo|park|garden|lake|fort|fortress|castle|church|cathedral|basilica|"
        r"temple|mosque|monastery|shrine|tomb|mausoleum|monument|memorial|tower|statue|square|bridge|"
        r"sanctuary|beach|waterfall|falls|hill|viewpoint|aquarium|landmark|attraction)s?\b"
    )
    KIND_RANK = {"attraction": 0, "museum": 0, "castle": 0, "fort": 0, "zoo": 1, "monument": 1, "viewpoint": 1}

    def __init__(self, contact: str | None = None):
        self.headers = client_headers(contact)

    def get_places(self, lat, lon, limit: int = 5) -> list[str]:
        """Back-compatible list of names."""
        return [p["name"] for p in self.get_place_details(lat, lon, limit)]

    def get_place_details(self, lat, lon, limit: int = 8) -> list[dict]:
        for url in self.OVERPASS:
            try:
                places = self._overpass(url, lat, lon, limit)
            except (requests.RequestException, ValueError) as e:
                log.error("Overpass places failed: %s", describe_error(e))
                continue
            if places:
                return places
            break  # the server answered; a mirror would have the same data
        try:
            return self._wikipedia(lat, lon, limit)
        except (requests.RequestException, ValueError, KeyError) as e:
            log.error("Wikipedia places failed: %s", describe_error(e))
            return []

    def _overpass(self, url, lat, lon, limit) -> list[dict]:
        radius = 5000  # metres
        query = f"""
        [out:json][timeout:6];
        (
          nwr["tourism"~"^(attraction|museum|viewpoint|zoo|gallery|theme_park)$"]["name"](around:{radius},{lat},{lon});
          nwr["historic"~"^(monument|castle|fort|memorial|ruins)$"]["name"](around:{radius},{lat},{lon});
          nwr["leisure"="park"]["name"](around:{radius},{lat},{lon});
        );
        out center 60;
        """
        data = cached_json("POST", url, data={"data": query}, headers=self.headers, timeout=(3, 7))
        places, seen = [], set()
        for el in data.get("elements", []):
            tags = el.get("tags", {})
            name = tags.get("name:en") or tags.get("name")
            plat = el.get("lat", el.get("center", {}).get("lat"))
            plon = el.get("lon", el.get("center", {}).get("lon"))
            if not name or name in seen or plat is None or plon is None:
                continue
            seen.add(name)
            kind = tags.get("tourism") or tags.get("historic") or tags.get("leisure") or "attraction"
            places.append({
                "name": name, "lat": plat, "lon": plon, "kind": kind.replace("_", " "),
                "distance_km": haversine_km(lat, lon, plat, plon),
                "url": f"https://www.openstreetmap.org/{el.get('type', 'node')}/{el.get('id')}",
            })
        # Headline sights first, then by distance from the centre.
        places.sort(key=lambda p: (self.KIND_RANK.get(p["kind"], 2), p["distance_km"]))
        return places[:limit]

    def _wikipedia(self, lat, lon, limit) -> list[dict]:
        data = cached_json("GET", self.WIKIPEDIA, headers=self.headers, params={
            "action": "query", "format": "json", "formatversion": 2, "generator": "geosearch",
            "ggscoord": f"{lat}|{lon}", "ggsradius": 5000, "ggslimit": 50,
            "prop": "description|coordinates", "codistancefrompoint": f"{lat}|{lon}",
        })
        pages = data.get("query", {}).get("pages", [])
        out = []
        for page in sorted(pages, key=lambda p: (p.get("coordinates") or [{}])[0].get("dist", 1e9)):
            desc = (page.get("description") or "").lower()
            coords = (page.get("coordinates") or [{}])[0]
            if self.SIGHT_WORDS.search(desc) and "lat" in coords:
                out.append({
                    "name": page["title"], "lat": coords["lat"], "lon": coords["lon"],
                    "kind": "landmark", "distance_km": round(coords.get("dist", 0) / 1000, 2),
                    "url": "https://en.wikipedia.org/wiki/" + page["title"].replace(" ", "_"),
                })
            if len(out) >= limit:
                break
        return out


# ----------------------------------------------------------------- orchestrator
STOP_WORDS = {
    "i", "im", "i'm", "going", "go", "to", "what", "is", "the", "there", "and", "visit", "places", "place",
    "temperature", "weather", "trip", "in", "city", "are", "can", "you", "my", "let's", "lets", "plan",
    "forecast", "show", "me", "tell", "about", "how", "for", "a", "of", "things", "do", "see", "at",
}
WEATHER_WORDS = ("temperature", "weather", "forecast", "rain", "sunny", "hot", "cold")
PLACE_WORDS = ("place", "visit", "attraction", "sightseeing", "things to do", "see ", "plan", "trip")


class TourismAgent:
    def __init__(self, contact: str | None = None, email: str | None = None):
        contact = contact or email
        self.geo_agent = GeocodingAgent(contact)
        self.weather_agent = WeatherAgent(contact)
        self.places_agent = PlacesAgent(contact)

    @staticmethod
    def detect_intent(text: str) -> dict:
        t = f" {text.lower()} "
        weather = any(w in t for w in WEATHER_WORDS)
        places = any(w in t for w in PLACE_WORDS)
        if not weather and not places:
            places = True  # a bare city name defaults to places
        return {"weather": weather, "places": places}

    def _extract_place(self, user_input: str) -> str:
        text = user_input.strip()
        lower = text.lower()
        candidate = text
        # Prefer the text after the last "to"/"in"/"at"/"for" that is followed by a real word.
        best = -1
        for marker in (" to ", " in ", " at ", " for "):
            for m in re.finditer(re.escape(marker), lower):
                idx = m.start()
                rest = lower[idx + len(marker):].split()
                if idx > best and rest and rest[0].strip(",.?!'") not in STOP_WORDS:
                    best, candidate = idx, text[idx + len(marker):]
        for sep in (",", "?", ".", "!", " and ", " what ", " this ", " next ", " tomorrow", " today"):
            lc = candidate.lower()
            if sep in lc:
                candidate = candidate[: lc.index(sep)]
        words = candidate.split()
        filtered = [w for w in words if w.lower().strip("'") not in STOP_WORDS]
        candidate = " ".join(filtered) if filtered else " ".join(words[-2:])
        if len(candidate.split()) > 3:
            candidate = " ".join(candidate.split()[-2:])
        return candidate.strip(" '\"")

    def plan(self, user_input: str) -> dict:
        """Structured trip plan plus a plain-language reply."""
        intent = self.detect_intent(user_input)
        place = self._extract_place(user_input)
        result = {"intent": intent, "query_place": place, "place": None, "weather": None, "places": []}
        if not place:
            result["reply"] = "Please tell me which place you want to go."
            return result
        try:
            loc = self.geo_agent.geocode(place)
        except GeocodingError as e:
            log.info("Geocoding error: %s", e)
            result["reply"] = f'Sorry, I couldn\'t find a place called "{place}". Please check the spelling.'
            return result
        result["place"] = loc

        # Weather and places come from different services, so ask both at once.
        with ThreadPoolExecutor(max_workers=2) as pool:
            w_job = pool.submit(self.weather_agent.get_forecast, loc["lat"], loc["lon"])
            p_job = pool.submit(self.places_agent.get_place_details, loc["lat"], loc["lon"], 8)
        result["weather"], result["places"] = w_job.result(), p_job.result()
        result["reply"] = self.compose(loc["name"], intent, result["weather"], result["places"])
        return result

    def handle_request(self, user_input: str) -> str:
        return self.plan(user_input)["reply"]

    @staticmethod
    def compose(name, intent, weather, places) -> str:
        parts = []
        if intent["weather"]:
            if weather:
                line = f"In {name} it's currently {weather['current']['temperature']}°C"
                rain = weather.get("rain_chance")
                line += f" with a chance of {rain}% to rain." if rain is not None else "."
                parts.append(line)
            else:
                parts.append(f"Sorry, I couldn't get the weather for {name}.")
        if intent["places"]:
            names = [p["name"] for p in places[:5]]
            if names:
                prefix = "And these are the places you can go:" if intent["weather"] else f"In {name} these are the places you can go,"
                parts.append(prefix + "\n" + "\n".join(names))
            else:
                parts.append(f"Sorry, I couldn't find tourist places near {name}.")
        return " ".join(parts)
