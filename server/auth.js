import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { one, run, tx } from './db.js';
import { fail, roleOf, isAdmin } from './kitchen.js';

const sha = s => createHash('sha256').update(s).digest('hex');
const SESSION = 60 * 864e5;
// The admin panel's cookie stays on its own address. With a chef address, the shop's cookie covers the
// whole domain so the shop and the console share it; the admin panel ignores it (sessions.admin).
const COOKIE = config.secureCookies ? '__Host-session' : 'session';
const SHARED = config.secureCookies ? '__Secure-session' : 'shared-session';
export const phoneOf = v => { const d = String(v ?? '').replace(/\D/g, ''); return /^(0|91)?[6-9]\d{9}$/.test(d) ? d.slice(-10) : fail(400, 'Enter a 10-digit mobile number.'); };

// In-memory limiter. One process, so this is enough; a restart only resets the counts.
const hits = new Map();
export function limit(key, max, ms) {
  const now = Date.now(), list = (hits.get(key) || []).filter(t => t > now - ms);
  if (list.length >= max) fail(429, 'Too many tries. Wait a few minutes and try again.');
  list.push(now); hits.set(key, list);
}
export const sweep = () => {
  for (const [k, l] of hits) if (l.at(-1) < Date.now() - 3600e3) hits.delete(k);
  run('DELETE FROM sessions WHERE expires < ?', Date.now());
  run('DELETE FROM otps WHERE expires < ?', Date.now());
};

// Twilio Verify keeps the code itself, so our otps row only counts tries and time.
async function twilio(path, form) {
  const t = config.twilio;
  let why;
  try {
    const r = await fetch(`${t.url}/v2/Services/${t.service}/${path}`, {
      method: 'POST', signal: AbortSignal.timeout(10e3), body: new URLSearchParams(form),
      headers: { authorization: 'Basic ' + Buffer.from(`${t.key}:${t.secret}`).toString('base64') },
    });
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    if (r.status === 404 && path === 'VerificationCheck') return {}; // expired, used up or never sent
    why = `${r.status} ${d.code ?? ''}`; // Twilio's message can contain the phone number, so only its error code is logged
  } catch (e) { why = e.message; }
  console.error(`Twilio ${path} failed:`, why);
  fail(502, path === 'Verifications' ? 'We couldn’t send the code. Try again in a minute.' : 'We couldn’t check the code. Try again in a minute.');
}

async function sendSms(phone, code) {
  if (config.sms === 'twilio') return void await twilio('Verifications', { To: '+91' + phone, Channel: 'sms' });
  if (config.sms === 'log') return config.testCode ? undefined : console.log(`Sign-in code for ${phone}: ${code}`);
  const z = config.zoho;
  let why;
  try {
    const r = await fetch(z.url, {
      method: 'POST', signal: AbortSignal.timeout(10e3),
      headers: { 'content-type': 'application/json', accept: 'application/json', authorization: z.token },
      body: JSON.stringify({ sender_key: z.sender, template_key: z.template, to: [{ mobile_no: '+91' + phone }], merge_info: { [z.otpField]: code } }),
    });
    if (r.ok) return;
    why = `${r.status} ${(await r.text()).slice(0, 300).replaceAll(code, '******')}`;
  } catch (e) { why = e.message; }
  console.error('Zoho didn’t accept the SMS:', why);
  fail(502, 'We couldn’t send the code. Try again in a minute.');
}

// A session belongs to the address it was made on: signing in to the shop never opens the admin panel.
const hostOf = req => (req.headers.host || '').replace(/:\d+$/, '').toLowerCase();
export const onAdmin = req => hostOf(req) === config.adminHost;
export const onChef = req => !!config.chefHost && hostOf(req) === config.chefHost;
const shared = req => !!config.cookieDomain && !onAdmin(req);

export async function requestCode(rawPhone, ip, admin) {
  const phone = phoneOf(rawPhone);
  limit(`ip:${ip}`, 20, 3600e3);
  const last = one('SELECT sent FROM otps WHERE phone = ?', phone);
  if (last && Date.now() - last.sent < 30e3) fail(429, 'We just sent a code. Wait 30 seconds to get another.');
  limit(`otp:${phone}`, 5, 3600e3);
  const code = config.testCode || String(randomInt(1e6)).padStart(6, '0');
  run('INSERT OR REPLACE INTO otps VALUES (?, ?, ?, 0, ?)', phone, sha(phone + code), Date.now() + 5 * 60e3, Date.now());
  if (admin && !isAdmin(phone)) return; // same answer for everyone, so it can't be used to find out who the admins are
  try { await sendSms(phone, code); } catch (e) { run('DELETE FROM otps WHERE phone = ?', phone); throw e; }
}

export async function verifyCode(rawPhone, code, ip, admin) {
  const phone = phoneOf(rawPhone);
  limit(`verify:${ip}`, 40, 3600e3);
  const byTwilio = config.sms === 'twilio';
  let ok = tx(() => {
    const o = one('SELECT * FROM otps WHERE phone = ? AND expires > ?', phone, Date.now());
    if (!o || o.attempts >= 5) return false;
    run('UPDATE otps SET attempts = attempts + 1 WHERE phone = ?', phone);
    if (byTwilio) return /^\d{4,10}$/.test(code);
    if (!timingSafeEqual(Buffer.from(o.code_hash), Buffer.from(sha(phone + String(code))))) return false;
    run('DELETE FROM otps WHERE phone = ?', phone);
    return true;
  });
  if (ok && byTwilio && (!admin || isAdmin(phone))) {
    ok = (await twilio('VerificationCheck', { To: '+91' + phone, Code: code })).status === 'approved';
    if (ok) run('DELETE FROM otps WHERE phone = ?', phone);
  }
  if (!ok || (admin && !isAdmin(phone))) fail(401, 'That code is wrong or has expired.');
  return newSession(phone, admin);
}
function newSession(phone, admin) {
  run('INSERT INTO users (phone, created) VALUES (?, ?) ON CONFLICT(phone) DO NOTHING', phone, Date.now());
  const token = randomBytes(32).toString('base64url');
  run('INSERT INTO sessions (token_hash, user_id, expires, admin) VALUES (?, ?, ?, ?)', sha(token), one('SELECT id FROM users WHERE phone = ?', phone).id, Date.now() + SESSION, +admin);
  return token;
}

// ---- a chef's ID and password: the way in when an SMS code doesn't arrive. Admins set them. Only a hash is kept,
// so a generated password is shown once, and can be replaced, but never looked up again.
const hashPassword = (pw, salt = randomBytes(16)) => `scrypt$${salt.toString('base64url')}$${scryptSync(pw, salt, 32).toString('base64url')}`;
const DUMMY = hashPassword('not a password');
function passwordOk(pw, stored) {
  const [kind, salt, key] = String(stored || DUMMY).split('$');
  const want = Buffer.from(key || '', 'base64url'), got = scryptSync(pw, Buffer.from(salt || '', 'base64url'), 32);
  return want.length === 32 && timingSafeEqual(got, want) && kind === 'scrypt' && !!stored;
}
const EASY = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/l/I to misread
export function setChefLogin({ id, login, password, generate }) {
  const c = one('SELECT * FROM chefs WHERE id = ?', id) || fail(404, 'Chef not found.');
  const l = String(login ?? '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(l)) fail(400, 'The ID is 3 to 30 letters or numbers, and may have dots, dashes or underscores.');
  if (one('SELECT 1 FROM chefs WHERE login = ? AND id <> ?', l, id)) fail(409, 'Another chef already has that ID.');
  let pw = null;
  if (generate === true) pw = Array.from({ length: 12 }, () => EASY[randomInt(EASY.length)]).join('');
  else if (password !== undefined && password !== '') {
    if (typeof password !== 'string' || password.length < 10 || password.length > 100) fail(400, 'Use a password of at least 10 characters.');
    pw = password;
  }
  if (!pw && !c.pass_hash) fail(400, 'Set a password as well.');
  if (pw) run('UPDATE chefs SET login = ?, pass_hash = ?, pass_set = ? WHERE id = ?', l, hashPassword(pw), Date.now(), id);
  else run('UPDATE chefs SET login = ? WHERE id = ?', l, id);
  return { password: generate === true ? pw : null }; // shown to the admin this once
}
export function passwordLogin(login, password, ip) {
  const l = String(login ?? '').trim().toLowerCase().slice(0, 30);
  limit(`pw-ip:${ip}`, 30, 3600e3);
  limit(`pw:${l}`, 8, 15 * 60e3);
  const c = l ? one('SELECT * FROM chefs WHERE login = ? AND active = 1', l) : null;
  // The hash is worked out even for an unknown ID, so the time taken doesn't tell which IDs exist.
  const ok = passwordOk(typeof password === 'string' ? password.slice(0, 100) : '', c?.pass_hash) && /^[6-9]\d{9}$/.test(c?.phone || '');
  if (!ok) fail(401, 'That ID or password is wrong.');
  return newSession(c.phone, false);
}
const flags = `Path=/; HttpOnly; SameSite=Lax${config.secureCookies ? '; Secure' : ''}`;
export const sessionCookie = (req, v, age = SESSION / 1000) => shared(req) ? `${SHARED}=${v}; Domain=${config.cookieDomain}; ${flags}; Max-Age=${age}` : `${COOKIE}=${v}; ${flags}; Max-Age=${age}`;
const read = (req, name) => (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(name + '='))?.slice(name.length + 1);
// Before the chef address, the shop's cookie was its own: still accepted, and swapped for the shared one.
const tokenOf = req => shared(req) ? read(req, SHARED) || read(req, COOKIE) : read(req, COOKIE);
export function carryOver(req) {
  const old = shared(req) && !read(req, SHARED) && read(req, COOKIE);
  return old ? [`${COOKIE}=; ${flags}; Max-Age=0`, sessionCookie(req, old)] : [];
}

export function userOf(req) {
  const t = tokenOf(req), admin = onAdmin(req);
  const u = t && one('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires > ? AND s.admin = ?', sha(t), Date.now(), +admin);
  return u ? { ...u, role: roleOf(u.phone, admin) } : null; // looked up every time, so removing someone takes effect at once
}
export function logout(req) {
  const t = tokenOf(req); if (t) run('DELETE FROM sessions WHERE token_hash = ?', sha(t));
  return shared(req) ? [`${COOKIE}=; ${flags}; Max-Age=0`, sessionCookie(req, '', 0)] : [sessionCookie(req, '', 0)];
}
