// Push notifications, WhatsApp, and the evening menu reminder. No HTTP routes here.
import { createECDH, createHmac, generateKeyPairSync, createPrivateKey, createCipheriv, hkdfSync, randomBytes, sign, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { one, all, run } from './db.js';
import { fail, settings, dayMenu } from './kitchen.js';
import { iso, addD, today, t12, listed } from '../site/js/menu.js';

const b64u = b => Buffer.from(b).toString('base64url');

// ---- Web Push (RFC 8291 encryption, RFC 8292 VAPID). The key pair is made once and kept out of the shared settings.
function vapid() {
  const row = one("SELECT value FROM secrets WHERE name = 'vapid'");
  if (row) return JSON.parse(row.value);
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' }), jwk = privateKey.export({ format: 'jwk' });
  const keys = { jwk, pub: b64u(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, 'base64url'), Buffer.from(jwk.y, 'base64url')])) };
  run("INSERT OR IGNORE INTO secrets VALUES ('vapid', ?)", JSON.stringify(keys));
  return JSON.parse(one("SELECT value FROM secrets WHERE name = 'vapid'").value); // another process may have won
}
export const pushKey = () => vapid().pub;

// Only the browsers' own push services, so a subscription can't make us call anywhere else.
const PUSH_HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[\w-]+\.notify\.windows\.com|[\w-]+\.push\.apple\.com)$/;
const pushUrlOk = u => { try { const x = new URL(u); return config.pushTestHost ? x.host === config.pushTestHost : x.protocol === 'https:' && PUSH_HOSTS.test(x.hostname); } catch { return false; } };

export function subscribe(userId, { endpoint, keys } = {}) {
  const p256dh = Buffer.from(String(keys?.p256dh ?? ''), 'base64url'), auth = Buffer.from(String(keys?.auth ?? ''), 'base64url');
  if (typeof endpoint !== 'string' || endpoint.length > 1000 || !pushUrlOk(endpoint) || p256dh.length !== 65 || p256dh[0] !== 4 || auth.length !== 16) fail(400, 'This browser’s notification details aren’t valid.');
  if (one('SELECT COUNT(*) n FROM push_subs WHERE user_id = ?', userId).n >= 10) run('DELETE FROM push_subs WHERE endpoint = (SELECT endpoint FROM push_subs WHERE user_id = ? ORDER BY created LIMIT 1)', userId);
  run('INSERT INTO push_subs (endpoint, user_id, p256dh, auth, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth',
    endpoint, userId, b64u(p256dh), b64u(auth), Date.now());
}
export const unsubscribe = (userId, endpoint) => run('DELETE FROM push_subs WHERE endpoint = ? AND user_id = ?', String(endpoint), userId);

export function encrypt(payload, p256dh, auth, salt = randomBytes(16)) {
  const server = createECDH('prime256v1'); server.generateKeys(); // a new key for every message
  const ua = Buffer.from(p256dh, 'base64url'), as = server.getPublicKey();
  const ikm = Buffer.from(hkdfSync('sha256', server.computeSecret(ua), Buffer.from(auth, 'base64url'), Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32));
  const cek = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const c = createCipheriv('aes-128-gcm', cek, nonce), body = Buffer.concat([c.update(Buffer.concat([Buffer.from(payload), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const head = Buffer.alloc(21); salt.copy(head); head.writeUInt32BE(4096, 16); head[20] = as.length;
  return Buffer.concat([head, as, body]);
}
function vapidHeader(endpoint) {
  const { jwk, pub } = vapid(), u = new URL(endpoint);
  const data = `${b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))}.${b64u(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: `mailto:${config.contactEmail}` }))}`;
  const sig = sign('sha256', Buffer.from(data), { key: createPrivateKey({ key: jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${data}.${b64u(sig)}, k=${pub}`;
}
async function push(sub, { ttl, ...msg }) {
  try {
    const r = await fetch(sub.endpoint, { method: 'POST', signal: AbortSignal.timeout(10e3), body: encrypt(JSON.stringify(msg), sub.p256dh, sub.auth),
      headers: { authorization: vapidHeader(sub.endpoint), 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: String(ttl ?? 12 * 3600), urgency: 'normal' } });
    if ([404, 410].includes(r.status)) return void run('DELETE FROM push_subs WHERE endpoint = ?', sub.endpoint); // the browser unsubscribed
    if (!r.ok) console.error('Push failed:', r.status, new URL(sub.endpoint).hostname);
  } catch (e) { console.error('Push failed:', e.message); }
}
export const pushTo = (userId, msg) => Promise.all(all('SELECT * FROM push_subs WHERE user_id = ?', userId).map(s => push(s, msg)));

// ---- WhatsApp through Twilio. Business-started messages must use a template Meta has approved.
export const whatsappOn = () => !!(config.whatsapp.from && config.whatsapp.template && config.twilio.account && config.twilio.secret);
async function whatsapp(phone, vars) {
  const t = config.twilio;
  try {
    const r = await fetch(`${t.api}/2010-04-01/Accounts/${t.account}/Messages.json`, {
      method: 'POST', signal: AbortSignal.timeout(10e3),
      headers: { authorization: 'Basic ' + Buffer.from(`${t.key}:${t.secret}`).toString('base64') },
      body: new URLSearchParams({ From: `whatsapp:${config.whatsapp.from}`, To: `whatsapp:+91${phone}`, ContentSid: config.whatsapp.template, ContentVariables: JSON.stringify(vars) }),
    });
    if (!r.ok) console.error('WhatsApp failed:', r.status, (await r.json().catch(() => ({}))).code ?? ''); // Twilio's message can contain the number
  } catch (e) { console.error('WhatsApp failed:', e.message); }
}
export function setWhatsapp(userId, on) {
  if (typeof on !== 'boolean') fail(400, 'Bad request.');
  if (on && !whatsappOn()) fail(409, 'WhatsApp messages aren’t switched on yet.');
  run('UPDATE users SET whatsapp = ? WHERE id = ?', on ? Date.now() : null, userId); // when they agreed, as WhatsApp asks
}

// Twilio signs each incoming message with the account's auth token. A reply of STOP ends the reminders.
export function inboundOk(url, params, signature) {
  if (!config.twilio.secret || typeof signature !== 'string') return false;
  const data = url + Object.keys(params).sort().map(k => k + params[k]).join('');
  const want = createHmac('sha1', config.twilio.secret).update(data).digest(), got = Buffer.from(signature, 'base64');
  return got.length === want.length && timingSafeEqual(got, want);
}
export function inbound(params) {
  const phone = /^whatsapp:\+91([6-9]\d{9})$/.exec(params.From || '')?.[1], word = String(params.Body || '').trim().toUpperCase();
  if (!phone) return '';
  if (['STOP', 'UNSUBSCRIBE', 'CANCEL', 'BAND'].includes(word)) {
    run('UPDATE users SET whatsapp = NULL WHERE phone = ?', phone);
    return 'You won’t get menu messages from 91kitchen any more. To turn them on again, open Account in the app.';
  }
  if (['START', 'SUBSCRIBE'].includes(word) && one('SELECT 1 FROM users WHERE phone = ?', phone)) {
    run('UPDATE users SET whatsapp = ? WHERE phone = ?', Date.now(), phone);
    return 'You’ll get tomorrow’s menu at 7 PM. Reply STOP to turn it off.';
  }
  return 'This number sends menu reminders only. For help, write to ' + config.contactEmail + '. Reply STOP to turn reminders off.';
}

// ---- order updates, to the customer's browsers
const UPDATES = {
  accepted: o => ['Chef has your order', `${o.dish_name || 'Your breakfast'} is confirmed for ${dayName(o.date)}.`],
  out: o => ['On the way', `${o.dish_name || 'Your breakfast'} is out for delivery.`],
  delivered: o => ['Delivered', 'Enjoy your breakfast!'],
  declined: o => ['Order declined', `Chef couldn’t take ${o.dish_name || 'this order'}. ₹${o.amount} is on its way back to you.`],
};
const dayName = d => d === iso(addD(today(), 1)) ? 'tomorrow' : d === iso(today()) ? 'today' : new Date(d + 'T00:00').toLocaleDateString('en-IN', { weekday: 'long' });
export function orderUpdate(id) {
  const o = one('SELECT * FROM orders WHERE id = ?', id), f = o && UPDATES[o.status];
  if (f) { const [title, body] = f(o); pushTo(o.user_id, { title, body, url: '/app/?tab=orders', tag: 'order-' + o.id }).catch(() => {}); }
}

// ---- the evening reminder: once a day, between REMIND_AT and the cutoff, about the next day's menu
export async function remind(now = new Date()) {
  const set = settings(), date = iso(addD(today(), 1)), hm = now.toTimeString().slice(0, 5);
  if (hm < config.remindAt || hm >= set.cut.breakfast || set.paused) return 0;
  if (one('SELECT 1 FROM plates WHERE date = ? AND slot = ? AND closed = 1', date, 'breakfast')) return 0;
  const sent = one("SELECT value FROM secrets WHERE name = 'reminded'")?.value;
  if (sent === date) return 0;
  run("INSERT INTO secrets VALUES ('reminded', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", date); // first, so a crash can't send twice
  const dishes = dayMenu(date, set).map(d => d.n);
  if (!dishes.length) return 0;
  const menu = listed(dishes).replace(/ and ([^,]+)$/, ' or $1'), cut = t12(set.cut.breakfast).replace(':00', '');
  // Only people who haven't already ordered for tomorrow.
  const people = all(`SELECT id, name, phone, whatsapp FROM users u WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id AND o.date = ? AND o.status NOT IN ('cancelled','declined'))`, date);
  let n = 0;
  for (const u of people) {
    const subs = all('SELECT * FROM push_subs WHERE user_id = ?', u.id);
    for (const s of subs) await push(s, { title: 'Tomorrow’s breakfast', body: `${menu}. Order by ${cut} tonight.`, url: '/app/', tag: 'menu-' + date, ttl: 3600 });
    if (u.whatsapp && whatsappOn()) await whatsapp(u.phone, { 1: u.name.trim().split(' ')[0] || 'there', 2: menu, 3: cut });
    if (subs.length || (u.whatsapp && whatsappOn())) n++;
  }
  return n;
}
