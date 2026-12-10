/*
 * Smart Trip Planner — everyday trip tools (pure functions, no DOM).
 * Works as a browser global (window.TripTools) and as a CommonJS module for node --test.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TripTools = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const R = 6371;
  const rad = (d) => (d * Math.PI) / 180;
  function km(a, b) {
    const dLat = rad(b.lat - a.lat);
    const dLon = rad(b.lon - a.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const round1 = (n) => Math.round(n * 10) / 10;
  const WALK_KMH = 4.5;
  const VISIT_MIN = 60;

  /** Visit order that always walks to the nearest unvisited place, starting from `start`. */
  function walkingRoute(start, places) {
    const left = places.slice();
    const stops = [];
    let here = start;
    let total = 0;
    while (left.length) {
      let best = 0;
      for (let i = 1; i < left.length; i++) if (km(here, left[i]) < km(here, left[best])) best = i;
      const next = left.splice(best, 1)[0];
      const leg = km(here, next);
      total += leg;
      stops.push({ ...next, leg_km: round1(leg), walk_min: Math.round((leg / WALK_KMH) * 60) });
      here = next;
    }
    return { stops, total_km: round1(total), walk_min: Math.round((total / WALK_KMH) * 60) };
  }

  /**
   * Spread attractions over the trip. Outdoor sights go on the driest days first;
   * each day is ordered as a walking route from the city centre.
   */
  function itinerary(center, places, daily, days) {
    const n = Math.max(1, Math.min(days, 7));
    const forecast = (daily || []).slice(0, n);
    const slots = Array.from({ length: n }, (_, i) => ({ day: i + 1, weather: forecast[i] || null, places: [] }));
    const OUTDOOR = /park|garden|lake|beach|viewpoint|zoo|waterfall|falls|hill|square|bridge|fort/i;
    const byDry = slots.slice().sort((a, b) => ((a.weather && a.weather.rain_chance) ?? 50) - ((b.weather && b.weather.rain_chance) ?? 50));
    const outdoor = places.filter((p) => OUTDOOR.test(`${p.kind} ${p.name}`));
    const indoor = places.filter((p) => !outdoor.includes(p));
    const perDay = Math.ceil(places.length / n) || 0;
    const fill = (list, order) => {
      for (const p of list) {
        const slot = order.find((s) => s.places.length < perDay) || order[0];
        slot.places.push(p);
      }
    };
    fill(outdoor, byDry);
    fill(indoor, byDry.slice().reverse());
    return slots.map((s) => {
      const route = walkingRoute(center, s.places);
      const hours = (route.walk_min + s.places.length * VISIT_MIN) / 60;
      return { day: s.day, weather: s.weather, ...route, hours: round1(hours) };
    });
  }

  /** Packing list from the forecast, trip length and purpose. */
  function packingList(daily, days, { kids = false, business = false } = {}) {
    const f = (daily || []).slice(0, Math.max(1, days));
    const maxT = f.length ? Math.max(...f.map((d) => d.max)) : 25;
    const minT = f.length ? Math.min(...f.map((d) => d.min)) : 15;
    const rain = f.some((d) => (d.rain_chance ?? 0) >= 40);
    const nights = Math.max(0, days - 1);
    const items = [
      ['Documents', 'ID / passport and tickets'],
      ['Documents', 'Hotel booking and emergency contacts'],
      ['Essentials', 'Phone charger and power bank'],
      ['Essentials', 'Medicines you take regularly'],
      ['Essentials', 'Reusable water bottle'],
      ['Clothes', `${Math.min(days, 7)} sets of daily clothes`],
      ['Clothes', 'Comfortable walking shoes'],
      ['Toiletries', 'Toothbrush, toothpaste and travel-size toiletries'],
    ];
    if (nights >= 1) items.push(['Clothes', 'Sleepwear']);
    if (rain) items.push(['Weather', 'Umbrella or rain jacket'], ['Weather', 'Quick-dry footwear or spare socks']);
    if (maxT >= 28) items.push(['Weather', 'Sunscreen, sunglasses and a cap'], ['Clothes', 'Light cotton clothes']);
    if (minT <= 12) items.push(['Clothes', 'Warm jacket and a sweater']);
    if (minT <= 3) items.push(['Clothes', 'Gloves, beanie and thermal layers']);
    if (days >= 4) items.push(['Essentials', 'Small laundry bag']);
    if (kids) items.push(['Kids', 'Snacks, wipes and a small first-aid kit'], ['Kids', 'Favourite toy or book']);
    if (business) items.push(['Work', 'Laptop, charger and adapters'], ['Work', 'One formal outfit']);
    return items.map(([group, item], i) => ({ id: `${group}:${i}:${item}`, group, item }));
  }

  /** Trip budget per category, total and per person. */
  function tripBudget({ days, travellers, stayPerNight, foodPerPersonDay, localTransportPerDay, ticketsPerPerson, extras = 0 }) {
    const nums = [days, travellers, stayPerNight, foodPerPersonDay, localTransportPerDay, ticketsPerPerson, extras].map(Number);
    if (nums.some((n) => !Number.isFinite(n) || n < 0)) return { ok: false, error: 'Use positive numbers only.' };
    const [d, t, stay, food, transport, tickets, extra] = nums;
    if (d < 1 || t < 1) return { ok: false, error: 'At least one day and one traveller.' };
    const lines = [
      { label: 'Stay', amount: stay * Math.max(1, d - 1) },
      { label: 'Food', amount: food * t * d },
      { label: 'Local transport', amount: transport * d },
      { label: 'Tickets & entry', amount: tickets * t },
      { label: 'Extras', amount: extra },
    ];
    const total = lines.reduce((s, l) => s + l.amount, 0);
    return { ok: true, lines, total, perPerson: Math.round((total / t) * 100) / 100, perDay: Math.round((total / d) * 100) / 100 };
  }

  /** Whole days until departure (0 = today, negative = past). */
  function daysUntil(dateISO, today = new Date()) {
    const start = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
    const [y, m, d] = String(dateISO).split('-').map(Number);
    if (!y || !m || !d) return null;
    return Math.round((Date.UTC(y, m - 1, d) - start) / 86400000);
  }

  const icsEscape = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  /** An all-day calendar event for the whole trip. */
  function tripICS({ place, start, days, notes = '' }, now = new Date()) {
    const [y, m, d] = start.split('-').map(Number);
    const end = new Date(Date.UTC(y, m - 1, d + days));
    const fmt = (dt) => dt.toISOString().slice(0, 10).replace(/-/g, '');
    const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    return [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Smart Trip Planner//EN', 'BEGIN:VEVENT',
      `UID:${fmt(new Date(Date.UTC(y, m - 1, d)))}-${icsEscape(place).replace(/[^A-Za-z0-9]/g, '').slice(0, 20)}@trip-planner`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${fmt(new Date(Date.UTC(y, m - 1, d)))}`,
      `DTEND;VALUE=DATE:${fmt(end)}`,
      `SUMMARY:${icsEscape(`Trip to ${place}`)}`,
      `DESCRIPTION:${icsEscape(notes)}`,
      'BEGIN:VALARM', 'TRIGGER:-P1D', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(`Pack for ${place}`)}`, 'END:VALARM',
      'END:VEVENT', 'END:VCALENDAR', '',
    ].join('\r\n');
  }

  /** Offset in minutes of an IANA time zone at a given instant. */
  function zoneOffset(timeZone, at = new Date()) {
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
      }).formatToParts(at).reduce((o, p) => ({ ...o, [p.type]: p.value }), {});
      const asUTC = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
      return Math.round((asUTC - Math.floor(at.getTime() / 60000) * 60000) / 60000);
    } catch {
      return null;
    }
  }

  /** "4 h 30 min ahead of you" style difference between your zone and the destination's. */
  function timeDifference(destZone, homeZone, at = new Date()) {
    const a = zoneOffset(destZone, at);
    const b = zoneOffset(homeZone, at);
    if (a === null || b === null) return null;
    const diff = a - b;
    if (diff === 0) return { minutes: 0, text: 'Same time as you' };
    const abs = Math.abs(diff);
    const h = Math.floor(abs / 60);
    const m = abs % 60;
    const span = [h ? `${h} h` : '', m ? `${m} min` : ''].filter(Boolean).join(' ');
    return { minutes: diff, text: `${span} ${diff > 0 ? 'ahead of' : 'behind'} you` };
  }

  /** Daylight length and a suggested window for sightseeing. */
  function daylight(day) {
    if (!day || !day.sunrise || !day.sunset) return null;
    const mins = (iso) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
    const rise = mins(day.sunrise);
    const set = mins(day.sunset);
    const len = set - rise;
    if (!(len > 0)) return null;
    const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const start = day.max >= 30 ? rise + 30 : rise + 90; // hot days: start early
    return {
      hours: Math.floor(len / 60), minutes: len % 60,
      start: hhmm(start), backBy: hhmm(set - 30),
      hot: day.max >= 30,
    };
  }

  /** Plain-text trip sheet for offline use. */
  function tripSheet(plan, { itineraryDays = [], packing = [], checked = {}, budget = null, symbol = '₹', temp = (c) => `${Math.round(c)}°C` } = {}) {
    const lines = [`TRIP: ${plan.place.display_name}`, ''];
    const w = plan.weather;
    if (w && w.daily.length) {
      lines.push('FORECAST');
      w.daily.forEach((d) => lines.push(`  ${d.date}  ${temp(d.min)}–${temp(d.max)}  ${d.description}, rain ${d.rain_chance ?? '?'}%`));
      lines.push('');
    }
    if (itineraryDays.length) {
      lines.push('ITINERARY');
      itineraryDays.forEach((day) => {
        lines.push(`  Day ${day.day}${day.weather ? ` (${day.weather.date}, ${day.weather.description})` : ''}: ${day.total_km} km on foot, about ${day.hours} h`);
        day.stops.forEach((s, i) => lines.push(`    ${i + 1}. ${s.name} (+${s.leg_km} km)`));
      });
      lines.push('');
    }
    if (packing.length) {
      lines.push('PACKING');
      packing.forEach((p) => lines.push(`  [${checked[p.id] ? 'x' : ' '}] ${p.item}`));
      lines.push('');
    }
    if (budget && budget.ok) {
      lines.push('BUDGET');
      budget.lines.forEach((l) => lines.push(`  ${l.label}: ${symbol}${l.amount.toLocaleString('en-IN')}`));
      lines.push(`  Total: ${symbol}${budget.total.toLocaleString('en-IN')} (${symbol}${budget.perPerson.toLocaleString('en-IN')} per person)`);
    }
    return lines.join('\n') + '\n';
  }

  /** Saved trips: newest first, one per place, at most 20. */
  function saveTrip(list, trip) {
    const key = trip.query.toLowerCase();
    return [{ ...trip }, ...list.filter((t) => t.query.toLowerCase() !== key)].slice(0, 20);
  }

  return { km, walkingRoute, itinerary, packingList, tripBudget, daysUntil, tripICS, zoneOffset, timeDifference, daylight, tripSheet, saveTrip };
});
