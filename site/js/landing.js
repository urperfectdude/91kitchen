import { iso, addD, menuOf } from './menu.js';
import { install, isInstalled, whenInstalled } from './pwa.js';
import { track } from './track.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

// ---- the next breakfast that can still be booked, skipping days the chef has closed
function nextOpenDay(now = new Date()) {
  const { cutoff, closed } = document.body.dataset, [h, m] = cutoff.split(':').map(Number);
  const late = now.getHours() * 60 + now.getMinutes() >= h * 60 + m, off = closed.split(',');
  const first = late ? 2 : 1;
  let n = first;
  while (n < 7 && off.includes(iso(addD(now, n)))) n++;
  if (off.includes(iso(addD(now, n)))) n = first; // all closed: the app explains
  const d = addD(now, n);
  return { iso: iso(d), label: n === 1 ? 'tomorrow' : d.toLocaleDateString('en-IN', { weekday: 'long' }) };
}

// ---- cart
const picked = new Set();
function renderCart() {
  const day = nextOpenDay();
  $$('[data-day]').forEach(e => { e.textContent = day.label; });
  const { week, menus } = document.body.dataset, today = menuOf(day.iso, JSON.parse(week), Object.fromEntries(Object.entries(JSON.parse(menus)).map(([d, l]) => [d + '|breakfast', { dishes: l }])));
  $$('[data-add]').forEach(b => {
    const there = today.includes(b.dataset.add);
    if (!there) picked.delete(b.dataset.add);
    const on = picked.has(b.dataset.add);
    b.disabled = !there;
    b.setAttribute('aria-pressed', on);
    b.querySelector('[data-label]').textContent = !there ? `Not on ${day.label}’s menu` : on ? 'Added ✓' : `+ Add for ${day.label}`;
  });
  $('#cartbar').hidden = !picked.size;
  if (!picked.size) return;
  $('#carttext').textContent = `${picked.size} ${picked.size > 1 ? 'breakfasts' : 'breakfast'} added for ${day.label}`;
  $('#checkout').href = `app/?cart=${[...picked].join(',')}&date=${day.iso}`;
}
$$('[data-add]').forEach(b => b.addEventListener('click', () => {
  const id = b.dataset.add;
  if (!picked.delete(id)) { picked.add(id); track('add'); }
  renderCart();
}));
renderCart();
setInterval(renderCart, 60_000); // the label changes at the cutoff even if the page stays open

// ---- "pick a day" demo in step 1
$$('[data-demo-day]').forEach(b => b.addEventListener('click', () =>
  $$('[data-demo-day]').forEach(x => x.setAttribute('aria-pressed', x === b))));
$('#demoadd').addEventListener('click', e => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', on);
  e.currentTarget.textContent = on ? 'Added ✓' : 'Add';
});

// ---- mobile menu
const burger = $('#burger'), links = $('#navlinks');
const setMenu = open => { burger.setAttribute('aria-expanded', open); links.classList.toggle('open', open); };
burger.addEventListener('click', () => setMenu(burger.getAttribute('aria-expanded') !== 'true'));
links.addEventListener('click', e => e.target.closest('a') && setMenu(false));
addEventListener('keydown', e => {
  if (e.key === 'Escape' && links.classList.contains('open')) { setMenu(false); burger.focus(); }
});

// ---- install
const dlg = $('#install');
$$('[data-install]').forEach(b => {
  b.hidden = isInstalled();
  b.addEventListener('click', () => { track('install'); install(() => dlg.showModal()); });
});
whenInstalled(() => $$('[data-install]').forEach(b => {
  const a = Object.assign(document.createElement('a'), { className: b.className, href: 'app/', target: '_blank', rel: 'noopener', textContent: 'Open app' });
  b.replaceWith(a);
}));
dlg.addEventListener('click', e => e.target === dlg && dlg.close());

track('visit');
