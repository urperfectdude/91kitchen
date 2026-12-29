// Shared by the landing page and the app: service worker registration and "Add to home screen".
const root = new URL('../', import.meta.url);
let deferred = null;

if ('serviceWorker' in navigator) {
  addEventListener('load', () => navigator.serviceWorker.register(new URL('sw.js', root), { scope: root.pathname })
    .catch(err => console.warn('Service worker not registered', err)));
}
addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e; });

export const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// Calls back if the app is already on this device (Chrome and Edge can tell, Safari can't) or gets installed now.
export function whenInstalled(done) {
  addEventListener('appinstalled', done);
  navigator.getInstalledRelatedApps?.().then(apps => apps.length && done()).catch(() => {});
}
// Uses the browser's own prompt when it offers one, otherwise calls showSteps().
export async function install(showSteps) {
  if (!deferred) return showSteps();
  const e = deferred;
  deferred = null; // a prompt can only be used once
  await e.prompt();
}
