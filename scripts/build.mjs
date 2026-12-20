// Builds site/ into dist/. No dependencies.
//   BASE     path the site is served from   (default /91kitchen/)
//   CHANNEL  production | development        (default production)
//   SHA      commit being built              (default "local")
//   BACKEND  demo: everything in the browser | api: talks to server/ (default demo)
//   SITE_URL public address, for link previews
//   OUT      output directory                (default dist)
import { cp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { DISHES, NUTRIENTS } from '../site/js/dishes.js';
import { CHEF } from '../site/js/chef.js';
import { AREAS } from '../site/js/areas.js';

const { BASE = '/91kitchen/', CHANNEL = 'production', SHA = 'local', BACKEND = 'demo', OUT = 'dist', SITE_URL = 'https://urperfectdude.github.io/91kitchen/' } = process.env;
if (!['demo', 'api'].includes(BACKEND)) throw new Error(`Unknown BACKEND: ${BACKEND}`);
if (!/^\/([\w.-]+\/)*$/.test(BASE)) throw new Error(`BASE must start and end with "/": ${BASE}`);
const dev = CHANNEL === 'development';

const ICONS = {
  check: '<path d="M5 12l4 4 10-10"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  bars: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  chef: '<path d="M6 13a4 4 0 0 1 1-7.9 5 5 0 0 1 10 0A4 4 0 0 1 18 13v7H6zM6 17h12"/>',
  list: '<path d="M4 7h16M4 12h16M4 17h10"/>',
  sunrise: '<path d="M12 3v4M5 9l2 2M19 9l-2 2M4 21h16M6 17a6 6 0 0 1 12 0"/>',
  bin: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
};
const icon = name => {
  if (!ICONS[name]) throw new Error(`Unknown icon: ${name}`);
  return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
};
const arrow = '<svg class="draw" width="34" height="20" viewBox="0 0 34 20" fill="none" aria-hidden="true"><path d="M2 6c8-4 18-4 26 6M28 12l-1-7M28 12l-7 0" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

const cards = DISHES.map(d => `
        <article class="dish rv">
          <div class="photo">
            <img src="img/${d.img}.webp" srcset="img/${d.img}-480.webp 480w, img/${d.img}.webp 900w" sizes="(min-width: 1100px) 375px, (min-width: 700px) 46vw, 92vw" width="900" height="1200" loading="lazy" alt="${d.alt} with chutney in a two-compartment box">
            <button class="btn add" type="button" data-add="${d.id}" aria-pressed="false"><span data-label>+ Add for tomorrow</span><span class="vh">${d.n}</span></button>
          </div>
          <div class="dishname"><h3>${d.n}</h3><span class="hw" lang="mr">${d.mr}</span></div>
          <p class="mute">${d.desc}</p>
          <p class="facts"><span class="kcal">${d.kcal} kcal</span><span>${d.mac[0]}g protein · ${d.mac[1]}g carbs · ${d.mac[2]}g fat</span></p>
        </article>`).join('');
const first = DISHES[0];
const tabs = DISHES.map(d => `<button class="chip" type="button" data-nut="${d.id}" aria-pressed="${d === first}">${d.n}</button>`).join('');
const rows = NUTRIENTS.map(([label, max, colour], i) =>
  `<div class="nrow"><span>${label}</span><span class="track"><span class="fill" style="width:${Math.min(100, first.mac[i] / max * 100)}%;background:${colour}"></span></span><b>${first.mac[i]}g</b></div>`).join('');

const tokens = {
  chefname: CHEF.name, area: `${AREAS[0].name}, New Panvel East`, areamap: AREAS[0].map, arrow, cards, tabs, rows, base: BASE, backend: BACKEND, site: SITE_URL.replace(/\/*$/, '/'),
  channel: dev ? '<meta name="robots" content="noindex">' : '',
};
// {{#demo}}…{{/demo}} and {{#api}}…{{/api}} keep text for one kind of build only.
const fill = (html, file) => html.replace(/\{\{#(demo|api)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, kind, text) => kind === BACKEND ? text : '').replace(/\{\{(?:icon:)?([\w-]+)\}\}/g, (m, key) => {
  if (m.startsWith('{{icon:')) return icon(key);
  if (!(key in tokens)) throw new Error(`Unknown token ${m} in ${file}`);
  return tokens[key];
});

await rm(OUT, { recursive: true, force: true });
await cp('site', OUT, { recursive: true, filter: src => !src.endsWith('.DS_Store') });
const files = (await readdir(OUT, { recursive: true, withFileTypes: true }))
  .filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`.slice(OUT.length + 1)).sort();

for (const f of files.filter(f => f.endsWith('.html'))) {
  await writeFile(`${OUT}/${f}`, fill(await readFile(`${OUT}/${f}`, 'utf8'), f));
}
if (dev) {
  // Lets testers install dev and production side by side and tell them apart.
  const m = JSON.parse(await readFile(`${OUT}/manifest.webmanifest`, 'utf8'));
  m.name = m.short_name = '91kitchen Dev';
  await writeFile(`${OUT}/manifest.webmanifest`, JSON.stringify(m, null, 2));
}

// The cache version comes from the content, so unchanged builds don't force a re-download.
const skip = /^(sw\.js|404\.html|img\/og\.jpg|fonts\/OFL\.txt)$/;
const shell = files.filter(f => !skip.test(f));
const hash = createHash('sha256');
for (const f of [...shell, 'sw.js']) hash.update(f).update(await readFile(`${OUT}/${f}`));
const version = hash.digest('hex').slice(0, 12);
const sw = (await readFile(`${OUT}/sw.js`, 'utf8'))
  .replace('__VERSION__', version)
  .replace('__PRECACHE__', JSON.stringify(shell.map(f => BASE + f.replace(/(^|\/)index\.html$/, '$1'))));
await writeFile(`${OUT}/sw.js`, sw);
await writeFile(`${OUT}/version.json`, JSON.stringify({ channel: CHANNEL, commit: SHA, version }) + '\n');
console.log(`Built ${CHANNEL} ${version} for ${BASE} (${files.length} files)`);
