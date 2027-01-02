// The admin's lists: who the customers are, which WhatsApp messages went to whom, and what people said about the food.
import { one, all } from './db.js';
import { fail, DIRECT } from './kitchen.js';

const PAGE = 50;
// Anyone with an order, and anyone who has signed in to the shop. A chef who only works here isn't a customer.
const PEOPLE = `(EXISTS (SELECT 1 FROM orders o WHERE o.user_id = u.id)
  OR u.seen IS NOT NULL AND u.phone NOT IN (SELECT phone FROM chefs WHERE phone IS NOT NULL))`;
const MARKETING = "('menu_reminder','menu_reminder_v2','cart_waiting','reorder','weekly_menu','win_back','win_back_v2','refer_neighbour','area_live')";
const LIVE = "o.status NOT IN ('cancelled','declined')";
const ago = days => Date.now() - days * 864e5;
const page = (rows, map = x => x) => ({ rows: rows.slice(0, PAGE).map(map), more: rows.length > PAGE });
const pick = (table, key, otherwise) => Object.hasOwn(table, key) ? table[key] : otherwise;

// A search is a name, or any part of a mobile number (+91 and spaces are fine).
function search(q) {
  const t = String(q ?? '').trim().slice(0, 60), d = t.replace(/\D/g, '');
  if (!t) return ['', []];
  return d && /^[\d\s+()-]+$/.test(t) ? ['AND instr(phone, ?)', [d.length > 10 ? d.slice(-10) : d]] : ['AND instr(lower(name), lower(?))', [t]];
}
const skip = n => Number.isInteger(n) && n > 0 ? n : 0;

// Who signed in, or came back still signed in, and how many of the accounts are new. Counted in people, unlike the visits.
export const peopleSince = days => ({
  signedIn: one(`SELECT COUNT(*) n FROM users u WHERE u.seen > ? AND ${PEOPLE}`, ago(days)).n,
  accounts: one(`SELECT COUNT(*) n FROM users u WHERE u.seen IS NOT NULL AND u.created > ? AND ${PEOPLE}`, ago(days)).n,
});

const CUSTOMER = `SELECT u.id, u.name, u.phone, u.created, u.seen, u.whatsapp IS NOT NULL news, u.wa_orders IS NOT NULL updates,
  u.address line, (SELECT a.name FROM areas a WHERE a.id = u.area_id) area,
  (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND ${LIVE}) orders,
  (SELECT COALESCE(SUM(amount), 0) FROM orders o WHERE o.user_id = u.id AND ${LIVE}) spent,
  (SELECT COALESCE(SUM(meals), 0) FROM credits c WHERE c.user_id = u.id) credits FROM users u`;
const customer = ({ line, area, news, updates, ...c }) => ({ ...c, news: !!news, updates: !!updates, address: [line, area].filter(Boolean).join(', ') });

export function customers({ q, show, days, skip: from }) {
  const [find, args] = search(q);
  const only = pick({ in: 'AND seen > ?', ordered: 'AND orders > 0', never: 'AND orders = 0' }, show, '');
  const rows = all(`SELECT * FROM (${CUSTOMER} WHERE ${PEOPLE}) WHERE 1 ${find} ${only} ORDER BY MAX(COALESCE(seen, 0), created) DESC, id DESC LIMIT ? OFFSET ?`,
    ...args, ...(show === 'in' ? [ago(days === 30 ? 30 : 7)] : []), PAGE + 1, skip(from));
  return { ...page(rows, customer), total: one(`SELECT COUNT(*) n FROM users u WHERE ${PEOPLE}`).n, joined: peopleSince(7).accounts };
}

const MESSAGE = `SELECT l.id, l.phone, COALESCE(u.name, '') name, l.template, l.at, l.status, l.text FROM wa_log l LEFT JOIN users u ON u.phone = l.phone`;
const REVIEW = `SELECT o.id, u.name, u.phone, COALESCE(o.dish_name, 'Dish of the day') dish, o.date, o.rating, o.review, o.rated, o.rated_by via FROM orders o JOIN users u ON u.id = o.user_id WHERE o.rating IS NOT NULL`;

export function oneCustomer(id) {
  const c = one(`${CUSTOMER} WHERE u.id = ?`, Number.isInteger(id) ? id : 0) || fail(404, 'Customer not found.');
  return {
    ...customer(c),
    recent: all(`SELECT o.id, COALESCE(o.dish_name, 'Dish of the day') dish, o.qty, o.date, o.amount amt, o.status, p.provider = '${DIRECT}' direct FROM orders o JOIN payments p ON p.id = o.payment_id WHERE o.user_id = ? ORDER BY o.date DESC, o.id DESC LIMIT 50`, c.id),
    messages: all(`${MESSAGE} WHERE l.phone = ? ORDER BY l.id DESC LIMIT 50`, c.phone),
    reviews: all(`${REVIEW} AND o.user_id = ? ORDER BY COALESCE(o.rated, o.created) DESC LIMIT 50`, c.id),
  };
}

export function messages({ q, show, before }) {
  const [find, args] = search(q);
  const only = pick({ orders: `AND template <> 'reply' AND template NOT IN ${MARKETING}`, marketing: `AND template IN ${MARKETING}`, failed: "AND status = 'failed'", replies: "AND template = 'reply'" }, show, '');
  const n = Object.fromEntries(all('SELECT status, COUNT(*) n FROM wa_log WHERE at > ? GROUP BY status', ago(7)).map(r => [r.status, r.n]));
  return {
    ...page(all(`SELECT * FROM (${MESSAGE}) WHERE id < ? ${find} ${only} ORDER BY id DESC LIMIT ?`, skip(before) || Number.MAX_SAFE_INTEGER, ...args, PAGE + 1)),
    week: { sent: (n.sent || 0) + (n.delivered || 0) + (n.read || 0), delivered: (n.delivered || 0) + (n.read || 0), failed: n.failed || 0, replies: n.received || 0 },
  };
}

export function reviews({ show, skip: from }) {
  const only = pick({ low: 'AND o.rating <= 3', comment: 'AND o.review IS NOT NULL' }, show, '');
  const stars = Object.fromEntries(all('SELECT rating, COUNT(*) n FROM orders WHERE rating IS NOT NULL GROUP BY rating').map(r => [r.rating, r.n]));
  return {
    ...page(all(`${REVIEW} ${only} ORDER BY COALESCE(o.rated, o.created) DESC, o.id DESC LIMIT ? OFFSET ?`, PAGE + 1, skip(from))),
    stars: [5, 4, 3, 2, 1].map(s => stars[s] || 0),
    dishes: all("SELECT COALESCE(dish_name, 'Dish of the day') dish, COUNT(*) n, AVG(rating) avg FROM orders WHERE rating IS NOT NULL GROUP BY 1 ORDER BY n DESC, dish"),
  };
}
