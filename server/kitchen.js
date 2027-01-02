// Business rules: what can be booked, what it costs, and how an order moves. No HTTP here.
import { randomUUID } from 'node:crypto';
import { SL, SN, PLATES, menuOf, iso, pd, addD, today, listed, creditsText } from '../site/js/menu.js';
import { WEEK } from '../site/js/dishes.js';
import { readPlace } from '../site/js/areas.js';
import { one, all, run, tx } from './db.js';
import { config } from './config.js';
import { after } from './events.js';

export class Oops extends Error { constructor(code, msg) { super(msg); this.code = code; } }
export const fail = (code, msg) => { throw new Oops(code, msg); };

const DEFAULTS = { cut: { breakfast: '20:00' }, ahead: 7, paused: false, week: WEEK };
export const settings = () => ({ ...DEFAULTS, ...Object.fromEntries(all('SELECT key, value FROM settings').map(r => [r.key, JSON.parse(r.value)])) });
export function setSetting(key, v, refund = false) {
  const ok = { cut: () => SL.every(s => /^([01]\d|2[0-3]):[0-5]\d$/.test(v?.[s])) && Object.keys(v).length === SL.length,
    ahead: () => [1, 3, 7].includes(v), week: () => Array.isArray(v) && v.length === 7 && v.every(okMenu), paused: () => typeof v === 'boolean' }[key];
  if (!Object.hasOwn(DEFAULTS, key) || !ok()) fail(400, 'That setting isn’t valid.');
  if (key === 'week') dropOffMenu(date => plate(date, 'breakfast').edits.dishes ? null : menuOf(date, v), refund);
  run('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(v));
}
// Orders for a dish the chef takes off a day's menu. Without refund: say who'd be affected. With it: cancel them and give the meals back.
function dropOffMenu(menuFor, refund) {
  const all_ = all("SELECT * FROM orders WHERE date > ? AND status IN ('placed','accepted') AND dish IS NOT NULL", iso(today()))
    .filter(o => { const m = menuFor(o.date); return m && !m.includes(o.dish); });
  // A plan's breakfast moves to the day's first dish, and the customer can pick another. It doesn't need asking.
  const moved = all_.filter(o => o.plan_id), hit = all_.filter(o => !o.plan_id);
  if (moved.length && (!hit.length || refund)) {
    for (const o of moved) { const d = dishOf(menuFor(o.date)[0]); run("UPDATE orders SET dish = ?, dish_name = ?, status = 'placed' WHERE id = ?", d.id, d.n, o.id); }
    after('planDishMoved', moved.map(o => o.id));
  }
  if (!hit.length) return;
  if (!refund) {
    const names = listed([...new Set(hit.map(o => o.dish_name || o.dish))]), n = new Set(hit.map(o => o.user_id)).size;
    throw Object.assign(new Oops(409, `${n === 1 ? 'One customer has' : `${n} customers have`} ordered ${names} for that day. Taking it off cancels ${hit.length === 1 ? 'that order' : `those ${hit.length} orders`} and gives the meals back as credits.${hit.some(isDirect) ? ' Orders you added yourself get no credit or message, so tell those customers.' : ''}`), { offMenu: hit.length });
  }
  hit.forEach(o => end(o, 'cancelled', 'Taken off the menu by the chef.'));
  after('menuChanged', hit.map(o => o.id));
}

// Chefs are added in the admin panel. Customers see the first one who is active.
export const chefs = () => all('SELECT id, name, phone, about, active, login, pass_set FROM chefs ORDER BY id').map(({ active, pass_set, login, ...c }) => ({ ...c, on: !!active, login: login || '', passSet: pass_set || null }));
const chefOf = phone => chefs().find(c => c.on && c.phone === phone);
export const chef = phone => { const l = chefs(), c = chefOf(phone) || l.find(x => x.on) || l[0]; return { name: c.name, about: c.about }; };
const chefName = v => typeof v === 'string' && v.trim() && v.trim().length <= 60 ? v.trim() : fail(400, 'Check the chef’s name.');
export function saveOwnProfile(phone, { name, about }) {
  const c = chefOf(phone);
  if (about !== undefined && (typeof about !== 'string' || about.length > 400)) fail(400, 'Keep the description under 400 characters.');
  run('UPDATE chefs SET name = ?, about = ? WHERE id = ?', chefName(name ?? c.name), (about ?? c.about).trim(), c.id);
}
export const saveChef = ({ id, on, name, phone }) => tx(() => {
  if (id !== undefined && !chefs().some(c => c.id === id)) fail(404, 'Chef not found.');
  if (id !== undefined && on !== undefined) return void run('UPDATE chefs SET active = ? WHERE id = ?', +!!on, id);
  const n = chefName(name), p = String(phone ?? '').replace(/\D/g, '').slice(-10);
  if (!/^[6-9]\d{9}$/.test(p)) fail(400, 'Enter a 10-digit mobile number.');
  if (chefs().some(c => c.phone === p && c.id !== id)) fail(409, 'Another chef already has that number.');
  if (id === undefined) run('INSERT INTO chefs (name, phone) VALUES (?, ?)', n, p);
  else run('UPDATE chefs SET name = ?, phone = ? WHERE id = ?', n, p, id);
});

export const allAreas = () => all('SELECT * FROM areas ORDER BY id').map(({ active, ...a }) => ({ ...a, on: !!active }));
export const areas = () => allAreas().filter(a => a.on);
export const areaOf = id => areas().find(a => a.id === id);
// Looks up a pasted Google Maps link. Only Google's own short links are ever fetched, and the redirect isn't followed.
export async function placeFrom(link) {
  let url = String(link).trim();
  if (/^https:\/\/maps\.app\.goo\.gl\/[\w-]{5,40}(\?\S*)?$/.test(url)) {
    const r = await fetch(url.split('?')[0], { redirect: 'manual', signal: AbortSignal.timeout(8000) }).catch(() => fail(502, 'Google Maps didn’t answer. Try again, or type the position.'));
    url = r.headers.get('location') || '';
  }
  return readPlace(url) || fail(400, 'That link doesn’t point to one place. In Google Maps, open the place, then Share and copy the link.');
}
export const saveArea = a => tx(() => {
  if (a.id !== undefined && !allAreas().some(x => x.id === a.id)) fail(404, 'Location not found.');
  if (a.id !== undefined && a.remove === true) {
    run('UPDATE users SET area_id = NULL WHERE area_id = ?', a.id); // they choose again next time; past orders keep their address
    return void run('DELETE FROM areas WHERE id = ?', a.id);
  }
  if (a.id !== undefined && a.on !== undefined) { run('UPDATE areas SET active = ? WHERE id = ?', +!!a.on, a.id); if (a.on) after('areaOn', a.id); return; } // past orders keep their address
  const text = (v, max) => typeof v === 'string' && v.trim() && v.trim().length <= max;
  const num = (v, lo, hi) => typeof v === 'number' && v >= lo && v <= hi;
  const { map = '' } = a;
  if (!text(a.name, 80) || !text(a.address, 160) || !/^[1-9]\d{5}$/.test(a.pincode)) fail(400, 'Fill in the name, the address and a 6-digit pincode.');
  if (!num(a.lat, 6, 38) || !num(a.lng, 68, 98)) fail(400, 'Check the position. It should be somewhere in India.');
  if (!num(a.radius, 50, 5000)) fail(400, 'The distance covered should be between 50 and 5000 metres.');
  if (map && !/^https:\/\/(maps\.app\.goo\.gl|maps\.google\.[a-z.]+|(www\.)?google\.[a-z.]+\/maps)(\/|\?)[^\s]{0,900}$/.test(map)) fail(400, 'Use a Google Maps link.');
  const v = [a.name.trim(), a.address.trim(), a.pincode, a.lat, a.lng, Math.round(a.radius), map];
  if (a.id === undefined) after('areaOn', run('INSERT INTO areas (name, address, pincode, lat, lng, radius, map) VALUES (?, ?, ?, ?, ?, ?, ?)', ...v).lastInsertRowid);
  else run('UPDATE areas SET name = ?, address = ?, pincode = ?, lat = ?, lng = ?, radius = ?, map = ? WHERE id = ?', ...v, a.id);
});

// ---- menu. Dishes are taken off the menu, never deleted: past orders still point at them.
export const dishes = () => all('SELECT * FROM dishes ORDER BY rowid').map(d => ({ id: d.id, n: d.name, mr: d.local_name, note: d.note, p: d.price, off: d.discount, kcal: d.kcal,
  mac: [d.protein, d.carbs, d.fat, d.fibre], photo: d.photo, sp: d.spice, items: JSON.parse(d.items), sample: !!d.sample, on: !!d.active }));
export const dishOf = id => dishes().find(d => d.id === id);
// At least one dish, each only once, all on the menu.
const okMenu = l => Array.isArray(l) && l.length >= 1 && new Set(l).size === l.length && l.every(id => dishOf(id)?.on);
export const dayMenu = (date, set = settings()) => menuOf(date, set.week, { [date + '|breakfast']: plate(date, 'breakfast').edits }).map(dishOf).filter(d => d?.on);
const dayDish = (date, set = settings()) => dayMenu(date, set)[0];

export const saveDish = (id, b) => tx(() => {
  const cur = id === undefined ? { mr: '', sp: 1, sample: true, photo: '', off: 0 } : dishOf(id) || fail(404, 'Dish not found.');
  const d = { ...cur, ...b };
  const text = (v, max, what) => typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : fail(400, `Check the ${what}.`);
  const int = (v, lo, hi, what) => Number.isInteger(v) && v >= lo && v <= hi ? v : fail(400, `Check the ${what}.`);
  if (!Array.isArray(d.items) || !d.items.length || d.items.length > 8) fail(400, 'List what’s in the box, one per line, up to 8.');
  if (!Array.isArray(d.mac) || d.mac.length !== 4) fail(400, 'Check the nutrition values.');
  if (typeof d.mr !== 'string' || d.mr.length > 60) fail(400, 'Check the Marathi name.');
  if (!d.photo) fail(400, 'Add a photo of the dish.');
  const v = [text(d.n, 60, 'name'), d.mr.trim(), text(d.note, 200, 'description'), int(d.p, 1, 5000, 'price'), int(d.kcal, 0, 3000, 'calories'),
    ...d.mac.map(g => int(g, 0, 500, 'nutrition values')), d.photo, int(d.sp, 1, 3, 'spice level'), JSON.stringify(d.items.map(i => text(i, 60, 'list of what’s in the box'))), +!!d.sample, int(d.off, 0, 5000, 'discount')];
  if (id === undefined) run(`INSERT INTO dishes (name, local_name, note, price, kcal, protein, carbs, fat, fibre, photo, spice, items, sample, discount, id, created, chef_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT MIN(id) FROM chefs))`, ...v, randomUUID().slice(0, 8), Date.now());
  else run('UPDATE dishes SET name = ?, local_name = ?, note = ?, price = ?, kcal = ?, protein = ?, carbs = ?, fat = ?, fibre = ?, photo = ?, spice = ?, items = ?, sample = ?, discount = ? WHERE id = ?', ...v, id);
});
export const showDish = (id, on) => tx(() => {
  if (!dishOf(id)) fail(404, 'Dish not found.');
  if (!on) {
    const day = settings().week.findIndex(l => [].concat(l).includes(id));
    if (day >= 0) fail(409, `It’s on the menu every ${['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][day]}. Take it off that day first.`);
    const set = one("SELECT date FROM plates, json_each(plates.edits, '$.dishes') j WHERE date > ? AND j.value = ?", iso(today()), id);
    if (set) fail(409, `It’s on the menu on ${set.date}. Take it off that day first.`);
  }
  run('UPDATE dishes SET active = ? WHERE id = ?', +on, id);
});
// A plan books "whatever the chef cooks that day". Once the day comes, write down what that was.
export const recordPlanDishes = () => {
  for (const { date } of all('SELECT DISTINCT date FROM orders WHERE dish IS NULL AND date <= ?', iso(today()))) {
    const d = dayDish(date);
    run('UPDATE orders SET dish = ?, dish_name = ? WHERE dish IS NULL AND date = ?', d.id, d.n, date);
  }
};

export const HOLD = 15 * 60e3; // plates stay reserved this long while someone pays
const LIVE = "status NOT IN ('cancelled','declined')";
const validDate = d => typeof d === 'string' && /^\d{4}-\d\d-\d\d$/.test(d) && iso(pd(d)) === d;
export const days = (n = settings().ahead) => Array.from({ length: n }, (_, i) => iso(addD(today(), i + 1)));

export function plate(date, slot) {
  const r = one('SELECT closed, edits FROM plates WHERE date = ? AND slot = ?', date, slot);
  return { closed: !!r?.closed, edits: r ? JSON.parse(r.edits) : {} };
}
export function booked(date, slot, exceptPayment = '') {
  const sold = one(`SELECT COALESCE(SUM(qty), 0) n FROM orders WHERE date = ? AND slot = ? AND ${LIVE}`, date, slot).n;
  const held = all("SELECT basket FROM payments WHERE status = 'created' AND created > ? AND id <> ?", Date.now() - HOLD, exceptPayment)
    .flatMap(p => JSON.parse(p.basket).items).filter(i => i.date === date && i.slot === slot).reduce((a, i) => a + i.qty, 0);
  return sold + held;
}
const beforeCutoff = (date, slot, set = settings()) => {
  const [h, m] = set.cut[slot].split(':').map(Number), d = addD(pd(date), -1);
  return Date.now() < new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m).getTime();
};

function quoteItem(key, qty, set) {
  const [date, slot, dish, extra] = String(key).split('|');
  if (!validDate(date) || !SL.includes(slot) || extra !== undefined || !Number.isInteger(qty) || qty < 1 || qty > 50) fail(400, 'That item isn’t on the menu.');
  const own = dishOf(dish) || fail(400, 'That item isn’t on the menu.');
  if (!own.on) fail(409, `${own.n} is no longer on the menu. Remove it from your cart.`);
  const pl = plate(date, slot);
  if (!days(set.ahead).includes(date) || !beforeCutoff(date, slot, set)) fail(409, `Pre-orders for ${SN[slot].toLowerCase()} on ${date} have closed.`);
  if (pl.closed) fail(409, 'Chef isn’t taking orders for one of these meals.');
  if (!dayMenu(date, set).some(d => d.id === dish)) fail(409, `${own.n} isn’t on the menu on ${date}. Remove it from your cart.`);
  return { date, slot, dish, name: own.n, qty, net: own.p * qty };
}
function assertRoom(items, exceptPayment) {
  const need = {};
  for (const i of items) need[`${i.date}|${i.slot}`] = (need[`${i.date}|${i.slot}`] || 0) + i.qty;
  for (const [k, n] of Object.entries(need)) {
    const [date, slot] = k.split('|');
    const left = (plate(date, slot).edits.portions ?? PLATES) - booked(date, slot, exceptPayment);
    if (n > left) fail(409, left > 0 ? `Only ${left} plates left for ${SN[slot].toLowerCase()} on ${date}.` : `${SN[slot]} on ${date} just sold out.`);
  }
}

// credits: how many of the meals to pay for with meal credits. They cover the dearest first, as the app shows.
export function quoteCart(items, credits = 0, balance = 0) {
  if (!Array.isArray(items) || !items.length || items.length > 60) fail(400, 'Your cart is empty.');
  if (!Number.isInteger(credits) || credits < 0) fail(400, 'Bad request.');
  if (credits > balance) fail(409, `You have ${creditsText(balance)} left. Check the new total and try again.`);
  if (new Set(items.map(i => i?.key)).size !== items.length) fail(400, 'An item is in the cart twice.');
  const set = settings();
  if (set.paused) fail(409, 'The kitchen has paused new orders for now.');
  const out = items.map(i => quoteItem(i?.key, i?.qty, set));
  assertRoom(out);
  // Charge what the cart shows: the menu price, with no tax added.
  const value = out.reduce((a, i) => a + i.net, 0);
  let left = credits;
  for (const i of [...out].sort((a, b) => b.net / b.qty - a.net / a.qty)) {
    i.credits = Math.min(left, i.qty); left -= i.credits;
    i.net = i.net / i.qty * (i.qty - i.credits);
  }
  if (left) fail(400, 'That’s more credits than meals.');
  const total = out.reduce((a, i) => a + i.net, 0);
  return { items: share(out, total), amount: total, credits, value };
}
// Splits a total over its lines. The last line absorbs the rounding difference.
function share(items, total) {
  const out = items.map(({ net, ...i }) => ({ ...i, amount: Math.round(net) }));
  out.at(-1).amount += total - out.reduce((a, i) => a + i.amount, 0);
  return out;
}

// ---- plans: each chef's, set up in the admin panel
const planRow = p => ({ id: p.id, chef: p.chef_id, chefName: p.chef_name, name: p.name, n: p.breakfasts, price: p.price, on: !!p.active });
export const chefPlans = (everything = false) => all(`SELECT p.*, c.name chef_name FROM chef_plans p JOIN chefs c ON c.id = p.chef_id
  ${everything ? '' : 'WHERE p.active = 1 AND c.active = 1'} ORDER BY p.breakfasts, p.id`).map(planRow);
export const saveChefPlan = ({ id, chef, name, n, price, on }) => tx(() => {
  if (id !== undefined && !one('SELECT 1 FROM chef_plans WHERE id = ?', id)) fail(404, 'Plan not found.');
  if (id !== undefined && on !== undefined && name === undefined) return void run('UPDATE chef_plans SET active = ? WHERE id = ?', +!!on, id);
  if (!one('SELECT 1 FROM chefs WHERE id = ?', chef)) fail(400, 'Choose a chef.');
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 40) fail(400, 'Give the plan a short name.');
  if (!Number.isInteger(n) || n < 1 || n > 60) fail(400, 'A plan has 1 to 60 breakfasts.');
  if (!Number.isInteger(price) || price < 1 || price > 100000) fail(400, 'Check the price.');
  if (id === undefined) run('INSERT INTO chef_plans (chef_id, name, breakfasts, price, created) VALUES (?, ?, ?, ?, ?)', chef, name.trim(), n, price, Date.now());
  else run('UPDATE chef_plans SET chef_id = ?, name = ?, breakfasts = ?, price = ? WHERE id = ?', chef, name.trim(), n, price, id);
});
// The days a plan covers: from the start, every day the kitchen is cooking, until it has enough. The app works this out the same way.
export function planDays(start, n, set = settings()) {
  const out = [];
  for (let i = 0; out.length < n && i < n + 60; i++) {
    const date = iso(addD(pd(start), i)), menu = dayMenu(date, set);
    if (!plate(date, 'breakfast').closed && menu.length) out.push({ date, menu });
  }
  return out;
}
// A plan books every breakfast now, with the dish the customer chose for each day (the day's first dish if they didn't).
// Plates are reserved for it, so a plan never sells out.
export function quotePlan({ id, start, dishes: chosen = [] }) {
  const P = chefPlans().find(p => p.id === Number(id));
  if (!P) fail(400, 'That plan isn’t available any more. Pick one from Plans.');
  if (!validDate(start) || !Array.isArray(chosen) || chosen.length > P.n) fail(400, 'Choose a start day.');
  const set = settings();
  if (set.paused) fail(409, 'The kitchen has paused new orders for now.');
  if (!days(set.ahead).includes(start) || !beforeCutoff(start, 'breakfast', set)) fail(409, 'Pre-orders for that start day have closed. Pick a later one.');
  const list = planDays(start, P.n, set);
  if (list.length < P.n) fail(409, 'The chef isn’t cooking on enough days after that start. Pick another day.');
  const items = list.map(({ date, menu }, i) => {
    const d = chosen[i] == null ? menu[0] : menu.find(x => x.id === chosen[i]) || fail(409, `That dish isn’t on the menu on ${date}. Pick again.`);
    return { date, slot: 'breakfast', dish: d.id, name: d.n, qty: 1, net: P.price / P.n };
  });
  return { items: share(items, P.price), amount: P.price, plan: { id: P.id, name: P.name, type: 'chef', slots: ['breakfast'], start } };
}
// A plan's breakfast can have another dish from that day's menu, until the cutoff the night before.
export const changeDish = (userId, id, dish) => tx(() => {
  const o = one('SELECT * FROM orders WHERE id = ? AND user_id = ?', id, userId) || fail(404, 'Order not found.');
  if (!o.plan_id) fail(409, 'Only a plan’s breakfasts can change dish. Cancel this one and order the other.');
  if (!['placed', 'accepted'].includes(o.status) || !beforeCutoff(o.date, o.slot)) fail(409, 'The cutoff has passed, so this breakfast can’t change.');
  const d = dayMenu(o.date).find(x => x.id === dish) || fail(409, 'That dish isn’t on the menu that day.');
  run("UPDATE orders SET dish = ?, dish_name = ?, status = 'placed' WHERE id = ?", d.id, d.n, o.id); // the chef sees it again
});

// An order the chef types in for someone who phoned or asked in person. The customer pays the chef, so nothing here is ever refunded or credited.
// The chef decides, so the cutoff and a pause don't stop it, and today is allowed.
export const DIRECT = 'direct';
export const chefOrder = ({ phone, name, dish, qty, date }) => tx(() => {
  const d = String(phone ?? '').replace(/\D/g, ''), p = /^(0|91)?[6-9]\d{9}$/.test(d) ? d.slice(-10) : fail(400, 'Enter a 10-digit mobile number.');
  const who = typeof name === 'string' && name.trim() && name.trim().length <= 60 ? name.trim() : fail(400, 'Enter the customer’s name.');
  if (!Number.isInteger(qty) || qty < 1 || qty > 50) fail(400, 'The quantity should be between 1 and 50.');
  const t = iso(today());
  if (!validDate(date) || ![t, ...days()].includes(date)) fail(400, 'Pick today or one of the open days.');
  if (plate(date, 'breakfast').closed) fail(409, 'You’re not taking orders that day. Open it in Menu first.');
  const m = dayMenu(date).find(x => x.id === dish) || fail(409, 'That dish isn’t on the menu that day.');
  const left = (plate(date, 'breakfast').edits.portions ?? PLATES) - booked(date, 'breakfast');
  if (date > t && qty > left) fail(409, `${left > 0 ? `Only ${left} plates left` : 'No plates left'} that day. To cook more, raise “Plates to cook” in Menu.`);
  run('INSERT INTO users (phone, name, created) VALUES (?, ?, ?) ON CONFLICT(phone) DO NOTHING', p, who, Date.now());
  run("UPDATE users SET name = ? WHERE phone = ? AND name = ''", who, p); // a name the customer chose stays
  const u = one('SELECT * FROM users WHERE phone = ?', p), area = areaOf(u.area_id), home = u.address && area;
  const pay = randomUUID().replaceAll('-', ''), amount = m.p * qty, address = home ? `${u.address}, ${area.name}, ${area.address}` : '', pincode = home ? area.pincode : '';
  run("INSERT INTO payments (id, user_id, provider, amount, status, method, basket, created) VALUES (?, ?, ?, ?, 'paid', 'To the chef', ?, ?)",
    pay, u.id, DIRECT, amount, JSON.stringify({ items: [{ date, slot: 'breakfast', dish: m.id, name: m.n, qty, amount }], amount, address, pincode }), Date.now());
  return '91K-' + run("INSERT INTO orders (user_id, payment_id, date, slot, dish, dish_name, qty, amount, status, address, pincode, created) VALUES (?, ?, ?, 'breakfast', ?, ?, ?, ?, 'accepted', ?, ?, ?)",
    u.id, pay, date, m.id, m.n, qty, amount, address, pincode, Date.now()).lastInsertRowid;
});
// What a customer thought of a breakfast they got. They can change it later.
export function rateOrder(userId, id, { rating, text = '' }) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) fail(400, 'Choose 1 to 5 stars.');
  if (typeof text !== 'string' || text.trim().length > 500) fail(400, 'Keep the comment under 500 characters.');
  const o = one('SELECT status FROM orders WHERE id = ? AND user_id = ?', id, userId) || fail(404, 'Order not found.');
  if (o.status !== 'delivered') fail(409, 'You can review a breakfast once it’s delivered.');
  run("UPDATE orders SET rating = ?, review = ?, rated = ?, rated_by = 'app' WHERE id = ?", rating, text.trim() || null, Date.now(), id);
}
export const isDirect = o => one('SELECT provider FROM payments WHERE id = ?', o.payment_id).provider === DIRECT;

export const creditsOf = userId => one('SELECT COALESCE(SUM(meals), 0) n FROM credits WHERE user_id = ?', userId).n;
const addCredits = (userId, meals, orderId, paymentId) =>
  run('INSERT INTO credits (user_id, meals, order_id, payment_id, created) VALUES (?, ?, ?, ?, ?)', userId, meals, orderId, paymentId, Date.now());
const addRefund = (paymentId, orderId, amount) =>
  run('INSERT INTO refunds (payment_id, order_id, amount, created) VALUES (?, ?, ?, ?)', paymentId, orderId, amount, Date.now());

// Meals in a basket that were paid for with money.
export const paidMeals = b => b.items.reduce((a, i) => a + i.qty - (i.credits || 0), 0);

// Called once the money is in. Safe to call any number of times: the browser and the webhook both do.
export const settle = (paymentId, providerPayment) => tx(() => {
  const p = one('SELECT * FROM payments WHERE id = ?', paymentId) || fail(404, 'Payment not found.');
  if (p.status === 'paid' || p.status === 'rejected') return p.status;
  const b = JSON.parse(p.basket);
  try {
    if (b.credits && creditsOf(p.user_id) < b.credits) fail(409, 'spent'); // used on another order while this one was being paid
    // Someone who paid inside the hold keeps their plates. After it, or once a newer checkout replaced it, check again.
    if (p.status === 'expired' || Date.now() - p.created > HOLD) {
      const set = settings();
      if (!b.items.every(i => beforeCutoff(i.date, i.slot, set) || b.plan && i.date !== b.plan.start)) fail(409, 'closed');
      if (!b.plan) assertRoom(b.items, p.id);
    }
  } catch (e) {
    if (!(e instanceof Oops)) throw e;
    run("UPDATE payments SET status = 'rejected', provider_payment = ? WHERE id = ?", providerPayment, p.id);
    if (p.credit) addCredits(p.user_id, paidMeals(b), null, p.id); else addRefund(p.id, null, p.amount);
    return 'rejected';
  }
  run("UPDATE payments SET status = 'paid', provider_payment = ? WHERE id = ?", providerPayment, p.id);
  run('UPDATE users SET cart = NULL, cart_at = NULL WHERE id = ?', p.user_id); // bought, so nothing to remind them about
  after('paid', p.id);
  if (b.credits) addCredits(p.user_id, -b.credits, null, p.id);
  const plan = b.plan ? run('INSERT INTO plans (user_id, payment_id, type, slots, start, chef_plan_id, name) VALUES (?, ?, ?, ?, ?, ?, ?)', p.user_id, p.id, b.plan.type, JSON.stringify(b.plan.slots), b.plan.start, b.plan.id ?? null, b.plan.name ?? null).lastInsertRowid : null;
  for (const i of b.items) {
    run('INSERT INTO orders (user_id, payment_id, plan_id, date, slot, dish, dish_name, qty, amount, credits, address, pincode, created) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      p.user_id, p.id, plan, i.date, i.slot, i.dish, i.name ?? null, i.qty, i.amount, i.credits || 0, b.address, b.pincode, Date.now());
  }
  return 'paid';
});

const end = (o, status, reason) => {
  run('UPDATE orders SET status = ?, reason = ? WHERE id = ?', status, reason, o.id);
  if (isDirect(o)) return; // we never had the money
  if (one('SELECT credit FROM payments WHERE id = ?', o.payment_id).credit) addCredits(o.user_id, o.qty, o.id, null);
  else if (o.amount > 0) addRefund(o.payment_id, o.id, o.amount);
};
export const cancelOrder = (userId, id) => tx(() => {
  const o = one('SELECT * FROM orders WHERE id = ? AND user_id = ?', id, userId) || fail(404, 'Order not found.');
  if (isDirect(o)) fail(409, 'You ordered this from the chef. Ask the chef to cancel it.');
  if (!['placed', 'accepted'].includes(o.status) || !beforeCutoff(o.date, o.slot)) fail(409, 'The cutoff has passed, so this order can’t be cancelled.');
  end(o, 'cancelled', null);
});
export const cancelPlan = (userId, id) => tx(() => {
  const p = one("SELECT * FROM plans WHERE id = ? AND user_id = ? AND status = 'active'", id, userId) || fail(404, 'Plan not found.');
  run("UPDATE plans SET status = 'cancelled' WHERE id = ?", p.id);
  const gone = all("SELECT * FROM orders WHERE plan_id = ? AND status IN ('placed','accepted')", p.id).filter(o => beforeCutoff(o.date, o.slot));
  gone.forEach(o => end(o, 'cancelled', null));
  return one('SELECT credit FROM payments WHERE id = ?', p.payment_id).credit ? { credits: gone.reduce((a, o) => a + o.qty, 0) } : { refund: gone.reduce((a, o) => a + o.amount, 0) };
});

const NEXT = { placed: ['accepted', 'declined'], accepted: ['preparing', 'declined'], preparing: ['out'], out: ['delivered'] };
export const REASONS = ['ran short of ingredients.', 'too many orders that day.', 'address outside delivery area.'];
export const moveOrder = (id, status, reason) => tx(() => {
  const o = one('SELECT * FROM orders WHERE id = ?', id) || fail(404, 'Order not found.');
  if (!NEXT[o.status]?.includes(status)) fail(409, 'This order has already moved on. Refresh to see it.');
  if (status === 'declined') end(o, status, `Reason from chef: ${REASONS[reason] || fail(400, 'Pick a reason.')}`);
  else run('UPDATE orders SET status = ? WHERE id = ?', status, id);
});
export const acceptAll = date => run("UPDATE orders SET status = 'accepted' WHERE date = ? AND status = 'placed'", date).changes;

export const savePlate = (date, slot, patch) => tx(() => {
  if (!validDate(date) || !SL.includes(slot) || date <= iso(today())) fail(400, 'Pick a future day.');
  const cur = plate(date, slot), e = { ...cur.edits };
  let closed = cur.closed;
  if ('closed' in patch) closed = !!patch.closed;
  if ('portions' in patch) {
    if (!Number.isInteger(patch.portions) || patch.portions < 0 || patch.portions > 1000) fail(400, 'Check the number of plates.');
    e.portions = Math.max(booked(date, slot), patch.portions); // never fewer than already sold
  }
  if ('dish' in patch) patch.dishes = [patch.dish]; // from an app that hasn't updated yet
  if ('dishes' in patch) { // null: back to that weekday's dishes
    delete e.dish;
    if (patch.dishes === null) delete e.dishes; else e.dishes = okMenu(patch.dishes) ? patch.dishes : fail(400, 'Choose at least one dish that’s on the menu, each only once.');
  }
  if ('dishes' in patch) dropOffMenu(d => d === date ? menuOf(date, settings().week, { [date + '|' + slot]: e }) : null, patch.refund === true);
  run('INSERT INTO plates VALUES (?, ?, ?, ?) ON CONFLICT(date, slot) DO UPDATE SET closed = excluded.closed, edits = excluded.edits', date, slot, +closed, JSON.stringify(e));
});

// What a signed-in customer has in their cart, so the evening message can remind them. Kept only until they pay.
export function saveCart(userId, items) {
  if (!Array.isArray(items) || items.length > 20 || !items.every(i => typeof i?.key === 'string' && /^\d{4}-\d\d-\d\d\|breakfast\|[\w-]{1,40}$/.test(i.key) && Number.isInteger(i.qty) && i.qty > 0 && i.qty < 100)) fail(400, 'Bad request.');
  run('UPDATE users SET cart = ?, cart_at = ? WHERE id = ?', items.length ? JSON.stringify(items.map(({ key, qty }) => ({ key, qty }))) : null, Date.now(), userId);
}

// Owners come from .env and can't be removed in the panel. Any admin can add or remove the others.
export const isAdmin = phone => config.adminPhones.includes(phone) || !!one('SELECT 1 FROM admins WHERE phone = ?', phone);
const admins = () => [...config.adminPhones.map(phone => ({ phone, name: 'Owner', owner: true })), ...all('SELECT id, name, phone, added_by AS by FROM admins ORDER BY id').filter(a => !config.adminPhones.includes(a.phone))];
export const saveAdmin = (me, { id, name, phone, remove }) => tx(() => {
  if (remove === true) {
    const a = one('SELECT * FROM admins WHERE id = ?', +id || 0) || fail(404, 'Admin not found.');
    if (a.phone === me.phone) fail(409, 'You can’t remove yourself. Ask another admin.');
    run('DELETE FROM admins WHERE id = ?', a.id);
    return void run('DELETE FROM sessions WHERE admin = 1 AND user_id IN (SELECT id FROM users WHERE phone = ?)', a.phone);
  }
  const n = typeof name === 'string' && name.trim() && name.trim().length <= 60 ? name.trim() : fail(400, 'Check the admin’s name.');
  const d = String(phone ?? '').replace(/\D/g, ''), p = /^(0|91)?[6-9]\d{9}$/.test(d) ? d.slice(-10) : fail(400, 'Enter a 10-digit mobile number.');
  if (isAdmin(p)) fail(409, 'That number is already an admin.');
  run('INSERT INTO admins (name, phone, added_by, created) VALUES (?, ?, ?, ?)', n, p, me.phone, Date.now());
});

// On the shop everyone is a chef or a customer, admins included.
export const roleOf = (phone, admin) => admin ? (isAdmin(phone) ? 'admin' : 'customer') : chefOf(phone) ? 'chef' : 'customer';

// Everything one person's screen needs, and nothing they shouldn't see.
export function stateFor(user) {
  const set = settings(), t = iso(today()), staff = user && user.role !== 'customer';
  const plates = all('SELECT * FROM plates WHERE date >= ?', iso(addD(today(), -60)));
  const key = r => `${r.date}|${r.slot}`;
  const out = {
    ...set, payments: config.payments, chef: chef(user?.role === 'chef' ? user.phone : undefined), dishes: dishes(), areas: user?.role === 'admin' ? allAreas() : areas(),
    chefPlans: chefPlans(user?.role === 'admin'),
    edits: Object.fromEntries(plates.map(r => [key(r), JSON.parse(r.edits)])),
    closed: Object.fromEntries(plates.filter(r => r.closed).map(r => [key(r), true])),
    booked: Object.fromEntries([t, ...days(set.ahead)].flatMap(d => SL.map(s => [`${d}|${s}`, booked(d, s)]))),
    user: null, orders: [], plansOn: [],
  };
  if (!user) return out;
  if (user.role === 'admin') { out.chefs = chefs(); out.admins = admins(); out.creditsOwed = one('SELECT COALESCE(SUM(meals), 0) n FROM credits').n; }
  out.user = { name: user.name, phone: user.phone, role: user.role, credits: creditsOf(user.id), whatsapp: !!user.whatsapp, waOrders: !!user.wa_orders, waFreq: user.wa_freq, addr: { line: user.address, area: areaOf(user.area_id)?.id ?? null } };
  const cols = 'o.*, u.name uname, u.phone uphone, p.method, p.credit, p.provider, (SELECT status FROM refunds r WHERE r.order_id = o.id) refunded';
  const from = 'FROM orders o JOIN users u ON u.id = o.user_id JOIN payments p ON p.id = o.payment_id';
  const rows = staff
    ? all(`SELECT ${cols} ${from} WHERE o.user_id = ? OR o.date >= ? ORDER BY o.id`, user.id, iso(addD(today(), -30)))
    : all(`SELECT ${cols} ${from} WHERE o.user_id = ? ORDER BY o.id`, user.id);
  out.orders = rows.map(o => ({
    id: '91K-' + o.id, mine: o.user_id === user.id, cust: o.uname || `Customer ${o.uphone.slice(-4)}`, date: o.date, slot: o.slot,
    ...(o.dish && { dish: o.dish, name: o.dish_name }), qty: o.qty, amt: o.amount, credits: o.credits, back: o.provider === DIRECT ? 'none' : o.credit ? 'credit' : 'money', status: o.status, pay: o.method, plan: o.plan_id, refund: o.reason, refunded: o.refunded, ...(o.rating && o.user_id === user.id && { rating: o.rating, review: o.review || '' }),
    ...(staff && { phone: o.uphone, address: o.address && `${o.address}, ${o.pincode}` }),
  }));
  // The chef sees what was said about each dish, but not who said it.
  if (user.role === 'chef') out.reviews = all("SELECT COALESCE(dish_name, 'Dish of the day') dish, rating, review FROM orders WHERE rating IS NOT NULL ORDER BY COALESCE(rated, created) DESC LIMIT 30");
  out.plansOn = all(staff ? 'SELECT * FROM plans ORDER BY id' : 'SELECT * FROM plans WHERE user_id = ? ORDER BY id', ...(staff ? [] : [user.id]))
    .map(p => ({ id: String(p.id), mine: p.user_id === user.id, type: p.type, ...(p.name && { name: p.name }), slots: JSON.parse(p.slots), start: p.start, status: p.status }));
  return out;
}
