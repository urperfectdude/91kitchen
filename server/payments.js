import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { one, all, run } from './db.js';

const { id, secret, webhookSecret, url } = config.razorpay;
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && timingSafeEqual(x, y); };
const hmac = (key, body) => createHmac('sha256', key).update(body).digest('hex');

async function razorpay(path, body, headers = {}) {
  const r = await fetch(url + path, {
    method: 'POST', signal: AbortSignal.timeout(15e3), body: JSON.stringify(body),
    headers: { authorization: 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64'), 'content-type': 'application/json', ...headers },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Razorpay ${r.status}: ${data.error?.description || 'no details'}`);
  return data;
}

export const createProviderOrder = async p => (await razorpay('/v1/orders', { amount: p.amount * 100, currency: 'INR', receipt: p.id })).id;
export const checkoutSignatureOk = (order, payment, signature) => same(hmac(secret, `${order}|${payment}`), signature);
export const webhookSignatureOk = (raw, signature) => same(hmac(webhookSecret, raw), signature || '');

// Refunds are rows first and API calls second, so a crash or outage delays a refund but never loses it.
let busy = false;
export async function processRefunds() {
  if (busy) return;
  busy = true;
  try {
    for (const r of all("SELECT * FROM refunds WHERE status = 'pending' AND next_try <= ? ORDER BY id LIMIT 20", Date.now())) {
      const p = one('SELECT * FROM payments WHERE id = ?', r.payment_id);
      try {
        // The idempotency key makes a retry after a lost reply return the first refund, not pay twice.
        const ref = p.provider === 'simulated' ? `sim_${r.id}`
          : (await razorpay(`/v1/payments/${p.provider_payment}/refund`, { amount: r.amount * 100, receipt: `refund-${r.id}` }, { 'X-Refund-Idempotency': `91kitchen-refund-${r.id}` })).id;
        run("UPDATE refunds SET status = 'done', provider_ref = ?, error = NULL WHERE id = ?", ref, r.id);
      } catch (e) {
        console.error(`Refund ${r.id} failed, will retry:`, e.message);
        run('UPDATE refunds SET attempts = attempts + 1, next_try = ?, error = ? WHERE id = ?', Date.now() + Math.min(6 * 3600e3, 60e3 * 2 ** r.attempts), e.message.slice(0, 300), r.id);
      }
    }
  } finally { busy = false; }
}
