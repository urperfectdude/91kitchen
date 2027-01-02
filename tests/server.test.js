// Runs the real server against a temporary database and a stand-in for Cashfree's API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer, request } from 'node:http';
import { createHmac, createECDH, createDecipheriv, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
process.env.TZ = 'Asia/Kolkata';
const { iso, addD, today, pd } = await import('../site/js/menu.js');
const { DISHES, WEEK } = await import('../site/js/dishes.js');
const { default: Database } = await import('better-sqlite3');

const day = n => iso(addD(today(), n));
const CHEF = '9876500001', ADMIN = '9876500002';
const started = [];
const site = mkdtempSync(join(tmpdir(), '91k-site-'));
execFileSync(process.execPath, ['scripts/build.mjs'], { env: { PATH: process.env.PATH, BACKEND: 'api', BASE: '/', OUT: site } });

// fetch() ignores a Host header, and the admin panel is chosen by host.
const hit = (url, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => request(url, { method, headers }, async res => {
  let text = ''; for await (const b of res) text += b;
  ok({ status: res.statusCode, cookie: res.headers['set-cookie']?.[0], cookies: res.headers['set-cookie'] || [], text });
}).on('error', no).end(body));
async function boot(extra = {}, openLate = true, code = '123456') {
  const dir = mkdtempSync(join(tmpdir(), '91k-'));
  const child = spawn(process.execPath, ['server/index.js'], { stdio: ['ignore', 'pipe', 'inherit'],
    env: { PATH: process.env.PATH, NODE_ENV: 'test', TEST_OTP: '123456', PORT: '0', DATA_DIR: dir, STATIC_DIR: site, ADMIN_PHONES: ADMIN, ...extra } });
  started.push(() => new Promise(done => { child.once('exit', () => { rmSync(dir, { recursive: true, force: true }); done(); }); child.kill(); }));
  const port = await new Promise((ok, no) => { child.stdout.on('data', d => { const m = /listening on (\d+)/.exec(d); if (m) ok(m[1]); }); child.once('exit', c => no(new Error(`server exited ${c}`))); });
  const url = `http://127.0.0.1:${port}/api/`;
  const client = host => {
    let cookie = '';
    if (host) host = { host };
    const go = async (path, body, headers = {}) => {
      const r = await hit(url + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', cookie, ...host, ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) } : { headers: { cookie, ...host } });
      if (r.cookie) cookie = r.cookie.split(';')[0];
      return { code: r.status, ...JSON.parse(r.text) };
    };
    go.login = async phone => { await go('login/code', { phone }); const r = await go('login/verify', { phone, code }); assert.equal(r.code, 200); return r; };
    go.customer = async phone => { await go.login(phone); await go('profile', { name: 'Test', line: 'Flat 1, A wing', area: 1 }); return go; };
    return go;
  };
  const admin = client('admin.localhost'); await admin.login(ADMIN);
  const chef = client();
  if (openLate) { assert.equal((await admin('admin/chef', { id: 1, name: 'Shreeraj Gharat', phone: CHEF })).code, 200); await chef.login(CHEF); }
  // Always open, whatever time the tests run.
  if (openLate) assert.equal((await chef('kitchen/settings', { cut: { breakfast: '23:59' } })).code, 200);
  return { url, client, admin, chef, dir: extra.DATA_DIR || dir };
}
const ofDay = d => DISHES.find(x => x.id === WEEK[pd(d).getDay()][0]);
const price = d => ofDay(d).p, plateOf = d => `${d}|breakfast|${ofDay(d).id}`;
const buy = async (go, items, expected) => {
  const c = await go('checkout', { items, expected });
  return c.code === 200 ? go('checkout/confirm', { payment: c.payment }) : c;
};

// Takes out what the newest migration adds, so it can run again.
const BEFORE_LISTS = `ALTER TABLE users DROP COLUMN seen; DROP INDEX wa_log_sid; DROP INDEX wa_log_phone; ALTER TABLE wa_log DROP COLUMN text; ALTER TABLE wa_log DROP COLUMN sid; ALTER TABLE wa_log DROP COLUMN status; ALTER TABLE orders DROP COLUMN review; ALTER TABLE orders DROP COLUMN rated; ALTER TABLE orders DROP COLUMN rated_by;`;
// As if everything so far was paid for before meal credits existed, when cancelling meant a refund.
const beforeCredits = dir => { const x = new Database(join(dir, '91kitchen.db')); x.prepare('UPDATE payments SET credit = 0').run(); x.close(); };

let app, gateway, gatewayCalls = [], gatewayDown = false, cfOrders = {};
before(async () => {
  gateway = createServer(async (req, res) => {
    let raw = ''; for await (const b of req) raw += b;
    const call = { method: req.method, path: req.url, body: raw && JSON.parse(raw), id: req.headers['x-client-id'], secret: req.headers['x-client-secret'] }; gatewayCalls.push(call);
    const [, , , order, , refund] = req.url.split('/'), say = (code, o) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o));
    if (gatewayDown) return say(500, {});
    if (call.method === 'POST' && !order) { cfOrders[call.body.order_id] = { ...call.body, order_status: 'ACTIVE', refunds: {} }; return say(200, { payment_session_id: 'session_1' }); }
    const o = cfOrders[order]; if (!o) return say(404, { message: 'no order' });
    if (call.method === 'GET') return refund ? say(200, o.refunds[refund]) : say(200, o);
    if (o.refunds[call.body.refund_id]) return say(409, { message: 'refund exists' });
    o.refunds[call.body.refund_id] = { ...call.body, cf_refund_id: 'cf_1', refund_status: 'PENDING' };
    say(200, o.refunds[call.body.refund_id]);
  }).listen(0, '127.0.0.1');
  await new Promise(r => gateway.once('listening', r));
  app = await boot();
});
after(async () => { gateway.close(); await Promise.all(started.map(stop => stop())); rmSync(site, { recursive: true, force: true }); });

test('order, accept, and cancel for meal credits', async () => {
  const go = await app.client().customer('9000000001'), d = day(2);
  const r = await buy(go, [{ key: plateOf(d), qty: 2 }], Math.round(price(d) * 2));
  assert.equal(r.result, 'paid');
  const o = r.state.orders[0];
  assert.equal(o.status, 'placed'); assert.equal(o.amt, Math.round(price(d) * 2)); assert.equal(r.state.booked[`${d}|breakfast`], 2);
  const { chef } = app;
  assert.equal((await chef('kitchen/move', { id: o.id, status: 'delivered' })).code, 409); // can't skip steps
  assert.equal((await chef('kitchen/move', { id: o.id, status: 'accepted' })).code, 200);
  const c = await go('orders/cancel', { id: o.id });
  assert.equal(c.state.orders[0].status, 'cancelled'); assert.equal(c.state.booked[`${d}|breakfast`], 0);
  assert.equal(c.state.user.credits, 2); assert.equal(c.state.orders[0].back, 'credit'); assert.equal(c.state.orders[0].refunded, null); // meals back, no money
  assert.equal((await go('orders/cancel', { id: o.id })).code, 409); // no second time
  assert.equal((await go('state')).state.user.credits, 2);
});

test('meal credits pay for any breakfast, alone or with money, and never twice', async () => {
  const k = await boot(), { chef, admin } = k, go = await k.client().customer('9000000031'), d = day(2), p = price(d);
  const other = `${d}|breakfast|${WEEK[pd(d).getDay()][1]}`, credits = async () => (await go('state')).state.user.credits;
  const ask = (qty, n, expected, key = plateOf(d)) => go('checkout', { items: [{ key, qty }], credits: n, expected });
  assert.equal((await ask(1, 1, 0)).code, 409); // none yet
  let r = await buy(go, [{ key: plateOf(d), qty: 3 }], 3 * p);
  assert.equal((await go('orders/cancel', { id: r.state.orders[0].id })).state.user.credits, 3);
  for (const n of [-1, 1.5, '1']) assert.equal((await ask(1, n, p)).code, 400);
  assert.equal((await ask(1, 2, 0)).code, 400); // more credits than meals
  assert.equal((await ask(1, 1, p)).code, 409); // the total must match
  // Credits alone: booked at once, another dish than the one cancelled.
  r = await ask(1, 1, 0, other); assert.equal(r.result, 'paid'); assert.equal(r.amount, 0); assert.equal(r.state.user.credits, 2);
  let o = r.state.orders.at(-1); assert.deepEqual([o.amt, o.credits, o.pay, o.status], [0, 1, 'Meal credits', 'placed']);
  assert.equal((await go('checkout/confirm', { payment: r.payment })).state.orders.length, 2); // nothing more to confirm
  // Part credits, part money. Not spent until the money is in.
  const c = await ask(3, 2, p); assert.equal(c.amount, p); assert.equal(await credits(), 2);
  for (let i = 0; i < 2; i++) assert.equal((await go('checkout/confirm', { payment: c.payment })).result, 'paid');
  assert.equal(await credits(), 0); o = (await go('state')).state.orders.at(-1); assert.deepEqual([o.qty, o.credits, o.amt], [3, 2, p]);
  // All three meals come back, declined or cancelled, and an old app that doesn't mention credits pays in full.
  assert.equal((await chef('kitchen/move', { id: o.id, status: 'declined', reason: 0 })).code, 200); assert.equal(await credits(), 3);
  assert.equal((await buy(go, [{ key: plateOf(d), qty: 1 }], p)).result, 'paid'); assert.equal(await credits(), 3);
  // The credits go on another order while this one is being paid: the meal paid for with money comes back too.
  const late = await ask(4, 3, p), x = new Database(join(k.dir, '91kitchen.db'));
  x.prepare("INSERT INTO credits (user_id, meals, created) SELECT id, -3, 0 FROM users WHERE phone = '9000000031'").run(); x.close();
  r = await go('checkout/confirm', { payment: late.payment }); assert.equal(r.result, 'rejected'); assert.equal(r.credits, 1); assert.equal(r.state.user.credits, 1);
  assert.equal((await admin('state')).state.creditsOwed, 1); assert.equal(r.state.creditsOwed, undefined);
  // A plan is bought with money; its cancelled days come back as credits.
  const plan = r.state.chefPlans[0], b = await go('checkout', { plan: { id: plan.id, start: day(1) }, credits: 1, expected: plan.price });
  r = await go('checkout/confirm', { payment: b.payment });
  r = await go('plans/cancel', { id: r.state.plansOn[0].id }); assert.deepEqual(r.result, { credits: plan.n }); assert.equal(r.state.user.credits, 1 + plan.n);
  const y = new Database(join(k.dir, '91kitchen.db')); assert.equal(y.prepare('SELECT COUNT(*) n FROM refunds').get().n, 0); y.close(); // no money moved
});

test('the server sets the price', async () => {
  const go = await app.client().customer('9000000002');
  assert.equal((await buy(go, [{ key: plateOf(day(2)), qty: 1 }], 1)).code, 409);
  for (const items of [[], [{ key: plateOf(day(2)), qty: -1 }], [{ key: plateOf(day(2)), qty: 1.5 }], [{ key: '2026-02-31|breakfast', qty: 1 }], [{ key: `${day(2)}|breakfast|nope`, qty: 1 }], [null], [{ key: `${day(2)}|breakfast`, qty: 1 }], [{ key: `${day(2)}|lunch|pohe`, qty: 1 }]])
    assert.equal((await go('checkout', { items, expected: 79 })).code, 400, JSON.stringify(items));
  assert.equal((await buy(go, [{ key: plateOf(day(0)), qty: 1 }], 79)).code, 409); // today is closed
});

test('two people can’t buy the same last plate', async () => {
  const d = day(3), a = await app.client().customer('9000000003'), b = await app.client().customer('9000000004');
  assert.equal((await app.chef('kitchen/plate', { date: d, slot: 'breakfast', portions: 1 })).code, 200);
  const ask = { items: [{ key: plateOf(d), qty: 1 }], expected: Math.round(price(d)) };
  const rs = await Promise.all([a('checkout', ask), b('checkout', ask)]);
  assert.deepEqual(rs.map(r => r.code).sort(), [200, 409]);
});

test('a replaced checkout can’t be confirmed, and confirming twice makes one order', async () => {
  const go = await app.client().customer('9000000005'), d = day(4);
  const ask = { items: [{ key: plateOf(d), qty: 1 }], expected: Math.round(price(d)) };
  const first = await go('checkout', ask), second = await go('checkout', ask);
  assert.equal((await go('checkout/confirm', { payment: first.payment })).code, 409);
  const [x, y] = await Promise.all([0, 1].map(() => go('checkout/confirm', { payment: second.payment })));
  assert.equal(x.result, 'paid'); assert.equal(y.result, 'paid'); assert.equal((await go('state')).state.orders.length, 1);
});

test('a chef plan books a breakfast a day with the dishes the customer chose, and gives them back as credits when cancelled', async () => {
  const go = await app.client().customer('9000000006'), start = day(1);
  const { state } = await go('state'), P = state.chefPlans.find(p => p.n === 7);
  assert.deepEqual(state.chefPlans.map(p => [p.name, p.n, p.price]), [['7 breakfasts', 7, 329], ['30 breakfasts', 30, 1299]]);
  // Each day's second dish where there is one; nothing chosen means the day's first.
  const menus = Array.from({ length: 7 }, (_, i) => state.week[(new Date(day(1 + i) + 'T00:00').getDay())]).map(l => [].concat(l));
  const dishes = menus.map(l => l[1] ?? null);
  assert.equal((await go('checkout', { plan: { id: P.id, start, dishes: ['not-a-dish'] }, method: 'card', expected: 329 })).code, 409);
  assert.equal((await go('checkout', { plan: { id: 999, start }, method: 'card', expected: 329 })).code, 400);
  assert.equal((await go('checkout', { plan: { type: 'weekly', start }, method: 'card', expected: 326 })).code, 400); // the old plans are gone
  const c = await go('checkout', { plan: { id: P.id, start, dishes }, method: 'card', expected: 329 });
  const r = await go('checkout/confirm', { payment: c.payment });
  assert.equal(r.state.orders.length, 7); assert.equal(r.state.orders.reduce((a, o) => a + o.amt, 0), 329);
  assert.deepEqual([...r.state.orders].sort((a, b) => a.date.localeCompare(b.date)).map(o => o.dish), menus.map((l, i) => dishes[i] ?? l[0]));
  assert.equal(r.state.plansOn[0].name, '7 breakfasts');

  // A plan breakfast can change to another dish on that day's menu; a single order can't.
  const i = menus.findIndex(l => l.length > 1), o = r.state.orders.find(x => x.date === day(1 + i));
  assert.equal((await go('orders/dish', { id: o.id, dish: 'not-a-dish' })).code, 409);
  const other = menus[i].find(d => d !== o.dish);
  assert.equal((await go('orders/dish', { id: o.id, dish: other })).state.orders.find(x => x.id === o.id).dish, other);
  assert.equal((await (await app.client().customer('9000000036'))('orders/dish', { id: o.id, dish: other })).code, 404); // someone else's

  const x = await go('plans/cancel', { id: r.state.plansOn[0].id });
  assert.deepEqual(x.result, { credits: 7 }); assert.ok(x.state.orders.every(o => o.status === 'cancelled'));
});

test('admins set up chef plans; customers see only the ones on sale', async () => {
  const k = await boot(), { admin } = k, anon = k.client();
  const chef = (await admin('state')).state.chefs[0].id;
  for (const bad of [{ chef, name: '', n: 7, price: 300 }, { chef, name: 'X', n: 0, price: 300 }, { chef, name: 'X', n: 7, price: 0 }, { chef: 99, name: 'X', n: 7, price: 300 }])
    assert.equal((await admin('admin/plan', bad)).code, 400);
  let { state } = await admin('admin/plan', { chef, name: '14 breakfasts', n: 14, price: 630 });
  const p = state.chefPlans.find(x => x.n === 14);
  assert.deepEqual([p.name, p.price, p.on, p.chefName], ['14 breakfasts', 630, true, 'Shreeraj Gharat']);
  assert.ok((await anon('state')).state.chefPlans.some(x => x.id === p.id));
  ({ state } = await admin('admin/plan', { id: p.id, on: false }));
  assert.equal(state.chefPlans.find(x => x.id === p.id).on, false); // admins still see it
  assert.ok(!(await anon('state')).state.chefPlans.some(x => x.id === p.id));
  assert.equal((await k.chef('admin/plan', { chef, name: 'Y', n: 7, price: 1 })).code, 404);
  const page = await (await hit(k.url.replace('/api/', '/'))).text;
  assert.match(page, /7 breakfasts/); assert.match(page, /app\/\?plan=\d+/); assert.doesNotMatch(page, /14 breakfasts|\{\{plancards\}\}/);
});

test('a chef can sign in with the ID and password an admin set, and only a chef', async () => {
  const k = await boot(), { admin } = k;
  const { state } = await admin('state'), c = state.chefs[0];
  assert.equal((await admin('admin/chef-login', { id: c.id, login: 'shreeraj' })).code, 400); // no password yet
  assert.equal((await admin('admin/chef-login', { id: c.id, login: 'shreeraj', password: 'short' })).code, 400);
  assert.equal((await admin('admin/chef-login', { id: c.id, login: 'a b', password: 'long enough pass' })).code, 400);
  const made = await admin('admin/chef-login', { id: c.id, login: 'Shreeraj', generate: true }), pw = made.result.password;
  assert.match(pw, /^[a-zA-Z2-9]{12}$/);
  const row = made.state.chefs.find(x => x.id === c.id);
  assert.equal(row.login, 'shreeraj'); assert.ok(row.passSet); assert.equal(JSON.stringify(made.state).includes(pw), false); // never sent back
  assert.equal((await k.chef('admin/chef-login', { id: c.id, login: 'x1x', generate: true })).code, 404);

  const shop = k.client();
  assert.equal((await shop('login/password', { login: 'shreeraj', password: pw + 'x' })).code, 401);
  assert.equal((await shop('login/password', { login: 'nobody', password: pw })).code, 401);
  const ok = await shop('login/password', { login: ' SHREERAJ ', password: pw });
  assert.equal(ok.code, 200); assert.equal(ok.state.user.role, 'chef');
  assert.equal((await k.client('admin.localhost')('login/password', { login: 'shreeraj', password: pw })).code, 404); // never into the panel

  // A new password replaces the old one; switching the chef off closes the way in.
  await admin('admin/chef-login', { id: c.id, login: 'shreeraj', password: 'a brand new password' });
  assert.equal((await k.client()('login/password', { login: 'shreeraj', password: pw })).code, 401);
  assert.equal((await k.client()('login/password', { login: 'shreeraj', password: 'a brand new password' })).code, 200);
  await admin('admin/chef', { id: c.id, on: false });
  assert.equal((await k.client()('login/password', { login: 'shreeraj', password: 'a brand new password' })).code, 401);
  // Too many wrong guesses at one ID are stopped.
  const codes = []; for (let i = 0; i < 9; i++) codes.push((await k.client()('login/password', { login: 'guess', password: 'wrong password' })).code);
  assert.equal(codes.at(-1), 429);
});

test('people see and change only what is theirs', async () => {
  const anon = app.client(), go = await app.client().customer('9000000007'), other = await app.client().customer('9000000008'), d = day(5);
  const { state } = await buy(go, [{ key: plateOf(d), qty: 1 }], Math.round(price(d)));
  assert.deepEqual((await anon('state')).state.orders, []); assert.equal((await anon('state')).state.user, null);
  assert.deepEqual((await other('state')).state.orders, []);
  assert.equal((await other('orders/cancel', { id: state.orders[0].id })).code, 404);
  for (const [path, body] of [['kitchen/move', { id: state.orders[0].id, status: 'accepted' }], ['kitchen/plate', { date: d, slot: 'breakfast', portions: 1 }], ['kitchen/dish', { id: 'pohe', p: 1 }], ['kitchen/settings', { paused: true }], ['kitchen/accept-all', { date: d }]]) {
    assert.equal((await go(path, body)).code, 403, path); assert.equal((await anon(path, body)).code, 401, path);
  }
  const { chef } = app;
  for (const path of ['admin/area', 'admin/chef']) assert.equal((await chef(path, { id: 1, on: false })).code, 404); // only on the admin address
  assert.equal((await go('profile', { name: 'x' }, { 'content-type': 'text/plain' })).code, 403); // cross-site form post
  assert.equal((await go('profile', { name: 'x' }, { 'sec-fetch-site': 'cross-site' })).code, 403);
});

test('sign-in codes expire after five wrong tries and can’t be spammed', async () => {
  const go = app.client(), phone = '9000000009';
  assert.equal((await go('login/code', { phone: '12345' })).code, 400);
  assert.equal((await go('login/code', { phone })).code, 200);
  assert.equal((await go('login/code', { phone })).code, 429);
  for (let i = 0; i < 5; i++) assert.equal((await go('login/verify', { phone, code: '000000' })).code, 401);
  assert.equal((await go('login/verify', { phone, code: '123456' })).code, 401);
});

test('Cashfree: only Cashfree’s word counts as paid; webhook, duplicates, and refunds that survive an outage', async () => {
  const secret = 'shh', sign = (ts, s) => createHmac('sha256', secret).update(ts + s).digest('base64');
  const cf = await boot({ PAYMENTS: 'cashfree', CASHFREE_CLIENT_ID: 'id', CASHFREE_CLIENT_SECRET: secret, CASHFREE_URL: `http://127.0.0.1:${gateway.address().port}/pg`, SITE_URL: 'https://shop.test', ADMIN_URL: 'http://admin.localhost' }, true);
  const go = await cf.client().customer('9000000010'), d = day(2), amount = price(d);
  const ask = { items: [{ key: plateOf(d), qty: 1 }], expected: amount };

  const a = await go('checkout', ask), sent = gatewayCalls.at(-1);
  assert.deepEqual(a.cashfree, { session: 'session_1', mode: 'production' });
  assert.equal(sent.body.order_amount, amount); assert.equal(sent.id, 'id'); assert.equal(sent.secret, secret); // rupees
  assert.equal(sent.body.order_meta.return_url, `https://shop.test/app/?payment=${a.payment}`); assert.equal(sent.body.order_meta.notify_url, 'https://shop.test/api/cashfree-webhook');
  assert.equal((await go('checkout/confirm', { payment: a.payment })).result, 'unpaid'); // the browser can't claim it
  const other = await cf.client().customer('9000000020');
  assert.equal((await other('checkout/confirm', { payment: a.payment })).code, 404);
  cfOrders[a.payment].order_status = 'PAID'; cfOrders[a.payment].order_amount = 1;
  assert.equal((await go('checkout/confirm', { payment: a.payment })).code, 502); // wrong amount
  cfOrders[a.payment].order_amount = amount;
  const ok = await go('checkout/confirm', { payment: a.payment });
  assert.equal(ok.result, 'paid'); assert.equal(ok.amount, amount); assert.equal(ok.plan, false);

  // The customer closes the tab after paying: the webhook alone completes the order, once.
  const b = await go('checkout', ask), ev = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: b.payment } } });
  const hook = sig => go('cashfree-webhook', ev, { 'x-webhook-timestamp': '1700000000', 'x-webhook-signature': sig });
  assert.equal((await hook('bad')).code, 400);
  assert.equal((await hook(sign('1700000001', ev))).code, 400);
  assert.equal((await hook(sign('1700000000', ev))).code, 200); assert.equal((await go('state')).state.orders.length, 1); // signed, but Cashfree says unpaid
  cfOrders[b.payment].order_status = 'PAID';
  for (let i = 0; i < 2; i++) assert.equal((await hook(sign('1700000000', ev))).code, 200);
  let { state } = await go('state');
  assert.equal(state.orders.length, 2);

  beforeCredits(cf.dir); gatewayDown = true;
  await go('orders/cancel', { id: state.orders[0].id });
  ({ state } = await go('state'));
  assert.equal(state.orders[0].status, 'cancelled'); assert.equal(state.orders[0].refunded, 'pending');
  gatewayDown = false;
  // As if this refund had already gone through and only the reply was lost: it is found, not paid again.
  cfOrders[b.payment].refunds[`r2x${b.payment.slice(0, 12)}`] = { refund_id: `r2x${b.payment.slice(0, 12)}`, refund_amount: amount, refund_status: 'SUCCESS', cf_refund_id: 'cf_first' };
  await go('orders/cancel', { id: state.orders[1].id });
  for (let i = 0; i < 50 && state.orders[1].refunded !== 'done'; i++) { await new Promise(r => setTimeout(r, 20)); ({ state } = await go('state')); }
  assert.equal(state.orders[1].refunded, 'done');
  const [refund, ...more] = Object.values(cfOrders[b.payment].refunds); assert.equal(more.length, 0);
  assert.equal(refund.refund_amount, amount); assert.match(refund.refund_id, /^[a-z0-9]{3,40}$/);
});

test('Razorpay: signatures, missing fields, webhook, and refunds that are never paid twice', async () => {
  const secret = 'shh', hook = 'hook', sign = (k, s) => createHmac('sha256', k).update(s).digest('hex');
  const calls = [], refunds = []; let down = false, loseReply = false;
  const api = createServer(async (req, res) => {
    let raw = ''; for await (const b of req) raw += b;
    const call = { path: req.url, body: raw && JSON.parse(raw), auth: req.headers.authorization }; calls.push(call);
    const say = (code, o) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(o));
    if (down) return say(401, { error: { description: 'Authentication failed' } });
    if (req.url === '/v1/orders') return say(200, { id: `order_${calls.length}` });
    if (req.method === 'GET') return say(200, { items: refunds });
    refunds.push({ id: `rfnd_${refunds.length + 1}`, status: 'processed', ...call.body });
    if (loseReply) { loseReply = false; return req.socket.destroy(); }
    say(200, refunds.at(-1));
  }).listen(0, '127.0.0.1');
  await new Promise(r => api.once('listening', r));
  started.push(() => { api.closeAllConnections(); return new Promise(r => api.close(r)); });
  const rz = await boot({ PAYMENTS: 'razorpay', RAZORPAY_KEY_ID: 'id', RAZORPAY_KEY_SECRET: secret, RAZORPAY_WEBHOOK_SECRET: hook, RAZORPAY_URL: `http://127.0.0.1:${api.address().port}` });
  const go = await rz.client().customer('9000000010'), d = day(2), amount = price(d);
  const ask = { items: [{ key: plateOf(d), qty: 1 }], expected: amount };

  down = true; assert.equal((await go('checkout', ask)).code, 502); down = false; // not 401: that would sign the customer out
  const a = await go('checkout', ask), order = a.razorpay.order_id;
  assert.deepEqual(calls.at(-1).body, { amount: amount * 100, currency: 'INR', receipt: a.payment, payment_capture: true }); // paise
  assert.equal(calls.at(-1).auth, 'Basic ' + Buffer.from(`id:${secret}`).toString('base64'));
  assert.equal(a.razorpay.key, 'id'); assert.ok(!JSON.stringify(a).includes(secret));
  const proof = { payment: a.payment, razorpay_order_id: order, razorpay_payment_id: 'pay_1', razorpay_signature: sign(secret, `${order}|pay_1`) };
  for (const bad of [{ razorpay_signature: undefined }, { razorpay_payment_id: '' }, { razorpay_order_id: undefined }, { razorpay_signature: 'forged' }, { razorpay_payment_id: 'pay_9' },
    { razorpay_order_id: 'order_x', razorpay_signature: sign(secret, 'order_x|pay_1') }]) assert.equal((await go('checkout/confirm', { ...proof, ...bad })).code, 400);
  assert.equal((await go('state')).state.orders.length, 0);
  for (let i = 0; i < 2; i++) assert.equal((await go('checkout/confirm', proof)).result, 'paid');
  assert.equal((await go('state')).state.orders.length, 1);

  // The customer closes the tab after paying: the webhook alone completes the order, once.
  const b = await go('checkout', ask);
  const ev = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_2', order_id: b.razorpay.order_id } } } });
  assert.equal((await go('razorpay-webhook', ev)).code, 400);
  assert.equal((await go('razorpay-webhook', ev, { 'x-razorpay-signature': 'bad' })).code, 400);
  for (let i = 0; i < 2; i++) assert.equal((await go('razorpay-webhook', ev, { 'x-razorpay-signature': sign(hook, ev) })).code, 200);
  let { state } = await go('state');
  assert.equal(state.orders.length, 2);

  // The refund goes through but its reply is lost: the retry finds it.
  beforeCredits(rz.dir); loseReply = true;
  const id = state.orders[0].id, dbRow = () => { const x = new Database(join(rz.dir, '91kitchen.db')); try { return x.prepare('SELECT * FROM refunds').get(); } finally { x.close(); } };
  await go('orders/cancel', { id });
  for (let i = 0; i < 100 && !dbRow().attempts; i++) await new Promise(r => setTimeout(r, 20));
  assert.equal(dbRow().status, 'pending'); assert.equal(refunds.length, 1); assert.equal(refunds[0].amount, amount * 100);
  const x = new Database(join(rz.dir, '91kitchen.db')); x.prepare('UPDATE refunds SET next_try = 0').run(); x.close();
  await go('orders/cancel', { id: state.orders[1].id }); // any refund run picks the first one up again
  for (let i = 0; i < 100 && state.orders.some(o => o.refunded !== 'done'); i++) { await new Promise(r => setTimeout(r, 20)); ({ state } = await go('state')); }
  assert.ok(state.orders.every(o => o.refunded === 'done')); assert.equal(refunds.length, 2);
});

test('the chef profile and his dishes come from the database', async () => {
  const anon = app.client(), go = app.client(), staff = app.chef;
  const { state } = await anon('state');
  assert.equal(state.chef.name, 'Shreeraj Gharat'); assert.equal(state.dishes.length, 7);
  await go.login('9000000011');
  assert.equal((await go('kitchen/chef', { name: 'Someone' })).code, 403);
  assert.equal((await staff('kitchen/chef', { name: ' ' })).code, 400);
  assert.equal((await staff('kitchen/chef', { about: 'Cooks breakfast.' })).code, 200);
  const after = (await anon('state')).state.chef;
  assert.equal(after.about, 'Cooks breakfast.'); assert.equal(after.name, 'Shreeraj Gharat');
});

test('orders need a society we serve, and a closed one stops taking orders', async () => {
  const go = await app.client().customer('9000000012'), d = day(6), { admin } = app;
  const far = { name: 'Test Towers', address: 'Main Road', pincode: '410206', lat: 19.01, lng: 73.11, radius: 300 };
  assert.equal((await admin('admin/area', { ...far, lat: 51 })).code, 400);
  const id = (await admin('admin/area', far)).state.areas.at(-1).id;
  assert.equal((await go('profile', { area: 999 })).code, 400);
  assert.equal((await go('profile', { area: id })).code, 200);
  await admin('admin/area', { id, on: false });
  const buyOne = () => buy(go, [{ key: plateOf(d), qty: 1 }], Math.round(price(d)));
  assert.equal((await buyOne()).code, 409);
  await go('profile', { area: 1 });
  assert.equal((await buyOne()).result, 'paid');
  const seen = (await admin('state')).state.orders.find(o => o.phone === '9000000012');
  assert.match(seen.address, /^Flat 1, A wing, Balaji Symphony, .*410206$/);
});

test('Twilio Verify: Twilio decides which code is right, and non-admins never trigger an SMS on the admin panel', async () => {
  const calls = []; let down = false;
  const tw = createServer(async (req, res) => {
    let raw = ''; for await (const b of req) raw += b;
    const f = Object.fromEntries(new URLSearchParams(raw)); calls.push({ path: req.url, auth: req.headers.authorization, ...f });
    const [code, body] = down ? [429, { code: 60203, message: f.To }] : req.url.endsWith('/Verifications') ? [201, { status: 'pending' }] : f.Code === '654321' ? [200, { status: 'approved' }] : f.Code === '404404' ? [404, {}] : [200, { status: 'pending' }];
    res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  }).listen(0, '127.0.0.1');
  await new Promise(r => tw.once('listening', r));
  try {
    const t = await boot({ SMS_PROVIDER: 'twilio', TWILIO_URL: `http://127.0.0.1:${tw.address().port}`, TWILIO_API_KEY: 'SK1', TWILIO_API_SECRET: 'shh', TWILIO_VERIFY_SERVICE_SID: 'VA1', TEST_OTP: '' }, false, '654321');
    const go = t.client(), phone = '9000000041', auth = 'Basic ' + Buffer.from('SK1:shh').toString('base64'); calls.length = 0;
    assert.equal((await go('login/code', { phone })).code, 200);
    assert.deepEqual(calls, [{ path: '/v2/Services/VA1/Verifications', auth, To: '+919000000041', Channel: 'sms' }]);
    for (const code of ['111111', '404404']) assert.equal((await go('login/verify', { phone, code })).code, 401, code);
    assert.equal((await go('login/verify', { phone, code: 'x' })).code, 401); assert.equal(calls.length, 3); // nonsense isn't sent on
    const ok = await go('login/verify', { phone, code: '654321' });
    assert.equal(ok.code, 200); assert.equal(ok.state.user.phone, phone);
    assert.deepEqual(calls.at(-1), { path: '/v2/Services/VA1/VerificationCheck', auth, To: '+919000000041', Code: '654321' });
    assert.equal((await go('login/verify', { phone, code: '654321' })).code, 401); // once only

    const n = calls.length, panel = t.client('admin.localhost');
    assert.equal((await panel('login/code', { phone: '9000000042' })).code, 200);
    assert.equal((await panel('login/verify', { phone: '9000000042', code: '654321' })).code, 401);
    assert.equal(calls.length, n);

    down = true;
    assert.equal((await go('login/code', { phone: '9000000043' })).code, 502);
    down = false;
    assert.equal((await go('login/code', { phone: '9000000043' })).code, 200); // not locked out by our own failure
  } finally { tw.close(); tw.closeAllConnections(); }
});

test('Zoho SMS: sends the code in the documented format, and a refusal lets the person try again', async () => {
  const sent = []; let refuse = false;
  const zoho = createServer(async (req, res) => {
    let raw = ''; for await (const b of req) raw += b;
    sent.push({ auth: req.headers.authorization, body: JSON.parse(raw) });
    res.writeHead(refuse ? 401 : 201, { 'content-type': 'application/json' }).end('{}');
  }).listen(0, '127.0.0.1');
  await new Promise(r => zoho.once('listening', r));
  try {
    const z = await boot({ SMS_PROVIDER: 'zoho', ZOHO_SMS_URL: `http://127.0.0.1:${zoho.address().port}`, ZOHO_SMS_TOKEN: 'tok', ZOHO_SMS_SENDER_KEY: 'snd', ZOHO_SMS_TEMPLATE_KEY: 'tpl', ZOHO_SMS_OTP_FIELD: 'code' });
    const go = z.client(), phone = '9000000013';
    refuse = true;
    assert.equal((await go('login/code', { phone })).code, 502);
    refuse = false;
    assert.equal((await go('login/code', { phone })).code, 200); // no 30-second wait after a failure
    assert.deepEqual(sent.at(-1), { auth: 'Zoho-enczapikey tok', body: { sender_key: 'snd', template_key: 'tpl', to: [{ mobile_no: '+919000000013' }], merge_info: { code: '123456' } } });
  } finally { zoho.close(); zoho.closeAllConnections(); }
});

const JPEG = 'data:image/jpeg;base64,/9j/4AAQ';
const NEW = { n: 'Thalipeeth <b>', mr: 'थालीपीठ', note: 'Multigrain flatbread.', items: ['Thalipeeth ×2', 'Curd'], p: 95, kcal: 340, mac: [10, 48, 11, 7], sp: 2, photo: JPEG };

test('the chef adds, edits and removes dishes, and the website follows', async () => {
  const k = await boot(), { chef } = k, page = async () => (await fetch(k.url.replace('/api/', '/'))).text();
  for (const bad of [{ n: '' }, { p: 0 }, { p: 9.5 }, { mac: [1, 2] }, { items: [] }, { photo: undefined }, { photo: 'data:image/svg+xml;base64,AAAA' }])
    assert.equal((await chef('kitchen/dish', { ...NEW, ...bad })).code, 400, JSON.stringify(bad));
  for (const off of [-1, 1.5, '10']) assert.equal((await chef('kitchen/dish', { ...NEW, off })).code, 400, `discount ${off}`);
  const made = (await chef('kitchen/dish', NEW)).state.dishes.at(-1);
  assert.equal(made.off, 0); // no discount unless the chef gives one
  assert.equal(made.n, NEW.n); assert.equal(made.sample, true); assert.deepEqual(made.items, NEW.items);
  assert.equal((await fetch(k.url.replace('/api/', '/') + made.photo)).headers.get('content-type'), 'image/jpeg');
  let html = await page();
  assert.ok(html.includes('₹59</s> <b class="price">₹49</b>')); assert.ok(html.includes('<b class="price">₹95</b>')); assert.ok(!html.includes('introductory offer')); // not every dish has it
  assert.ok(html.includes('Thalipeeth &lt;b&gt;')); assert.ok(!html.includes('Thalipeeth <b>')); assert.ok(!html.includes('{{'));

  const d = day(2), go = await k.client().customer('9000000014'), item = { key: `${d}|breakfast|${made.id}`, qty: 1 };
  assert.equal((await go('checkout', { items: [item], expected: 95 })).code, 409); // not on that day's menu yet
  await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: [ofDay(d).id, made.id] });
  assert.equal((await buy(go, [item], 95)).result, 'paid');
  // Renaming and repricing a dish must not rewrite what someone already bought.
  assert.equal((await chef('kitchen/dish', { id: made.id, n: 'Thalipeeth', p: 120 })).state.dishes.at(-1).p, 120);
  const [o] = (await go('state')).state.orders;
  assert.equal(o.name, NEW.n); assert.equal(o.amt, 95);
  assert.equal((await go('checkout', { items: [item], expected: 95 })).code, 409);

  assert.equal((await chef('kitchen/dish', { id: made.id, on: false })).code, 409); // still on that day's menu
  assert.equal((await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: [ofDay(d).id] })).offMenu, 1); // someone ordered it: asked first
  await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: [ofDay(d).id], refund: true });
  assert.equal((await go('state')).state.orders[0].status, 'cancelled');
  assert.equal((await chef('kitchen/dish', { id: made.id, on: false })).code, 200);
  assert.ok(!(await page()).includes('Thalipeeth'));
  assert.equal((await go('checkout', { items: [item], expected: 120 })).code, 409);
  assert.equal((await go('state')).state.orders[0].name, NEW.n);

  await chef('kitchen/settings', { cut: { breakfast: '19:30' } });
  html = await page();
  assert.ok(html.includes('data-cutoff="19:30"')); assert.ok(html.includes('Orders close at 7:30 PM'));
});

test('each day has as many dishes as the chef likes, by week or for one date, and only those can be ordered', async () => {
  const k = await boot(), { chef } = k, d = day(2), go = await k.client().customer('9000000015');
  assert.equal((await chef('kitchen/dish', { id: 'pohe', on: false })).code, 409); // on the weekly menu
  for (const week of [[['pohe']], Array(7).fill(['nope']), Array(7).fill([]), Array(7).fill(['upma', 'upma']), Array(7).fill('upma')])
    assert.equal((await chef('kitchen/settings', { week })).code, 400, JSON.stringify(week[0]));
  const every = Array(7).fill(DISHES.map(x => x.id)); assert.deepEqual((await chef('kitchen/settings', { week: every })).state.week, every); // every dish, every day
  assert.equal((await chef('kitchen/settings', { week: Array(7).fill(['upma', 'idli']) })).code, 200);
  assert.equal((await buy(go, [{ key: `${d}|breakfast|idli`, qty: 1 }], 49)).result, 'paid'); // second dish of the day
  assert.equal((await go('checkout', { items: [{ key: `${d}|breakfast|aappe`, qty: 1 }], expected: 49 })).code, 409); // not that day
  // One date gets its own dishes, then goes back to the weekly menu.
  assert.equal((await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: ['paratha', 'upma', 'paratha'] })).code, 400);
  let { state } = await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: ['paratha', 'aappe', 'idli'] }); // idli stays: someone ordered it
  assert.deepEqual(state.edits[`${d}|breakfast`].dishes, ['paratha', 'aappe', 'idli']);
  assert.equal((await buy(go, [{ key: `${d}|breakfast|aappe`, qty: 1 }], 49)).result, 'paid');
  assert.equal((await chef('kitchen/dish', { id: 'paratha', on: false })).code, 409); // chosen for one date
  assert.equal((await chef('kitchen/plate', { date: d, slot: 'breakfast', dish: 'ghaavan', refund: true })).state.edits[`${d}|breakfast`].dishes[0], 'ghaavan'); // an app that hasn't updated
  ({ state } = await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: null }));
  assert.equal(state.edits[`${d}|breakfast`].dishes, undefined);
  assert.equal((await chef('kitchen/dish', { id: 'pohe', on: false })).code, 200);
  const plan = (await go('state')).state.chefPlans[0];
  const c = await go('checkout', { plan: { id: plan.id, start: day(1) }, expected: plan.price });
  assert.equal((await go('checkout/confirm', { payment: c.payment })).state.orders.filter(o => o.plan).length, 7);
  assert.equal((await go('checkout', { plan: { type: 'daily', start: day(1) }, expected: 79 })).code, 400);
});

test('a database from the earlier version upgrades without losing orders', async () => {
  const dir = mkdtempSync(join(tmpdir(), '91k-old-')), run = env => boot({ DATA_DIR: dir, ...env });
  const k = await run(), go = await k.client().customer('9000000016'), d = day(2);
  await buy(go, [{ key: plateOf(d), qty: 1 }], Math.round(price(d)));
  // Put the file back to how the previous version left it.
  const db = new Database(join(dir, '91kitchen.db'));
  db.exec(`ALTER TABLE users DROP COLUMN seen; ALTER TABLE orders DROP COLUMN review; ALTER TABLE orders DROP COLUMN rated; ALTER TABLE orders DROP COLUMN rated_by; DROP TABLE credits; ALTER TABLE payments DROP COLUMN credit; ALTER TABLE orders DROP COLUMN credits; DROP TABLE chef_plans; ALTER TABLE plans DROP COLUMN chef_plan_id; ALTER TABLE plans DROP COLUMN name; DROP INDEX chefs_login; ALTER TABLE chefs DROP COLUMN login; ALTER TABLE chefs DROP COLUMN pass_hash; ALTER TABLE chefs DROP COLUMN pass_set;
    DROP TABLE events; DROP TABLE area_requests; DROP TABLE admins; DROP TABLE secrets; DROP TABLE push_subs; ALTER TABLE users DROP COLUMN whatsapp; DROP TABLE wa_log; ALTER TABLE users DROP COLUMN wa_orders; ALTER TABLE users DROP COLUMN wa_freq; ALTER TABLE users DROP COLUMN cart; ALTER TABLE users DROP COLUMN cart_at; ALTER TABLE orders DROP COLUMN rating; ALTER TABLE dishes DROP COLUMN created; ALTER TABLE plans DROP COLUMN reminded; ALTER TABLE dishes DROP COLUMN discount; UPDATE dishes SET price = 79; UPDATE orders SET dish = NULL; ALTER TABLE orders DROP COLUMN dish_name;
    DROP INDEX chefs_phone; ALTER TABLE chefs DROP COLUMN phone; ALTER TABLE chefs DROP COLUMN active; ALTER TABLE sessions DROP COLUMN admin;
    ALTER TABLE dishes DROP COLUMN photo; ALTER TABLE dishes DROP COLUMN spice; ALTER TABLE dishes DROP COLUMN items; ALTER TABLE dishes DROP COLUMN sample; ALTER TABLE dishes DROP COLUMN active;
    DELETE FROM dishes WHERE id = 'palak';
    INSERT OR REPLACE INTO settings VALUES ('cut', '{"breakfast":"21:15","lunch":"21:00","dinner":"21:00"}');
    INSERT OR REPLACE INTO plates VALUES ('${d}', 'breakfast', 1, '{"n":"Old","portions":7}');
    INSERT OR REPLACE INTO settings VALUES ('week', '["upma","pohe","idli","upma","aappe","ghaavan","pohe"]');
    PRAGMA user_version = 3`);
  db.close();
  const next = await boot({ DATA_DIR: dir }, false), again = next.client(); await again.login('9000000016');
  const { state } = await again('state');
  assert.equal(state.orders.length, 1); assert.equal(state.orders[0].back, 'money'); assert.equal(state.user.credits, 0); assert.equal(state.dishes.at(-1).n, 'Palak Paratha'); assert.equal(state.dishes.at(-1).photo, 'img/palak-paratha.webp'); assert.equal(state.orders[0].dish, ofDay(d).id); assert.equal(state.orders[0].name, ofDay(d).n);
  assert.deepEqual(state.cut, { breakfast: '21:15' }); assert.deepEqual(state.week[0], ['upma']); assert.deepEqual(state.edits[`${d}|breakfast`], { portions: 7 });
  assert.equal(state.closed[`${d}|breakfast`], true); assert.ok(state.dishes.every(x => x.photo && x.items.length && x.on));
  assert.ok(state.dishes.every(x => x.p === 49 && x.off === 10)); assert.equal(state.orders[0].amt, price(d)); // new price, same paid order
  rmSync(dir, { recursive: true, force: true });
});

test('the chef adds an order for a customer who called, and no money or credit moves in the app', async () => {
  const { client, chef, admin } = await boot(), d = day(2), dish = ofDay(d).id, b = { phone: '+91 90000 00071', name: ' Asha Patil ', dish, qty: 2, date: d };
  const cust = client(); await cust.customer('9000000072');
  assert.equal((await client()('kitchen/order', b)).code, 401); assert.equal((await cust('kitchen/order', b)).code, 403); // only the chef
  const r = await chef('kitchen/order', b), o = r.state.orders.find(x => x.id === r.result);
  assert.equal(r.code, 200); assert.equal(r.state.booked[`${d}|breakfast`], 2);
  assert.deepEqual([o.cust, o.phone, o.dish, o.qty, o.amt, o.date, o.status, o.back, o.address], ['Asha Patil', '9000000071', dish, 2, price(d) * 2, d, 'accepted', 'none', '']);

  const other = DISHES.find(x => !WEEK[pd(d).getDay()].includes(x.id)).id;
  for (const bad of [{ phone: '12345' }, { name: ' ' }, { name: 5 }, { qty: 0 }, { qty: 1.5 }, { qty: '2' }, { qty: 51 }, { date: day(-1) }, { date: day(30) }, { date: 'x' }]) assert.equal((await chef('kitchen/order', { ...b, ...bad })).code, 400, JSON.stringify(bad));
  assert.equal((await chef('kitchen/order', { ...b, dish: other })).code, 409);
  assert.equal((await chef('kitchen/order', { ...b, qty: 19 })).code, 409); // 18 of 20 left
  assert.equal((await chef('kitchen/order', { ...b, dish: ofDay(day(0)).id, date: day(0) })).code, 200); // today, long after the cutoff

  // They see it when they sign in, but only the chef can cancel it. Nothing comes back, because the app never had the money.
  const her = client(), { state } = await her.login('9000000071');
  assert.equal(state.user.name, 'Asha Patil'); assert.equal(state.orders.length, 2); assert.equal(state.orders[0].back, 'none');
  assert.equal((await her('orders/cancel', { id: o.id })).code, 409);
  assert.equal((await chef('kitchen/move', { id: o.id, status: 'declined', reason: 0 })).code, 200);
  const after = (await her('state')).state; assert.equal(after.user.credits, 0); assert.equal(after.orders[0].status, 'declined'); assert.equal(after.orders[0].refunded, null);
  assert.equal((await admin('state')).state.creditsOwed, 0);

  // Someone with an account keeps the name and address they gave.
  const again = await chef('kitchen/order', { ...b, phone: '9000000072', name: 'Someone else' }), theirs = again.state.orders.find(x => x.id === again.result);
  assert.equal(theirs.cust, 'Test'); assert.match(theirs.address, /^Flat 1, A wing, Balaji Symphony/);
  for (const status of ['preparing', 'out', 'delivered']) assert.equal((await chef('kitchen/move', { id: theirs.id, status })).code, 200);
  await chef('kitchen/plate', { date: d, slot: 'breakfast', closed: true });
  assert.equal((await chef('kitchen/order', b)).code, 409);
});

test('Palak Paratha gets its stand-in picture, but never in place of an uploaded photo', async () => {
  for (const [before, after] of [['img/photo-soon.webp', 'img/palak-paratha.webp'], ['data:image/webp;base64,AAAA', 'data:image/webp;base64,AAAA']]) {
    const dir = mkdtempSync(join(tmpdir(), '91k-palak-')); await boot({ DATA_DIR: dir });
    const db = new Database(join(dir, '91kitchen.db')); db.prepare("UPDATE dishes SET photo = ? WHERE id = 'palak'").run(before);
    db.exec(BEFORE_LISTS); db.pragma(`user_version = ${db.pragma('user_version', { simple: true }) - 2}`); db.close();
    const k = await boot({ DATA_DIR: dir }, false), { state } = await k.client()('state');
    assert.equal(state.dishes.find(x => x.id === 'palak').photo, after); rmSync(dir, { recursive: true, force: true });
  }
});

test('the admin panel has its own address, its own sign-in and the only say over chefs', async () => {
  const k = await boot(), { admin } = k, root = k.url.replace('/api/', '');
  const get = async (path, host) => { const r = await hit(root + path, { headers: { host } }); return [r.status, r.text]; };
  assert.match((await get('/', 'admin.localhost'))[1], /91kitchen admin/); assert.match((await get('/', 'localhost'))[1], /Healthy, homely breakfast/);
  assert.equal((await get('/admin/', 'localhost'))[0], 404); assert.equal((await get('/app/', 'admin.localhost'))[0], 404);

  // An admin on the shop is an ordinary customer, and that session doesn't open the panel.
  const shop = k.client(), phone = '9000000017';
  const chefIn = k.client('admin.localhost'); // a chef isn't an admin: same reply as anyone, but no way in
  await chefIn('login/code', { phone: CHEF }); assert.equal((await chefIn('login/verify', { phone: CHEF, code: '123456' })).code, 401);
  assert.equal((await chefIn('state')).state.user, null);
  assert.equal((await admin('checkout', {})).code, 404); assert.equal((await admin('kitchen/settings', { paused: true })).code, 404);

  await shop.login(phone);
  assert.equal((await shop('state')).state.user.role, 'customer'); assert.equal((await shop('state')).state.chefs, undefined);
  const add = await admin('admin/chef', { name: 'Second Chef', phone }), id = add.state.chefs.at(-1).id;
  assert.equal((await shop('state')).state.user.role, 'chef');
  assert.equal((await admin('admin/chef', { name: 'Twin', phone })).code, 409); assert.equal((await admin('admin/chef', { name: 'X', phone: '123' })).code, 400);
  assert.equal((await shop('kitchen/chef', { about: 'Mine' })).code, 200);
  assert.deepEqual((await k.client()('state')).state.chef, { name: 'Shreeraj Gharat', about: '' }); // own profile only
  await admin('admin/chef', { id, on: false });
  assert.equal((await shop('state')).state.user.role, 'customer'); assert.equal((await shop('kitchen/settings', { paused: true })).code, 403);
});

test('an admin adds and removes other admins, but never an owner or themselves', async () => {
  const k = await boot(), { admin, chef } = k, phone = '9000000031', other = k.client('admin.localhost');
  const tryIn = async c => { await c('login/code', { phone }); return (await c('login/verify', { phone, code: '123456' })).code; };
  assert.equal(await tryIn(k.client('admin.localhost')), 401); // not an admin yet
  assert.equal((await chef('admin/admin', { name: 'X', phone })).code, 404); assert.equal((await other('admin/admin', { name: 'X', phone })).code, 401);
  for (const bad of [{ name: '', phone }, { name: 'X', phone: '123' }]) assert.equal((await admin('admin/admin', bad)).code, 400);
  assert.equal((await admin('admin/admin', { name: 'Again', phone: ADMIN })).code, 409);
  const { state } = await admin('admin/admin', { name: 'Second Admin', phone: '+91 ' + phone }), id = state.admins.at(-1).id;
  assert.deepEqual(state.admins, [{ phone: ADMIN, name: 'Owner', owner: true }, { id, name: 'Second Admin', phone, by: ADMIN }]);
  assert.equal((await admin('admin/admin', { name: 'Twin', phone })).code, 409);
  assert.equal((await chef('state')).state.admins, undefined); assert.equal((await k.client()('state')).state.admins, undefined); // only admins see the list

  // The new admin has full use of the panel, with no way to lock out the owner or themselves.
  const db = new Database(join(k.dir, '91kitchen.db')); db.exec('DELETE FROM otps'); db.close(); // skip the 30-second wait
  assert.equal(await tryIn(other), 200); assert.equal((await other('state')).state.user.role, 'admin');
  assert.equal((await other('admin/admin', { id, remove: true })).code, 409); assert.equal((await other('admin/admin', { remove: true })).code, 404);

  // Removing them ends their session at once.
  assert.equal((await admin('admin/admin', { id, remove: true })).state.admins.length, 1);
  assert.equal((await other('state')).state.user, null); assert.equal((await other('admin/chef', { id: 1, on: false })).code, 401);
});

test('two delivery locations, switched on and off by an admin', async () => {
  const k = await boot(), { admin } = k, page = async () => (await fetch(k.url.replace('/api/', '/'))).text();
  const b = { name: 'Second Society', address: 'Sector 5', pincode: '410206', lat: 19.02, lng: 73.12, radius: 400, map: 'https://maps.app.goo.gl/uDutzyqiCdyX2Vpy5' };
  assert.equal((await admin('admin/area', { ...b, map: 'javascript:alert(1)' })).code, 400); assert.equal((await admin('admin/area', { ...b, map: 'https://evil.test/maps.app.goo.gl/' })).code, 400);
  const id = (await admin('admin/area', b)).state.areas.at(-1).id, anon = k.client();
  assert.equal((await anon('state')).state.areas.length, 3); assert.match(await page(), /only inside .*Balaji Symphony.*Readitorium Panvel.* and .*Second Society/);
  await admin('admin/area', { id, on: false });
  assert.equal((await anon('state')).state.areas.length, 2); assert.ok(!(await page()).includes('Second Society'));
  assert.equal((await admin('state')).state.areas.length, 3); // still listed for the admin
  await admin('admin/area', { id, on: true }); assert.equal((await anon('state')).state.areas.length, 3);
  
  // Removing it frees the people who chose it, and leaves their orders alone.
  const go = k.client(), d = day(2); await go.login('9000000018'); await go('profile', { name: 'R', line: 'Desk 4', area: id });
  assert.equal((await buy(go, [{ key: plateOf(d), qty: 1 }], Math.round(price(d)))).result, 'paid');
  assert.equal((await admin('admin/area', { id, remove: true })).state.areas.length, 2);
  const mine = (await go('state')).state; assert.equal(mine.user.addr.area, null); assert.equal(mine.orders.length, 1);
  assert.match((await admin('state')).state.orders[0].address, /Desk 4, Second Society/);
  assert.equal((await admin('admin/area', { id, remove: true })).code, 404);

  const full = 'https://www.google.com/maps/place/Readitorium+Panvel/@19.0090569,73.1008066,14z/data=!4m7!3m6!1s0x0:0x0!8m2!3d18.9981405!4d73.1257165';
  assert.deepEqual((await admin('admin/place', { link: full })).result, { name: 'Readitorium Panvel', lat: 18.9981405, lng: 73.1257165 }); // the place, not where the map was scrolled to
  for (const link of ['http://169.254.169.254/', 'https://evil.test/maps.app.goo.gl/abcdef', 'https://maps.app.goo.gl.evil.test/abcdef', '']) assert.equal((await admin('admin/place', { link })).code, 400, link);
  assert.equal((await go('admin/place', { link: full })).code, 404);

  for (const off of [1, 2]) await admin('admin/area', { id: off, on: false }); assert.match(await page(), /our delivery area/);
});

test('visits, rough locations and area requests reach the admin panel, and only there', async () => {
  const k = await boot(), shop = k.client(), v = n => String(n).repeat(32).slice(0, 32);
  const go = (visit, name, more) => hit(k.url + 'track', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visit, name, ...more }) });
  for (const [visit, names] of [[v(1), ['visit', 'add', 'cart', 'pay', 'paid']], [v(2), ['visit', 'visit', 'add']], [v(3), ['visit', 'plans']]]) for (const n of names) assert.equal((await go(visit, n)).status, 204);
  for (const [a, b, c] of [['me', 'visit'], [v(1), 'made-up'], [v(1), 'elsewhere'], [v(1), 'elsewhere', { lat: 51, lng: 0 }]]) assert.equal((await go(a, b, c)).status, 400);
  await go(v(4), 'elsewhere', { lat: 19.04712345, lng: 73.06991234 }); await go(v(5), 'elsewhere', { lat: 19.0473, lng: 73.0701 });
  await go(v(6), 'add', { lat: 19.04712345, lng: 73.06991234 }); // a position is kept for "elsewhere" only

  assert.equal((await shop('area-request', { place: 'x', pincode: '410210' })).code, 400);
  assert.equal((await shop('area-request', { place: 'Green Park', pincode: '41' })).code, 400);
  assert.equal((await shop('area-request', { place: 'Green Park', pincode: '410210', phone: '123' })).code, 400);
  const asked = await shop('area-request', { place: ' Green Park, Kharghar ', pincode: '410210', phone: '+91 90000 00051' });
  assert.equal(asked.code, 200); assert.equal(asked.state.insights, undefined); assert.equal((await k.chef('state')).state.insights, undefined);

  const { insights } = (await k.admin('state')).state;
  assert.deepEqual(insights[7].steps, [4, 3, 1, 1, 1, 1, 1]); // paid without a code: already signed in
  assert.equal(insights[7].other.plans, 1); assert.equal(insights[30].other.elsewhere, 2);
  assert.equal(insights.wanted.length, 1); assert.equal(insights.wanted[0].n, 2); assert.equal(insights.wanted[0].lat, 19.047);
  const [r] = insights.requests;
  assert.equal(r.place, 'Green Park, Kharghar'); assert.equal(r.phone, '9000000051');
  assert.equal((await shop('admin/area-request', { id: r.id })).code, 404);
  assert.equal((await k.admin('admin/area-request', { id: r.id })).state.insights.requests.length, 0);
});

// A stand-in for a browser maker's push service, or for Twilio. Records every request; '/gone' answers 410.
async function fakeService() {
  const got = [], srv = createServer(async (req, res) => {
    const parts = []; for await (const b of req) parts.push(b);
    got.push({ path: req.url, headers: req.headers, body: Buffer.concat(parts) });
    res.writeHead(req.url.endsWith('/gone') ? 410 : 201, { 'content-type': 'application/json' }).end('{"sid":"SM1"}');
  }).listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  started.push(() => new Promise(r => srv.close(r)));
  return { got, host: `127.0.0.1:${srv.address().port}`, until: async n => { for (let i = 0; i < 100 && got.length < n; i++) await new Promise(r => setTimeout(r, 30)); assert.equal(got.length, n); } };
}
// What the browser does with a push message: check the signature, then decrypt it (RFC 8291 / 8292).
function openPush({ headers, body }, browser, auth, serverKey, endpoint) {
  assert.equal(headers['content-encoding'], 'aes128gcm');
  const [, jwt, k] = /^vapid t=([\w-]+\.[\w-]+\.[\w-]+), k=([\w-]+)$/.exec(headers.authorization);
  assert.equal(k, serverKey);
  const [h, c, sig] = jwt.split('.'), raw = Buffer.from(k, 'base64url');
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
  assert.ok(verify('sha256', Buffer.from(`${h}.${c}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(c, 'base64url')).aud, new URL(endpoint).origin);
  const salt = body.subarray(0, 16), len = body[20], as = body.subarray(21, 21 + len), data = body.subarray(21 + len), ua = browser.getPublicKey();
  const ikm = Buffer.from(hkdfSync('sha256', browser.computeSecret(as), auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, as]), 32));
  const d = createDecipheriv('aes-128-gcm', Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16)), Buffer.from(hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12)));
  d.setAuthTag(data.subarray(-16));
  const plain = Buffer.concat([d.update(data.subarray(0, -16)), d.final()]);
  assert.equal(plain.at(-1), 2); // the only record
  return JSON.parse(plain.subarray(0, -1));
}
const browserKeys = () => { const b = createECDH('prime256v1'); b.generateKeys(); return { b, auth: randomBytes(16) }; };
const subOf = (url, { b, auth }) => ({ endpoint: url, keys: { p256dh: b.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } });

test('push: a browser subscribes, gets its order updates encrypted and signed, and is forgotten once gone', async () => {
  const svc = await fakeService(), k = await boot({ PUSH_TEST_HOST: svc.host }), { chef } = k, go = await k.client().customer('9000000041'), d = day(2);
  const { state } = await go('state'), key = state.notify.push, me = browserKeys(), url = `http://${svc.host}/sub/1`;
  assert.match(key, /^[\w-]{87}$/); assert.equal(state.notify.whatsapp, false);
  assert.equal((await k.client()('state')).state.notify.push, key); // public, and the same for everyone
  assert.equal((await go('whatsapp', { on: true })).code, 409); // not set up on this server
  assert.equal((await k.client()('push', subOf(url, me))).code, 401);
  for (const bad of [subOf('https://evil.test/x', me), { ...subOf(url, me), keys: { p256dh: 'AAAA', auth: 'AAAA' } }, { endpoint: url }])
    assert.equal((await go('push', bad)).code, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await go('push', subOf(url, me))).code, 200);
  const gone = browserKeys(); await go('push', subOf(`http://${svc.host}/gone`, gone));

  await buy(go, [{ key: plateOf(d), qty: 1 }], price(d));
  const id = (await go('state')).state.orders[0].id;
  await chef('kitchen/move', { id, status: 'accepted' }); await svc.until(2);
  const mine = svc.got.find(r => r.path === '/sub/1');
  assert.deepEqual(openPush(mine, me.b, me.auth, key, url), { title: 'Chef has your order', body: `${ofDay(d).n} is confirmed for ${new Date(d + 'T00:00').toLocaleDateString('en-IN', { weekday: 'long' })}.`, url: '/app/?tab=orders', tag: 'order-' + id.slice(4) });
  assert.equal(mine.headers.ttl, '43200');
  await chef('kitchen/move', { id, status: 'preparing' }); // no message for this step
  await chef('kitchen/move', { id, status: 'out' }); await svc.until(3); // the gone browser was dropped after its 410
  assert.equal(openPush(svc.got[2], me.b, me.auth, key, url).title, 'On the way');
  assert.equal((await go('push/off', { endpoint: url })).code, 200);
  await chef('kitchen/move', { id, status: 'delivered' }); await new Promise(r => setTimeout(r, 200));
  assert.equal(svc.got.length, 3);
});

// A stand-in for Twilio: approval checks answer from status(name); messages are recorded.
// Templates Meta hasn't been sent yet have no id in the file, so they get a made-up one here.
const NEW_SIDS = Object.fromEntries(['order_confirmed_v2', 'win_back_v2', 'order_declined_credit', 'menu_changed_credit'].map((n, i) => [n, 'HX' + String(i).repeat(32)]));
const SIDS = { ...NEW_SIDS, ...JSON.parse(readFileSync(new URL('../server/whatsapp-templates.json', import.meta.url))) }, NAMES = Object.fromEntries(Object.entries(SIDS).map(([n, s]) => [s, n]));
async function fakeTwilio(status = () => 'approved') {
  const got = [], srv = createServer(async (req, res) => {
    const parts = []; for await (const b of req) parts.push(b);
    if (req.url.endsWith('/ApprovalRequests')) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ whatsapp: { status: status(NAMES[req.url.split('/')[3]]) } }));
    got.push({ path: req.url, headers: req.headers, form: Object.fromEntries(new URLSearchParams(Buffer.concat(parts).toString())) });
    res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({ sid: 'SM' + got.length }));
  }).listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  started.push(() => new Promise(r => srv.close(r)));
  const url = `http://127.0.0.1:${srv.address().port}`;
  const sent = name => got.filter(g => g.form.ContentSid === SIDS[name]).map(g => ({ to: g.form.To.slice(-10), ...JSON.parse(g.form.ContentVariables) }));
  const settle = async () => { let n = -1; while (n !== got.length) { n = got.length; await new Promise(r => setTimeout(r, 150)); } }; // until nothing new arrives
  return { got, url, sent, settle, env: { WHATSAPP_TEST_SIDS: JSON.stringify(NEW_SIDS), TWILIO_API_URL: url, TWILIO_CONTENT_URL: url, TWILIO_API_KEY: 'AC' + 'a'.repeat(32), TWILIO_API_SECRET: 'tok', TWILIO_WHATSAPP_FROM: '+19153549763' } };
}
const longDay = d => new Date(d + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
const at = hm => `${day(0)}T${hm}:00+05:30`;
const fromTwilio = async (k, path, params) => {
  const sig = createHmac('sha1', 'tok').update('http://localhost/api/' + path + Object.keys(params).sort().map(x => x + params[x]).join('')).digest('base64');
  return hit(k.url + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': sig }, body: new URLSearchParams(params).toString() });
};
const reply = (k, phone, Body, MessageSid = 'IN' + Math.random()) => fromTwilio(k, 'twilio-inbound', { From: 'whatsapp:+91' + phone, Body, To: 'whatsapp:+19153549763', MessageSid });
const moveTo = async (chef, id, ...steps) => { for (const status of steps) assert.equal((await chef('kitchen/move', { id, status, ...(status === 'declined' && { reason: 0 }) })).code, 200); };

test('WhatsApp order updates: only approved templates, only to people who agreed, and replies rate the breakfast', async () => {
  const tw = await fakeTwilio(n => n === 'out_for_delivery' ? 'pending' : 'approved');
  const k = await boot(tw.env), { chef, admin } = k;
  await chef('test/daily', { at: at('09:00') }); // the hourly approval check, now
  const [a, b] = await Promise.all(['9000000091', '9000000092'].map(p => k.client().customer(p)));
  assert.equal((await a('whatsapp', { orders: 'yes' })).code, 400);
  assert.equal((await a('whatsapp', { orders: true })).state.user.waOrders, true); // b never agreed
  const d = day(2);
  await buy(a, [{ key: plateOf(d), qty: 2 }], 2 * price(d)); await buy(b, [{ key: plateOf(d), qty: 1 }], price(d));
  await tw.settle();
  const mine = (await a('state')).state.orders[0];
  assert.deepEqual(tw.sent('order_confirmed_v2'), [{ to: '9000000091', 1: 'Test', 2: `${ofDay(d).n} ×2`, 3: longDay(d), 4: '8:30–9:30 AM', 5: 'Flat 1, A wing, Balaji Symphony', 6: mine.id }]);
  assert.equal(tw.got[0].path, `/2010-04-01/Accounts/AC${'a'.repeat(32)}/Messages.json`);
  assert.equal(tw.got[0].form.From, 'whatsapp:+19153549763');

  await moveTo(chef, mine.id, 'accepted', 'preparing', 'out'); await tw.settle();
  assert.deepEqual(tw.sent('out_for_delivery'), []); // not approved yet, so never sent
  await moveTo(chef, mine.id, 'delivered'); await tw.settle();
  assert.deepEqual(tw.sent('delivered_rate'), [{ to: '9000000091', 1: ofDay(d).n, 2: 'Test' }]);
  // The delivery is in two days, but a rating is for a recent breakfast: move it to yesterday.
  const db = new Database(join(k.dir, '91kitchen.db')); db.prepare('UPDATE orders SET date = ? WHERE id = ?').run(day(-1), +mine.id.slice(4)); db.close();
  assert.match((await reply(k, '9000000091', ' 5 ')).text, /Thank you! We’ll tell the chef/);
  assert.equal((await a('state')).state.orders.find(o => o.id === mine.id).rating, 5);
  assert.match((await reply(k, '9000000091', '4')).text, /sends updates from 91kitchen/); // nothing left to rate

  // Declined: told, then told again once the refund has gone through.
  assert.equal((await a('whatsapp', { orders: true })).code, 200);
  await buy(a, [{ key: plateOf(day(3)), qty: 1 }], price(day(3)));
  const next = (await a('state')).state.orders.find(o => o.date === day(3));
  beforeCredits(k.dir);
  await moveTo(chef, next.id, 'declined'); await tw.settle();
  assert.deepEqual(tw.sent('order_declined'), [{ to: '9000000091', 1: 'Test', 2: ofDay(day(3)).n, 3: longDay(day(3)), 4: String(price(day(3))) }]);
  assert.deepEqual(tw.sent('refund_done'), [{ to: '9000000091', 1: 'Test', 2: String(price(day(3))), 3: next.id }]);

  // The chef takes a dish off a day people ordered it for: asked first, then they're refunded and told.
  const e = day(4), keep = WEEK[pd(e).getDay()].find(id => id !== ofDay(e).id);
  await buy(a, [{ key: plateOf(e), qty: 1 }], price(e));
  const off = await chef('kitchen/plate', { date: e, slot: 'breakfast', dishes: [keep] });
  assert.equal(off.code, 409); assert.equal(off.offMenu, 1); assert.match(off.error, /One customer has ordered .+ Taking it off cancels that order and gives the meals back as credits/);
  beforeCredits(k.dir);
  assert.equal((await chef('kitchen/plate', { date: e, slot: 'breakfast', dishes: [keep], refund: true })).code, 200); await tw.settle();
  assert.equal((await a('state')).state.orders.find(o => o.date === e).status, 'cancelled');
  assert.deepEqual(tw.sent('menu_changed'), [{ to: '9000000091', 1: 'Test', 2: ofDay(e).n, 3: longDay(e), 4: String(price(e)), 5: e }]);
  // The weekly menu too.
  const f = day(5); await buy(a, [{ key: plateOf(f), qty: 1 }], price(f));
  const week = (await chef('state')).state.week.map((l, i) => i === pd(f).getDay() ? l.filter(x => x !== ofDay(f).id).concat(l.length === 1 ? ['upma', 'idli'].filter(x => x !== l[0]).slice(0, 1) : []) : l);
  assert.equal((await chef('kitchen/settings', { week })).code, 409);
  assert.equal((await chef('kitchen/settings', { week, refund: true })).code, 200); await tw.settle();
  assert.deepEqual(tw.sent('menu_changed_credit'), [{ to: '9000000091', 1: 'Test', 2: ofDay(f).n, 3: longDay(f), 4: '1 meal credit', 5: f }]);
  // And a declined one, two meals this time.
  const g = day(6); await buy(a, [{ key: plateOf(g), qty: 2 }], 2 * price(g));
  await moveTo(chef, (await a('state')).state.orders.find(o => o.date === g).id, 'declined'); await tw.settle();
  assert.deepEqual(tw.sent('order_declined_credit'), [{ to: '9000000091', 1: 'Test', 2: ofDay(g).n, 3: longDay(g), 4: '2 meal credits' }]);
  assert.equal(tw.sent('order_declined').length, 1);
  assert.equal(tw.sent('menu_changed').length, 1); assert.equal((await a('state')).state.user.credits, 3); // credits, so nobody is told about a refund

  assert.equal(tw.got.filter(g => g.form.To.endsWith('9000000092')).length, 0); // b agreed to nothing
  const panel = (await admin('state')).state.whatsapp;
  assert.deepEqual(panel.find(t => t.name === 'out_for_delivery'), { name: 'out_for_delivery', status: 'pending', marketing: false, sent: 0 });
  assert.equal(panel.find(t => t.name === 'menu_changed').sent, 1);
  assert.equal((await a('state')).state.whatsapp, undefined); // only admins see it
});

test('evening WhatsApp: what’s in the cart, a dish they liked, the weekly menu or tomorrow’s, one a day, and STOP ends it', async () => {
  const tw = await fakeTwilio(), push = await fakeService();
  const k = await boot({ ...tw.env, PUSH_TEST_HOST: push.host }), t = day(1), menu = WEEK[pd(t).getDay()];
  const names = menu.map(id => DISHES.find(x => x.id === id).n), said = names.length > 1 ? names.slice(0, -1).join(', ') + ' or ' + names.at(-1) : names[0];
  const [cart, weekly, liked, plain, ordered, quiet] = await Promise.all(['9000000101', '9000000102', '9000000103', '9000000104', '9000000105', '9000000106'].map(p => k.client().customer(p)));
  for (const c of [cart, weekly, liked, plain, ordered]) assert.equal((await c('whatsapp', { on: true })).code, 200); // quiet only has push
  assert.equal((await weekly('whatsapp', { freq: 'weekly' })).state.user.waFreq, 'weekly');
  assert.equal((await cart('cart', { items: [{ key: `${t}|breakfast|${menu.at(-1)}`, qty: 1 }, { key: `${t}|breakfast|nonsense`, qty: 1 }] })).code, 200);
  assert.equal((await cart('cart', { items: [{ key: 'x', qty: 1 }] })).code, 400);
  await buy(ordered, [{ key: plateOf(t), qty: 1 }], price(t)); // already ordered: nothing
  // liked had this dish before and rated it 5.
  const old = day(4); await buy(liked, [{ key: `${old}|breakfast|${ofDay(old).id}`, qty: 1 }], price(old));
  const db = new Database(join(k.dir, '91kitchen.db'));
  db.prepare("UPDATE orders SET date = ?, status = 'delivered', rating = 5, dish = ?, dish_name = ? WHERE user_id = (SELECT id FROM users WHERE phone = '9000000103')").run(day(-3), menu[0], names[0]); db.close();
  const me = browserKeys(), key = (await quiet('state')).state.notify.push; await quiet('push', subOf(`http://${push.host}/q`, me));

  assert.equal((await quiet('test/daily', { at: at('18:59') })).result, 0); // too early
  const sunday = new Date(at('19:05')).getDay() === 0;
  assert.equal((await quiet('test/daily', { at: at('19:05') })).result, 4 + sunday);
  await tw.settle(); await push.until(1);
  assert.deepEqual(tw.sent('cart_waiting'), [{ to: '9000000101', 1: 'Test', 2: names.at(-1), 3: '11:59 PM', 4: menu.at(-1) }]);
  assert.deepEqual(tw.sent('reorder'), [{ to: '9000000103', 1: 'Test', 2: names[0], 3: menu[0] }]);
  assert.deepEqual(tw.sent('menu_reminder_v2'), [{ to: '9000000104', 1: 'Test', 2: said, 3: '11:59 PM', 4: menu.join(',') }]);
  assert.equal(tw.sent('weekly_menu').length, +sunday); // weekly: only on Sundays
  assert.equal(tw.got.filter(g => /910[56]$/.test(g.form.To)).length, 0);
  assert.deepEqual(openPush(push.got[0], me.b, me.auth, key, `http://${push.host}/q`), { title: 'Tomorrow’s breakfast', body: `${said}. Order by 11:59 PM tonight.`, url: '/app/', tag: 'menu-' + t });

  const n = tw.got.length;
  await quiet('test/daily', { at: at('19:30') }); await tw.settle();
  assert.equal(tw.got.length, n); // one marketing message a day

  assert.match((await reply(k, '9000000104', 'STOP')).text, /won’t get WhatsApp messages from 91kitchen/);
  let u = (await plain('state')).state.user; assert.deepEqual([u.whatsapp, u.waOrders], [false, false]);
  assert.match((await reply(k, '9000000104', 'start')).text, /updates on your orders, and tomorrow’s menu/);
  u = (await plain('state')).state.user; assert.deepEqual([u.whatsapp, u.waOrders], [true, true]);
});

test('daily WhatsApp: a plan running out, a new dish for people who stopped ordering, and a new area for those who asked', async () => {
  const tw = await fakeTwilio(n => n === 'menu_reminder_v2' ? 'pending' : 'approved');
  const k = await boot(tw.env), { chef, admin } = k;
  const [p, gone, fresh] = await Promise.all(['9000000111', '9000000112', '9000000115'].map(x => k.client().customer(x)));
  await p('whatsapp', { orders: true }); await gone('whatsapp', { on: true }); await fresh('whatsapp', { on: true });
  const c = await p('checkout', { plan: { id: 1, start: day(1) }, expected: 329 });
  await p('checkout/confirm', { payment: c.payment });
  await buy(gone, [{ key: plateOf(day(2)), qty: 1 }], price(day(2)));
  const db = new Database(join(k.dir, '91kitchen.db'));
  const planOrders = db.prepare('SELECT id, date FROM orders WHERE plan_id IS NOT NULL ORDER BY date').all();
  planOrders.slice(0, -2).forEach((o, i) => db.prepare('UPDATE orders SET date = ? WHERE id = ?').run(day(-1 - i), o.id)); // five eaten, two left
  db.prepare("UPDATE orders SET date = ?, status = 'delivered' WHERE user_id = (SELECT id FROM users WHERE phone = '9000000112')").run(day(-11)); db.close();
  assert.equal((await chef('kitchen/dish', NEW)).code, 200); // a new dish to tell them about

  await chef('test/daily', { at: at('11:30') }); await tw.settle();
  assert.deepEqual(tw.sent('plan_ending_v2'), [{ to: '9000000111', 1: 'Test', 2: '2', 3: longDay(planOrders.at(-1).date) }]);
  assert.deepEqual(tw.sent('win_back_v2'), [{ to: '9000000112', 1: 'Test', 2: NEW.n }]);
  await chef('test/daily', { at: at('11:45') }); await tw.settle();
  assert.equal(tw.sent('plan_ending_v2').length + tw.sent('win_back_v2').length, 2); // once each

  // The evening menu falls back to the first template while the new one waits for approval.
  await chef('test/daily', { at: at('19:10') }); await tw.settle();
  assert.equal(tw.sent('menu_reminder_v2').length, 0);
  assert.deepEqual(tw.sent('menu_reminder').map(m => m.to), ['9000000115']); // gone already had one marketing message today

  await k.client()('area-request', { place: 'Lake View, Thane', pincode: '400601', phone: '9000000113' });
  await k.client()('area-request', { place: 'Somewhere else', pincode: '400602', phone: '9000000114' });
  const area = { name: 'Lake View', address: 'Pokhran Road 2, Thane', pincode: '400601', lat: 19.2, lng: 72.97, radius: 300 };
  assert.equal((await admin('admin/area', area)).code, 200); await tw.settle();
  assert.deepEqual(tw.sent('area_live'), [{ to: '9000000113', 1: 'Lake View', 2: '11:59 PM' }]);
  const id = (await admin('state')).state.areas.find(a => a.name === 'Lake View').id;
  await admin('admin/area', { id, on: false }); await admin('admin/area', { id, on: true }); await tw.settle();
  assert.equal(tw.sent('area_live').length, 1); // told once
});

test('WhatsApp after three deliveries: asks once to tell a neighbour', async () => {
  const tw = await fakeTwilio(), k = await boot(tw.env), { chef } = k, go = await k.client().customer('9000000121');
  await go('whatsapp', { on: true });
  for (const n of [2, 3, 4, 5]) await buy(go, [{ key: plateOf(day(n)), qty: 1 }], price(day(n)));
  const ids = (await go('state')).state.orders.map(o => o.id);
  for (const id of ids) await moveTo(chef, id, 'accepted', 'preparing', 'out', 'delivered');
  await tw.settle();
  assert.deepEqual(tw.sent('refer_neighbour'), [{ to: '9000000121', 1: 'Test', 2: '3', 3: 'Balaji Symphony' }]);
});

test('the chef console has its own address, and one sign-in covers it and the shop but not the admin panel', async () => {
  await assert.rejects(boot({ CHEF_URL: 'http://chef.example.com' }), /server exited/); // must sit under SITE_URL to share the sign-in
  await assert.rejects(boot({ CHEF_URL: 'http://chef.localhost' }), /server exited/); // browsers refuse a cookie for all of localhost
  const k = await boot({ SITE_URL: 'http://91kitchen.test', ADMIN_URL: 'http://admin.localhost', CHEF_URL: 'http://chef.91kitchen.test' }), root = k.url.replace('/api/', ''), phone = '9000000081';
  const ask = async (host, path, body, cookie = '') => {
    const r = await hit(k.url + path, body ? { method: 'POST', headers: { host, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) } : { headers: { host, cookie } });
    return { ...r, json: JSON.parse(r.text) };
  };
  await ask('localhost', 'login/code', { phone });
  const signed = await ask('localhost', 'login/verify', { phone, code: '123456' });
  assert.equal(signed.cookies.length, 1);
  assert.match(signed.cookie, /^shared-session=[\w-]{43}; Domain=91kitchen.test; Path=\/; HttpOnly; SameSite=Lax; Max-Age=5184000$/);
  const jar = signed.cookie.split(';')[0], token = jar.split('=')[1];
  const onChef = await ask('chef.91kitchen.test', 'state', null, jar);
  assert.equal(onChef.json.state.user.phone, phone); // no second sign-in
  assert.deepEqual(onChef.json.state.hosts, { site: 'http://91kitchen.test', chef: 'http://chef.91kitchen.test' });
  assert.equal((await ask('admin.localhost', 'state', null, jar)).json.state.user, null);

  // Someone signed in before the chef address existed keeps their session, moved to the shared cookie.
  const old = await ask('localhost', 'state', null, `session=${token}`);
  assert.equal(old.json.state.user.phone, phone);
  assert.deepEqual(old.cookies.map(c => c.split(';')[0]), ['session=', `shared-session=${token}`]);
  assert.equal((await ask('localhost', 'state', null, jar)).cookies.length, 0); // nothing to move once it has the new one

  // The chef address opens on the console. The shop's address is unchanged.
  const page = async (host, path) => { const r = await hit(root + path, { headers: { host } }); return [r.status, r.text]; };
  const [code, html] = await page('chef.91kitchen.test', '/');
  assert.equal(code, 200); assert.ok(html.includes('<head>\n<base href="/app/">')); assert.ok(html.includes('<body data-console="chef">'));
  assert.ok((await page('chef.91kitchen.test', '/app/'))[1].includes('data-console="chef"'));
  assert.ok(!(await page('localhost', '/app/'))[1].includes('data-console'));
  assert.equal((await page('chef.91kitchen.test', '/admin/'))[0], 404);

  // Signing out on either address signs out of both.
  const out = await ask('chef.91kitchen.test', 'logout', {}, jar);
  assert.deepEqual(out.cookies.map(c => c.split(';')[0]), ['session=', 'shared-session=']);
  assert.match(out.cookies[1], /Domain=91kitchen.test.*Max-Age=0$/);
  assert.equal((await ask('localhost', 'state', null, jar)).json.state.user, null);
});

test('the admin’s lists: customers, WhatsApp messages and reviews, and nobody else can read them', async () => {
  const tw = await fakeTwilio(), k = await boot(tw.env), { chef, admin } = k, d = day(2);
  await chef('test/daily', { at: at('09:00') });
  const a = await k.client().customer('9000000121'), b = await k.client().customer('9000000122');
  await a('profile', { name: 'Asha 100%', line: 'Flat 7', area: 1 }); await a('whatsapp', { orders: true });
  await buy(a, [{ key: plateOf(d), qty: 2 }], 2 * price(d));
  await chef('kitchen/order', { phone: '9000000123', name: 'Phone <b>', dish: ofDay(d).id, qty: 1, date: d });
  const list = async (path, body = {}) => { const r = await admin('admin/' + path, body); assert.equal(r.code, 200); assert.equal(r.state, undefined); return r; };
  for (const path of ['customers', 'customer', 'messages', 'reviews']) {
    assert.equal((await a('admin/' + path, {})).code, 404); assert.equal((await chef('admin/' + path, {})).code, 404); // not on the shop's address
    assert.equal((await k.client('admin.localhost')('admin/' + path, {})).code, 401);
  }

  const names = r => r.rows.map(c => c.name).sort(), everyone = await list('customers');
  assert.deepEqual(names(everyone), ['Asha 100%', 'Phone <b>', 'Test']); assert.equal(everyone.total, 3); assert.equal(everyone.joined, 2); // the chef isn't a customer
  const asha = everyone.rows.find(c => c.phone === '9000000121');
  assert.deepEqual([asha.orders, asha.spent, asha.credits, asha.address, asha.updates, asha.news], [1, 2 * price(d), 0, 'Flat 7, Balaji Symphony', true, false]);
  assert.ok(Date.now() - asha.seen < 60e3); assert.equal(everyone.rows.find(c => c.phone === '9000000123').seen, null);
  assert.deepEqual(names(await list('customers', { show: 'in', days: 7 })), ['Asha 100%', 'Test']);
  assert.deepEqual(names(await list('customers', { show: 'never' })), ['Test']); assert.deepEqual(names(await list('customers', { show: 'ordered' })), ['Asha 100%', 'Phone <b>']);
  for (const q of ['asha', '0%', '+91 90000 00121', '00121']) assert.deepEqual(names(await list('customers', { q })), ['Asha 100%'], q);
  assert.deepEqual(names(await list('customers', { q: '_' })), []); assert.equal((await list('customers', { show: 'toString', q: { x: 1 } })).rows.length, 0);
  const { insights } = (await admin('state')).state; assert.deepEqual(insights[7].people, { signedIn: 2, accounts: 2 });

  // Delivery: Twilio reports in any order, and only Twilio can.
  await tw.settle();
  const [m] = (await list('messages')).rows, sid = 'SM' + (tw.got.findIndex(g => g.form.ContentSid === SIDS.order_confirmed_v2) + 1);
  assert.equal(m.template, 'order_confirmed_v2'); assert.equal(m.status, 'sent'); assert.match(m.text, /^Hi Asha, your breakfast is booked: .* ×2 for .* at Flat 7, Balaji Symphony/); assert.doesNotMatch(m.text, /\{\{/);
  assert.equal(tw.got[0].form.StatusCallback, 'http://localhost/api/twilio-status');
  const status = async s => { assert.equal((await fromTwilio(k, 'twilio-status', { MessageSid: sid, MessageStatus: s })).status, 204); return (await list('messages')).rows.find(x => x.id === m.id).status; };
  assert.equal((await hit(k.url + 'twilio-status', { method: 'POST', body: `MessageSid=${sid}&MessageStatus=failed` })).status, 403);
  assert.equal(await status('queued'), 'sent'); assert.equal(await status('read'), 'read'); assert.equal(await status('delivered'), 'read'); assert.equal(await status('undelivered'), 'read');

  // A rating and a comment by WhatsApp. Twilio sending the same reply twice keeps one.
  const id = (await a('state')).state.orders[0].id, other = (await b('state')).state.orders;
  assert.equal(other.length, 0); assert.equal((await a('orders/rate', { id, rating: 4 })).code, 409); // not delivered yet
  await moveTo(chef, id, 'accepted', 'preparing', 'out', 'delivered'); await tw.settle();
  const db = new Database(join(k.dir, '91kitchen.db')); db.prepare('UPDATE orders SET date = ? WHERE id = ?').run(day(-1), +id.slice(4)); db.close();
  await reply(k, '9000000121', 'Hello?', 'IN1'); await reply(k, '9000000121', 'Hello?', 'IN1');
  assert.match((await reply(k, '9000000121', '3')).text, /reply here/);
  assert.match((await reply(k, '9000000121', 'Thoda <thanda> tha')).text, /added that to your review/);
  assert.match((await reply(k, '9000000121', 'Kal ka menu?')).text, /sends updates/); // one comment; the rest is only kept
  const replies = await list('messages', { show: 'replies' });
  assert.deepEqual(replies.rows.map(r => r.text), ['Kal ka menu?', 'Thoda <thanda> tha', '3', 'Hello?']); assert.equal(replies.week.replies, 4);
  assert.ok((await list('messages', { show: 'orders' })).rows.every(r => r.template !== 'reply')); assert.equal((await list('messages', { show: 'marketing' })).rows.length, 0);
  assert.equal((await list('messages', { q: '9000000122' })).rows.length, 0);
  let r = (await list('reviews')).rows; assert.equal(r.length, 1); assert.deepEqual([r[0].name, r[0].rating, r[0].review, r[0].via], ['Asha 100%', 3, 'Thoda <thanda> tha', 'whatsapp']);

  // In the app: only their own, and only a real rating.
  for (const bad of [{ rating: 0 }, { rating: 6 }, { rating: '5' }, { rating: 2.5 }, { rating: 5, text: 'x'.repeat(501) }, { rating: 5, text: 1 }]) assert.equal((await a('orders/rate', { id, ...bad })).code, 400);
  assert.equal((await b('orders/rate', { id, rating: 1 })).code, 404);
  const mine = (await a('orders/rate', { id, rating: 5, text: ' Ab garam tha ' })).state.orders[0]; assert.deepEqual([mine.rating, mine.review], [5, 'Ab garam tha']);
  const all = await list('reviews', { show: 'comment' }); assert.equal(all.rows[0].via, 'app'); assert.deepEqual(all.stars, [1, 0, 0, 0, 0]); assert.equal(all.dishes[0].avg, 5);
  assert.equal((await list('reviews', { show: 'low' })).rows.length, 0);
  // The chef reads what was said, not who said it.
  const seen = (await chef('state')).state; assert.deepEqual(seen.reviews, [{ dish: ofDay(d).n, rating: 5, review: 'Ab garam tha' }]); assert.ok(seen.orders.every(o => !('rating' in o)));
  assert.equal((await a('state')).state.reviews, undefined);

  const one = await list('customer', { id: asha.id }); assert.equal(one.recent.length, 1); assert.equal(one.reviews.length, 1); assert.equal(one.messages.length, 7);
  assert.equal((await admin('admin/customer', { id: 'x' })).code, 404);
});

test('upgrading: accounts with no sign-in time get yesterday, and people only the chef added get none', async () => {
  const dir = mkdtempSync(join(tmpdir(), '91k-seen-')), k = await boot({ DATA_DIR: dir }), d = day(2);
  await k.client().customer('9000000131'); await k.client().customer('9000000132');
  await k.chef('kitchen/order', { phone: '9000000133', name: 'By phone', dish: ofDay(d).id, qty: 1, date: d });
  const db = new Database(join(dir, '91kitchen.db')), v = db.pragma('user_version', { simple: true }), month = Date.now() - 30 * 864e5;
  db.exec(`UPDATE users SET created = ${month}; DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE phone = '9000000132');
    INSERT INTO wa_log (phone, template, at, ok) VALUES ('9000000131', 'menu_reminder', ${month}, 0);
    ${BEFORE_LISTS} PRAGMA user_version = ${v - 1}`);
  db.close();
  await boot({ DATA_DIR: dir }, false);
  const now = new Database(join(dir, '91kitchen.db')), seen = p => now.prepare('SELECT seen FROM users WHERE phone = ?').get(p).seen;
  assert.ok(Date.now() - seen('9000000131') < 60e3); assert.ok(Math.abs(Date.now() - 864e5 - seen('9000000132')) < 60e3); assert.equal(seen('9000000133'), null);
  assert.deepEqual(now.prepare('SELECT status, text FROM wa_log').get(), { status: 'failed', text: null });
  now.close(); rmSync(dir, { recursive: true, force: true });
});
