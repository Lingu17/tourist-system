"""Offline tests: the public APIs are replaced with stubs."""

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import app as app_module  # noqa: E402
from app import GeocodingError, TourismAgent  # noqa: E402


class StubGeo:
    def geocode(self, place):
        if place.lower() == "atlantis":
            raise GeocodingError("Place not found")
        return 12.3, 76.6, place.title()


class StubWeather:
    def get_weather(self, lat, lon):
        return 26.1, 40


class StubPlaces:
    def get_places(self, lat, lon, limit=5):
        return ["Mysore Palace", "Brindavan Gardens"]


@pytest.fixture
def agent():
    a = TourismAgent(email="test@example.com")
    a.geo_agent, a.weather_agent, a.places_agent = StubGeo(), StubWeather(), StubPlaces()
    return a


@pytest.mark.parametrize(
    "text, expected",
    [
        ("I'm going to Mysuru, let's plan my trip", "Mysuru"),
        ("What is the weather in Goa?", "Goa"),
        ("Places to visit in Paris and the temperature", "Paris"),
        ("Bangalore", "Bangalore"),
    ],
)
def test_extract_place(agent, text, expected):
    assert agent._extract_place(text) == expected


def test_weather_only(agent):
    reply = agent.handle_request("What is the weather in Mysuru?")
    assert reply == "In Mysuru it's currently 26.1°C with a chance of 40% to rain."


def test_bare_city_defaults_to_places(agent):
    reply = agent.handle_request("Mysuru")
    assert "Mysore Palace" in reply and "°C" not in reply


def test_weather_and_places(agent):
    reply = agent.handle_request("I am going to Mysuru, places to visit and the weather?")
    assert "26.1°C" in reply and "Brindavan Gardens" in reply


def test_unknown_place(agent):
    assert "couldn't find a place" in agent.handle_request("Atlantis")


@pytest.fixture
def client(agent, monkeypatch):
    monkeypatch.setattr(app_module, "agent", agent)
    return app_module.app.test_client()


def test_api_query(client):
    res = client.post("/api/query", json={"message": "weather in Mysuru"})
    assert res.status_code == 200 and "26.1" in res.get_json()["reply"]


@pytest.mark.parametrize("body", [{}, {"message": "   "}, ["not", "an", "object"]])
def test_api_rejects_bad_input(client, body):
    assert client.post("/api/query", json=body).status_code == 400


def test_api_rejects_long_message(client):
    assert client.post("/api/query", json={"message": "x" * 501}).status_code == 400


def test_index_and_health(client):
    assert client.get("/").status_code == 200
    assert client.get("/healthz").get_json() == {"status": "ok"}
