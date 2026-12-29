// Builds site/ into dist/. No dependencies.
//   BASE     path the site is served from   (default /91kitchen/)
//   CHANNEL  production | development        (default production)
//   SHA      commit being built              (default "local")
//   BACKEND  demo: everything in the browser | api: talks to server/ (default demo)
//   SITE_URL public address, for link previews
//   OUT      output directory                (default dist)
import { cp, readFile, writeFile, rm, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { DISHES } from '../site/js/dishes.js';
import { menuParts } from '../site/js/cards.js';
import { CHEF } from '../site/js/chef.js';
import { AREAS } from '../site/js/areas.js';
import { BUSINESS } from '../site/js/business.js';
import { esc } from '../site/js/menu.js';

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
};
const icon = name => {
  if (!ICONS[name]) throw new Error(`Unknown icon: ${name}`);
  return `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
};
const arrow = '<svg class="draw" width="34" height="20" viewBox="0 0 34 20" fill="none" aria-hidden="true"><path d="M2 6c8-4 18-4 26 6M28 12l-1-7M28 12l-7 0" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

const contact = !!BUSINESS.email;
const menu = menuParts({ dishes: DISHES, chef: CHEF, areas: AREAS, cut: { breakfast: '20:00' } });
const tokens = {
  legal: esc(BUSINESS.legal),
  contactlines: [
    `<li>Email: <a href="mailto:${esc(BUSINESS.email)}">${esc(BUSINESS.email)}</a></li>`,
    BUSINESS.phone && `<li>Phone: <a href="tel:${esc(BUSINESS.phone.replace(/\s/g, ''))}">${esc(BUSINESS.phone)}</a></li>`,
    BUSINESS.address && `<li>Address: ${esc(BUSINESS.legal)}, ${esc(BUSINESS.address)}</li>`,
  ].filter(Boolean).join('\n'),
  arrow, base: BASE, backend: BACKEND, site: SITE_URL.replace(/\/*$/, '/'),
  channel: dev ? '<meta name="robots" content="noindex">' : '',
};
// {{#demo}}…{{/demo}} and {{#api}}…{{/api}} keep text for one kind of build only; {{#contact}} needs an email in business.js.
const fill = (html, file) => html.replace(/\{\{#contact\}\}([\s\S]*?)\{\{\/contact\}\}/g, (_, text) => contact ? text : '').replace(/\{\{#(demo|api)\}\}([\s\S]*?)\{\{\/\1\}\}/g, (_, kind, text) => kind === BACKEND ? text : '').replace(/\{\{(?:icon:)?([\w-]+)\}\}/g, (m, key) => {
  if (m.startsWith('{{icon:')) return icon(key);
  if (key in menu) return BACKEND === 'api' ? m : menu[key]; // the server fills these from the database
  if (!(key in tokens)) throw new Error(`Unknown token ${m} in ${file}`);
  return tokens[key];
});

await rm(OUT, { recursive: true, force: true });
await cp('site', OUT, { recursive: true, filter: src => !src.endsWith('.DS_Store') && !(BACKEND === 'demo' && /^site\/admin(\/|$)/.test(src)) && !(!contact && /^site\/contact(\/|$)/.test(src)) });
const files = (await readdir(OUT, { recursive: true, withFileTypes: true }))
  .filter(f => f.isFile()).map(f => `${f.parentPath}/${f.name}`.slice(OUT.length + 1)).sort();

for (const f of files.filter(f => f.endsWith('.html'))) {
  await writeFile(`${OUT}/${f}`, fill(await readFile(`${OUT}/${f}`, 'utf8'), f));
}
const m = JSON.parse(await readFile(`${OUT}/manifest.webmanifest`, 'utf8'));
// Lets testers install dev and production side by side and tell them apart.
if (dev) m.name = m.short_name = '91kitchen Dev';
// The app names itself, so its pages can ask the browser whether it is installed.
m.related_applications = [{ platform: 'webapp', url: tokens.site + 'manifest.webmanifest', id: tokens.site + 'app/' }];
await writeFile(`${OUT}/manifest.webmanifest`, JSON.stringify(m, null, 2));

// The cache version comes from the content, so unchanged builds don't force a re-download.
const skip = /^(admin\/.*|sw\.js|404\.html|img\/og\.jpg|fonts\/OFL\.txt)$/;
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
