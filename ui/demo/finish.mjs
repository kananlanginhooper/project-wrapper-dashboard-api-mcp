// GitHub Pages demo: copies the demo build to ../docs and adds the static stand-ins for the API.
// Run by `npm run build:demo`. No back end: api/tabs and api/config are plain files, and every tab is a public page.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const build = join(here, '..', 'dist', 'demo', 'browser');
const docs = join(here, '..', '..', 'docs');
if (!existsSync(join(build, 'index.html'))) throw new Error(`no demo build at ${build}`);

// replace the previous demo, but keep docs/ folders that aren't the demo (docs/refactor, docs/mobile: screenshots)
const KEEP = new Set(['refactor', 'mobile']);
mkdirSync(docs, { recursive: true });
for (const name of readdirSync(docs)) if (!KEEP.has(name)) rmSync(join(docs, name), { recursive: true, force: true });
cpSync(build, docs, { recursive: true });
cpSync(join(here, 'about.html'), join(docs, 'about.html'));
mkdirSync(join(docs, 'api'), { recursive: true });
cpSync(join(here, 'tabs.json'), join(docs, 'api', 'tabs'));
// no run broker in the demo: the GPU queues page says so
writeFileSync(join(docs, 'api', 'gpu-queues'), JSON.stringify({ configured: false, error: '', gpus: [], depth: [], dashboard_order: {} }));
writeFileSync(join(docs, 'api', 'config'), JSON.stringify({
  apiBase: 'api/', basePath: '/project-wrapper-dashboard-api-mcp/', publicUrl: 'https://kananlanginhooper.github.io/project-wrapper-dashboard-api-mcp',
  frameParents: [], login: { enabled: false, issuer: '', clientId: '' },
}));
// the icon font comes from jsDelivr in the demo, not docs/: the public-repo guard scans binaries, and this font's
// bytes happen to contain a denylisted string (the real app still serves its own copy)
const symbols = JSON.parse(readFileSync(join(here, '..', 'node_modules', 'material-symbols', 'package.json'))).version;
for (const css of readdirSync(docs).filter((f) => f.endsWith('.css'))) {
  const path = join(docs, css);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/url\("?\.?\/?media\/material-symbols-outlined-[A-Z0-9]+\.woff2"?\)/,
    `url("https://cdn.jsdelivr.net/npm/material-symbols@${symbols}/material-symbols-outlined.woff2")`));
}
rmSync(join(docs, 'media'), { recursive: true, force: true });
// Pages has no SPA fallback: a deep link like /game-plan serves 404.html, which is the app itself
writeFileSync(join(docs, '404.html'), readFileSync(join(docs, 'index.html')));
writeFileSync(join(docs, '.nojekyll'), '');
console.log(`demo written to ${docs}`);
