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
  whatsapp: BUSINESS.whatsapp ? `<div class="wa"><a href="https://wa.me/${esc(BUSINESS.whatsapp)}?text=${encodeURIComponent('Hi 91kitchen, I have a question.')}" target="_blank" rel="noopener" aria-label="Chat with us on WhatsApp"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg><span>Chat with us</span></a></div>` : '',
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
