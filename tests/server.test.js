// Runs the real server against a temporary database and a stand-in for Cashfree's API.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { createServer, request } from 'node:http';
import { createHmac, createECDH, createDecipheriv, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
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
  const c = await go('checkout', { items, method: 'gpay', expected });
  return c.code === 200 ? go('checkout/confirm', { payment: c.payment }) : c;
};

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

test('order, accept, and cancel with a refund', async () => {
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
  assert.equal((await go('orders/cancel', { id: o.id })).code, 409); // no second refund
});

test('the server sets the price', async () => {
  const go = await app.client().customer('9000000002');
  assert.equal((await buy(go, [{ key: plateOf(day(2)), qty: 1 }], 1)).code, 409);
  for (const items of [[], [{ key: plateOf(day(2)), qty: -1 }], [{ key: plateOf(day(2)), qty: 1.5 }], [{ key: '2026-02-31|breakfast', qty: 1 }], [{ key: `${day(2)}|breakfast|nope`, qty: 1 }], [null], [{ key: `${day(2)}|breakfast`, qty: 1 }], [{ key: `${day(2)}|lunch|pohe`, qty: 1 }]])
    assert.equal((await go('checkout', { items, method: 'gpay', expected: 79 })).code, 400, JSON.stringify(items));
  assert.equal((await buy(go, [{ key: plateOf(day(0)), qty: 1 }], 79)).code, 409); // today is closed
});

test('two people can’t buy the same last plate', async () => {
  const d = day(3), a = await app.client().customer('9000000003'), b = await app.client().customer('9000000004');
  assert.equal((await app.chef('kitchen/plate', { date: d, slot: 'breakfast', portions: 1 })).code, 200);
  const ask = { items: [{ key: plateOf(d), qty: 1 }], method: 'gpay', expected: Math.round(price(d)) };
  const rs = await Promise.all([a('checkout', ask), b('checkout', ask)]);
  assert.deepEqual(rs.map(r => r.code).sort(), [200, 409]);
});

test('a replaced checkout can’t be confirmed, and confirming twice makes one order', async () => {
  const go = await app.client().customer('9000000005'), d = day(4);
  const ask = { items: [{ key: plateOf(d), qty: 1 }], method: 'gpay', expected: Math.round(price(d)) };
  const first = await go('checkout', ask), second = await go('checkout', ask);
  assert.equal((await go('checkout/confirm', { payment: first.payment })).code, 409);
  const [x, y] = await Promise.all([0, 1].map(() => go('checkout/confirm', { payment: second.payment })));
  assert.equal(x.result, 'paid'); assert.equal(y.result, 'paid'); assert.equal((await go('state')).state.orders.length, 1);
});

test('weekly plan books seven days and refunds them when cancelled', async () => {
  const go = await app.client().customer('9000000006'), start = day(1);
  const sub = Array.from({ length: 7 }, (_, i) => price(day(1 + i))).reduce((a, b) => a + b), amount = Math.round(sub * .95);
  const c = await go('checkout', { plan: { type: 'weekly', start }, method: 'card', expected: amount });
  const r = await go('checkout/confirm', { payment: c.payment });
  assert.equal(r.state.orders.length, 7); assert.equal(r.state.orders.reduce((a, o) => a + o.amt, 0), amount);
  const x = await go('plans/cancel', { id: r.state.plansOn[0].id });
  assert.equal(x.result, amount); assert.ok(x.state.orders.every(o => o.status === 'cancelled'));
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
  const ask = { items: [{ key: plateOf(d), qty: 1 }], method: 'gpay', expected: amount };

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

  gatewayDown = true;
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

test('the chef profile and his dishes come from the database', async () => {
  const anon = app.client(), go = app.client(), staff = app.chef;
  const { state } = await anon('state');
  assert.equal(state.chef.name, 'Shreeraj Gharat'); assert.equal(state.dishes.length, 6);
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
  assert.equal((await go('checkout', { items: [item], method: 'gpay', expected: 95 })).code, 409); // not on that day's menu yet
  await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: [ofDay(d).id, made.id] });
  assert.equal((await buy(go, [item], 95)).result, 'paid');
  // Renaming and repricing a dish must not rewrite what someone already bought.
  assert.equal((await chef('kitchen/dish', { id: made.id, n: 'Thalipeeth', p: 120 })).state.dishes.at(-1).p, 120);
  const [o] = (await go('state')).state.orders;
  assert.equal(o.name, NEW.n); assert.equal(o.amt, 95);
  assert.equal((await go('checkout', { items: [item], method: 'gpay', expected: 95 })).code, 409);

  assert.equal((await chef('kitchen/dish', { id: made.id, on: false })).code, 409); // still on that day's menu
  await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: [ofDay(d).id] });
  assert.equal((await chef('kitchen/dish', { id: made.id, on: false })).code, 200);
  assert.ok(!(await page()).includes('Thalipeeth'));
  assert.equal((await go('checkout', { items: [item], method: 'gpay', expected: 120 })).code, 409);
  assert.equal((await go('state')).state.orders[0].name, NEW.n);

  await chef('kitchen/settings', { cut: { breakfast: '19:30' } });
  html = await page();
  assert.ok(html.includes('data-cutoff="19:30"')); assert.ok(html.includes('Orders close at 7:30 PM'));
});

test('each day has 1 to 3 dishes, by week or for one date, and only those can be ordered', async () => {
  const k = await boot(), { chef } = k, d = day(2), go = await k.client().customer('9000000015');
  assert.equal((await chef('kitchen/dish', { id: 'pohe', on: false })).code, 409); // on the weekly menu
  for (const week of [[['pohe']], Array(7).fill(['nope']), Array(7).fill([]), Array(7).fill(['upma', 'upma']), Array(7).fill(['upma', 'idli', 'aappe', 'pohe']), Array(7).fill('upma')])
    assert.equal((await chef('kitchen/settings', { week })).code, 400, JSON.stringify(week[0]));
  assert.equal((await chef('kitchen/settings', { week: Array(7).fill(['upma', 'idli']) })).code, 200);
  assert.equal((await buy(go, [{ key: `${d}|breakfast|idli`, qty: 1 }], 49)).result, 'paid'); // second dish of the day
  assert.equal((await go('checkout', { items: [{ key: `${d}|breakfast|aappe`, qty: 1 }], method: 'gpay', expected: 49 })).code, 409); // not that day
  // One date gets its own dishes, then goes back to the weekly menu.
  assert.equal((await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: ['paratha', 'upma', 'paratha'] })).code, 400);
  let { state } = await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: ['paratha', 'aappe'] });
  assert.deepEqual(state.edits[`${d}|breakfast`].dishes, ['paratha', 'aappe']);
  assert.equal((await buy(go, [{ key: `${d}|breakfast|aappe`, qty: 1 }], 49)).result, 'paid');
  assert.equal((await chef('kitchen/dish', { id: 'paratha', on: false })).code, 409); // chosen for one date
  assert.equal((await chef('kitchen/plate', { date: d, slot: 'breakfast', dish: 'ghaavan' })).state.edits[`${d}|breakfast`].dishes[0], 'ghaavan'); // an app that hasn't updated
  ({ state } = await chef('kitchen/plate', { date: d, slot: 'breakfast', dishes: null }));
  assert.equal(state.edits[`${d}|breakfast`].dishes, undefined);
  assert.equal((await chef('kitchen/dish', { id: 'pohe', on: false })).code, 200);
  const amount = Math.round(49 * 7 * .95);
  const c = await go('checkout', { plan: { type: 'weekly', start: day(1) }, method: 'gpay', expected: amount });
  assert.equal((await go('checkout/confirm', { payment: c.payment })).state.orders.filter(o => o.plan).length, 7);
  assert.equal((await go('checkout', { plan: { type: 'daily', start: day(1) }, method: 'gpay', expected: 79 })).code, 400);
});

test('a database from the earlier version upgrades without losing orders', async () => {
  const dir = mkdtempSync(join(tmpdir(), '91k-old-')), run = env => boot({ DATA_DIR: dir, ...env });
  const k = await run(), go = await k.client().customer('9000000016'), d = day(2);
  await buy(go, [{ key: plateOf(d), qty: 1 }], Math.round(price(d)));
  // Put the file back to how the previous version left it.
  const db = new Database(join(dir, '91kitchen.db'));
  db.exec(`DROP TABLE events; DROP TABLE area_requests; DROP TABLE admins; DROP TABLE secrets; DROP TABLE push_subs; ALTER TABLE users DROP COLUMN whatsapp; ALTER TABLE dishes DROP COLUMN discount; UPDATE dishes SET price = 79; UPDATE orders SET dish = NULL; ALTER TABLE orders DROP COLUMN dish_name;
    DROP INDEX chefs_phone; ALTER TABLE chefs DROP COLUMN phone; ALTER TABLE chefs DROP COLUMN active; ALTER TABLE sessions DROP COLUMN admin;
    ALTER TABLE dishes DROP COLUMN photo; ALTER TABLE dishes DROP COLUMN spice; ALTER TABLE dishes DROP COLUMN items; ALTER TABLE dishes DROP COLUMN sample; ALTER TABLE dishes DROP COLUMN active;
    INSERT OR REPLACE INTO settings VALUES ('cut', '{"breakfast":"21:15","lunch":"21:00","dinner":"21:00"}');
    INSERT OR REPLACE INTO plates VALUES ('${d}', 'breakfast', 1, '{"n":"Old","portions":7}');
    INSERT OR REPLACE INTO settings VALUES ('week', '["upma","pohe","idli","upma","aappe","ghaavan","pohe"]');
    PRAGMA user_version = 3`);
  db.close();
  const next = await boot({ DATA_DIR: dir }, false), again = next.client(); await again.login('9000000016');
  const { state } = await again('state');
  assert.equal(state.orders.length, 1); assert.equal(state.orders[0].dish, ofDay(d).id); assert.equal(state.orders[0].name, ofDay(d).n);
  assert.deepEqual(state.cut, { breakfast: '21:15' }); assert.deepEqual(state.week[0], ['upma']); assert.deepEqual(state.edits[`${d}|breakfast`], { portions: 7 });
  assert.equal(state.closed[`${d}|breakfast`], true); assert.ok(state.dishes.every(x => x.photo && x.items.length && x.on));
  assert.ok(state.dishes.every(x => x.p === 49 && x.off === 10)); assert.equal(state.orders[0].amt, price(d)); // new price, same paid order
  rmSync(dir, { recursive: true, force: true });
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
  assert.equal((await anon('state')).state.areas.length, 3); assert.match(await page(), /delivered in Balaji Symphony, Readitorium Panvel and Second Society/);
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

test('7 PM reminder: push and WhatsApp to people who agreed and haven’t ordered, and STOP ends WhatsApp', async () => {
  const push = await fakeService(), tw = await fakeService(), AC = 'AC' + 'a'.repeat(32), HX = 'HX' + 'b'.repeat(32);
  const k = await boot({ PUSH_TEST_HOST: push.host, TWILIO_API_URL: `http://${tw.host}`, TWILIO_API_KEY: AC, TWILIO_API_SECRET: 'tok', TWILIO_WHATSAPP_FROM: '+19153549763', TWILIO_WHATSAPP_TEMPLATE: HX });
  const [a, b, c] = await Promise.all(['9000000051', '9000000052', '9000000053'].map(p => k.client().customer(p)));
  assert.equal((await a('state')).state.notify.whatsapp, true);
  assert.equal((await a('whatsapp', { on: 'yes' })).code, 400);
  await a('whatsapp', { on: true }); await b('whatsapp', { on: true }); // c never agreed
  assert.equal((await a('state')).state.user.whatsapp, true);
  const me = browserKeys(), url = `http://${push.host}/a`, key = (await a('state')).state.notify.push; await a('push', subOf(url, me));
  const t = day(1); await buy(b, [{ key: plateOf(t), qty: 1 }], price(t)); // b already ordered for tomorrow
  const at = hm => `${day(0)}T${hm}:00+05:30`;
  assert.equal((await a('test/remind', { at: at('18:59') })).result, 0); // too early
  assert.equal((await a('test/remind', { at: at('19:05') })).result, 1);
  await tw.until(1); await push.until(1);
  const menu = WEEK[pd(t).getDay()].map(id => DISHES.find(x => x.id === id).n), said = menu.length > 1 ? menu.slice(0, -1).join(', ') + ' or ' + menu.at(-1) : menu[0];
  const form = Object.fromEntries(new URLSearchParams(tw.got[0].body.toString()));
  assert.equal(tw.got[0].path, `/2010-04-01/Accounts/${AC}/Messages.json`);
  assert.equal(tw.got[0].headers.authorization, 'Basic ' + Buffer.from(`${AC}:tok`).toString('base64'));
  assert.deepEqual(form, { From: 'whatsapp:+19153549763', To: 'whatsapp:+919000000051', ContentSid: HX, ContentVariables: JSON.stringify({ 1: 'Test', 2: said, 3: '11:59 PM' }) });
  assert.deepEqual(openPush(push.got[0], me.b, me.auth, key, url), { title: 'Tomorrow’s breakfast', body: `${said}. Order by 11:59 PM tonight.`, url: '/app/', tag: 'menu-' + t });

  // Twilio passes on replies, signed with the auth token. STOP ends the reminder.
  const reply = async (Body, sig) => {
    const params = { From: 'whatsapp:+919000000051', Body, To: 'whatsapp:+19153549763' };
    const s = sig ?? createHmac('sha1', 'tok').update('http://localhost/api/twilio-inbound' + Object.keys(params).sort().map(x => x + params[x]).join('')).digest('base64');
    return hit(k.url + 'twilio-inbound', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': s }, body: new URLSearchParams(params).toString() });
  };
  assert.equal((await reply('STOP', 'bm90IGl0')).status, 403);
  assert.equal((await a('state')).state.user.whatsapp, true);
  const r = await reply(' stop ');
  assert.equal(r.status, 200); assert.match(r.text, /^<\?xml[^>]+\?><Response><Message>You won’t get menu messages/);
  assert.equal((await a('state')).state.user.whatsapp, false);
  assert.equal((await a('test/remind', { at: at('19:30') })).result, 1); // push only now
  await push.until(2); assert.equal(tw.got.length, 1);
  assert.match((await reply('START')).text, /You’ll get tomorrow’s menu at 7 PM/);
  assert.equal((await a('state')).state.user.whatsapp, true);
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
