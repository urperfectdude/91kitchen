// What visitors do, where they stop, and where people want delivery. Visits aren't tied to a customer; people.js counts those.
import { all, run } from './db.js';
import { fail } from './kitchen.js';
import { peopleSince } from './people.js';

// The way to an order, in sequence. Reaching a later step counts for the earlier ones too: someone already signed in skips the code.
const STEPS = ['visit', 'add', 'cart', 'code', 'signin', 'pay', 'paid'];
const OTHER = ['plans', 'located', 'elsewhere', 'nolocation', 'unpaid', 'cancel', 'install'];
const rough = n => Math.round(n * 1000) / 1000; // about 100 metres
const inIndia = (lat, lng) => typeof lat === 'number' && typeof lng === 'number' && lat >= 6 && lat <= 38 && lng >= 68 && lng <= 98;

export function track({ visit, name, lat, lng }) {
  if (!/^[0-9a-f]{32}$/.test(visit) || ![...STEPS, ...OTHER].includes(name) || (name === 'elsewhere' && !inIndia(lat, lng))) fail(400, 'Not counted.');
  const at = name === 'elsewhere' ? [rough(lat), rough(lng)] : [null, null];
  run('INSERT INTO events (at, visit, name, lat, lng) VALUES (?, ?, ?, ?, ?)', Date.now(), visit, name, ...at);
}
export function requestArea({ place, pincode, phone = '' }) {
  const p = String(phone).replace(/\D/g, '');
  if (typeof place !== 'string' || place.trim().length < 3 || place.length > 160) fail(400, 'Write your society or building and the area it’s in.');
  if (!/^[1-9]\d{5}$/.test(pincode)) fail(400, 'Enter a 6-digit pincode.');
  if (p && !/^(0|91)?[6-9]\d{9}$/.test(p)) fail(400, 'Enter a 10-digit mobile number, or leave it empty.');
  run('INSERT INTO area_requests (created, place, pincode, phone) VALUES (?, ?, ?, ?)', Date.now(), place.trim(), pincode, p.slice(-10));
}
export const removeRequest = id => run('DELETE FROM area_requests WHERE id = ?', id).changes || fail(404, 'Request not found.');

function since(days) {
  const from = Date.now() - days * 864e5, count = {}, furthest = {};
  for (const { visit, name } of all('SELECT DISTINCT visit, name FROM events WHERE at > ?', from)) {
    count[name] = (count[name] || 0) + 1;
    furthest[visit] = Math.max(furthest[visit] ?? -1, STEPS.indexOf(name));
  }
  const far = Object.values(furthest);
  return { steps: STEPS.map((_, i) => far.filter(f => f >= i).length), other: Object.fromEntries(OTHER.map(n => [n, count[n] || 0])), people: peopleSince(days) };
}
export const insights = () => ({
  7: since(7), 30: since(30),
  // Places outside every delivery area, grouped into squares of about 1 km.
  wanted: all(`SELECT COUNT(DISTINCT visit) n, ROUND(AVG(lat), 3) lat, ROUND(AVG(lng), 3) lng, MAX(at) last FROM events
    WHERE name = 'elsewhere' GROUP BY ROUND(lat, 2), ROUND(lng, 2) ORDER BY n DESC, last DESC LIMIT 20`),
  requests: all('SELECT * FROM area_requests ORDER BY id DESC LIMIT 200'),
});
// Steps are kept 90 days. Rough places are kept a year, because demand builds up slowly.
export const forget = () => run("DELETE FROM events WHERE at < ? OR (at < ? AND name <> 'elsewhere')", Date.now() - 365 * 864e5, Date.now() - 90 * 864e5);
