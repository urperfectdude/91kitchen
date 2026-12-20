// Finds text that overlaps other text, is squeezed or cut off, or runs off the side of the screen.
export const layoutFaults = page => page.evaluate(async () => {
  await document.fonts.ready; // a fallback font has other widths
  const root = document.querySelector('dialog[open]') || document.body, faults = new Set(), texts = [];
  const name = e => `${e.tagName.toLowerCase()}${e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : ''} "${e.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)}"`;
  const up = (e, test) => { for (; e && e !== document.documentElement; e = e.parentElement) if (test(e, getComputedStyle(e))) return e; };
  for (const e of root.querySelectorAll('*')) {
    if (!e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) || e.closest('.vh,.skip,.scroll,svg')) continue;
    if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(e.tagName) && e.textContent.trim() && e.clientWidth && !/hidden|clip/.test(getComputedStyle(e).overflowX) && e.scrollWidth > e.clientWidth + 1) faults.add(`squeezed: ${name(e)}`);
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.data.trim()) continue;
      const range = document.createRange(); range.selectNodeContents(n);
      const floats = up(e, (_, s) => ['absolute', 'fixed', 'sticky'].includes(s.position)), clip = up(e, (x, s) => x !== root && /hidden|clip/.test(s.overflowX) && x !== document.body)?.getBoundingClientRect();
      for (const r of range.getClientRects()) {
        if (r.left < -1 || r.right > innerWidth + 1) faults.add(`off the screen: ${name(e)}`);
        if (clip && (r.left < clip.left - 2 || r.right > clip.right + 2 || r.top < clip.top - 4 || r.bottom > clip.bottom + 4)) faults.add(`cut off: ${name(e)}`);
        if (!floats || floats === root) texts.push({ e, n, r });
      }
    }
  }
  texts.forEach((a, i) => texts.slice(i + 1).forEach(b => {
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (a.n !== b.n && w > 2 && h > .4 * Math.min(a.r.height, b.r.height)) faults.add(`overlap: ${name(a.e)} and ${name(b.e)}`);
  }));
  return [...faults];
});
