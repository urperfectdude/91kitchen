import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { resolve, extname, sep } from 'node:path';
import { config } from './config.js';
import { db, one, all, run, backup } from './db.js';
import { requestCode, verifyCode, userOf, logout, limit, sweep, onAdmin, onChef, sessionCookie, carryOver, setChefLogin, passwordLogin } from './auth.js';
import { Oops, fail, HOLD, setSetting, saveCart, saveChefPlan, changeDish, quoteCart, quotePlan, settle, cancelOrder, cancelPlan, creditsOf, paidMeals, saveAdmin, moveOrder, acceptAll, chefOrder, rateOrder, savePlate, saveChef, saveOwnProfile, saveDish, showDish, recordPlanDishes, areaOf, saveArea, placeFrom, stateFor } from './kitchen.js';
import { track, requestArea, removeRequest, insights, forget } from './insights.js';
import { customers, oneCustomer, messages, reviews } from './people.js';
import { menuParts, fillParts } from '../site/js/cards.js';
import { pushKey, subscribe, unsubscribe, setWhatsapp, whatsappOn, inboundOk, inbound, messageStatus, orderUpdate, daily, syncTemplates, templates } from './notify.js';
import { createProviderOrder, providerOrderPaid, webhookSignatureOk, createRazorpayOrder, razorpaySignatureOk, razorpayWebhookOk, processRefunds } from './payments.js';

const STATIC = resolve(process.env.STATIC_DIR || 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8' };

const signedIn = c => c.user || fail(401, 'Sign in first.');
const staff = c => signedIn(c).role === 'chef' ? c.user : fail(403, 'Only the kitchen can do that.');
const admin = c => signedIn(c).role === 'admin' ? c.user : fail(403, 'Only an admin can do that.');
const orderId = c => +(/^91K-(\d{1,12})$/.exec(c.body.id)?.[1] ?? fail(400, 'Which order?'));
const BOTH = ['GET state', 'POST login/code', 'POST login/verify', 'POST logout']; // everything else belongs to the shop or to the admin panel, never both
const refunds = () => void processRefunds().catch(e => console.error(e));

function savePhoto(url) {
  const bytes = Buffer.from(/^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(url)?.[1] || '', 'base64');
  if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8) fail(400, 'Add a photo of the dish.');
  const id = createHash('sha256').update(bytes).digest('hex').slice(0, 32);
  run('INSERT OR IGNORE INTO photos VALUES (?, ?, ?)', id, 'image/jpeg', bytes);
  return `api/photos/${id}`;
}

// Every route answers with the caller's fresh state, so the screen always shows what the server holds.
const API = {
  'GET state': () => {},
  'POST login/code': async c => { await requestCode(c.body.phone, c.ip, onAdmin(c.req)); return { sent: true }; },
  'POST login/verify': async c => { c.cookie = [sessionCookie(c.req, await verifyCode(c.body.phone, c.body.code, c.ip, onAdmin(c.req)))]; c.req.headers.cookie = c.cookie[0].split(';')[0]; },
  // A chef's ID and password, on the shop and the chef console. The admin panel signs in by SMS only.
  'POST login/password': c => { c.cookie = [sessionCookie(c.req, passwordLogin(c.body.login, c.body.password, c.ip))]; c.req.headers.cookie = c.cookie[0].split(';')[0]; },
  'POST logout': c => { c.cookie = logout(c.req); c.req.headers.cookie = ''; },
  'POST profile': c => {
    const u = signedIn(c), { name = u.name, line = u.address, area = u.area_id } = c.body;
    if (![name, line].every(v => typeof v === 'string') || name.length > 60 || line.length > 300 || (area !== null && area !== u.area_id && !areaOf(area))) fail(400, 'Check your name and address.');
    run('UPDATE users SET name = ?, address = ?, area_id = ? WHERE id = ?', name.trim(), line.trim(), area, u.id);
  },

  'POST push': c => subscribe(signedIn(c).id, c.body),
  'POST push/off': c => unsubscribe(signedIn(c).id, c.body.endpoint),
  'POST whatsapp': c => setWhatsapp(signedIn(c).id, c.body),
  'POST cart': c => saveCart(signedIn(c).id, c.body.items),
  ...(config.env === 'test' && { 'POST test/daily': async c => { run("DELETE FROM secrets WHERE name IN ('reminded','plans_checked','winback_checked','wa_checked')"); c.result = await daily(new Date(c.body.at)); } }),

  'POST area-request': c => { limit(`area:${c.ip}`, 10, 3600e3); requestArea(c.body); },

  'POST checkout': async c => {
    const u = signedIn(c), b = c.body;
    limit(`checkout:${u.id}`, 30, 3600e3);
    const area = areaOf(u.area_id);
    if (!u.address || !area) fail(409, 'Choose a delivery location and add where you are in it.');
    const p = { id: randomUUID().replaceAll('-', '') };
    db.transaction(() => {
      // A new checkout replaces this person's unfinished one, so it doesn't hold plates twice.
      run("UPDATE payments SET status = 'expired' WHERE user_id = ? AND status = 'created'", u.id);
      const q = b.plan ? quotePlan(b.plan) : quoteCart(b.items, b.credits, creditsOf(u.id));
      if (q.amount !== b.expected) fail(409, 'A price has changed. Check the new total and pay again.');
      p.amount = q.amount;
      // Paid with credits alone: nothing goes to the payment company, and the row holds what the meals are worth (it can't be 0).
      run("INSERT INTO payments (id, user_id, provider, amount, credit, status, method, basket, created) VALUES (?, ?, ?, ?, 1, 'created', ?, ?, ?)",
        p.id, u.id, p.amount ? config.payments : 'credit', p.amount || q.value, p.amount ? 'Online' : 'Meal credits', JSON.stringify({ ...q, address: `${u.address}, ${area.name}, ${area.address}`, pincode: area.pincode }), Date.now());
    }).immediate();
    if (!p.amount) { c.result = settle(p.id, `credit_${p.id}`); return { payment: p.id, amount: 0 }; }
    if (config.payments === 'simulated') return { payment: p.id, amount: p.amount };
    const rz = config.payments === 'razorpay';
    if (!rz) run('UPDATE payments SET provider_order = id WHERE id = ?', p.id);
    try {
      if (rz) run('UPDATE payments SET provider_order = ? WHERE id = ?', p.order = await createRazorpayOrder(p), p.id);
      else p.session = await createProviderOrder(p, u);
    } catch (e) {
      console.error(e.message);
      run("UPDATE payments SET status = 'expired' WHERE id = ?", p.id);
      fail(502, 'The payment service isn’t responding. You haven’t been charged. Try again in a minute.');
    }
    if (rz) return { payment: p.id, amount: p.amount, razorpay: { key: config.razorpay.id, order_id: p.order, amount: p.amount * 100, currency: 'INR', prefill: { contact: '+91' + u.phone } } };
    return { payment: p.id, amount: p.amount, cashfree: { session: p.session, mode: config.cashfree.mode } };
  },
  'POST checkout/confirm': async c => {
    const u = signedIn(c), p = one('SELECT * FROM payments WHERE id = ? AND user_id = ?', String(c.body.payment), u.id) || fail(404, 'Payment not found.');
    if (p.provider === 'simulated') {
      if (config.payments !== 'simulated' || p.status === 'expired') fail(409, 'This checkout has expired. Try again.');
      c.result = settle(p.id, `sim_${p.id}`);
    } else if (p.provider === 'razorpay') {
      const { razorpay_order_id: order, razorpay_payment_id: pay, razorpay_signature: sig } = c.body;
      if (![order, pay, sig].every(v => v && typeof v === 'string')) fail(400, 'The payment details are incomplete.');
      if (order !== p.provider_order || !razorpaySignatureOk(order, pay, sig)) fail(400, 'We couldn’t verify that payment.');
      c.result = settle(p.id, pay);
    } else {
      const paid = ['paid', 'rejected'].includes(p.status) || await providerOrderPaid(p).catch(e => { console.error(e.message); fail(502, 'We’re still checking your payment.'); });
      c.result = paid ? settle(p.id, p.provider_order) : 'unpaid';
    }
    refunds();
    const b = JSON.parse(p.basket);
    return { amount: p.amount, plan: !!b.plan, ...(c.result === 'rejected' && p.credit && { credits: paidMeals(b) }) };
  },
  'POST orders/dish': c => changeDish(signedIn(c).id, orderId(c), String(c.body.dish ?? '')),
  'POST orders/rate': c => rateOrder(signedIn(c).id, orderId(c), c.body),
  'POST orders/cancel': c => { cancelOrder(signedIn(c).id, orderId(c)); refunds(); },
  'POST plans/cancel': c => { c.result = cancelPlan(signedIn(c).id, +c.body.id || 0); refunds(); },

  'POST kitchen/move': c => { staff(c); moveOrder(orderId(c), c.body.status, c.body.reason); refunds(); orderUpdate(orderId(c)); },
  'POST kitchen/accept-all': c => {
    staff(c);
    const ids = all("SELECT id FROM orders WHERE date = ? AND status = 'placed'", String(c.body.date));
    c.result = acceptAll(String(c.body.date)); ids.forEach(o => orderUpdate(o.id));
  },
  'POST kitchen/order': c => { staff(c); c.result = chefOrder(c.body); },
  'POST kitchen/plate': c => {
    staff(c);
    const { date, slot, ...patch } = c.body;
    savePlate(date, slot, patch); refunds();
  },
  'POST kitchen/dish': c => {
    staff(c);
    const { id, on, ...d } = c.body;
    if (on !== undefined) return showDish(id, !!on);
    if ('photo' in d) d.photo = savePhoto(d.photo);
    saveDish(id, d);
  },
  'POST kitchen/chef': c => saveOwnProfile(staff(c).phone, c.body),

  'POST admin/admin': c => saveAdmin(admin(c), c.body),
  'POST admin/chef': c => { admin(c); saveChef(c.body); },
  'POST admin/chef-login': c => { admin(c); c.result = setChefLogin(c.body); },
  'POST admin/plan': c => { admin(c); saveChefPlan(c.body); },
  'POST admin/place': async c => { admin(c); c.result = await placeFrom(c.body.link); },
  'POST admin/area-request': c => { admin(c); removeRequest(c.body.id); },
  'POST admin/area': c => { admin(c); saveArea(c.body); },
  'POST kitchen/settings': c => {
    staff(c);
    const { refund, ...set } = c.body;
    for (const [k, v] of Object.entries(set)) setSetting(k, v, refund === true);
    refunds();
  },
};

// The admin's lists: only the rows asked for, without the whole state. POST, so a name or number being searched for stays out of addresses and logs.
const LISTS = {
  'POST admin/customers': c => customers(c.body),
  'POST admin/customer': c => oneCustomer(c.body.id),
  'POST admin/messages': c => messages(c.body),
  'POST admin/reviews': c => reviews(c.body),
};

async function readBody(req, max) {
  const parts = []; let n = 0;
  for await (const b of req) { if ((n += b.length) > max) fail(413, 'That’s too large to upload.'); parts.push(b); }
  return Buffer.concat(parts);
}
const json = (res, code, data, headers = {}) =>
  res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers }).end(JSON.stringify(data));

async function api(req, res, path, ip) {
  const name = `${req.method} ${path}`;
  if (name === 'GET health') return json(res, 200, { ok: one('SELECT 1 ok').ok === 1, commit: config.commit, payments: config.payments, sms: config.sms });
  if (name.startsWith('GET photos/')) {
    const p = one('SELECT * FROM photos WHERE id = ?', path.slice(7)) || fail(404, 'Not found.');
    return res.writeHead(200, { 'content-type': p.type, 'cache-control': 'public, max-age=31536000, immutable' }).end(p.bytes);
  }
  if (name === 'POST cashfree-webhook') {
    const raw = await readBody(req, 1e6);
    if (config.payments !== 'cashfree' || !webhookSignatureOk(raw, req.headers['x-webhook-timestamp'], req.headers['x-webhook-signature'])) fail(400, 'Bad signature.');
    const p = one("SELECT * FROM payments WHERE provider = 'cashfree' AND provider_order = ?", String(JSON.parse(raw).data?.order?.order_id));
    // An error answer makes Cashfree send the notice again later.
    if (p && await providerOrderPaid(p)) { settle(p.id, p.provider_order); refunds(); }
    return json(res, 200, { ok: true });
  }
  if (name === 'POST razorpay-webhook') {
    const raw = await readBody(req, 1e6);
    if (config.payments !== 'razorpay' || !razorpayWebhookOk(raw, req.headers['x-razorpay-signature'])) fail(400, 'Bad signature.');
    const ev = JSON.parse(raw), pay = ev.payload?.payment?.entity;
    const p = ['payment.captured', 'order.paid'].includes(ev.event) && pay?.order_id && one("SELECT id FROM payments WHERE provider = 'razorpay' AND provider_order = ?", String(pay.order_id));
    if (p) { settle(p.id, pay.id); refunds(); }
    return json(res, 200, { ok: true });
  }
  if (name === 'POST twilio-inbound') { // a WhatsApp reply, sent on by Twilio
    const params = Object.fromEntries(new URLSearchParams((await readBody(req, 64e3)).toString()));
    if (!inboundOk(config.site + '/api/twilio-inbound', params, req.headers['x-twilio-signature'])) fail(403, 'Bad signature.');
    const say = inbound(params).replace(/[<>&]/g, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[ch]));
    return res.writeHead(200, { 'content-type': 'text/xml' }).end(`<?xml version="1.0" encoding="UTF-8"?><Response>${say ? `<Message>${say}</Message>` : ''}</Response>`);
  }
  if (name === 'POST twilio-status') { // whether a message we sent was delivered and read
    const params = Object.fromEntries(new URLSearchParams((await readBody(req, 64e3)).toString()));
    if (!inboundOk(config.site + '/api/twilio-status', params, req.headers['x-twilio-signature'])) fail(403, 'Bad signature.');
    messageStatus(params);
    return res.writeHead(204).end();
  }
  if (!(Object.hasOwn(API, name) || Object.hasOwn(LISTS, name) || name === 'POST track') || (!BOTH.includes(name) && onAdmin(req) !== name.startsWith('POST admin/'))) fail(404, 'Not found.');
  const c = { req, ip, body: {} };
  if (req.method === 'POST') {
    // Browsers can't send JSON cross-site without permission we never give, so this blocks CSRF.
    if (!/^application\/json\b/.test(req.headers['content-type'] || '') || ['cross-site', 'same-site'].includes(req.headers['sec-fetch-site'])) fail(403, 'Not allowed.');
    try { c.body = JSON.parse(await readBody(req, 2e6)); } catch (e) { if (e instanceof Oops) throw e; fail(400, 'Bad request.'); }
    if (!c.body || typeof c.body !== 'object' || Array.isArray(c.body)) fail(400, 'Bad request.');
  }
  if (name === 'POST track') { // many small calls, so no state in the answer
    limit(`track:${ip}`, 1000, 3600e3); // a whole society can share one address
    track(c.body);
    return res.writeHead(204).end();
  }
  c.user = userOf(req);
  if (Object.hasOwn(LISTS, name)) { admin(c); return json(res, 200, LISTS[name](c)); }
  const carry = carryOver(req), extra = await API[name](c), me = userOf(req), cookies = [...carry, ...(c.cookie || [])]; // the handler's cookies come last, so they win
  if (me && !onAdmin(req) && !(me.seen > Date.now() - 3600e3)) run('UPDATE users SET seen = ? WHERE id = ?', Date.now(), me.id); // once an hour is enough
  const hosts = { site: config.site, chef: config.chefUrl ?? null };
  json(res, 200, { ...extra, result: c.result, state: { ...stateFor(me), hosts, notify: { push: pushKey(), whatsapp: whatsappOn() }, ...(me?.role === 'admin' && { insights: insights(), whatsapp: templates() }) } }, cookies.length ? { 'set-cookie': cookies } : {});
}

async function files(req, res, path) {
  if (!['GET', 'HEAD'].includes(req.method)) return res.writeHead(405).end();
  const admin = onAdmin(req), chef = onChef(req);
  if (admin && path === '/') path = '/admin/';
  if (chef && path === '/') path = '/app/'; // the chef address opens straight on the console
  const allowed = admin ? /^\/(admin|css|fonts|icons|js)\/|^\/app\/app\.css$/.test(path) : !/^\/admin(\/|$)/.test(path);
  const file = resolve(STATIC, '.' + path + (path.endsWith('/') ? 'index.html' : ''));
  const send = async (code, f) => {
    let body = await readFile(f);
    if (f === STATIC + sep + 'index.html') body = Buffer.from(fillParts(body.toString(), menuParts(stateFor(null)))); // the menu, from the database
    // On the chef address the app is the chef console. <base> keeps its relative links working when served at /.
    if (chef && f === resolve(STATIC, 'app/index.html')) body = Buffer.from(body.toString().replace('<head>', '<head>\n<base href="/app/">').replace('<body>', '<body data-console="chef">'));
    const type = extname(f), etag = `"${createHash('sha1').update(body).digest('base64url')}"`;
    const headers = { 'content-type': TYPES[type] || 'application/octet-stream', etag, 'cache-control': /webp|png|jpg|woff2/.test(type) ? 'public, max-age=86400' : 'no-cache' };
    if (code === 200 && req.headers['if-none-match'] === etag) return res.writeHead(304, headers).end();
    res.writeHead(code, headers).end(req.method === 'HEAD' ? undefined : body);
  };
  try {
    if (!allowed || !file.startsWith(STATIC + sep)) throw new Error('outside');
    await send(200, file);
  } catch { if (!res.headersSent) await send(404, STATIC + '/404.html').catch(() => res.writeHead(404).end('Not found')); }
}

const server = createServer(async (req, res) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('x-frame-options', 'DENY');
  res.setHeader('referrer-policy', 'strict-origin-when-cross-origin');
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    // Caddy appends the address it saw, so the last entry is the one a client can't forge.
    const ip = config.trustProxy && req.headers['x-forwarded-for']?.split(',').at(-1).trim() || req.socket.remoteAddress;
    if (path.startsWith('/api/')) await api(req, res, path.slice(5), ip);
    else await files(req, res, path);
  } catch (e) {
    const known = e instanceof Oops;
    if (!known && !(e instanceof URIError)) console.error(req.method, req.url.split('?')[0], e);
    if (res.headersSent) return res.destroy();
    json(res, known ? e.code : e instanceof URIError ? 400 : 500, { error: known ? e.message : 'Something went wrong on our side. Try again.', ...(known && e.offMenu && { offMenu: e.offMenu }) });
  }
});
server.requestTimeout = 30e3;
server.listen(config.port, () => console.log(`91kitchen ${config.commit} listening on ${server.address().port} (payments: ${config.payments}, sms: ${config.sms})`));

// Only housekeeping: a late payment on an expired checkout is still honoured or refunded by settle().
const chores = () => {
  try { run("UPDATE payments SET status = 'expired' WHERE status = 'created' AND created < ?", Date.now() - 4 * HOLD); sweep(); forget(); recordPlanDishes(); } catch (e) { console.error(e); }
  backup().catch(e => console.error('Backup failed', e));
  (config.env === 'test' ? syncTemplates() : daily()).catch(e => console.error('Daily messages failed', e)); // tests send the daily messages at a set time, with test/daily
  refunds();
};
chores();
const timer = setInterval(chores, 60e3);

for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => {
  clearInterval(timer);
  server.close(() => { db.close(); process.exit(0); });
  server.closeIdleConnections();
});
