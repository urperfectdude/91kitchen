import { DISHES, NUTRIENTS } from './dishes.js';
import { install, isInstalled } from './pwa.js';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const CUTOFF_HOUR = 20;

// ---- which breakfast can still be booked: tomorrow's until 8 PM, then the day after
function nextOpenDay(now = new Date()) {
  const late = now.getHours() >= CUTOFF_HOUR;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (late ? 2 : 1));
  const iso = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  return { iso, label: late ? d.toLocaleDateString('en-IN', { weekday: 'long' }) : 'tomorrow' };
}

// ---- cart
const picked = new Set();
function renderCart() {
  const day = nextOpenDay();
  $$('[data-day]').forEach(e => { e.textContent = day.label; });
  $$('[data-add]').forEach(b => {
    const on = picked.has(b.dataset.add);
    b.setAttribute('aria-pressed', on);
    b.querySelector('[data-label]').textContent = on ? 'Added ✓' : `+ Add for ${day.label}`;
  });
  $('#cartbar').hidden = !picked.size;
  if (!picked.size) return;
  $('#carttext').textContent = `${picked.size} ${picked.size > 1 ? 'breakfasts' : 'breakfast'} added for ${day.label}`;
  $('#checkout').href = `app/?cart=${[...picked].join(',')}&date=${day.iso}`;
}
$$('[data-add]').forEach(b => b.addEventListener('click', () => {
  const id = b.dataset.add;
  picked.delete(id) || picked.add(id);
  renderCart();
}));
renderCart();
setInterval(renderCart, 60_000); // the label changes at the cutoff even if the page stays open

// ---- nutrition card
$$('[data-nut]').forEach(b => b.addEventListener('click', () => {
  const dish = DISHES.find(d => d.id === b.dataset.nut);
  $$('[data-nut]').forEach(x => x.setAttribute('aria-pressed', x === b));
  $('#nname').textContent = dish.n;
  $('#nkcal').textContent = dish.kcal;
  NUTRIENTS.forEach(([, max], i) => {
    const row = $$('.nrow')[i];
    row.querySelector('.fill').style.width = Math.min(100, dish.mac[i] / max * 100) + '%';
    row.querySelector('b').textContent = dish.mac[i] + 'g';
  });
}));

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
  b.addEventListener('click', () => install(() => dlg.showModal()));
});
dlg.addEventListener('click', e => e.target === dlg && dlg.close());
