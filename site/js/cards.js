// The parts of the landing page that come from the menu. The Pages build fills them in once;
// on the Droplet the server fills them from the database on every visit.
import { NUTRIENTS } from './dishes.js';
import { esc, t12 } from './menu.js';

const card = d => {
  const small = d.photo.endsWith('.webp') ? ` srcset="${esc(d.photo.replace('.webp', '-480.webp'))} 480w, ${esc(d.photo)} 900w" sizes="(min-width: 1100px) 375px, (min-width: 700px) 46vw, 92vw"` : '';
  return `
        <article class="dish rv">
          <div class="photo">
            <img src="${esc(d.photo)}"${small} width="900" height="1200" loading="lazy" alt="${esc(d.n)}">
            <button class="btn add" type="button" data-add="${esc(d.id)}" aria-pressed="false"><span data-label>+ Add for tomorrow</span><span class="vh">${esc(d.n)}</span></button>
          </div>
          <div class="dishname"><h3>${esc(d.n)}</h3><span class="hw" lang="mr">${esc(d.mr)}</span></div>
          <p class="mute">${esc(d.note)}</p>
          <p class="facts"><span class="kcal">${d.kcal} kcal</span><span>${d.mac[0]}g protein · ${d.mac[1]}g carbs · ${d.mac[2]}g fat</span></p>
        </article>`;
};

export function menuParts({ dishes, chef, areas, cut, closed = {} }) {
  const on = dishes.filter(d => d.on), first = on[0], area = areas[0];
  const where = area ? esc(`${area.name}, New Panvel East`) : 'our delivery area';
  return {
    cards: on.map(card).join(''),
    nutname: esc(first.n), nutkcal: String(first.kcal),
    rows: NUTRIENTS.map(([label, max, colour], i) => `<div class="nrow"><span>${label}</span><span class="track"><span class="fill" style="width:${Math.min(100, first.mac[i] / max * 100)}%;background:${colour}"></span></span><b>${first.mac[i]}g</b></div>`).join(''),
    nutnote: first.sample ? '<p class="small mute">Sample values, not final nutrition figures.</p>' : '',
    chefname: esc(chef.name), area: where,
    arealink: area?.map ? `<a href="${esc(area.map)}" target="_blank" rel="noopener">${where}</a>` : where,
    cutoff: t12(cut.breakfast).replace(':00', ''), cuttime: cut.breakfast,
    closeddays: Object.keys(closed).filter(k => closed[k]).map(k => k.split('|')[0]).join(','),
  };
}
export const fillParts = (html, parts) => html.replace(/\{\{([a-z]+)\}\}/g, (m, k) => Object.hasOwn(parts, k) ? parts[k] : m);
