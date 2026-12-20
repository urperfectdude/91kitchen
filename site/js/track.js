// Counts the steps people take, so the admin panel can show where they stop. One random number per visit,
// kept only in this tab and never tied to a name or phone. Each step counts once per visit.
const LIVE = document.documentElement.dataset.backend === 'api', URL_ = new URL('../api/track', import.meta.url);
let visit, seen;
try {
  visit = sessionStorage.visit ||= crypto.randomUUID().replaceAll('-', '');
  seen = new Set(JSON.parse(sessionStorage.seen || '[]'));
} catch { /* storage or crypto is off: this visit isn't counted */ }

export function track(name, more = {}) {
  const key = name + JSON.stringify(more);
  if (!LIVE || !visit || !seen || navigator.globalPrivacyControl || seen.has(key)) return;
  seen.add(key);
  try { sessionStorage.seen = JSON.stringify([...seen]); } catch { /* counted again after a reload, which is harmless */ }
  fetch(URL_, { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visit, name, ...more }) }).catch(() => {});
}
