"""Offline tests: every public API is replaced with a stub."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import agents  # noqa: E402
import app as app_module  # noqa: E402
from agents import GeocodingError, TourismAgent, TTLCache, describe_code, haversine_km  # noqa: E402

FORECAST = {
    "source": "Open-Meteo", "timezone": "Asia/Kolkata", "local_time": "Thu 10 Dec, 16:25",
    "current": {"temperature": 26.1, "windspeed": 12.0, "is_day": True, "description": "Overcast", "icon": "☁️"},
    "rain_chance": 40,
    "daily": [{"date": "2026-12-10", "max": 29, "min": 19, "rain_chance": 40, "sunrise": "2026-12-10T06:30",
               "sunset": "2026-12-10T18:00", "description": "Overcast", "icon": "☁️"}],
}
PLACES = [
    {"name": "Mysore Palace", "lat": 12.30, "lon": 76.65, "kind": "attraction", "distance_km": 0.2, "url": "https://osm.org/1"},
    {"name": "Brindavan Gardens", "lat": 12.42, "lon": 76.57, "kind": "park", "distance_km": 4.1, "url": "https://osm.org/2"},
]


class StubGeo:
    def geocode(self, place):
        if place.lower() == "atlantis":
            raise GeocodingError("Place not found")
        return {"name": place.title(), "display_name": f"{place.title()}, India", "country": "India",
                "lat": 12.3, "lon": 76.6, "source": "stub"}


class StubWeather:
    def get_forecast(self, lat, lon):
        return FORECAST


class StubPlaces:
    def get_place_details(self, lat, lon, limit=8):
        return PLACES


@pytest.fixture
def agent():
    a = TourismAgent()
    a.geo_agent, a.weather_agent, a.places_agent = StubGeo(), StubWeather(), StubPlaces()
    return a


@pytest.mark.parametrize(
    "text, expected",
    [
        ("I'm going to Mysuru, let's plan my trip", "Mysuru"),
        ("What is the weather in Goa?", "Goa"),
        ("Places to visit in Paris and the temperature", "Paris"),
        ("Bangalore", "Bangalore"),
        ("weather forecast for Tokyo tomorrow", "Tokyo"),
        ("Things to do in New York", "New York"),
        ("I am going to go to Bangalore, what is the temperature there?", "Bangalore"),
    ],
)
def test_extract_place(agent, text, expected):
    assert agent._extract_place(text) == expected


@pytest.mark.parametrize(
    "text, weather, places",
    [("What is the weather in Goa?", True, False), ("Mysuru", False, True),
     ("Places to visit in Paris and the temperature", True, True), ("Rain in Pune tomorrow?", True, False)],
)
def test_detect_intent(text, weather, places):
    assert TourismAgent.detect_intent(text) == {"weather": weather, "places": places}


def test_weather_only_reply(agent):
    assert agent.handle_request("What is the weather in Mysuru?") == "In Mysuru it's currently 26.1°C with a chance of 40% to rain."


def test_plan_is_structured(agent):
    plan = agent.plan("I am going to Mysuru, places to visit and the weather?")
    assert plan["place"]["name"] == "Mysuru"
    assert plan["weather"]["daily"][0]["max"] == 29
    assert [p["name"] for p in plan["places"]] == ["Mysore Palace", "Brindavan Gardens"]
    assert "26.1°C" in plan["reply"] and "Brindavan Gardens" in plan["reply"]


def test_bare_city_defaults_to_places(agent):
    reply = agent.handle_request("Mysuru")
    assert "Mysore Palace" in reply and "°C" not in reply


def test_unknown_place(agent):
    plan = agent.plan("Atlantis")
    assert plan["place"] is None and "couldn't find a place" in plan["reply"]


def test_missing_weather_and_places(agent):
    agent.weather_agent.get_forecast = lambda lat, lon: None
    agent.places_agent.get_place_details = lambda lat, lon, limit=8: []
    reply = agent.handle_request("weather and places to visit in Mysuru")
    assert "couldn't get the weather" in reply and "couldn't find tourist places" in reply


def test_helpers():
    assert haversine_km(12.0, 76.0, 12.0, 76.0) == 0
    assert 110 < haversine_km(0, 0, 1, 0) < 112
    assert describe_code(0)["description"] == "Clear sky"
    assert describe_code(None)["description"] == "Unknown"
    cache = TTLCache(ttl=60, max_items=2)
    cache.set("a", 1)
    cache.set("b", 2)
    cache.set("c", 3)
    assert cache.get("a") is None and cache.get("c") == 3


def test_geocoder_falls_back_to_open_meteo(monkeypatch):
    calls = []

    def fake(method, url, **kw):
        calls.append(url)
        if "nominatim" in url:
            raise agents.requests.HTTPError("403")
        return {"results": [{"name": "Mysuru", "admin1": "Karnataka", "country": "India", "latitude": 12.29, "longitude": 76.63}]}

    monkeypatch.setattr(agents, "cached_json", fake)
    loc = agents.GeocodingAgent().geocode("Mysuru")
    assert loc["display_name"] == "Mysuru, Karnataka, India" and loc["source"] == "Open-Meteo geocoding"
    assert len(calls) == 2


def test_user_agent_has_no_contact_by_default():
    assert "@" not in agents.client_headers()["User-Agent"]
    assert "ops@example.org" in agents.client_headers("ops@example.org")["User-Agent"]


@pytest.fixture
def client(agent, monkeypatch):
    monkeypatch.setattr(app_module, "agent", agent)
    return app_module.app.test_client()


def test_api_plan(client):
    res = client.post("/api/plan", json={"message": "weather in Mysuru"})
    body = res.get_json()
    assert res.status_code == 200 and body["place"]["lat"] == 12.3 and body["weather"]["current"]["temperature"] == 26.1


def test_api_query_back_compat(client):
    res = client.post("/api/query", json={"message": "weather in Mysuru"})
    assert res.status_code == 200 and "26.1" in res.get_json()["reply"]


@pytest.mark.parametrize("url", ["/api/plan", "/api/query"])
@pytest.mark.parametrize("body", [{}, {"message": "   "}, ["not", "an", "object"], {"message": "x" * 501}])
def test_api_rejects_bad_input(client, url, body):
    assert client.post(url, json=body).status_code == 400


def test_index_and_health(client):
    html = client.get("/").get_data(as_text=True)
    assert "Smart Trip Planner" in html and "leaflet" in html
    assert client.get("/healthz").get_json() == {"status": "ok"}


def test_binds_all_interfaces_only_on_hosting_platforms():
    import app as app_module

    assert app_module.bind_host({}) == "127.0.0.1"
    assert app_module.bind_host({"PORT": "10000"}) == "0.0.0.0"
    assert app_module.bind_host({"PORT": "1", "HOST": "127.0.0.1"}) == "127.0.0.1"


def test_met_norway_fallback_describes_current_weather(monkeypatch):
    def fake(method, url, **kw):
        if "open-meteo" in url:
            raise agents.requests.ConnectionError("rate limited")
        return {"properties": {"timeseries": [{"data": {
            "instant": {"details": {"air_temperature": 21.4, "wind_speed": 5.0}},
            "next_1_hours": {"summary": {"symbol_code": "lightrainshowers_night"}},
        }}]}}
    monkeypatch.setattr(agents, "cached_json", fake)
    w = agents.WeatherAgent().get_forecast(12.3, 76.65)
    assert w["source"] == "MET Norway"
    assert w["current"] == {"temperature": 21.4, "windspeed": 18.0, "is_day": False,
                            "description": "Rain showers", "icon": "🌦️"}
    assert w["daily"] == []


@pytest.mark.parametrize("symbol, code", [
    ("clearsky_day", 0), ("cloudy", 3), ("heavyrainandthunder", 95), ("rain", 63), (None, None), ("mystery", None),
])
def test_met_symbol_code(symbol, code):
    assert agents.met_symbol_code(symbol) == code
