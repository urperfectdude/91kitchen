// Where we deliver. The server copies this into the database once; after that the database is the source.
// The centre is the middle of the society's buildings as listed on MyGate and Housiey. Admins can correct it on site.
export const AREAS = [{
  id: 1, name: 'Balaji Symphony', address: 'Panvel-Matheran Road, New Panvel East', pincode: '410206',
  lat: 19.0024, lng: 73.1336, radius: 500, map: 'https://maps.app.goo.gl/v4FrwqppLgndrUUt8',
}];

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
