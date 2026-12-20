// Where we deliver. The server copies this into the database once; after that the database is the source.
// Positions come from each place's Google Maps entry. Admins can add, change and remove locations in the admin panel.
export const AREAS = [{
  id: 1, name: 'Balaji Symphony', address: 'Panvel-Matheran Road, New Panvel East', pincode: '410206',
  lat: 19.0027963, lng: 73.1334956, radius: 500, map: 'https://maps.app.goo.gl/v4FrwqppLgndrUUt8',
}, {
  id: 2, name: 'Readitorium Panvel', address: 'Road No. 5, New Panvel', pincode: '410206',
  lat: 18.9981405, lng: 73.1257165, radius: 150, map: 'https://maps.app.goo.gl/uDutzyqiCdyX2Vpy5',
}];

// Name and position from a full Google Maps address. The "@lat,lng" part is only where the map was
// scrolled to, sometimes kilometres away, so it is never used.
export function readPlace(url) {
  const p = /!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/.exec(url), n = /\/maps\/place\/([^/@?]+)/.exec(url);
  if (!p) return null;
  let name = '';
  try { name = decodeURIComponent((n?.[1] || '').replaceAll('+', ' ')); } catch { /* leave it empty */ }
  return { name, lat: +p[1], lng: +p[2] };
}

export function metres(a, b) {
  const rad = d => d * Math.PI / 180, s = x => Math.sin(x / 2) ** 2;
  const h = s(rad(b.lat - a.lat)) + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * s(rad(b.lng - a.lng));
  return 12742e3 * Math.asin(Math.sqrt(h));
}

// The closest area to a GPS fix, and whether the fix is inside it. Phones are often off by tens of metres
// indoors, so the reported accuracy counts in the customer's favour, up to 300 m.
export function nearest(areas, here) {
  const best = areas.map(area => ({ area, away: metres(area, here) })).sort((a, b) => a.away - b.away)[0];
  return best && { ...best, inside: best.away <= best.area.radius + Math.min(here.accuracy || 0, 300) };
}
