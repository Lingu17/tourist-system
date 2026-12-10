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
    if (state.plan) {
      renderWeather(state.plan.weather);
      renderPlanner(state.plan);
    }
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
      if (res.ok && data.place) await fillForecast(data);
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

  // A hosting provider's shared IP can be rate-limited by Open-Meteo. The server then falls back to
  // MET Norway, which has no daily forecast, so ask Open-Meteo from the browser instead.
  async function fillForecast(data) {
    const w = data.weather;
    if (w && Array.isArray(w.daily) && w.daily.length) return;
    const { lat, lon } = data.place;
    if (typeof lat !== 'number' || typeof lon !== 'number') return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const r = await fetch(window.TripTools.openMeteoUrl(lat, lon), { signal: ctrl.signal });
      const fresh = r.ok ? window.TripTools.fromOpenMeteo(await r.json()) : null;
      if (fresh) data.weather = fresh;
    } catch (err) {
      // Keep the server's weather.
    } finally {
      clearTimeout(timer);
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
    renderPlanner(plan);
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
      const visitedKey = `trip-planner:visited:${center.display_name || center.name}`;
      const seen = store.get(visitedKey, []);
      const tick = el('label', 'visited');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = seen.includes(p.name);
      li.classList.toggle('is-visited', box.checked);
      box.addEventListener('change', () => {
        const now = store.get(visitedKey, []).filter((n) => n !== p.name);
        if (box.checked) now.push(p.name);
        store.set(visitedKey, now);
        li.classList.toggle('is-visited', box.checked);
      });
      tick.append(box, document.createTextNode('Visited'));
      body.append(name, el('small', null, `${p.kind.charAt(0).toUpperCase() + p.kind.slice(1)} · ${p.distance_km} km away`), go, tick);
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

  // ---------------- trip tools ----------------
  const T = window.TripTools;
  const SETTINGS_KEY = 'trip-planner:settings';
  const SAVED_KEY = 'trip-planner:saved';
  const todayISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  const settings = Object.assign(
    { start: todayISO(), days: 2, people: 2, kids: false, work: false, currency: '₹',
      budget: { stayPerNight: 2500, foodPerPersonDay: 600, localTransportPerDay: 500, ticketsPerPerson: 400, extras: 1000 } },
    store.get(SETTINGS_KEY, {}),
  );
  if (T.daysUntil(settings.start) === null || T.daysUntil(settings.start) < 0) settings.start = todayISO();
  const saveSettings = () => store.set(SETTINGS_KEY, settings);
  const placeKey = () => (state.plan ? state.plan.place.display_name : '');
  const clampInt = (v, lo, hi, dflt) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
  };
  const money = (n) => `${settings.currency}${Math.round(n).toLocaleString('en-IN')}`;

  /** Forecast rows that fall on the trip's days (the forecast starts today). */
  function tripForecast(w) {
    if (!w || !w.daily.length) return [];
    const offset = Math.max(0, T.daysUntil(settings.start) ?? 0);
    return w.daily.slice(offset, offset + settings.days);
  }

  function renderFacts(plan) {
    const facts = [];
    const until = T.daysUntil(settings.start);
    if (until === 0) facts.push('🧳 Leaving today');
    else if (until > 0) facts.push(`🧳 ${until} day${until === 1 ? '' : 's'} to go`);
    const w = plan.weather;
    if (w && w.timezone && w.timezone !== 'UTC') {
      const home = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const diff = T.timeDifference(w.timezone, home);
      if (diff) facts.push(`🕒 ${diff.text}`);
    }
    const first = tripForecast(w)[0] || (w && w.daily[0]);
    const light = T.daylight(first);
    if (light) facts.push(`☀️ ${light.hours} h ${light.minutes} min of daylight · start by ${light.start}, head back by ${light.backBy}${light.hot ? ' (hot: go early)' : ''}`);
    if (until > 6) facts.push('Forecast covers the next 7 days only; check again closer to the date.');
    $('tripFacts').textContent = facts.join('  ·  ');
  }

  function renderItinerary(plan) {
    const days = T.itinerary(plan.place, plan.places, tripForecast(plan.weather), settings.days);
    state.itinerary = days;
    const start = new Date(`${settings.start}T12:00:00`);
    $('itinerary').replaceChildren(...days.map((d) => {
      const li = el('li');
      const date = new Date(start.getTime() + (d.day - 1) * 86400000).toLocaleDateString('en', { weekday: 'short', day: 'numeric', month: 'short' });
      const head = el('div', 'day-head');
      head.append(el('span', null, `Day ${d.day} · ${date}`), el('span', null, d.weather ? `${d.weather.icon} ${temp(d.weather.max)}` : ''));
      li.append(head);
      const meta = d.weather ? `${d.weather.description}, rain ${d.weather.rain_chance ?? '?'}%` : 'No forecast for this day yet';
      li.append(el('div', 'day-meta', d.stops.length ? `${meta} · ${d.total_km} km on foot · ~${d.hours} h` : meta));
      if (d.stops.length) {
        const ol = el('ol');
        d.stops.forEach((s) => ol.append(el('li', null, `${s.name} (+${s.leg_km} km, ${s.walk_min} min walk)`)));
        li.append(ol);
      } else {
        li.append(el('p', 'free', 'Free day: markets, food streets or a day trip.'));
      }
      return li;
    }));
  }

  function renderPacking(plan) {
    const items = T.packingList(tripForecast(plan.weather), settings.days, { kids: settings.kids, business: settings.work });
    const key = `trip-planner:packed:${placeKey()}`;
    const checked = store.get(key, {});
    state.packing = { items, checked };
    let group = '';
    const nodes = [];
    items.forEach((it) => {
      if (it.group !== group) {
        group = it.group;
        nodes.push(el('li', 'group', group));
      }
      const li = el('li', checked[it.id] ? 'done' : '');
      const label = el('label');
      const box = el('input');
      box.type = 'checkbox';
      box.checked = !!checked[it.id];
      box.addEventListener('change', () => {
        if (box.checked) checked[it.id] = true;
        else delete checked[it.id];
        store.set(key, checked);
        li.className = box.checked ? 'done' : '';
        updatePackCount();
      });
      label.append(box, el('span', null, it.item));
      li.append(label);
      nodes.push(li);
    });
    $('packing').replaceChildren(...nodes);
    updatePackCount();
  }
  function updatePackCount() {
    const { items, checked } = state.packing;
    const done = items.filter((i) => checked[i.id]).length;
    $('packCount').textContent = `${done} / ${items.length} packed`;
  }
  $('packReset').addEventListener('click', () => {
    store.set(`trip-planner:packed:${placeKey()}`, {});
    if (state.plan) renderPacking(state.plan);
  });

  function renderBudget() {
    const b = T.tripBudget({ days: settings.days, travellers: settings.people, ...settings.budget });
    state.budget = b;
    if (!b.ok) {
      $('budgetRows').replaceChildren();
      $('budgetTotal').textContent = b.error;
      return;
    }
    $('budgetRows').replaceChildren(...b.lines.map((l) => {
      const tr = el('tr');
      tr.append(el('td', null, l.label), el('td', null, money(l.amount)));
      return tr;
    }));
    const total = $('budgetTotal');
    total.replaceChildren(document.createTextNode(`Total ${money(b.total)} `),
      el('span', 'muted', `· ${money(b.perPerson)} per person · ${money(b.perDay)} per day`));
  }

  function renderPlanner(plan) {
    $('tripStart').value = settings.start;
    $('tripStart').min = todayISO();
    $('tripDays').value = settings.days;
    $('tripPeople').value = settings.people;
    $('tripKids').checked = settings.kids;
    $('tripWork').checked = settings.work;
    $('currency').value = settings.currency;
    document.querySelectorAll('[data-b]').forEach((i) => { i.value = settings.budget[i.dataset.b]; });
    renderFacts(plan);
    renderItinerary(plan);
    renderPacking(plan);
    renderBudget();
  }

  const onSettings = () => {
    settings.start = $('tripStart').value && T.daysUntil($('tripStart').value) >= 0 ? $('tripStart').value : todayISO();
    settings.days = clampInt($('tripDays').value, 1, 7, 2);
    settings.people = clampInt($('tripPeople').value, 1, 20, 1);
    settings.kids = $('tripKids').checked;
    settings.work = $('tripWork').checked;
    saveSettings();
    if (state.plan) renderPlanner(state.plan);
  };
  ['tripStart', 'tripDays', 'tripPeople', 'tripKids', 'tripWork'].forEach((id) => $(id).addEventListener('change', onSettings));
  $('currency').addEventListener('change', (e) => { settings.currency = e.target.value; saveSettings(); renderBudget(); });
  document.querySelectorAll('[data-b]').forEach((input) => input.addEventListener('input', () => {
    const n = Number(input.value);
    settings.budget[input.dataset.b] = Number.isFinite(n) && n >= 0 ? n : 0;
    saveSettings();
    renderBudget();
  }));

  function download(name, text, type) {
    const a = el('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 0);
  }
  const fileSafe = (s) => s.replace(/[^\w-]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'trip';

  $('icsBtn').addEventListener('click', () => {
    if (!state.plan) return;
    const names = (state.itinerary || []).flatMap((d) => d.stops.map((s) => s.name));
    download(`${fileSafe(state.plan.place.name)}-trip.ics`,
      T.tripICS({ place: state.plan.place.name, start: settings.start, days: settings.days, notes: names.length ? `Plan: ${names.join(', ')}` : '' }),
      'text/calendar');
  });
  $('sheetBtn').addEventListener('click', () => {
    if (!state.plan) return;
    download(`${fileSafe(state.plan.place.name)}-trip.txt`,
      T.tripSheet(state.plan, { itineraryDays: state.itinerary, packing: state.packing.items, checked: state.packing.checked,
        budget: state.budget, symbol: settings.currency, temp }),
      'text/plain');
  });

  // ---------------- saved trips ----------------
  function renderSaved() {
    const list = store.get(SAVED_KEY, []);
    $('savedWrap').hidden = !list.length;
    $('savedTrips').replaceChildren(...list.map((t) => {
      const li = el('li');
      const open = el('button', 'open', t.name);
      open.type = 'button';
      open.title = t.query;
      open.addEventListener('click', () => {
        Object.assign(settings, { start: T.daysUntil(t.start) >= 0 ? t.start : todayISO(), days: t.days });
        saveSettings();
        ask(t.query);
      });
      const x = el('button', 'icon-x', '×');
      x.type = 'button';
      x.setAttribute('aria-label', `Remove ${t.name}`);
      x.addEventListener('click', () => {
        store.set(SAVED_KEY, store.get(SAVED_KEY, []).filter((s) => s.query !== t.query));
        renderSaved();
      });
      li.append(open, el('span', 'note', `${t.start} · ${t.days}d`), x);
      return li;
    }));
  }
  $('saveTripBtn').addEventListener('click', (e) => {
    if (!state.plan) return;
    const query = new URLSearchParams(window.location.search).get('q') || state.plan.place.name;
    store.set(SAVED_KEY, T.saveTrip(store.get(SAVED_KEY, []), { query, name: state.plan.place.name, start: settings.start, days: settings.days }));
    renderSaved();
    const btn = e.currentTarget;
    btn.textContent = '★ Saved';
    setTimeout(() => { btn.textContent = '☆ Save trip'; }, 1400);
  });

  // ---------------- init ----------------
  setUnit(store.get(UNIT_KEY, 'C') === 'F' ? 'F' : 'C');
  renderRecent();
  renderSaved();
  const q = new URLSearchParams(window.location.search).get('q');
  if (q) ask(q.slice(0, 500));
})();
