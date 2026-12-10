/* Smart Trip Planner front end. Plain JavaScript; user and API text is set with textContent. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const RECENT_KEY = 'trip-planner:recent';
  const UNIT_KEY = 'trip-planner:unit';

  const state = { unit: 'C', plan: null, map: null, layer: null };

  const store = {
    get(key, fallback) {
      try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
    },
    set(key, value) {
      try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage blocked */ }
    },
  };

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  };

  // ---------------- units ----------------
  const temp = (c) => {
    if (c === null || c === undefined) return '—';
    const v = state.unit === 'F' ? (c * 9) / 5 + 32 : c;
    return `${Math.round(v)}°${state.unit}`;
  };
  function setUnit(unit) {
    state.unit = unit;
    store.set(UNIT_KEY, unit);
    document.querySelectorAll('.unit').forEach((b) => {
      const on = b.dataset.unit === unit;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', String(on));
    });
    if (state.plan) renderWeather(state.plan.weather);
  }
  document.querySelectorAll('.unit').forEach((b) => b.addEventListener('click', () => setUnit(b.dataset.unit)));

  // ---------------- chat ----------------
  function addMsg(cls, text) {
    const m = el('div', `msg ${cls}`, text);
    $('chat').append(m);
    $('chat').scrollTop = $('chat').scrollHeight;
    return m;
  }

  async function ask(message) {
    message = message.trim();
    if (!message) { $('user-input').focus(); return; }
    addMsg('user', message);
    const pending = addMsg('bot typing', 'Checking the map, the sky and the sights…');
    $('submit-btn').disabled = true;
    try {
      const res = await fetch('/api/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message }),
      });
      const data = await res.json().catch(() => ({}));
      pending.className = res.ok ? 'msg bot' : 'msg err';
      pending.textContent = data.reply || 'No response.';
      if (res.ok && data.place) {
        state.plan = data;
        render(data);
        remember(message);
        const url = new URL(window.location);
        url.searchParams.set('q', message);
        history.replaceState(null, '', url);
      }
    } catch (err) {
      pending.className = 'msg err';
      pending.textContent = 'Could not reach the server. Please try again.';
    } finally {
      $('submit-btn').disabled = false;
    }
  }

  $('trip-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = $('user-input').value;
    $('user-input').value = '';
    ask(v);
  });
  $('user-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('trip-form').requestSubmit(); }
  });
  $('suggestions').addEventListener('click', (e) => {
    if (e.target.classList.contains('chip')) ask(e.target.textContent);
  });

  // ---------------- recent searches ----------------
  function remember(q) {
    const list = [q, ...store.get(RECENT_KEY, []).filter((x) => x !== q)].slice(0, 5);
    store.set(RECENT_KEY, list);
    renderRecent();
  }
  function renderRecent() {
    const list = store.get(RECENT_KEY, []);
    $('recentWrap').hidden = !list.length;
    $('recent').replaceChildren(...list.map((q) => {
      const b = el('button', null, q.length > 32 ? `${q.slice(0, 30)}…` : q);
      b.type = 'button';
      b.title = q;
      b.addEventListener('click', () => ask(q));
      return b;
    }));
  }

  // ---------------- rendering ----------------
  function render(plan) {
    $('results').hidden = false;
    $('placeName').textContent = plan.place.name;
    $('placeFull').textContent = plan.place.display_name;
    renderWeather(plan.weather);
    renderPlaces(plan.place, plan.places);
    renderTips(plan.weather);
  }

  const dayName = (iso, i) => (i === 0 ? 'Today' : new Date(`${iso}T12:00:00`).toLocaleDateString('en', { weekday: 'short' }));
  const clock = (iso) => (iso ? iso.slice(11, 16) : '—');

  function renderWeather(w) {
    $('weatherCard').hidden = !w;
    if (!w) return;
    $('localTime').textContent = w.local_time ? `Local time ${w.local_time}` : '';
    $('nowIcon').textContent = w.current.icon;
    $('nowTemp').textContent = temp(w.current.temperature);
    $('nowDesc').textContent = w.current.description;
    $('nowRain').textContent = w.rain_chance === null || w.rain_chance === undefined ? '—' : `${w.rain_chance}%`;
    $('nowWind').textContent = w.current.windspeed === null || w.current.windspeed === undefined ? '—' : `${Math.round(w.current.windspeed)} km/h`;
    const today = w.daily[0];
    $('sunTimes').textContent = today ? `Sunrise ${clock(today.sunrise)} · Sunset ${clock(today.sunset)}` : '';
    $('forecast').replaceChildren(...w.daily.map((d, i) => {
      const li = el('li');
      li.append(
        el('span', 'day', dayName(d.date, i)),
        el('span', 'ico', d.icon),
        el('span', 'hi', temp(d.max)),
        el('span', 'lo', ` / ${temp(d.min)}`),
        el('span', 'rain', d.rain_chance === null ? '' : `💧 ${d.rain_chance}%`),
      );
      li.title = d.description;
      return li;
    }));
    $('weatherSource').textContent = `Source: ${w.source}${w.timezone ? ` · ${w.timezone}` : ''}`;
  }

  /** Everyday advice derived from the forecast. Exported for tests via window.TripTips. */
  function travelTips(w) {
    if (!w) return [];
    const tips = [];
    const t = w.current.temperature;
    const today = w.daily[0];
    const rain = Math.max(w.rain_chance ?? 0, today ? today.rain_chance ?? 0 : 0);
    if (rain >= 60) tips.push(['☔', 'Take an umbrella — rain is likely today.']);
    else if (rain >= 30) tips.push(['🌂', 'A compact umbrella is a good idea; showers are possible.']);
    if (t >= 32) tips.push(['🥵', 'Very hot: plan sightseeing for the morning, carry water and sunscreen.']);
    else if (t >= 25) tips.push(['👕', 'Warm: light cotton clothes, sunglasses and a water bottle.']);
    else if (t >= 15) tips.push(['🧥', 'Mild: a light jacket for the evening is enough.']);
    else if (t >= 5) tips.push(['🧣', 'Cool: wear layers and a warm jacket.']);
    else tips.push(['🥶', 'Cold: thermal layers, gloves and a hat.']);
    if ((w.current.windspeed ?? 0) >= 35) tips.push(['💨', 'Strong wind: secure hats and avoid exposed viewpoints.']);
    if (today && today.sunset) tips.push(['🌇', `Golden hour photos: around ${clock(today.sunset)}, just before sunset.`]);
    const outdoorDays = w.daily.filter((d) => (d.rain_chance ?? 100) < 30 && d.max < 34);
    if (w.daily.length > 1) {
      const best = (outdoorDays.length ? outdoorDays : w.daily).slice().sort((a, b) => (a.rain_chance ?? 100) - (b.rain_chance ?? 100))[0];
      const idx = w.daily.indexOf(best);
      tips.push(['📅', `Best day this week for outdoor sights: ${dayName(best.date, idx)} (${best.description.toLowerCase()}, ${best.rain_chance ?? '?'}% rain).`]);
    }
    return tips;
  }
  window.TripTips = { travelTips };

  function renderTips(w) {
    const tips = travelTips(w);
    $('tipsCard').hidden = !tips.length;
    $('tips').replaceChildren(...tips.map(([icon, text]) => {
      const li = el('li');
      li.append(el('span', 'tip-ico', icon), el('span', null, text));
      return li;
    }));
  }

  const directionsUrl = (from, p) =>
    `https://www.openstreetmap.org/directions?engine=fossgis_osrm_foot&route=${from.lat}%2C${from.lon}%3B${p.lat}%2C${p.lon}`;

  function pin(label, cls = '') {
    return L.divIcon({ className: '', html: `<div class="pin ${cls}">${label}</div>`, iconSize: [24, 24], iconAnchor: [12, 12] });
  }

  function renderPlaces(center, places) {
    if (typeof L !== 'undefined') {
      if (!state.map) {
        state.map = L.map('map', { scrollWheelZoom: false });
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap contributors',
        }).addTo(state.map);
      }
      if (state.layer) state.layer.remove();
      state.layer = L.layerGroup().addTo(state.map);
      const home = L.marker([center.lat, center.lon], { icon: pin('★', 'home') }).addTo(state.layer);
      home.bindTooltip(center.name);
      const points = [[center.lat, center.lon]];
      places.forEach((p, i) => {
        const m = L.marker([p.lat, p.lon], { icon: pin(String(i + 1)) }).addTo(state.layer);
        m.bindTooltip(p.name);
        points.push([p.lat, p.lon]);
      });
      if (points.length > 1) state.map.fitBounds(points, { padding: [30, 30], maxZoom: 15 });
      else state.map.setView(points[0], 12);
      setTimeout(() => state.map.invalidateSize(), 0);
    }

    $('placesEmpty').hidden = places.length > 0;
    $('places').replaceChildren(...places.map((p, i) => {
      const li = el('li');
      const body = el('div', 'place-body');
      const name = el('a', 'name', p.name);
      name.href = p.url;
      name.target = '_blank';
      name.rel = 'noopener';
      const go = el('a', 'go', 'Directions →');
      go.href = directionsUrl(center, p);
      go.target = '_blank';
      go.rel = 'noopener';
      body.append(name, el('small', null, `${p.kind.charAt(0).toUpperCase() + p.kind.slice(1)} · ${p.distance_km} km away`), go);
      li.append(el('span', 'num', String(i + 1)), body);
      li.addEventListener('mouseenter', () => state.map && state.map.panTo([p.lat, p.lon]));
      return li;
    }));
  }

  // ---------------- share / copy ----------------
  function summaryText() {
    const p = state.plan;
    if (!p) return '';
    const lines = [`Trip: ${p.place.display_name}`];
    const w = p.weather;
    if (w) {
      lines.push(`Now: ${temp(w.current.temperature)}, ${w.current.description}`);
      w.daily.forEach((d, i) => lines.push(`  ${dayName(d.date, i)}: ${temp(d.min)}–${temp(d.max)}, ${d.description}, rain ${d.rain_chance ?? '?'}%`));
    }
    if (p.places.length) {
      lines.push('Places to visit:');
      p.places.forEach((pl, i) => lines.push(`  ${i + 1}. ${pl.name} (${pl.distance_km} km)`));
    }
    travelTips(w).forEach(([, t]) => lines.push(`Tip: ${t}`));
    return lines.join('\n');
  }

  async function copy(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
      const old = btn.textContent;
      btn.textContent = 'Copied!';
      setTimeout(() => { btn.textContent = old; }, 1200);
    } catch { /* clipboard blocked */ }
  }
  $('copyBtn').addEventListener('click', (e) => copy(summaryText(), e.currentTarget));
  $('shareBtn').addEventListener('click', (e) => copy(window.location.href, e.currentTarget));
  $('printBtn').addEventListener('click', () => window.print());

  // ---------------- init ----------------
  setUnit(store.get(UNIT_KEY, 'C') === 'F' ? 'F' : 'C');
  renderRecent();
  const q = new URLSearchParams(window.location.search).get('q');
  if (q) ask(q.slice(0, 500));
})();
