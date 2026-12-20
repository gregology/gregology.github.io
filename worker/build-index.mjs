// Lists every path the site serves, for the 404 Worker's rules (resolve.js), in
// worker/generated/site-index.json. wrangler.jsonc runs it before each deploy and `wrangler dev`,
// after the deploy workflow has built and shrunk _site.
//
// node worker/build-index.mjs [site directory, default _site]
import { readdirSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const site = process.argv[2] || join(here, '..', '_site');
const generated = join(here, 'generated');

if (!existsSync(join(site, 'index.html'))) {
  console.error(`No built site in ${site}: run bundle exec jekyll build first`);
  process.exit(1);
}
// Written by _plugins/redirects.rb during the Jekyll build
if (!existsSync(join(generated, 'redirects.json'))) {
  console.error(`No ${join(generated, 'redirects.json')}: run bundle exec jekyll build first`);
  process.exit(1);
}

// Files the asset server reads as settings rather than serving
const SETTINGS = new Set(['/_headers', '/_redirects', '/.assetsignore']);

// The URL each file is served at, as Workers static assets' auto-trailing-slash serves it:
// a/index.html at /a/, a.html at /a, anything else at its own path
function urlOf(file) {
  const path = `/${relative(site, file).split(sep).join('/')}`;
  if (path.endsWith('/index.html')) return path.slice(0, -'index.html'.length);
  if (path.endsWith('.html')) return path.slice(0, -'.html'.length);
  return path;
}

const paths = [];
(function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (!SETTINGS.has(urlOf(full))) paths.push(urlOf(full));
  }
})(site);
paths.sort();

mkdirSync(generated, { recursive: true });
writeFileSync(join(generated, 'site-index.json'), `${JSON.stringify(paths)}\n`);
console.log(`Indexed ${paths.length} paths for the 404 Worker`);
