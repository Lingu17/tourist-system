"""Smart Trip Planner: Flask routes around the tourism agents."""

import logging
import os

from flask import Flask, jsonify, render_template, request

from agents import GeocodingError, TourismAgent  # noqa: F401  (GeocodingError re-exported)

# Log to stderr so messages show up in Render's logs right away.
logging.basicConfig(level=logging.INFO, format="[%(levelname)s] %(message)s")
log = logging.getLogger("tourist-system")

app = Flask(__name__, template_folder="templates", static_folder="static")

# Optional contact address sent to the public APIs in the User-Agent.
agent = TourismAgent(contact=os.environ.get("CONTACT_EMAIL"))

MAX_MESSAGE = 500


def _read_message():
    """Return (message, None) or (None, (error_text, status))."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return None, ("Invalid request format.", 400)
    message = str(data.get("message") or "").strip()
    if not message:
        return None, ("Please enter your question or trip plan.", 400)
    if len(message) > MAX_MESSAGE:
        return None, (f"Please keep your message under {MAX_MESSAGE} characters.", 400)
    return message, None


@app.route("/")
def index():
    return render_template("index.html")


@app.route("/healthz")
def healthz():
    return jsonify({"status": "ok"})


@app.route("/api/plan", methods=["POST"])
def api_plan():
    """Structured plan: place, 7-day forecast, attractions and a text reply."""
    message, err = _read_message()
    if err:
        return jsonify({"reply": err[0], "error": err[0]}), err[1]
    try:
        return jsonify(agent.plan(message))
    except Exception as e:
        log.exception("While planning: %s", e)
        return jsonify({"reply": "Something went wrong while planning your trip. Please try again."}), 500


@app.route("/api/query", methods=["POST"])
def api_query():
    """Original text-only endpoint, kept for compatibility."""
    message, err = _read_message()
    if err:
        return jsonify({"reply": err[0]}), err[1]
    try:
        reply = agent.handle_request(message)
    except Exception as e:
        log.exception("While handling request: %s", e)
        reply = "Something went wrong while planning your trip. Please try again."
    return jsonify({"reply": reply})


def bind_host(env=os.environ) -> str:
    """Hosting platforms set PORT and need every interface; local runs stay on localhost."""
    return env.get("HOST") or ("0.0.0.0" if env.get("PORT") else "127.0.0.1")


if __name__ == "__main__":
    # Local development server; production uses Gunicorn (see README).
    app.run(
        host=bind_host(),
        port=int(os.environ.get("PORT", "5000")),
        debug=os.environ.get("FLASK_DEBUG") == "1",
    )
