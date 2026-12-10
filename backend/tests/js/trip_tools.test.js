const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('../../static/js/trip-tools.js');

const center = { lat: 12.3052, lon: 76.6552 };
const places = [
  { name: 'Mysore Palace', kind: 'attraction', lat: 12.3051, lon: 76.6551 },
  { name: 'Karanji Lake', kind: 'lake', lat: 12.3001, lon: 76.6760 },
  { name: 'Mysore Zoo', kind: 'zoo', lat: 12.3024, lon: 76.6640 },
  { name: 'Rail Museum', kind: 'museum', lat: 12.3165, lon: 76.6430 },
];
const day = (date, rain, max = 28, min = 19) => ({ date, rain_chance: rain, max, min, description: 'Clear', sunrise: `${date}T06:30`, sunset: `${date}T18:00` });

test('walking route visits the nearest place first and adds up the legs', () => {
  const r = T.walkingRoute(center, places);
  assert.equal(r.stops[0].name, 'Mysore Palace');
  assert.equal(r.stops.length, 4);
  const sum = r.stops.reduce((s, x) => s + x.leg_km, 0);
  assert.ok(Math.abs(sum - r.total_km) < 0.3);
  assert.equal(r.walk_min, Math.round((r.total_km / 4.5) * 60));
});

test('itinerary puts outdoor sights on the driest day', () => {
  const plan = T.itinerary(center, places, [day('2026-12-10', 80), day('2026-12-11', 5)], 2);
  assert.equal(plan.length, 2);
  const dry = plan.find((d) => d.weather.date === '2026-12-11');
  assert.deepEqual(dry.stops.map((s) => s.name).sort(), ['Karanji Lake', 'Mysore Zoo']);
  assert.equal(plan.reduce((n, d) => n + d.stops.length, 0), 4);
  assert.equal(T.itinerary(center, [], [], 3).length, 3);
});

test('packing list follows the weather and trip type', () => {
  const wet = T.packingList([day('2026-12-10', 70, 33, 24)], 5, { kids: true }).map((p) => p.item);
  assert.ok(wet.includes('Umbrella or rain jacket'));
  assert.ok(wet.includes('Sunscreen, sunglasses and a cap'));
  assert.ok(wet.includes('Small laundry bag'));
  assert.ok(wet.some((i) => i.startsWith('Snacks')));
  const cold = T.packingList([day('2026-12-10', 0, 5, -2)], 1).map((p) => p.item);
  assert.ok(cold.includes('Gloves, beanie and thermal layers'));
  assert.ok(!cold.includes('Sleepwear'));
  const ids = T.packingList([day('2026-12-10', 70)], 3).map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('budget totals, per person and validation', () => {
  const b = T.tripBudget({ days: 3, travellers: 2, stayPerNight: 2000, foodPerPersonDay: 500, localTransportPerDay: 300, ticketsPerPerson: 400, extras: 600 });
  assert.equal(b.total, 4000 + 3000 + 900 + 800 + 600);
  assert.equal(b.perPerson, 4650);
  assert.equal(T.tripBudget({ days: 0, travellers: 1, stayPerNight: 1, foodPerPersonDay: 1, localTransportPerDay: 1, ticketsPerPerson: 1 }).ok, false);
  assert.equal(T.tripBudget({ days: 2, travellers: 1, stayPerNight: -1, foodPerPersonDay: 1, localTransportPerDay: 1, ticketsPerPerson: 1 }).ok, false);
});

test('countdown and calendar file', () => {
  const today = new Date(2026, 11, 10);
  assert.equal(T.daysUntil('2026-12-25', today), 15);
  assert.equal(T.daysUntil('2026-12-10', today), 0);
  assert.equal(T.daysUntil('bad', today), null);
  const ics = T.tripICS({ place: 'Mysuru, India', start: '2026-12-30', days: 3, notes: 'Palace; zoo' }, new Date(Date.UTC(2026, 11, 10)));
  assert.match(ics, /DTSTART;VALUE=DATE:20261230/);
  assert.match(ics, /DTEND;VALUE=DATE:20270102/);
  assert.match(ics, /SUMMARY:Trip to Mysuru\\, India/);
  assert.ok(ics.includes('DESCRIPTION:Palace\\; zoo'));
  assert.ok(ics.includes('\r\n'));
});

test('time difference and daylight', () => {
  const at = new Date(Date.UTC(2026, 0, 15, 12));
  assert.deepEqual(T.timeDifference('Asia/Kolkata', 'Europe/London', at), { minutes: 330, text: '5 h 30 min ahead of you' });
  assert.equal(T.timeDifference('America/New_York', 'Asia/Kolkata', at).text, '10 h 30 min behind you');
  assert.equal(T.timeDifference('UTC', 'UTC', at).text, 'Same time as you');
  assert.equal(T.timeDifference('Not/AZone', 'UTC', at), null);
  assert.deepEqual(T.daylight(day('2026-12-10', 0, 31)), { hours: 11, minutes: 30, start: '07:00', backBy: '17:30', hot: true });
  assert.equal(T.daylight({ date: 'x' }), null);
});

test('trip sheet and saved trips', () => {
  const plan = { place: { display_name: 'Mysuru, Karnataka, India' }, weather: { daily: [day('2026-12-10', 10)] } };
  const packing = T.packingList(plan.weather.daily, 2);
  const sheet = T.tripSheet(plan, { itineraryDays: T.itinerary(center, places, plan.weather.daily, 1), packing, checked: { [packing[0].id]: true },
    budget: T.tripBudget({ days: 2, travellers: 1, stayPerNight: 1500, foodPerPersonDay: 400, localTransportPerDay: 200, ticketsPerPerson: 300 }) });
  assert.match(sheet, /^TRIP: Mysuru/);
  assert.match(sheet, /Day 1 \(2026-12-10, Clear\)/);
  assert.match(sheet, /\[x\] ID \/ passport and tickets/);
  assert.match(sheet, /Total: ₹3,000/);
  let list = T.saveTrip([], { query: 'Goa', note: '' });
  list = T.saveTrip(list, { query: 'Mysuru', note: 'Dasara' });
  list = T.saveTrip(list, { query: 'goa', note: 'beach' });
  assert.deepEqual(list.map((t) => t.query), ['goa', 'Mysuru']);
});

test('browser forecast fallback matches the server shape', () => {
  const url = new URL(T.openMeteoUrl(12.3052, 76.6552));
  assert.equal(url.host, 'api.open-meteo.com');
  assert.equal(url.searchParams.get('forecast_days'), '7');
  assert.equal(url.searchParams.get('timezone'), 'auto');

  const raw = {
    timezone: 'Asia/Kolkata', utc_offset_seconds: 19800,
    current_weather: { temperature: 24.5, windspeed: 9.1, is_day: 1, weathercode: 3 },
    hourly: { precipitation_probability: [10, 35, null, 20] },
    daily: {
      time: ['2026-12-11', '2026-12-12'], weathercode: [61, 0],
      temperature_2m_max: [28, 30], temperature_2m_min: [18, 19], precipitation_probability_max: [60, 5],
      sunrise: ['2026-12-11T06:31', '2026-12-12T06:32'], sunset: ['2026-12-11T17:58', '2026-12-12T17:58'],
    },
  };
  const w = T.fromOpenMeteo(raw, new Date('2026-12-11T08:00:00Z'));
  assert.equal(w.source, 'Open-Meteo');
  assert.equal(w.local_time, 'Fri 11 Dec, 13:30');
  assert.deepEqual(w.current, { temperature: 24.5, windspeed: 9.1, is_day: true, description: 'Overcast', icon: '☁️' });
  assert.equal(w.rain_chance, 35);
  assert.equal(w.daily.length, 2);
  assert.deepEqual(w.daily[0], {
    date: '2026-12-11', max: 28, min: 18, rain_chance: 60,
    sunrise: '2026-12-11T06:31', sunset: '2026-12-11T17:58', description: 'Light rain', icon: '🌦️',
  });
  assert.equal(T.fromOpenMeteo({}), null);
  assert.equal(T.describeCode(null).description, 'Unknown');
});
