// Serves dist/ under BASE, the way GitHub Pages does.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';

const { BASE = '/91kitchen/', PORT = 4191 } = process.env;
const root = resolve('dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.txt': 'text/plain' };

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const send = async (code, file) => {
    const body = await readFile(file);
    res.writeHead(code, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }).end(body);
  };
  const file = resolve(root, './' + path.slice(BASE.length) + (path.endsWith('/') ? 'index.html' : ''));
  try {
    if (!path.startsWith(BASE) || !file.startsWith(root + sep)) throw new Error('outside base');
    await send(200, file);
  } catch {
    await send(404, root + '/404.html').catch(() => res.writeHead(404).end('Not found'));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`http://localhost:${PORT}${BASE}`));
