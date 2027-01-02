// Push notifications, WhatsApp, and the evening menu reminder. No HTTP routes here.
import { readFileSync } from 'node:fs';
import { createECDH, createHmac, generateKeyPairSync, createPrivateKey, createCipheriv, hkdfSync, randomBytes, sign, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { one, all, run } from './db.js';
import { events } from './events.js';
import { fail, settings, dayMenu, isDirect } from './kitchen.js';
import { WIN, iso, addD, today, t12, listed, creditsText } from '../site/js/menu.js';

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
// The templates and their wording are in deploy/whatsapp-templates.json; their ids, in whatsapp-templates.json here.
const BODIES = Object.fromEntries(JSON.parse(readFileSync(new URL('../deploy/whatsapp-templates.json', import.meta.url))).templates.map(t => [t.name, t.body]));
const wording = (name, vars) => BODIES[name]?.replace(/\{\{(\w+)\}\}/g, (_, k) => vars[k] ?? '') ?? null; // what the customer reads, for the admin's list
const SIDS = { ...(config.env === 'test' && JSON.parse(process.env.WHATSAPP_TEST_SIDS || '{}')), ...JSON.parse(readFileSync(new URL('./whatsapp-templates.json', import.meta.url))), ...(config.whatsapp.template && { menu_reminder: config.whatsapp.template }) };
const MARKETING = new Set(['menu_reminder', 'menu_reminder_v2', 'cart_waiting', 'reorder', 'weekly_menu', 'win_back_v2', 'refer_neighbour']); // area_live goes only to people who asked for it
export const whatsappOn = () => !!(config.whatsapp.from && config.twilio.account && config.twilio.secret);
const twilioAuth = () => 'Basic ' + Buffer.from(`${config.twilio.key}:${config.twilio.secret}`).toString('base64');

// Which templates Meta has approved, checked hourly. Only those are ever sent.
const approved = () => JSON.parse(one("SELECT value FROM secrets WHERE name = 'wa_status'")?.value || '{}');
export async function syncTemplates() {
  if (!whatsappOn()) return;
  const last = one("SELECT value FROM secrets WHERE name = 'wa_checked'")?.value;
  if (last && Date.now() - last < 3600e3) return;
  run("INSERT INTO secrets VALUES ('wa_checked', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", String(Date.now()));
  const status = approved();
  for (const [name, sid] of Object.entries(SIDS)) {
    try {
      const r = await fetch(`${config.twilio.content}/v1/Content/${sid}/ApprovalRequests`, { headers: { authorization: twilioAuth() }, signal: AbortSignal.timeout(10e3) });
      if (r.ok) status[name] = (await r.json()).whatsapp?.status || 'unsubmitted';
    } catch (e) { console.error('Template check failed:', name, e.message); }
  }
  run("INSERT INTO secrets VALUES ('wa_status', ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value", JSON.stringify(status));
}
export const templates = () => { const st = approved(); return Object.keys(SIDS).map(name => ({ name, status: st[name] || 'unknown', marketing: MARKETING.has(name) || name === 'area_live',
  sent: one('SELECT COUNT(*) n FROM wa_log WHERE template = ? AND ok = 1 AND at > ?', name, Date.now() - 7 * 864e5).n })); };
const canSend = name => whatsappOn() && approved()[name] === 'approved';

const firstName = u => (u?.name || '').trim().split(/\s+/)[0] || 'there';
const marketedToday = userId => !!one('SELECT 1 FROM wa_log WHERE user_id = ? AND ok = 1 AND at > ? AND template IN (' + [...MARKETING].map(() => '?').join() + ')',
  userId, new Date(iso(today()) + 'T00:00').getTime(), ...MARKETING);
// Sends a template. For a customer it checks what they agreed to, and allows one marketing message a day.
async function wa(name, to, vars) {
  if (!canSend(name)) return false;
  const u = typeof to === 'object' ? to : null, phone = u ? u.phone : to;
  if (u && (MARKETING.has(name) ? !u.whatsapp || marketedToday(u.id) : !u.wa_orders)) return false;
  const t = config.twilio;
  let ok = false, sid = null;
  try {
    const r = await fetch(`${t.api}/2010-04-01/Accounts/${t.account}/Messages.json`, {
      method: 'POST', signal: AbortSignal.timeout(10e3), headers: { authorization: twilioAuth() },
      body: new URLSearchParams({ From: `whatsapp:${config.whatsapp.from}`, To: `whatsapp:+91${phone}`, ContentSid: SIDS[name], ContentVariables: JSON.stringify(Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, String(v)]))),
        ...((config.secureCookies || config.env === 'test') && { StatusCallback: config.site + '/api/twilio-status' }) }), // Twilio can't reach a local address
    });
    ok = r.ok;
    const d = await r.json().catch(() => ({}));
    if (ok) sid = d.sid ?? null; else console.error('WhatsApp failed:', name, r.status, d.code ?? ''); // Twilio's message can contain the number
  } catch (e) { console.error('WhatsApp failed:', name, e.message); }
  run('INSERT INTO wa_log (user_id, phone, template, at, ok, text, sid, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', u?.id ?? null, phone, name, Date.now(), +ok, wording(name, vars), sid, ok ? 'sent' : 'failed');
  return ok;
}

export function setWhatsapp(userId, { on, orders, freq } = {}) {
  if (on !== undefined && typeof on !== 'boolean' || orders !== undefined && typeof orders !== 'boolean' || freq !== undefined && !['daily', 'weekly'].includes(freq)) fail(400, 'Bad request.');
  if ((on || orders) && !whatsappOn()) fail(409, 'WhatsApp messages aren’t switched on yet.');
  // When they agreed, as WhatsApp asks.
  if (on !== undefined) run('UPDATE users SET whatsapp = ? WHERE id = ?', on ? Date.now() : null, userId);
  if (orders !== undefined) run('UPDATE users SET wa_orders = ? WHERE id = ?', orders ? Date.now() : null, userId);
  if (freq) run('UPDATE users SET wa_freq = ? WHERE id = ?', freq, userId);
}

// Twilio says how a message is doing. Its notices can arrive out of order, so a message never goes back a step.
const STAGES = { delivered: ['sent'], read: ['sent', 'delivered'], failed: ['sent'] };
export function messageStatus({ MessageSid, MessageStatus }) {
  const to = MessageStatus === 'undelivered' ? 'failed' : MessageStatus;
  if (MessageSid && Object.hasOwn(STAGES, to)) run(`UPDATE wa_log SET status = ? WHERE sid = ? AND status IN (${STAGES[to].map(() => '?').join()})`, to, MessageSid, ...STAGES[to]);
}

// Twilio signs each incoming message with the account's auth token.
export function inboundOk(url, params, signature) {
  if (!config.twilio.secret || typeof signature !== 'string') return false;
  const data = url + Object.keys(params).sort().map(k => k + params[k]).join('');
  const want = createHmac('sha1', config.twilio.secret).update(data).digest(), got = Buffer.from(signature, 'base64');
  return got.length === want.length && timingSafeEqual(got, want);
}
// STOP ends every message, START brings back both kinds, a number from 1 to 5 rates their last breakfast, and what they
// write in the day after that is their comment on it. Every message is kept for the admin to read.
export function inbound(params) {
  const phone = /^whatsapp:\+91([6-9]\d{9})$/.exec(params.From || '')?.[1], word = String(params.Body || '').trim().toUpperCase();
  if (!phone) return '';
  const u = one('SELECT * FROM users WHERE phone = ?', phone), text = String(params.Body || '').trim().slice(0, 2000);
  run("INSERT OR IGNORE INTO wa_log (user_id, phone, template, at, ok, text, sid, status) VALUES (?, ?, 'reply', ?, 1, ?, ?, 'received')",
    u?.id ?? null, phone, Date.now(), text || (+params.NumMedia ? 'Sent a photo or a voice note' : ''), params.MessageSid || null);
  if (['STOP', 'UNSUBSCRIBE', 'CANCEL', 'BAND'].includes(word)) {
    run('UPDATE users SET whatsapp = NULL, wa_orders = NULL WHERE phone = ?', phone);
    run('UPDATE area_requests SET told = ? WHERE phone = ? AND told IS NULL', Date.now(), phone);
    return 'You won’t get WhatsApp messages from 91kitchen any more. To turn them on again, open Account in the app.';
  }
  if (['START', 'SUBSCRIBE'].includes(word) && u) {
    run('UPDATE users SET whatsapp = ?, wa_orders = ? WHERE phone = ?', Date.now(), Date.now(), phone);
    return 'You’ll get updates on your orders, and tomorrow’s menu in the evening. Reply STOP to turn them off.';
  }
  if (/^[1-5]$/.test(word) && u) {
    const o = one("SELECT id FROM orders WHERE user_id = ? AND status = 'delivered' AND rating IS NULL AND date >= ? ORDER BY date DESC, id DESC LIMIT 1", u.id, iso(addD(today(), -3)));
    if (o) {
      run("UPDATE orders SET rating = ?, rated = ?, rated_by = 'whatsapp' WHERE id = ?", +word, Date.now(), o.id);
      return +word >= 4 ? 'Thank you! We’ll tell the chef. To add a comment, reply here.' : 'Thank you for telling us. The chef will see it, and we’ll do better. To tell us more, reply here.';
    }
  }
  if (u && text && !/^\d+$/.test(text) && !['START', 'SUBSCRIBE'].includes(word)) {
    const o = one("SELECT id FROM orders WHERE user_id = ? AND rated_by = 'whatsapp' AND rated > ? AND review IS NULL ORDER BY rated DESC LIMIT 1", u.id, Date.now() - 864e5);
    if (o) {
      run('UPDATE orders SET review = ? WHERE id = ?', text.slice(0, 500), o.id);
      return 'Thank you. We’ve added that to your review. For help with an order, write to ' + config.contactEmail + '.';
    }
  }
  return 'This number sends updates from 91kitchen. For help, write to ' + config.contactEmail + '. Reply STOP to turn messages off.';
}

// ---- order updates: to the customer's browsers, and on WhatsApp
// Orders paid for before meal credits existed are refunded; the rest come back as credits.
const asCredit = o => !!one('SELECT credit FROM payments WHERE id = ?', o.payment_id).credit;
const gaveBack = o => asCredit(o) ? `We’ve added ${creditsText(o.qty)} to your account.` : `₹${o.amount} is on its way back to you.`;
const UPDATES = {
  accepted: o => ['Chef has your order', `${o.dish_name || 'Your breakfast'} is confirmed for ${dayName(o.date)}.`],
  out: o => ['On the way', `${o.dish_name || 'Your breakfast'} is out for delivery.`],
  delivered: o => ['Delivered', 'Enjoy your breakfast!'],
  declined: o => ['Order declined', `Chef couldn’t take ${o.dish_name || 'this order'}. ${gaveBack(o)}`],
};
const dayName = d => d === iso(addD(today(), 1)) ? 'tomorrow' : d === iso(today()) ? 'today' : new Date(d + 'T00:00').toLocaleDateString('en-IN', { weekday: 'long' });
const longDay = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }); // Thursday 24 Dec
const where = o => o.address.split(', ').slice(0, 3).join(', ');
const dishOfOrder = o => o.dish_name || (o.dish && dayMenu(o.date).find(d => d.id === o.dish)?.n) || 'breakfast';
// Long menus are cut short, to fit in a message.
const orNames = l => listed(l.length > 4 ? [...l.slice(0, 3), `${l.length - 3} more`] : l).replace(/ and ([^,]+)$/, ' or $1');
const cutText = () => t12(settings().cut.breakfast).replace(':00', '');
const quietly = p => p.catch(e => console.error('Notification failed:', e.message));

export function orderUpdate(id) {
  const o = one('SELECT * FROM orders WHERE id = ?', id), f = o && UPDATES[o.status];
  if (!f || o.status === 'declined' && isDirect(o)) return; // the chef tells their own customer, and there's no credit to mention
  const [title, body] = f(o), u = one('SELECT * FROM users WHERE id = ?', o.user_id);
  quietly(pushTo(o.user_id, { title, body, url: '/app/?tab=orders', tag: 'order-' + o.id }));
  const dish = dishOfOrder(o);
  if (o.status === 'out') quietly(wa('out_for_delivery', u, { 1: firstName(u), 2: dish, 3: where(o) || 'your address' }));
  if (o.status === 'declined') quietly(wa(asCredit(o) ? 'order_declined_credit' : 'order_declined', u, { 1: firstName(u), 2: dish, 3: longDay(o.date), 4: asCredit(o) ? creditsText(o.qty) : o.amount }));
  if (o.status === 'delivered') quietly((async () => {
    await wa('delivered_rate', u, { 1: dish, 2: firstName(u) });
    // After their third breakfast, once.
    const n = one("SELECT COUNT(*) n FROM orders WHERE user_id = ? AND status = 'delivered'", u.id).n;
    if (n === 3 && !one("SELECT 1 FROM wa_log WHERE user_id = ? AND template = 'refer_neighbour'", u.id))
      await wa('refer_neighbour', u, { 1: firstName(u), 2: n, 3: one('SELECT name FROM areas WHERE id = ?', u.area_id)?.name || 'your society' });
  })());
}

events.on('paid', paymentId => quietly((async () => {
  const p = one('SELECT * FROM payments WHERE id = ?', paymentId), u = one('SELECT * FROM users WHERE id = ?', p.user_id);
  const orders = all('SELECT * FROM orders WHERE payment_id = ? ORDER BY date, id', paymentId);
  if (!orders.length) return;
  const plan = orders[0].plan_id, dates = [...new Set(orders.map(o => o.date))];
  const what = plan ? `${orders.length} breakfasts on your plan` : listed(orders.map(o => `${dishOfOrder(o)}${o.qty > 1 ? ` ×${o.qty}` : ''}`));
  const when = plan || dates.length > 1 ? `${dates.length} days from ${longDay(dates[0])}` : longDay(dates[0]);
  await wa('order_confirmed_v2', u, { 1: firstName(u), 2: what, 3: when, 4: WIN.breakfast, 5: where(orders[0]), 6: '91K-' + orders[0].id + (orders.length > 1 ? ` and ${orders.length - 1} more` : '') });
})()));
events.on('refunded', refundId => quietly((async () => {
  const r = one('SELECT * FROM refunds WHERE id = ?', refundId), p = one('SELECT * FROM payments WHERE id = ?', r.payment_id), u = one('SELECT * FROM users WHERE id = ?', p.user_id);
  await wa('refund_done', u, { 1: firstName(u), 2: r.amount, 3: r.order_id ? '91K-' + r.order_id : 'payment ' + p.id.slice(0, 8) });
})()));
events.on('menuChanged', ids => quietly((async () => {
  for (const id of ids) {
    const o = one('SELECT * FROM orders WHERE id = ?', id); if (isDirect(o)) continue;
    const u = one('SELECT * FROM users WHERE id = ?', o.user_id);
    quietly(pushTo(o.user_id, { title: 'Menu changed', body: `${dishOfOrder(o)} isn’t on ${dayName(o.date)}’s menu any more. ${gaveBack(o)}`, url: `/app/?date=${o.date}`, tag: 'order-' + o.id }));
    await wa(asCredit(o) ? 'menu_changed_credit' : 'menu_changed', u, { 1: firstName(u), 2: dishOfOrder(o), 3: longDay(o.date), 4: asCredit(o) ? creditsText(o.qty) : o.amount, 5: o.date });
  }
})()));
events.on('planDishMoved', ids => {
  for (const id of ids) {
    const o = one('SELECT * FROM orders WHERE id = ?', id);
    quietly(pushTo(o.user_id, { title: 'Your plan breakfast changed', body: `The chef changed ${dayName(o.date)}’s menu, so you’ll get ${o.dish_name}. You can pick another dish in Orders.`, url: '/app/?tab=orders', tag: 'order-' + o.id }));
  }
});
// A delivery area switched on: tell the people who asked for one at that pincode and left their number.
events.on('areaOn', areaId => quietly((async () => {
  const a = one('SELECT * FROM areas WHERE id = ?', areaId);
  for (const r of all("SELECT * FROM area_requests WHERE pincode = ? AND phone <> '' AND told IS NULL", a.pincode)) {
    run('UPDATE area_requests SET told = ? WHERE id = ?', Date.now(), r.id); // first, so it's never sent twice
    await wa('area_live', r.phone, { 1: a.name, 2: cutText() });
  }
})()));

// ---- once-a-day messages. Each runs once per date, from its time until the cutoff (or the end of the day).
async function once(key, date, fn) {
  if (one('SELECT value FROM secrets WHERE name = ?', key)?.value === date) return 0;
  run('INSERT INTO secrets VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET value = excluded.value', key, date); // first, so a crash can't send twice
  return fn();
}
export async function daily(now = new Date()) {
  await syncTemplates();
  const hm = now.toTimeString().slice(0, 5), t = iso(today());
  let n = 0;
  if (hm >= '10:00') n += await once('plans_checked', t, plansEnding);
  if (hm >= '11:00' && hm < '20:00') n += await once('winback_checked', t, winBack);
  n += await remind(now);
  return n;
}

// Plans with two breakfasts left.
async function plansEnding() {
  let n = 0;
  for (const p of all("SELECT * FROM plans WHERE status = 'active' AND reminded IS NULL")) {
    const left = all("SELECT date FROM orders WHERE plan_id = ? AND date > ? AND status NOT IN ('cancelled','declined') ORDER BY date", p.id, iso(today()));
    if (left.length !== 2) continue;
    run('UPDATE plans SET reminded = ? WHERE id = ?', Date.now(), p.id);
    const u = one('SELECT * FROM users WHERE id = ?', p.user_id);
    n += +await wa('plan_ending_v2', u, { 1: firstName(u), 2: left.length, 3: longDay(left.at(-1).date) });
  }
  return n;
}
// People who haven't ordered for 10 days, when there's a new dish to tell them about. At most once a month each.
async function winBack() {
  const fresh = all('SELECT name FROM dishes WHERE active = 1 AND created > ?', Date.now() - 14 * 864e5).map(d => d.name);
  if (!fresh.length) return 0;
  let n = 0;
  const people = all(`SELECT * FROM users u WHERE whatsapp IS NOT NULL
    AND (SELECT MAX(date) FROM orders o WHERE o.user_id = u.id AND o.status = 'delivered') <= ?
    AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id AND o.date > ? AND o.status NOT IN ('cancelled','declined'))
    AND NOT EXISTS (SELECT 1 FROM wa_log w WHERE w.user_id = u.id AND w.template IN ('win_back', 'win_back_v2') AND w.at > ?)`, iso(addD(today(), -10)), iso(addD(today(), -10)), Date.now() - 30 * 864e5);
  for (const u of people) n += +await wa('win_back_v2', u, { 1: firstName(u), 2: listed(fresh) });
  return n;
}

// The evening message about tomorrow, to everyone who hasn't ordered for it yet. One of: what's still in their
// cart, a dish they liked that's back, the week's menu on Sundays for those who chose weekly, or tomorrow's menu.
export async function remind(now = new Date()) {
  const set = settings(), date = iso(addD(today(), 1)), hm = now.toTimeString().slice(0, 5);
  if (hm < config.remindAt || hm >= set.cut.breakfast || set.paused) return 0;
  if (one('SELECT 1 FROM plates WHERE date = ? AND slot = ? AND closed = 1', date, 'breakfast')) return 0;
  return once('reminded', date, async () => {
    const menu = dayMenu(date, set);
    if (!menu.length) return 0;
    const names = orNames(menu.map(d => d.n)), ids = menu.map(d => d.id), cut = t12(set.cut.breakfast).replace(':00', '');
    const sunday = now.getDay() === 0;
    const people = all(`SELECT * FROM users u WHERE NOT EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id AND o.date = ? AND o.status NOT IN ('cancelled','declined'))`, date);
    let n = 0;
    for (const u of people) {
      const subs = all('SELECT * FROM push_subs WHERE user_id = ?', u.id);
      for (const s of subs) await push(s, { title: 'Tomorrow’s breakfast', body: `${names}. Order by ${cut} tonight.`, url: '/app/', tag: 'menu-' + date, ttl: 3600 });
      n += subs.length ? 1 : 0;
      if (!u.whatsapp) continue;
      const cart = (JSON.parse(u.cart || '[]')).map(c => c.key?.split('|')).filter(k => k?.[0] === date && ids.includes(k[2])).map(k => k[2]);
      const liked = one(`SELECT dish, dish_name FROM orders WHERE user_id = ? AND status = 'delivered' AND dish IN (${ids.map(() => '?').join()}) AND (rating IS NULL OR rating >= 4)
        ORDER BY rating DESC, date DESC LIMIT 1`, u.id, ...ids);
      let sent = false;
      if (cart.length) sent = await wa('cart_waiting', u, { 1: firstName(u), 2: listed([...new Set(cart)].map(id => menu.find(d => d.id === id).n)), 3: cut, 4: [...new Set(cart)].join(',') });
      if (!sent && u.wa_freq === 'weekly') {
        if (sunday) sent = await wa('weekly_menu', u, { 1: firstName(u), 2: chefName(), 3: weekText(set), 4: cut });
        if (!subs.length && sent) n++;
        continue;
      }
      if (!sent && liked) sent = await wa('reorder', u, { 1: firstName(u), 2: liked.dish_name || menu.find(d => d.id === liked.dish).n, 3: liked.dish });
      if (!sent) sent = await wa('menu_reminder_v2', u, { 1: firstName(u), 2: names, 3: cut, 4: ids.join(',') }) || await wa('menu_reminder', u, { 1: firstName(u), 2: names, 3: cut });
      if (!subs.length && sent) n++;
    }
    return n;
  });
}
const chefName = () => (one('SELECT name FROM chefs WHERE active = 1 ORDER BY id') || one('SELECT name FROM chefs ORDER BY id'))?.name.split(' ')[0] || '91kitchen';
const weekText = set => Array.from({ length: 7 }, (_, i) => iso(addD(today(), i + 1))).map(d => `${new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'short' })} ${orNames(dayMenu(d, set).map(x => x.n)) || 'closed'}`).join(' · ');
