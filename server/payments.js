import { createHmac, timingSafeEqual } from 'node:crypto';
import Razorpay from 'razorpay';
import { config } from './config.js';
import { one, all, run } from './db.js';
import { after } from './events.js';

const { id, secret, url } = config.cashfree;
async function cashfree(method, path, body) {
  const r = await fetch(url + path, {
    method, signal: AbortSignal.timeout(15e3), body: body && JSON.stringify(body),
    headers: { 'x-client-id': id, 'x-client-secret': secret, 'x-api-version': '2023-08-01', 'content-type': 'application/json' },
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Cashfree ${r.status}: ${data.message || 'no details'}`), { status: r.status });
  return data;
}

// Cashfree knows the order by our own payment id. Returns the session that opens its payment page.
export const createProviderOrder = async (p, user) => (await cashfree('POST', '/orders', {
  order_id: p.id, order_amount: p.amount, order_currency: 'INR',
  customer_details: { customer_id: `user_${user.id}`, customer_phone: user.phone },
  order_expiry_time: new Date(Date.now() + 20 * 60e3).toISOString(), // nobody can pay for a basket from yesterday
  order_meta: { return_url: `${config.site}/app/?payment=${p.id}`, notify_url: `${config.site}/api/cashfree-webhook` },
})).payment_session_id;

// The browser and the webhook only say "look again". Whether it is paid always comes from Cashfree itself.
export async function providerOrderPaid(p) {
  const o = await cashfree('GET', `/orders/${p.provider_order}`);
  if (o.order_status !== 'PAID') return false;
  if (o.order_amount !== p.amount || o.order_currency !== 'INR') throw new Error(`Payment ${p.id}: Cashfree has ${o.order_amount} ${o.order_currency}, expected ${p.amount} INR`);
  return true;
}
export function webhookSignatureOk(raw, timestamp, signature) {
  const want = Buffer.from(createHmac('sha256', secret).update(String(timestamp)).update(raw).digest('base64')), got = Buffer.from(String(signature));
  return want.length === got.length && timingSafeEqual(want, got);
}

const rz = config.razorpay, rzp = rz.id && rz.secret && new Razorpay({ key_id: rz.id, key_secret: rz.secret });
if (rzp) Object.assign(rzp.api.rq.defaults, { baseURL: rz.url, timeout: 15e3 }); // the SDK waits forever by default
// The SDK throws { statusCode, error } for an answer, and a bare TypeError when there was none.
const razorpay = call => call.catch(e => { throw new Error(e.statusCode ? `Razorpay ${e.statusCode}: ${e.error?.description || 'no details'}` : 'Razorpay didn’t answer'); });

// Razorpay counts in paise. Returns its order id, which the browser needs to open the payment window.
export const createRazorpayOrder = async p =>
  (await razorpay(rzp.orders.create({ amount: p.amount * 100, currency: 'INR', receipt: p.id, payment_capture: true }))).id;
export const razorpaySignatureOk = (order, payment, signature) => Razorpay.validateWebhookSignature(`${order}|${payment}`, signature, rz.secret);
export const razorpayWebhookOk = (raw, signature) => !!(rz.webhookSecret && signature) && Razorpay.validateWebhookSignature(raw, signature, rz.webhookSecret);

// Looks for this refund first, so a retry after a lost reply doesn't pay twice.
async function refundRazorpay(r, p) {
  const receipt = `refund-${r.id}`, { items } = await razorpay(rzp.payments.fetchMultipleRefund(p.provider_payment, { count: 100 }));
  const f = items.find(x => x.receipt === receipt) || await razorpay(rzp.payments.refund(p.provider_payment, { amount: r.amount * 100, receipt }));
  if (f.status === 'failed') throw new Error(`Razorpay refund ${f.id} failed. Refund it from the Razorpay dashboard.`);
  return f.id;
}

// The refund id makes a retry after a lost reply find the first refund instead of paying twice.
async function refund(r, p) {
  const refund_id = `r${r.id}x${p.id.slice(0, 12)}`, path = `/orders/${p.provider_order}/refunds`;
  const f = await cashfree('POST', path, { refund_id, refund_amount: r.amount })
    .catch(e => { if (e.status !== 409) throw e; return cashfree('GET', `${path}/${refund_id}`); });
  if (['CANCELLED', 'FAILED'].includes(f.refund_status)) throw new Error(`Cashfree refund ${refund_id} is ${f.refund_status}. Refund it from the Cashfree dashboard.`);
  return f.cf_refund_id || refund_id;
}

// Refunds are rows first and API calls second, so a crash or outage delays a refund but never loses it.
let busy = false, again = false;
export async function processRefunds() {
  if (busy) { again = true; return; } // asked during a run: run once more when it ends, not at the next sweep
  busy = true; again = false;
  try {
    for (const r of all("SELECT * FROM refunds WHERE status = 'pending' AND next_try <= ? ORDER BY id LIMIT 20", Date.now())) {
      const p = one('SELECT * FROM payments WHERE id = ?', r.payment_id);
      try {
        const ref = p.provider === 'simulated' ? `sim_${r.id}` : String(await (p.provider === 'razorpay' ? refundRazorpay : refund)(r, p));
        run("UPDATE refunds SET status = 'done', provider_ref = ?, error = NULL WHERE id = ?", ref, r.id);
        after('refunded', r.id);
      } catch (e) {
        console.error(`Refund ${r.id} failed, will retry:`, e.message);
        run('UPDATE refunds SET attempts = attempts + 1, next_try = ?, error = ? WHERE id = ?', Date.now() + Math.min(6 * 3600e3, 60e3 * 2 ** r.attempts), e.message.slice(0, 300), r.id);
      }
    }
  } finally { busy = false; }
  if (again) return processRefunds();
}
