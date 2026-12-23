// The parts of the landing page that come from the menu. The Pages build fills them in once;
// on the Droplet the server fills them from the database on every visit.
import { NUTRIENTS, WEEK } from './dishes.js';
import { esc, t12, listed, CHEF_PLANS } from './menu.js';

// The regular price, struck through, when a dish has an introductory discount.
export const was = d => d.off ? `<s><span class="vh">Regular price </span>₹${d.p + d.off}</s> ` : '';

const card = d => {
  const small = d.photo.endsWith('.webp') ? ` srcset="${esc(d.photo.replace('.webp', '-480.webp'))} 480w, ${esc(d.photo)} 900w" sizes="(min-width: 1100px) 375px, (min-width: 700px) 46vw, 92vw"` : '';
  return `
        <article class="dish rv">
          <div class="photo">
            <img src="${esc(d.photo)}"${small} width="900" height="1200" loading="lazy" alt="${esc(d.n)}">
            <button class="btn add" type="button" data-add="${esc(d.id)}" aria-pressed="false"><span data-label>+ Add for tomorrow</span><span class="vh">${esc(d.n)}</span></button>
          </div>
          <div class="dishname"><h3>${esc(d.n)}</h3><span class="hw" lang="mr">${esc(d.mr)}</span><span>${was(d)}<b class="price">₹${d.p}</b></span></div>
          <p class="mute">${esc(d.note)}</p>
          <p class="facts"><span class="kcal">${d.kcal} kcal</span><span>${d.mac[0]}g protein · ${d.mac[1]}g carbs · ${d.mac[2]}g fat</span></p>
        </article>`;
};

const tick = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12l4 4 10-10"/></svg>';
const planCard = (p, i, chef) => `<article class="plan${i === 0 ? ' best' : ''} lift"><p class="hw">${p.n} breakfasts, paid upfront</p><h3>${esc(p.name)}</h3><p class="price">₹${p.price.toLocaleString('en-IN')} for ${p.n}</p><p class="mute">From ${esc(p.chefName || chef.name)}. You pick the dish for each day from the chef’s menu.</p><ul><li>${tick}₹${Math.round(p.price / p.n)} a breakfast</li><li>${tick}Change a day’s dish until the night before</li><li>${tick}Skip a day before cutoff, refunded</li></ul><a class="btn ${i === 0 ? 'dark' : 'soft'}" href="app/?plan=${p.id}">Choose this plan</a></article>`;

export function menuParts({ dishes, chef, areas, cut, week = WEEK, closed = {}, edits = {}, chefPlans = CHEF_PLANS }) {
  const on = dishes.filter(d => d.on), first = on[0];
  const rs = n => '₹' + n.toLocaleString('en-IN');
  const low = Math.min(...on.map(d => d.p)), high = Math.max(...on.map(d => d.p));
  const list = f => listed(areas.map(f)) || 'our delivery area';
  return {
    cards: on.map(card).join(''),
    nutname: esc(first.n), nutkcal: String(first.kcal),
    rows: NUTRIENTS.map(([label, max, colour], i) => `<div class="nrow"><span>${label}</span><span class="track"><span class="fill" style="width:${Math.min(100, first.mac[i] / max * 100)}%;background:${colour}"></span></span><b>${first.mac[i]}g</b></div>`).join(''),
    chefname: esc(chef.name), area: list(a => esc(a.name)),
    arealink: list(a => `${a.map ? `<a href="${esc(a.map)}" target="_blank" rel="noopener">${esc(a.name)}</a>` : esc(a.name)} (${esc(a.address)})`),
    intro: on.every(d => d.off && d.off === first.off) ? `Every breakfast is ${rs(first.off)} off as an introductory offer.` : '',
    dayprice: low === high ? (on.every(d => d.off === first.off) ? was(first) : '') + rs(low) : `${rs(low)} to ${rs(high)}`,
    plancards: chefPlans.slice(0, 3).map((p, i) => planCard(p, i, chef)).join(''),
    cutoff: t12(cut.breakfast).replace(':00', ''), cuttime: cut.breakfast,
    // The landing page works out which dishes can be added for the next open day.
    weekmenu: esc(JSON.stringify(week)), daymenus: esc(JSON.stringify(Object.fromEntries(Object.entries(edits).filter(([k, e]) => e.dishes && k.endsWith('|breakfast')).map(([k, e]) => [k.split('|')[0], e.dishes])))),
    closeddays: Object.keys(closed).filter(k => closed[k]).map(k => k.split('|')[0]).join(','),
  };
}
export const fillParts = (html, parts) => html.replace(/\{\{([a-z]+)\}\}/g, (m, k) => Object.hasOwn(parts, k) ? parts[k] : m);
