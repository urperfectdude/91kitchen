import Database from 'better-sqlite3';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { config } from './config.js';
import { CHEF } from '../site/js/chef.js';
import { AREAS } from '../site/js/areas.js';
import { DISHES, WEEK } from '../site/js/dishes.js';

mkdirSync(join(config.dataDir, 'backups'), { recursive: true });
export const db = new Database(join(config.dataDir, '91kitchen.db'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = FULL'); // an order that was paid for must survive a power cut
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

// Append only: never edit a migration that has shipped. Money is in whole rupees, times in ms.
const MIGRATIONS = [`
  CREATE TABLE users (
    id INTEGER PRIMARY KEY, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '', pincode TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL);
  CREATE TABLE otps (
    phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent INTEGER NOT NULL);
  CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE photos (id TEXT PRIMARY KEY, type TEXT NOT NULL, bytes BLOB NOT NULL);
  CREATE TABLE plates (
    date TEXT NOT NULL, slot TEXT NOT NULL, closed INTEGER NOT NULL DEFAULT 0, edits TEXT NOT NULL DEFAULT '{}', PRIMARY KEY (date, slot));
  CREATE TABLE payments (
    id TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), provider TEXT NOT NULL,
    provider_order TEXT UNIQUE, provider_payment TEXT UNIQUE, amount INTEGER NOT NULL CHECK (amount > 0),
    status TEXT NOT NULL CHECK (status IN ('created','paid','rejected','expired')),
    method TEXT NOT NULL, basket TEXT NOT NULL, created INTEGER NOT NULL);
  CREATE TABLE plans (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), payment_id TEXT NOT NULL REFERENCES payments(id),
    type TEXT NOT NULL, slots TEXT NOT NULL, start TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active');
  CREATE TABLE orders (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), payment_id TEXT NOT NULL REFERENCES payments(id),
    plan_id INTEGER REFERENCES plans(id), date TEXT NOT NULL, slot TEXT NOT NULL, dish TEXT, qty INTEGER NOT NULL CHECK (qty > 0),
    amount INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'placed'
      CHECK (status IN ('placed','accepted','preparing','out','delivered','cancelled','declined')),
    reason TEXT, address TEXT NOT NULL, pincode TEXT NOT NULL, created INTEGER NOT NULL);
  CREATE INDEX orders_day ON orders(date, slot);
  CREATE INDEX orders_user ON orders(user_id, date);
  CREATE TABLE refunds (
    id INTEGER PRIMARY KEY, payment_id TEXT NOT NULL REFERENCES payments(id), order_id INTEGER UNIQUE REFERENCES orders(id),
    amount INTEGER NOT NULL CHECK (amount > 0), status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done')),
    provider_ref TEXT, attempts INTEGER NOT NULL DEFAULT 0, next_try INTEGER NOT NULL DEFAULT 0, error TEXT, created INTEGER NOT NULL);
`, () => {
  db.exec(`
    CREATE TABLE chefs (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, about TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '', map TEXT NOT NULL DEFAULT '');
    CREATE TABLE dishes (
      id TEXT PRIMARY KEY, chef_id INTEGER NOT NULL REFERENCES chefs(id), name TEXT NOT NULL, local_name TEXT NOT NULL, note TEXT NOT NULL,
      price INTEGER NOT NULL CHECK (price > 0), kcal INTEGER NOT NULL, protein INTEGER NOT NULL, carbs INTEGER NOT NULL, fat INTEGER NOT NULL, fibre INTEGER NOT NULL);`);
  const chef = db.prepare('INSERT INTO chefs (name, about) VALUES (?, ?)').run(CHEF.name, CHEF.about).lastInsertRowid;
  const add = db.prepare('INSERT INTO dishes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const d of DISHES) add.run(d.id, chef, d.n, d.mr, d.note, d.p, d.kcal, ...d.mac);
}, () => {
  // Delivery is per society, not per pincode: one pincode covers far more than we serve.
  db.exec(`
    CREATE TABLE areas (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL, pincode TEXT NOT NULL, lat REAL NOT NULL, lng REAL NOT NULL,
      radius INTEGER NOT NULL, map TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1);
    ALTER TABLE users ADD COLUMN area_id INTEGER REFERENCES areas(id);
    ALTER TABLE users DROP COLUMN pincode;
    ALTER TABLE chefs DROP COLUMN area;
    ALTER TABLE chefs DROP COLUMN map;
    DELETE FROM settings WHERE key = 'pins';`);
  const add = db.prepare('INSERT INTO areas (name, address, pincode, lat, lng, radius, map) VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (const a of AREAS) add.run(a.name, a.address, a.pincode, a.lat, a.lng, a.radius, a.map);
}, () => {
  // The whole menu moves into the database, and each order remembers which dish it was for.
  db.exec(`
    ALTER TABLE dishes ADD COLUMN photo TEXT NOT NULL DEFAULT '';
    ALTER TABLE dishes ADD COLUMN spice INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE dishes ADD COLUMN items TEXT NOT NULL DEFAULT '[]';
    ALTER TABLE dishes ADD COLUMN sample INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE dishes ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE orders ADD COLUMN dish_name TEXT;
    UPDATE settings SET value = json_object('breakfast', json_extract(value, '$.breakfast')) WHERE key = 'cut';
    UPDATE plates SET edits = CASE WHEN json_extract(edits, '$.portions') IS NULL THEN '{}' ELSE json_object('portions', json_extract(edits, '$.portions')) END;`);
  const set = db.prepare('UPDATE dishes SET photo = ?, spice = ?, items = ? WHERE id = ?');
  for (const d of DISHES) set.run(d.photo, d.sp, JSON.stringify(d.items), d.id);
  const day = db.prepare("UPDATE orders SET dish = ? WHERE dish IS NULL AND plan_id IS NULL AND slot = 'breakfast' AND strftime('%w', date) = ?");
  WEEK.forEach((l, i) => day.run(l[0], String(i)));
  db.exec('UPDATE orders SET dish_name = (SELECT name FROM dishes WHERE id = dish)');
}, `
  ALTER TABLE chefs ADD COLUMN phone TEXT;
  ALTER TABLE chefs ADD COLUMN active INTEGER NOT NULL DEFAULT 1;
  CREATE UNIQUE INDEX chefs_phone ON chefs(phone);
  ALTER TABLE sessions ADD COLUMN admin INTEGER NOT NULL DEFAULT 0;
`, () => {
  // Balaji Symphony gets its exact position, unless an admin already moved it. Readitorium Panvel is new.
  const [balaji, readitorium] = AREAS;
  db.prepare('UPDATE areas SET lat = ?, lng = ? WHERE name = ? AND lat = 19.0024 AND lng = 73.1336').run(balaji.lat, balaji.lng, balaji.name);
  const { name, address, pincode, lat, lng, radius, map } = readitorium;
  if (!db.prepare('SELECT 1 FROM areas WHERE name = ?').get(name)) db.prepare('INSERT INTO areas (name, address, pincode, lat, lng, radius, map) VALUES (?, ?, ?, ?, ?, ?, ?)').run(name, address, pincode, lat, lng, radius, map);
}, `
  CREATE TABLE events (id INTEGER PRIMARY KEY, at INTEGER NOT NULL, visit TEXT NOT NULL, name TEXT NOT NULL, lat REAL, lng REAL);
  CREATE INDEX events_at ON events(at);
  CREATE TABLE area_requests (id INTEGER PRIMARY KEY, created INTEGER NOT NULL, place TEXT NOT NULL, pincode TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '');
`, `
  -- price is what the customer pays. The regular price is price + discount: every breakfast is 59, less 10 to start with.
  ALTER TABLE dishes ADD COLUMN discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0);
  UPDATE dishes SET price = 49, discount = 10;
`, `
  -- Admins added in the panel. The owners in ADMIN_PHONES aren't listed here, so they can't be removed by mistake.
  CREATE TABLE admins (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, added_by TEXT NOT NULL, created INTEGER NOT NULL);
`, () => {
  // Each day has a list of 1 to 3 dishes instead of one dish of the day.
  const week = db.prepare("SELECT value FROM settings WHERE key = 'week'").get();
  if (week) db.prepare("UPDATE settings SET value = ? WHERE key = 'week'").run(JSON.stringify(JSON.parse(week.value).map(id => [id])));
  const set = db.prepare('UPDATE plates SET edits = ? WHERE date = ? AND slot = ?');
  for (const p of db.prepare("SELECT * FROM plates WHERE json_extract(edits, '$.dish') IS NOT NULL").all()) {
    const { dish, ...e } = JSON.parse(p.edits);
    set.run(JSON.stringify({ ...e, dishes: [dish] }), p.date, p.slot);
  }
}, `
  -- Notifications. secrets holds values no screen may show, unlike settings.
  CREATE TABLE secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE push_subs (endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created INTEGER NOT NULL);
  CREATE INDEX push_user ON push_subs(user_id);
  ALTER TABLE users ADD COLUMN whatsapp INTEGER; -- when they agreed to the WhatsApp reminder; NULL when they haven't
`, `
  -- WhatsApp. users.whatsapp is now agreement to menu messages and news; wa_orders to messages about their own orders.
  ALTER TABLE users ADD COLUMN wa_orders INTEGER;
  ALTER TABLE users ADD COLUMN wa_freq TEXT NOT NULL DEFAULT 'daily' CHECK (wa_freq IN ('daily','weekly'));
  ALTER TABLE users ADD COLUMN cart TEXT; -- what a signed-in customer has in their cart, for the reminder before cutoff
  ALTER TABLE users ADD COLUMN cart_at INTEGER;
  ALTER TABLE orders ADD COLUMN rating INTEGER CHECK (rating BETWEEN 1 AND 5);
  ALTER TABLE dishes ADD COLUMN created INTEGER NOT NULL DEFAULT 0; -- 0: there from the start, so not new
  ALTER TABLE plans ADD COLUMN reminded INTEGER;
  ALTER TABLE area_requests ADD COLUMN told INTEGER;
  CREATE TABLE wa_log (id INTEGER PRIMARY KEY, user_id INTEGER, phone TEXT NOT NULL, template TEXT NOT NULL, at INTEGER NOT NULL, ok INTEGER NOT NULL);
  CREATE INDEX wa_log_user ON wa_log(user_id, at);
`, `
  -- Plans belong to a chef: so many breakfasts for a set price, each day's dish chosen by the customer.
  CREATE TABLE chef_plans (id INTEGER PRIMARY KEY, chef_id INTEGER NOT NULL REFERENCES chefs(id), name TEXT NOT NULL,
    breakfasts INTEGER NOT NULL CHECK (breakfasts BETWEEN 1 AND 60), price INTEGER NOT NULL CHECK (price > 0), active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);
  INSERT INTO chef_plans (chef_id, name, breakfasts, price, created) SELECT MIN(id), '7 breakfasts', 7, 329, 0 FROM chefs WHERE EXISTS (SELECT 1 FROM chefs);
  INSERT INTO chef_plans (chef_id, name, breakfasts, price, created) SELECT MIN(id), '30 breakfasts', 30, 1299, 0 FROM chefs WHERE EXISTS (SELECT 1 FROM chefs);
  ALTER TABLE plans ADD COLUMN chef_plan_id INTEGER REFERENCES chef_plans(id);
  ALTER TABLE plans ADD COLUMN name TEXT;
  -- A chef's ID and password, for when an SMS code can't arrive. Only a hash of the password is kept.
  ALTER TABLE chefs ADD COLUMN login TEXT;
  CREATE UNIQUE INDEX chefs_login ON chefs(login);
  ALTER TABLE chefs ADD COLUMN pass_hash TEXT;
  ALTER TABLE chefs ADD COLUMN pass_set INTEGER;
`, `
  -- Meal credits: a cancelled breakfast comes back as one credit, good for any breakfast, for ever. The balance is the sum of meals.
  CREATE TABLE credits (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), meals INTEGER NOT NULL CHECK (meals <> 0),
    order_id INTEGER UNIQUE REFERENCES orders(id), -- the cancelled order it came from, so an order can't come back twice
    payment_id TEXT REFERENCES payments(id), created INTEGER NOT NULL);
  CREATE INDEX credits_user ON credits(user_id);
  -- 1: what it bought comes back as credits. 0: paid for before credits existed, when the promise was a refund.
  ALTER TABLE payments ADD COLUMN credit INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE orders ADD COLUMN credits INTEGER NOT NULL DEFAULT 0; -- how many of qty were paid with credits; amount is the money for the rest
`, () => {
  // Palak Paratha joins the menu. A new database has it from the start. created stays 0, so no "new dish" message goes out before it has a photo.
  const d = DISHES.find(x => x.id === 'palak');
  db.prepare(`INSERT OR IGNORE INTO dishes (id, chef_id, name, local_name, note, price, discount, kcal, protein, carbs, fat, fibre, photo, spice, items)
    SELECT ?, MIN(id), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM chefs WHERE EXISTS (SELECT 1 FROM chefs)`)
    .run(d.id, d.n, d.mr, d.note, d.p, d.off, d.kcal, ...d.mac, d.photo, d.sp, JSON.stringify(d.items));
}, `
  -- A stand-in picture, edited from Aaloo Paratha's, until the chef uploads the real one. A photo already uploaded stays.
  UPDATE dishes SET photo = 'img/palak-paratha.webp' WHERE id = 'palak' AND photo = 'img/photo-soon.webp';
`, () => {
  // For the admin's lists. users.seen: when they last used the shop signed in; NULL for someone only the chef has added.
  // wa_log.status: sent, delivered, read or failed, and received for what a customer wrote to us (template 'reply').
  db.exec(`
    ALTER TABLE users ADD COLUMN seen INTEGER;
    ALTER TABLE wa_log ADD COLUMN text TEXT;
    ALTER TABLE wa_log ADD COLUMN sid TEXT;
    ALTER TABLE wa_log ADD COLUMN status TEXT NOT NULL DEFAULT 'sent';
    UPDATE wa_log SET status = 'failed' WHERE ok = 0;
    CREATE UNIQUE INDEX wa_log_sid ON wa_log(sid);
    CREATE INDEX wa_log_phone ON wa_log(phone);
    ALTER TABLE orders ADD COLUMN review TEXT;
    ALTER TABLE orders ADD COLUMN rated INTEGER;
    ALTER TABLE orders ADD COLUMN rated_by TEXT;
    UPDATE orders SET rated_by = 'whatsapp' WHERE rating IS NOT NULL;`);
  // A session lasts 60 days, so the newest one tells when they signed in. Anyone else who has an account of their own
  // gets yesterday, as the owner chose. Someone the chef added, who never signed in, stays NULL.
  db.prepare(`UPDATE users SET seen = COALESCE((SELECT MAX(expires) - ? FROM sessions s WHERE s.user_id = users.id AND s.admin = 0), MAX(created, ?))
    WHERE EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = users.id AND s.admin = 0) OR address <> '' OR whatsapp IS NOT NULL OR wa_orders IS NOT NULL
      OR NOT EXISTS (SELECT 1 FROM payments p WHERE p.user_id = users.id AND p.provider = 'direct')
      OR EXISTS (SELECT 1 FROM payments p WHERE p.user_id = users.id AND p.provider <> 'direct')`).run(60 * 864e5, Date.now() - 864e5);
}];

db.transaction(() => {
  for (let v = db.pragma('user_version', { simple: true }); v < MIGRATIONS.length; v++) {
    if (typeof MIGRATIONS[v] === 'function') MIGRATIONS[v](); else db.exec(MIGRATIONS[v]);
    db.pragma(`user_version = ${v + 1}`);
  }
}).immediate();

const cache = new Map();
const stmt = sql => cache.get(sql) || cache.set(sql, db.prepare(sql)).get(sql);
export const one = (sql, ...a) => stmt(sql).get(...a);
export const all = (sql, ...a) => stmt(sql).all(...a);
export const run = (sql, ...a) => stmt(sql).run(...a);
export const tx = fn => db.transaction(fn).immediate();

// One consistent copy a day, newest 14 kept.
export async function backup() {
  const dir = join(config.dataDir, 'backups');
  const name = `91kitchen-${new Date().toLocaleDateString('en-CA')}.db`;
  if (readdirSync(dir).includes(name)) return;
  await db.backup(join(dir, name));
  readdirSync(dir).filter(f => f.endsWith('.db')).sort().slice(0, -14).forEach(f => rmSync(join(dir, f)));
}
