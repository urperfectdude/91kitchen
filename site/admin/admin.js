// Admin panel, on its own address. It needs the server, so the GitHub Pages preview doesn't include it.
import { creditsText, esc, iso, pd, addD, today, t12 } from '../js/menu.js';
import { readPlace, nearest } from '../js/areas.js';
import { resend } from '../js/resend.js';

const $ = s => document.querySelector(s);
const inr = n => '₹' + Math.round(n).toLocaleString('en-IN');
const day = s => pd(s).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
const ST = { placed: 'Awaiting chef', accepted: 'Accepted', preparing: 'Preparing', out: 'Out for delivery', delivered: 'Delivered', cancelled: 'Cancelled', declined: 'Declined' };
const live = o => !['cancelled', 'declined'].includes(o.status);
let S = null, flight = false, tt, span = 7;

function toast(t) { const e = $('#toast'); e.textContent = t; e.hidePopover(); e.showPopover(); clearTimeout(tt); tt = setTimeout(() => e.hidePopover(), 3200); }
function sheet(h) { const s = $('#sheet'); s.innerHTML = h; s.setAttribute('aria-labelledby', 'sheett'); if (!s.open) s.showModal(); s.scrollTop = 0; }
const close = () => $('#sheet').close();

async function call(path, body, done) {
  if (flight && body) return null; // ignore a double tap
  if (body) flight = true;
  try {
    const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : { signal: AbortSignal.timeout(8000) });
    const d = await r.json();
    if (!r.ok) throw Object.assign(new Error(d.error), { known: true });
    S = d.state; render();
    if (done) toast(done);
    return d;
  } catch (e) {
    if (body || !S) toast(e.known ? e.message : 'We couldn’t reach the server. Check your connection and try again.');
    return null;
  } finally { if (body) flight = false; }
}

// ---- screens
const field = (id, label, value = '', more = '') => `<label class="fld"><span>${label}</span><input id="${id}" value="${esc(value)}" ${more}></label>`;
const login = () => `<div class="phone"><section class="pt"><p class="wm" style="margin:0 0 20px"><span>91</span>kitchen</p><h1>Admin sign in</h1><p>We’ll text a 6-digit code to a registered admin number.</p></section>
  <form class="box" id="lform">${field('lphone', 'Mobile number', '', 'type="tel" inputmode="tel" autocomplete="tel-national" required')}<button class="btn">Send code</button></form></div>`;
const toggle = (act, x, label) => `<button class="tog" style="width:auto" data-act="${act}" data-id="${x.id}" aria-pressed="${x.on}" aria-label="${esc(label)}"><i></i></button>`;
const list = (items, act, name, sub) => items.map(x => `<div class="line${x.on ? '' : ' dim'}"><div class="grow"><b>${esc(x.name)}</b><small>${sub(x)}</small></div><button class="btn sm ghost" data-act="${act}" data-id="${x.id}" aria-label="Edit ${esc(x.name)}">Edit</button>${toggle(act + '-on', x, name(x))}</div>`).join('');

const STEPS = ['Opened the site or app', 'Added a dish', 'Opened the cart', 'Asked for a sign-in code', 'Went to pay', 'Paid'];
const OTHER = { plans: 'Looked at plans', located: 'Found in a delivery area', elsewhere: 'Outside our areas', nolocation: 'Location refused or not found', unpaid: 'Payment not completed', cancel: 'Cancelled an order', install: 'Tapped “Add to home screen”' };
function visitors() {
  // The server also counts visits that signed in. Here "Signed in" is people with an account, so that step is left out.
  const { steps: all, other, people } = S.insights[span], steps = all.filter((_, i) => i !== 4), lost = steps.map((n, i) => i ? steps[i - 1] - n : 0), worst = lost.indexOf(Math.max(...lost));
  const bars = steps.map((n, i) => `<div class="drow steps"><b>${STEPS[i]}</b><div class="hb"><div><i style="width:${steps[0] ? n / steps[0] * 100 : 0}%;background:#FFC21A"></i></div><em>${n}${lost[i] ? ` (−${lost[i]})` : ''}</em></div></div>`).join('');
  return `<section class="panel"><h2>Where visitors stop</h2><div role="group" aria-label="Period" style="display:flex;gap:8px">${[7, 30].map(d => `<button class="btn sm ${d === span ? '' : 'ghost'}" data-act="span" data-id="${d}" aria-pressed="${d === span}">${d} days</button>`).join('')}</div>
    ${steps[0] ? `${bars}<p class="hint">${lost[worst] ? `Most people stop before “${STEPS[worst]}”.` : 'Nobody has stopped part-way.'} These are visits, not people: one person can visit many times.</p>${Object.entries(OTHER).filter(([k]) => other[k]).map(([k, l]) => `<div class="row"><span>${l}</span><b>${other[k]}</b></div>`).join('')}` : '<p class="hint">No visits counted yet.</p>'}
    <h3 style="margin-top:16px">People</h3><div class="line"><div class="grow"><b>Signed in</b><small>${count(people.accounts, 'new account')}</small></div><button class="btn sm ghost" data-act="signedin">See ${count(people.signedIn, 'person', 'people')}</button></div></section>`;
}
function demand() {
  const { wanted, requests } = S.insights, on = S.areas.filter(a => a.on);
  const far = p => { const n = nearest(on, p); return n ? `${(n.away / 1000).toFixed(1)} km from ${esc(n.area.name)}` : 'Outside our areas'; };
  return `<section class="panel"><h2>Where people want delivery</h2><h3>Requests</h3>${requests.length ? requests.map(r => `<div class="line"><div class="grow"><b>${esc(r.place)}</b><small>${esc(r.pincode)} · ${day(iso(new Date(r.created)))}${r.phone ? ` · <a href="tel:+91${esc(r.phone)}">${esc(r.phone)}</a>` : ''}</small></div><button class="btn sm ghost" data-act="request-ask" data-id="${r.id}" aria-label="Remove the request for ${esc(r.place)}">Remove</button></div>`).join('') : '<p class="hint">No requests yet.</p>'}
    <h3 style="margin-top:16px">Visits from outside our areas</h3>${wanted.length ? wanted.map(w => `<div class="line"><div class="grow"><b>${w.n} ${w.n === 1 ? 'visit' : 'visits'}</b><small>${far(w)} · last ${day(iso(new Date(w.last)))}</small></div><a class="btn sm ghost" href="https://www.google.com/maps?q=${w.lat},${w.lng}" target="_blank" rel="noopener" aria-label="Open this spot on the map, ${far(w)}">Map</a></div>`).join('') : '<p class="hint">Nobody has shared a location outside your areas yet.</p>'}<p class="hint">Visits within about 1 km are counted together.</p></section>`;
}

function home() {
  const t = iso(today()), days = Array.from({ length: S.ahead }, (_, i) => iso(addD(today(), i + 1)));
  const next = S.orders.filter(o => live(o) && o.date > t), refunded = S.orders.filter(o => !live(o) && o.back === 'money'), sum = l => l.reduce((a, o) => a + o.amt, 0);
  const plates = next.reduce((a, o) => a + o.qty, 0), pend = S.orders.filter(o => o.status === 'placed' && o.date >= t).length;
  const rows = [...S.orders].sort((a, b) => b.date.localeCompare(a.date) || +b.id.slice(4) - +a.id.slice(4)).slice(0, 50);
  const kpi = (n, l, hi = '') => `<div class="kpi ${hi}"><b>${n}</b><small>${l}</small></div>`;
  return `<div class="ah" style="margin-top:24px"><h1>${plates} ${plates === 1 ? 'plate' : 'plates'} booked ahead</h1><p>${S.paused ? 'The kitchen has paused new orders.' : `Taking orders until ${t12(S.cut.breakfast)} the night before.`} ${pend ? `${pend} waiting for the chef.` : ''}</p></div>
  ${S.payments === 'simulated' ? '<p class="refund" style="background:var(--tint);color:var(--ink)">Payments are simulated. No money is being taken.</p>' : ''}
  <div class="kpis">${kpi(inr(sum(S.orders.filter(o => !refunded.includes(o)))), 'Paid, last 30 days and ahead', 'hi')}${kpi(S.creditsOwed, 'Meal credits customers can still use')}${refunded.length ? kpi(inr(sum(refunded)), `Refunded, ${refunded.length} ${refunded.length === 1 ? 'order' : 'orders'}`) : ''}${kpi(S.plansOn.filter(p => p.status === 'active').length, 'Active plans')}${kpi(S.areas.filter(a => a.on).length, 'Delivery locations on')}</div>
  <div class="grid2">
    <section class="panel"><h2>Delivery locations</h2><p class="hint">Customers can order only to locations that are on.</p>${list(S.areas, 'area', a => `Deliver to ${a.name}`, a => `${esc(a.address)}, ${esc(a.pincode)} · covers ${a.radius} m`)}<button class="btn" data-act="area" style="margin-top:12px">Add a location</button></section>
    <section class="panel"><h2>Chefs</h2><p class="hint">A chef signs in with this number, or with the ID and password you set, and opens the chef console. Customers see the first chef who is on.</p>${list(S.chefs, 'chef', c => `${c.name} is a chef`, c => (c.phone ? '+91 ' + esc(c.phone) : 'No mobile number yet, so can’t sign in') + (c.login ? ` · ID ${esc(c.login)}${c.passSet ? ', password set ' + new Date(c.passSet).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''}` : ' · no ID and password yet'))}<button class="btn" data-act="chef" style="margin-top:12px">Add a chef</button></section>
    <section class="panel"><h2>Plans</h2><p class="hint">Customers buy a plan from a chef, then pick the dish for each day. Turning a plan off stops new sales; plans already bought carry on.</p>${list(S.chefPlans || [], 'plan', p => `Sell ${p.name}`, p => `${esc(p.chefName)} · ${p.n} breakfasts for ${inr(p.price)}, ${inr(Math.round(p.price / p.n))} each`)}<button class="btn" data-act="plan" style="margin-top:12px">Add a plan</button></section>
    <section class="panel"><h2>Admins</h2><p class="hint">Admins sign in here and can change everything on this page, including who is an admin.</p>${S.admins.map(a => `<div class="line"><div class="grow"><b>${esc(a.name)}${a.phone === S.user.phone ? ' (you)' : ''}</b><small>+91 ${esc(a.phone)}${a.owner ? ' · always an admin' : ''}</small></div>${a.owner || a.phone === S.user.phone ? '' : `<button class="btn sm ghost" data-act="admin-ask" data-id="${a.id}" aria-label="Remove ${esc(a.name)} as admin">Remove</button>`}</div>`).join('')}<button class="btn" data-act="admin" style="margin-top:12px">Add an admin</button></section>
  </div>
  <div class="grid2">${visitors()}${demand()}</div>
  <section class="panel" style="margin-top:16px"><h2>Next ${S.ahead} days</h2>${days.map(d => { const k = d + '|breakfast', n = S.booked[k] || 0, max = S.edits[k]?.portions ?? 20; return `<div class="drow"><b>${day(d)}</b><div class="hb"><div><i style="width:${max ? Math.min(100, n / max * 100) : 0}%;background:#FFC21A"></i></div><em>${S.closed[k] ? 'closed' : `${n}/${max}`}</em></div></div>`; }).join('')}<p class="hint">Booked / plates the chef plans to cook</p></section>
  <section class="panel" style="margin-top:16px"><h2>Latest orders</h2>${rows.length ? `<table class="stack"><thead><tr>${['Order', 'Customer', 'Dish', 'Day', 'Deliver to', 'Paid', 'Status'].map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(o => `<tr><td data-l="Order">${esc(o.id)}</td><td data-l="Customer">${esc(o.cust)}<br><a href="tel:+91${esc(o.phone)}">${esc(o.phone)}</a></td><td data-l="Dish">${esc(o.name || 'Dish of the day')} × ${o.qty}</td><td data-l="Day">${day(o.date)}</td><td data-l="Deliver to">${esc(o.address)}</td><td data-l="Paid">${[o.amt || !o.credits ? inr(o.amt) : '', o.credits ? creditsText(o.credits) : ''].filter(Boolean).join(' + ')}</td><td data-l="Status"><span class="pill p-${o.status}">${ST[o.status]}</span></td></tr>`).join('')}</tbody></table>` : '<p class="hint">No orders yet.</p>'}</section>`;
}
// Templates are sent only once Meta approves them.
const STATUS = { approved: 'Approved', pending: 'Waiting for Meta', received: 'Waiting for Meta', rejected: 'Rejected', paused: 'Paused', disabled: 'Disabled', unsubmitted: 'Not submitted', unknown: 'Not checked yet' };
function whatsapp() {
  const l = S.whatsapp || [];
  if (!l.length) return `<section class="panel"><h2>WhatsApp</h2><p class="hint">Off. It switches on once the WhatsApp sender is set on the server.</p></section>`;
  const ok = l.filter(t => t.status === 'approved').length;
  return `<section class="panel"><h2>Message types</h2><p class="hint">${ok} of ${l.length} messages approved by Meta. Only approved ones are sent. Checked every hour.</p>
    <table class="stack"><thead><tr><th>Message</th><th>Kind</th><th>Status</th><th>Sent, 7 days</th></tr></thead><tbody>${l.map(t => `<tr><td data-l="Message">${msgName(t.name)}</td><td data-l="Kind">${t.marketing ? 'Marketing' : 'Order update'}</td><td data-l="Status"><span class="pill p-${t.status === 'approved' ? 'accepted' : t.status === 'rejected' ? 'declined' : 'placed'}">${STATUS[t.status] || esc(t.status)}</span></td><td data-l="Sent, 7 days">${t.sent}</td></tr>`).join('')}</tbody></table></section>`;
}
// ---- customers, messages and reviews: each list is loaded when its tab is opened, 50 rows at a time
const TABS = { home: 'Home', customers: 'Customers', messages: 'Messages', reviews: 'Reviews' };
const FILTERS = {
  customers: () => ({ in: `Signed in, ${span} days`, all: 'All', ordered: 'Ordered', never: 'Never ordered' }),
  messages: () => ({ all: 'All', orders: 'Order updates', marketing: 'Marketing', failed: 'Failed', replies: 'Replies' }),
  reviews: () => ({ all: 'All', low: '3 stars or less', comment: 'With a comment' }),
};
const tabNow = () => Object.hasOwn(TABS, location.hash.slice(1)) ? location.hash.slice(1) : 'home';
let L = { show: 'all', q: '', rows: [], data: null }, turn = 0, typing;
const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const on = t => new Date(t).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(new Date(t).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
const when = t => `${on(t)}, ${new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}`;
const tel = p => `<a href="tel:+91${esc(p)}">${esc(p)}</a>`;
const named = c => esc(c.name) || 'No name yet';
const MSG = { order_confirmed: 'Order booked', order_confirmed_v2: 'Order booked', out_for_delivery: 'Out for delivery', order_declined: 'Order declined, refund', order_declined_credit: 'Order declined, meal credit', delivered_rate: 'Delivered, asking for a rating', refund_done: 'Refund done',
  menu_changed: 'Menu changed, refund', menu_changed_credit: 'Menu changed, meal credit', plan_ending: 'Plan ending', plan_ending_v2: 'Plan ending', menu_reminder: 'Tomorrow’s menu', menu_reminder_v2: 'Tomorrow’s menu', cart_waiting: 'Dish left in the cart', reorder: 'A dish they liked is back', weekly_menu: 'The week’s menu',
  win_back: 'New dish, after a long gap', win_back_v2: 'New dish, after a long gap', area_live: 'Delivery has started in their area', refer_neighbour: 'Tell a neighbour', reply: 'Reply from the customer' };
const msgName = t => MSG[t] || esc(t.replaceAll('_', ' '));
const SENT = { sent: ['Sent', 'placed'], delivered: ['Delivered', 'accepted'], read: ['Read', 'accepted'], failed: ['Failed', 'declined'], received: ['Reply', 'out'] };
const sentPill = m => `<span class="pill p-${SENT[m.status][1]}">${SENT[m.status][0]}</span>`;
const said = t => t ? `<p>“${esc(t)}”</p>` : '';

async function ask(path, body) {
  try {
    const r = await fetch('/api/admin/' + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), d = await r.json();
    if (r.status === 401 || r.status === 403) { await call('state'); return null; } // signed out, or no longer an admin
    if (!r.ok) throw Object.assign(new Error(d.error), { known: true });
    return d;
  } catch (e) { toast(e.known ? e.message : 'We couldn’t reach the server. Check your connection and try again.'); return null; }
}
async function loadList(more) {
  const tab = tabNow(), mine = ++turn;
  const d = await ask(tab, { show: L.show, q: L.q, days: span, ...(more && (tab === 'messages' ? { before: L.rows.at(-1).id } : { skip: L.rows.length })) });
  if (mine !== turn) return; // a newer search or tab has taken over
  if (!d) { if (!L.data && $('#rows')) $('#rows').innerHTML = '<p class="hint">This list didn’t load.</p><button class="btn sm ghost" data-act="reload">Try again</button>'; return; }
  const from = more ? L.rows.length : 0;
  L.rows = more ? [...L.rows, ...d.rows] : d.rows; L.data = d;
  if (!$('#rows')) return;
  $('#sum').innerHTML = SUMMARY[tab](d);
  $('#rows').innerHTML = L.rows.length ? `<ul class="rows">${L.rows.map(ROW[tab]).join('')}</ul>${d.more ? '<button class="btn ghost" data-act="more">Show more</button>' : ''}` : `<p class="hint">${L.q || L.show !== 'all' ? 'Nothing matches.' : NONE[tab]}</p>`;
  if (more) { const li = $('#rows').querySelectorAll('li')[from]; if (li) { li.tabIndex = -1; li.focus({ preventScroll: true }); } } // the button that was pressed is gone
}
const NONE = { customers: 'No customers yet.', messages: 'No WhatsApp messages yet.', reviews: 'No reviews yet. Customers can rate a delivered breakfast in the app, or by replying on WhatsApp.' };
const SUMMARY = {
  customers: d => `<h1>${count(d.total, 'customer')}</h1><p>${count(d.joined, 'new account')} in the last 7 days</p>`,
  messages: d => `<h1>WhatsApp messages</h1><p>Last 7 days: ${d.week.sent} sent, ${d.week.delivered} delivered, ${d.week.failed} failed, ${count(d.week.replies, 'reply', 'replies')}.</p>`,
  reviews(d) {
    const n = d.stars.reduce((a, x) => a + x, 0);
    if (!n) return '<h1>Reviews</h1>';
    return `<h1>${(d.stars.reduce((a, x, i) => a + x * (5 - i), 0) / n).toFixed(1)} out of 5</h1><p>${count(n, 'rating')}</p>
      <div class="grid2"><section class="panel"><h2>Stars</h2>${d.stars.map((x, i) => `<div class="drow"><b>${count(5 - i, 'star')}</b><div class="hb"><div><i style="width:${x / n * 100}%;background:#FFC21A"></i></div><em>${x}</em></div></div>`).join('')}</section>
      <section class="panel"><h2>By dish</h2>${d.dishes.map(x => `<div class="line"><div class="grow"><b>${esc(x.dish)}</b><small>${count(x.n, 'rating')}</small></div><b>${x.avg.toFixed(1)}</b></div>`).join('')}</section></div>`;
  },
};
const ROW = {
  customers: c => `<li><div class="who"><b>${named(c)}</b><small>${tel(c.phone)}</small></div>
    <div class="mid"><small>${esc(c.address) || 'No address yet'}</small><small>${count(c.orders, 'order')} · ${inr(c.spent)}${c.credits ? ` · ${creditsText(c.credits)}` : ''}</small><small>${c.seen ? `Joined ${on(c.created)} · Last seen ${on(c.seen)}` : `Added by chef ${on(c.created)}`} · WhatsApp ${c.updates || c.news ? 'on' : 'off'}</small></div>
    <button class="btn sm ghost end" data-act="customer" data-id="${c.id}" aria-label="Details of ${named(c)}, ${esc(c.phone)}">Details</button></li>`,
  messages: m => `<li><div class="who"><b>${named(m)}</b><small>${tel(m.phone)}</small></div><div class="mid"><small>${msgName(m.template)} · ${when(m.at)}</small>${said(m.text)}</div><div class="end">${sentPill(m)}</div></li>`,
  reviews: r => `<li><div class="who"><b>${r.rating} out of 5</b><small>${named(r)}<br>${tel(r.phone)}</small></div><div class="mid"><small>${esc(r.dish)} on ${day(r.date)}</small>${said(r.review)}</div><div class="end"><small>${r.via === 'app' ? 'In the app' : 'WhatsApp'}</small></div></li>`,
};
const filters = () => Object.entries(FILTERS[tabNow()]()).map(([k, l]) => `<button class="btn sm ${k === L.show ? '' : 'ghost'}" data-act="show" data-id="${k}" aria-pressed="${k === L.show}">${l}</button>`).join('');
const listTab = tab => `<div class="ah" id="sum" style="margin-top:24px"><h1>${TABS[tab]}</h1></div>
  <section class="panel" style="margin-top:16px">${tab === 'reviews' ? '' : `<label class="fld"><span>Search by name or mobile number</span><input id="find" type="search" maxlength="60" autocomplete="off" value="${esc(L.q)}"></label>`}
  <div class="filters" id="filters" role="group" aria-label="Show">${filters()}</div><div id="rows" aria-live="polite"><p class="hint">Loading…</p></div></section>${tab === 'messages' ? `<div style="margin-top:16px">${whatsapp()}</div>` : ''}`;
async function customerSheet(id) {
  const c = await ask('customer', { id });
  if (!c) return;
  const part = (title, rows, none) => `<h4 style="margin:20px 0 0">${title}</h4>${rows.length ? `<ul class="rows one">${rows.join('')}</ul>` : `<p class="hint">${none}</p>`}`;
  sheet(`<h3 id="sheett">${named(c)}</h3><p class="hint">+91 ${esc(c.phone)}<br>${esc(c.address) || 'No address yet'}</p>
    <div class="filters"><a class="btn sm ghost" href="tel:+91${esc(c.phone)}">Call</a><a class="btn sm ghost" href="https://wa.me/91${esc(c.phone)}" target="_blank" rel="noopener">WhatsApp</a></div>
    <div class="row"><span>${c.seen ? 'Joined' : 'Added by chef'}</span><b>${on(c.created)}</b></div>${c.seen ? `<div class="row"><span>Last seen</span><b>${on(c.seen)}</b></div>` : ''}
    <div class="row"><span>Orders</span><b>${c.orders} · ${inr(c.spent)}</b></div><div class="row"><span>Meal credits</span><b>${c.credits}</b></div>
    <div class="row"><span>Order updates on WhatsApp</span><b>${c.updates ? 'On' : 'Off'}</b></div><div class="row"><span>Menu and news on WhatsApp</span><b>${c.news ? 'On' : 'Off'}</b></div>
    ${part('Orders', c.recent.map(o => `<li><div class="who"><b>${esc(o.dish)} × ${o.qty}</b><small>91K-${o.id} · ${day(o.date)} · ${inr(o.amt)}${o.direct ? ' to the chef' : ''}</small></div><div class="end"><span class="pill p-${o.status}">${ST[o.status]}</span></div></li>`), 'No orders yet.')}
    ${part('Reviews', c.reviews.map(r => `<li><div class="who"><b>${esc(r.dish)}</b><small>${day(r.date)}</small></div><div class="mid">${said(r.review)}</div><div class="end"><b>${r.rating} out of 5</b></div></li>`), 'No reviews yet.')}
    ${part('WhatsApp messages', c.messages.map(m => `<li><div class="who"><b>${msgName(m.template)}</b><small>${when(m.at)}</small></div><div class="mid">${said(m.text)}</div><div class="end">${sentPill(m)}</div></li>`), 'No messages yet.')}
    <button class="btn ghost" data-act="close" style="margin-top:16px">Close</button>`);
}

let shownTab = null;
const page = tab => `<div class="wide"><div class="hrow"><span class="wm"><span>91</span>kitchen</span><button class="btn sm ghost" data-act="logout">Sign out</button></div>
  <nav class="atabs" aria-label="Admin">${Object.entries(TABS).map(([k, l]) => `<a href="#${k}"${k === tab ? ' aria-current="page"' : ''}>${l}</a>`).join('')}</nav>${tab === 'home' ? home() : listTab(tab)}</div>`;
function render() {
  const inside = S.user?.role === 'admin', tab = inside ? tabNow() : null;
  if (tab && tab !== 'home' && tab === shownTab) return; // the regular refresh leaves an open list, and what's typed in it, alone
  const a = document.activeElement, key = a?.dataset?.act && `[data-act="${a.dataset.act}"]${a.dataset.id ? `[data-id="${a.dataset.id}"]` : ''}`;
  $('#admin').innerHTML = inside ? page(tab) : login();
  shownTab = tab;
  if (key && !$('#sheet').open) $('#admin ' + key)?.focus({ preventScroll: true });
  if (tab && tab !== 'home') loadList();
}
let opening = null; // the filter a link on another tab asked for
addEventListener('hashchange', () => {
  if (S?.user?.role !== 'admin') return;
  turn++; L = { show: opening || 'all', q: '', rows: [], data: null }; opening = null; shownTab = null;
  if ($('#sheet').open) close();
  render(); scrollTo(0, 0); $('.atabs [aria-current]')?.focus({ preventScroll: true });
});

// ---- forms
function areaForm(id) {
  const a = S.areas.find(x => x.id === id) || { name: '', address: '', pincode: '', radius: 500, map: '' };
  sheet(`<h3 id="sheett">${id ? 'Edit ' + esc(a.name) : 'Add a location'}</h3><form id="aform" data-id="${id || ''}">
    ${field('amap', 'Google Maps link', a.map, 'type="url" maxlength="1000" autocomplete="off" placeholder="https://maps.app.goo.gl/…"')}
    <p class="hint">In Google Maps, open the place, tap Share and copy the link. Paste it here to fill in the name and position.</p>
    ${field('aname', 'Name customers see', a.name, 'maxlength="80" required')}${field('aaddr', 'Street and locality', a.address, 'maxlength="160" required')}${field('apin', 'Pincode', a.pincode, 'inputmode="numeric" maxlength="6" pattern="[1-9][0-9]{5}" required')}
    ${field('apos', 'Position (latitude, longitude)', a.lat ? `${a.lat}, ${a.lng}` : '', 'placeholder="19.00280, 73.13350" autocomplete="off" required')}
    <button class="btn sm ghost" type="button" data-act="here">I’m there now, use my position</button>
    ${field('arad', 'How far around it still counts as there (metres)', a.radius, 'type="number" min="50" max="5000" required')}
    <button class="btn">${id ? 'Save' : 'Add and turn on'}</button>${id ? `<button class="btn warn" type="button" data-act="area-ask" data-id="${id}" style="margin-top:8px">Remove this location</button>` : ''}<button class="btn ghost" type="button" data-act="close" style="margin-top:8px">Close</button></form>`);
}
function chefForm(id) {
  const c = S.chefs.find(x => x.id === id) || { name: '', phone: '', login: '' };
  sheet(`<h3 id="sheett">${id ? 'Edit ' + esc(c.name) : 'Add a chef'}</h3><form id="cform" data-id="${id || ''}">${field('cname', 'Name', c.name, 'maxlength="60" required')}${field('cphone', 'Mobile number', c.phone || '', 'type="tel" inputmode="tel" required')}
    <p class="hint">Check the number: whoever has it can see customer addresses and change the menu.</p>
    <h4 style="margin:18px 0 4px">ID and password</h4><p class="hint">The chef’s way in when an SMS code doesn’t arrive.${c.passSet ? ' A password is set. Leave the password empty to keep it.' : ''}</p>
    ${field('clogin', 'Chef ID', c.login || '', 'maxlength="30" autocomplete="off" autocapitalize="none" spellcheck="false" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{2,29}" placeholder="e.g. shreeraj"')}
    <label class="fld"><span>${c.passSet ? 'New password' : 'Password'}</span><input id="cpass" type="text" minlength="10" maxlength="100" autocomplete="new-password" spellcheck="false"></label>
    <button class="btn sm ghost" type="button" data-act="genpass">Make a strong password</button>
    <button class="btn" style="margin-top:14px">${id ? 'Save' : 'Add chef'}</button><button class="btn ghost" type="button" data-act="close" style="margin-top:8px">Close</button></form>`);
}
function planForm(id) {
  const p = (S.chefPlans || []).find(x => x.id === id) || { chef: S.chefs.find(c => c.on)?.id, name: '', n: 7, price: '' };
  sheet(`<h3 id="sheett">${id ? 'Edit ' + esc(p.name) : 'Add a plan'}</h3><form id="pform" data-id="${id || ''}">
    <label class="fld"><span>Chef</span><select id="pchef">${S.chefs.map(c => `<option value="${c.id}" ${c.id === p.chef ? 'selected' : ''}>${esc(c.name)}${c.on ? '' : ' (off)'}</option>`).join('')}</select></label>
    ${field('pname', 'Name customers see', p.name, 'maxlength="40" required placeholder="7 breakfasts"')}${field('pn', 'Breakfasts in the plan', p.n, 'type="number" min="1" max="60" required')}${field('pprice', 'Price for the whole plan (₹)', p.price, 'type="number" min="1" max="100000" required')}
    <p class="hint" id="peach"></p>
    <p class="hint">Changing a price applies to new sales only.</p><button class="btn">${id ? 'Save' : 'Add and start selling'}</button><button class="btn ghost" type="button" data-act="close" style="margin-top:8px">Close</button></form>`);
  const each = () => { const n = +$('#pn').value, pr = +$('#pprice').value; $('#peach').textContent = n > 0 && pr > 0 ? `${inr(Math.round(pr / n))} a breakfast. A single breakfast is ${inr(S.dishes.find(d => d.on)?.p ?? 0)} on the menu.` : ''; };
  $('#pn').oninput = $('#pprice').oninput = each; each();
}
// Shown once, right after it's set: only a hash is kept, so it can be replaced but not looked up later.
let shown = '';
function loginDetails(c, pw) {
  shown = `91kitchen chef sign in\nhttps://${S.hosts?.chef ? new URL(S.hosts.chef).host : location.host.replace(/^admin\./, '')}\nChef ID: ${c.login}\nPassword: ${pw}`;
  sheet(`<h3 id="sheett">${esc(c.name)}’s sign-in details</h3><div class="box" style="margin:12px 0"><div class="row"><span>Chef ID</span><b>${esc(c.login)}</b></div><div class="row"><span>Password</span><b style="font-family:ui-monospace,monospace">${esc(pw)}</b></div></div>
    <p class="hint">Send these to the chef privately. The password isn’t shown again after you close this; you can set a new one from Edit any time.</p><button class="btn" data-act="copylogin">Copy ID and password</button><button class="btn ghost" data-act="close" style="margin-top:8px">Done</button>`);
}
function adminForm() {
  sheet(`<h3 id="sheett">Add an admin</h3><form id="mform">${field('mname', 'Name', '', 'maxlength="60" required')}${field('mphone', 'Mobile number', '', 'type="tel" inputmode="tel" required')}
    <p class="hint">Check the number: whoever has it can see all orders, customer phone numbers and addresses, and can add or remove admins.</p><button class="btn">Add admin</button><button class="btn ghost" type="button" data-act="close" style="margin-top:8px">Close</button></form>`);
}
// Takes "19.0028, 73.1335" or a full Google Maps address.
const position = t => {
  if (/^\s*https?:/.test(t)) return readPlace(t);
  const m = /^\s*(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)\s*$/.exec(t);
  return m && { lat: +m[1], lng: +m[2] };
};
async function fillFromLink(link) {
  const d = await call('admin/place', { link });
  if (!d || !$('#apos')) return;
  $('#apos').value = `${d.result.lat}, ${d.result.lng}`;
  if (!$('#aname').value) $('#aname').value = d.result.name;
  toast('Filled in from the link. Check the name and add the address.');
}

const FORMS = {
  async lform() {
    const phone = $('#lphone').value;
    if (!await call('login/code', { phone })) return;
    sheet(`<h3 id="sheett">Enter the code</h3><p class="hint">If ${esc(phone)} is an admin number, the code is on its way.</p><form id="vform" data-phone="${esc(phone)}">${field('lcode', '6-digit code', '', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code" required')}<button class="btn">Verify & continue</button><button class="btn ghost" type="button" id="lresend" style="margin-top:8px"></button><button class="btn ghost" type="button" data-act="close" style="margin-top:8px">Use another number</button></form>`);
    $('#lcode').focus();
    resend($('#lresend'), () => call('login/code', { phone }, 'New code sent.'));
  },
  async vform(f) { if (await call('login/verify', { phone: f.dataset.phone, code: $('#lcode').value.trim() })) close(); },
  async aform(f) {
    const p = position($('#apos').value);
    if (!p) return toast('Enter the position as two numbers, like 19.0028, 73.1335.');
    const b = { ...(f.dataset.id && { id: +f.dataset.id }), name: $('#aname').value, address: $('#aaddr').value, pincode: $('#apin').value.trim(), ...p, radius: +$('#arad').value, map: $('#amap').value.trim() };
    if (await call('admin/area', b, 'Saved.')) close();
  },
  async cform(f) {
    const login = $('#clogin').value.trim(), pw = $('#cpass').value, phone = $('#cphone').value.replace(/\D/g, '').slice(-10);
    if (!await call('admin/chef', { ...(f.dataset.id && { id: +f.dataset.id }), name: $('#cname').value, phone: $('#cphone').value }, login || pw ? null : 'Saved.')) return;
    const c = S.chefs.find(x => f.dataset.id ? x.id === +f.dataset.id : x.phone === phone);
    f.dataset.id = c.id; // saved: trying again only changes the ID and password
    if (!login && !pw) return close();
    if (login === c.login && !pw) { close(); return toast('Saved.'); }
    if (!await call('admin/chef-login', { id: c.id, login, password: pw })) return;
    if (pw) loginDetails(S.chefs.find(x => x.id === c.id), pw); else { close(); toast('Saved. The chef’s password is unchanged.'); }
  },
  async pform(f) { if (await call('admin/plan', { ...(f.dataset.id && { id: +f.dataset.id }), chef: +$('#pchef').value, name: $('#pname').value, n: +$('#pn').value, price: +$('#pprice').value }, 'Saved.')) close(); },
  async mform() { if (await call('admin/admin', { name: $('#mname').value, phone: $('#mphone').value }, 'Added. They can sign in here with that number now.')) close(); },
};
const ACTS = {
  close,
  logout: () => call('logout', {}),
  area: b => areaForm(+b.dataset.id || undefined), chef: b => chefForm(+b.dataset.id || undefined), plan: b => planForm(+b.dataset.id || undefined),
  'plan-on'(b) { const p = S.chefPlans.find(x => x.id === +b.dataset.id); call('admin/plan', { id: p.id, on: !p.on }, p.on ? `${p.name} is no longer on sale. Plans already bought carry on.` : `${p.name} is on sale again.`); },
  genpass() { const A = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint32Array(12)); $('#cpass').value = Array.from(r, x => A[x % A.length]).join(''); $('#cpass').focus(); },
  async copylogin() { try { await navigator.clipboard.writeText(shown); toast('Copied.'); } catch { toast('Couldn’t copy. Select the text instead.'); } },
  admin: adminForm,
  'admin-ask'(b) {
    const a = S.admins.find(x => x.id === +b.dataset.id);
    sheet(`<h3 id="sheett">Remove ${esc(a.name)} as admin?</h3><p class="hint">+91 ${esc(a.phone)} is signed out of this panel right away. They can still order on the main site. You can add them again later.</p><button class="btn warn" data-act="admin-rm" data-id="${a.id}">Remove admin</button><button class="btn ghost" data-act="close" style="margin-top:8px">Keep them</button>`);
  },
  async 'admin-rm'(b) { if (await call('admin/admin', { id: +b.dataset.id, remove: true }, 'Removed. They’re signed out.')) close(); },
  'area-on'(b) { const a = S.areas.find(x => x.id === +b.dataset.id); call('admin/area', { id: a.id, on: !a.on }, a.on ? `Stopped delivering to ${a.name}. Orders already placed stay.` : `Now delivering to ${a.name}.`); },
  'chef-on'(b) { const c = S.chefs.find(x => x.id === +b.dataset.id); call('admin/chef', { id: c.id, on: !c.on }, c.on ? `${c.name} can no longer open the chef console.` : `${c.name} is a chef again.`); },
  signedin() { opening = 'in'; location.hash = 'customers'; },
  customer: b => customerSheet(+b.dataset.id), more: () => loadList(true), reload: () => loadList(),
  show(b) { L.show = b.dataset.id; $('#filters').innerHTML = filters(); $(`#filters [data-id="${L.show}"]`).focus({ preventScroll: true }); loadList(); },
  span(b) { span = +b.dataset.id; render(); },
  'request-ask'(b) {
    const q = S.insights.requests.find(x => x.id === +b.dataset.id);
    sheet(`<h3 id="sheett">Remove this request?</h3><p class="hint">${esc(q.place)}, ${esc(q.pincode)}. The request${q.phone ? ' and the mobile number' : ''} will be deleted for good.</p><button class="btn warn" data-act="request-rm" data-id="${q.id}">Remove for good</button><button class="btn ghost" data-act="close" style="margin-top:8px">Keep it</button>`);
  },
  async 'request-rm'(b) { if (await call('admin/area-request', { id: +b.dataset.id }, 'Request removed.')) close(); },
  'area-ask'(b) {
    const a = S.areas.find(x => x.id === +b.dataset.id);
    sheet(`<h3 id="sheett">Remove ${esc(a.name)}?</h3><p class="hint">Customers there can no longer order, and it leaves this list for good. Orders already placed stay. To stop for a while, switch it off instead.</p><button class="btn warn" data-act="area-rm" data-id="${a.id}">Remove for good</button><button class="btn ghost" data-act="close" style="margin-top:8px">Keep it</button>`);
  },
  async 'area-rm'(b) { if (await call('admin/area', { id: +b.dataset.id, remove: true }, 'Location removed.')) close(); },
  here() {
    toast('Finding you…');
    navigator.geolocation.getCurrentPosition(({ coords: c }) => {
      if (c.accuracy > 150) return toast('The location isn’t precise enough. Try again outdoors.');
      if ($('#apos')) { $('#apos').value = `${c.latitude.toFixed(6)}, ${c.longitude.toFixed(6)}`; toast('Got it. Now save.'); }
    }, () => toast('We couldn’t get your location. Allow it in the browser and try again.'), { enableHighAccuracy: true, timeout: 15000 });
  },
};
document.addEventListener('change', e => { if (e.target.id === 'amap' && e.target.value.trim()) fillFromLink(e.target.value); });
document.addEventListener('input', e => { if (e.target.id === 'find') { L.q = e.target.value; clearTimeout(typing); typing = setTimeout(loadList, 300); } });
document.addEventListener('submit', e => { e.preventDefault(); FORMS[e.target.id]?.(e.target); });
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) ACTS[b.dataset.act]?.(b); });

if (!await call('state')) $('#admin').innerHTML = '<div class="phone"><div class="pt"><h1>Can’t reach the server</h1><p>Check your connection, then reload the page.</p></div></div>';
setInterval(() => { if (S?.user && !document.hidden && !flight && !$('#sheet').open) call('state'); }, 30_000);
