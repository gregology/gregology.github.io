#!/usr/bin/env node
// Shrinks the built site's fonts, CSS, JavaScript and HTML before it's deployed. The repository
// keeps the full files, so `jekyll serve` uses them; only the deployed copy is reduced.
//
//   node _tools/reduce/reduce.mjs _site
//
// Run by .github/workflows/pages.yml after the build, and by `rake reduce` to preview it locally.
// It needs Node 22 and the packages in package.json (`npm ci --prefix _tools/reduce`), plus git
// to fetch jQuery's source. Anything that goes wrong stops it with an error, so a deploy fails
// rather than going out half reduced.
//
// 1. Fonts: each font file is cut down to the characters the site uses, with the ones few pages
//    use in a file of their own, and Lora's regular and bold in separate files. The full files move
//    to fonts/full/ and stay declared, so a character the cut-down files lack, such as one in a
//    comment loaded after the page, still draws in the same font. See reduceFonts.
// 2. Libraries: Bootstrap's JavaScript is rebuilt with only the components in BOOTSTRAP, and
//    jQuery without the modules in JQUERY.exclude. Unlike fonts and CSS, what a script uses
//    can't be worked out by reading the site, so these lists are kept by hand.
// 3. The site's own scripts in js/ are minified.
// 4. CSS: rules no page or script uses are removed, then every stylesheet is minified.
// 5. Office Assistant: each page that loads it gets a hash of each of its files, so a returning
//    reader's browser only downloads the ones that changed. See versionAssistant.
// 6. HTML: every page is minified. This comes after the steps that read the pages as built.
// 7. Stylesheets are copied into each page that links to them, so it can be drawn without
//    waiting for them. See inlineStyles.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import { PurgeCSS } from 'purgecss';
import subsetFont from 'subset-font';
import { decodeHTML } from 'entities';
import { minify as minifyHTML } from 'html-minifier-terser';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const CACHE = path.join(HERE, '.cache');

// The Bootstrap components the site's pages use: only the navbar's menu button (data-bs-toggle="collapse").
// The site's Bootstrap CSS and JS must be the same version as the bootstrap package in package.json.
const BOOTSTRAP = ['collapse'];

// The jQuery modules the Office Assistant (js/clippy.js, js/office-assistant.js) doesn't use. It needs
// the rest: effects, Deferred, dimensions, events, the full selector engine (for :visible), and
// deprecated ($.proxy, $.trim, .focus()). Built from jQuery's source at this version, which must match
// js/jquery.min.js.
const JQUERY = { version: '3.8.0', exclude: ['ajax', 'wrap', 'exports/amd'] };

// Classes added by scripts under names no file spells out, which the CSS step must keep: the ones
// Bootstrap's collapse adds while the navbar menu opens and closes. CSS variables are always kept,
// as timeline.js builds their names ('--chapter-' + name).
const KEEP_CLASSES = [/^show$/, /^collapsing$/, /^collapse$/, /^collapsed$/];

// Fonts whose file holds a range of weights, but which the site only uses at these. Each weight gets
// its own file, so a page with no bold text doesn't download bold. Text at any other weight is drawn
// at the nearest of these. Open Sans isn't here: most pages use three or more of its weights, which
// are smaller in one file.
const SPLIT_WEIGHTS = { Lora: [400, 700] };

// A character on fewer than this share of pages goes in a separate file, which only the pages that
// use it download. ASCII, dashes, curly quotes and … never do, so ordinary English text is always
// drawn from one file.
const COMMON_SHARE = 0.02;
const ALWAYS_COMMON = /[\x20-\x7E\u2013\u2014\u2018\u2019\u201C\u201D\u2026]/;

// The OpenType features the fonts keep: the ones browsers apply to all Latin text, and tnum, for the
// stylesheets' tabular-nums. Any other font-variant or font-feature-settings needs its feature here.
const FONT_FEATURES = ['ccmp', 'locl', 'mark', 'mkmk', 'rlig', 'liga', 'clig', 'calt', 'kern', 'tnum'];

const site = path.resolve(process.argv[2] || '_site');
const inSite = (...parts) => path.join(site, ...parts);

function files(dir, test) {
  return fs.readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile() && test(entry.name))
    .map(entry => path.join(entry.parentPath, entry.name));
}

function gzipSize(file) {
  return zlib.gzipSync(fs.readFileSync(file), { level: 9 }).length;
}

function sizes() {
  const found = new Map();
  for (const dir of ['css', 'js', 'fonts']) {
    for (const file of files(inSite(dir), () => true)) {
      found.set(path.relative(site, file), { bytes: fs.statSync(file).size, gzip: gzipSize(file) });
    }
  }
  return found;
}

/**************************** Fonts ************************************/

// Every character the site can show: the text of its pages, and of the JSON and scripts that put
// text on the page (search results, the Office Assistant's speech), with CSS's content strings.
// Both cases of every letter are kept, as CSS can change case (text-transform). `common` is
// ALWAYS_COMMON and the characters in the text of at least COMMON_SHARE of the pages.
function siteCharacters() {
  const chars = new Set();
  const pagesWith = new Map();
  let pages = 0;
  const add = text => { for (const c of text) chars.add(c); };
  const unescapeHex = (text, pattern) =>
    text.replace(pattern, (_, hex) => { try { return String.fromCodePoint(parseInt(hex, 16)); } catch { return ''; } });

  for (const file of files(site, name => /\.(html|json|js|css)$/.test(name))) {
    if (file.startsWith(inSite('fonts') + path.sep)) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (file.endsWith('.html')) {
      add(decodeHTML(text));
      pages++;
      for (const c of new Set(visibleText(text))) pagesWith.set(c, (pagesWith.get(c) ?? 0) + 1);
    } else if (file.endsWith('.json')) {
      try { add(JSON.stringify(JSON.parse(text))); } catch { add(text); }
    } else if (file.endsWith('.js')) {
      add(text);
      add(unescapeHex(text, /\\u\{([0-9a-fA-F]+)\}|\\u([0-9a-fA-F]{4})/g));
    } else {
      add(unescapeHex(text, /\\([0-9a-fA-F]{1,6})\s?/g));
    }
  }
  const isCommon = c => ALWAYS_COMMON.test(c) || (pagesWith.get(c) ?? 0) >= pages * COMMON_SHARE;
  return { used: bothCases(chars), common: bothCases([...chars].filter(isCommon)) };
}

// The text in a page's body, near enough for counting which characters pages show.
function visibleText(html) {
  return decodeHTML(html.slice(Math.max(html.indexOf('<body'), 0))
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '')
    .replace(/<[^>]*>/g, ' '));
}

function bothCases(chars) {
  const points = new Set();
  for (const c of chars) {
    for (const form of [c, c.toUpperCase(), c.toLowerCase()]) {
      if ([...form].length === 1 && form.codePointAt(0) >= 0x20) points.add(form.codePointAt(0));
    }
  }
  return points;
}

function parseRange(text) {
  const points = new Set();
  for (const part of text.split(',')) {
    const [first, last] = part.trim().replace(/^U\+/i, '').split('-').map(hex => parseInt(hex, 16));
    for (let point = first; point <= (last ?? first); point++) points.add(point);
  }
  return points;
}

function formatRange(points) {
  const ordered = [...points].sort((a, b) => a - b);
  const spans = [];
  const hex = point => point.toString(16).toUpperCase().padStart(4, '0');
  for (let i = 0; i < ordered.length; i++) {
    let j = i;
    while (j + 1 < ordered.length && ordered[j + 1] === ordered[j] + 1) j++;
    spans.push(i === j ? `U+${hex(ordered[i])}` : `U+${hex(ordered[i])}-${hex(ordered[j])}`);
    i = j;
  }
  return spans.join(', ');
}

// css/fonts.css (written by _tools/fonts/update.py) gets rules for the full files, each with its
// range, and after them the cut-down files with only the site's characters. For a character in
// both, a browser uses the rule declared last, so it only downloads a full file for a character
// the cut-down ones lack. It only looks for that character in rules with the same weight, so a
// font in SPLIT_WEIGHTS has a rule per weight for its full file too. Of the files one is cut into,
// the one with the first weight and the common characters keeps its name, as _includes/head.html
// preloads two.
async function reduceFonts() {
  const cssFile = inSite('css', 'fonts.css');
  const css = fs.readFileSync(cssFile, 'utf8');
  const faces = [...css.matchAll(/(\/\*[^*]*\*\/\s*)?@font-face\s*\{([^}]*)\}/g)];
  if (!faces.length) throw new Error('found no @font-face rules in css/fonts.css');

  const { used, common } = siteCharacters();
  fs.mkdirSync(inSite('fonts', 'full'));
  const full = [];
  const cut = [];
  for (const [, comment = '', body] of faces) {
    const name = body.match(/url\(\/fonts\/([^)]+)\.woff2\)/)?.[1];
    const range = body.match(/unicode-range:\s*([^;]+);/)?.[1];
    const family = body.match(/font-family:\s*'([^']+)';/)?.[1];
    const weights = body.match(/font-weight:\s*([^;]+);/)?.[1];
    if (!name || !range || !family || !weights) {
      throw new Error(`a rule in css/fonts.css has no /fonts/ file, unicode-range, font-family or font-weight: ${body.trim()}`);
    }
    const split = SPLIT_WEIGHTS[family];
    const [lightest, heaviest] = weights.split(' ').map(Number);
    if (split?.some(weight => !(weight >= lightest && weight <= heaviest))) {
      throw new Error(`${name}.woff2 has weights ${weights}, not all of ${split.join(', ')}`);
    }
    const rule = (weight, file, points) => `${comment}@font-face {${body
      .replace(/font-weight:\s*[^;]+;/, `font-weight: ${weight};`)
      .replace(`/fonts/${name}.woff2`, `/fonts/${file}.woff2`)
      .replace(/unicode-range:\s*[^;]+;/, `unicode-range: ${points};`)}}\n`;

    const original = fs.readFileSync(inSite('fonts', `${name}.woff2`));
    fs.renameSync(inSite('fonts', `${name}.woff2`), inSite('fonts', 'full', `${name}.woff2`));
    for (const weight of split ?? [weights]) full.push(rule(weight, `full/${name}`, range));

    const keep = [...parseRange(range)].filter(point => used.has(point));
    const groups = [keep.filter(point => common.has(point)), keep.filter(point => !common.has(point))].filter(points => points.length);
    for (const [w, weight] of (split ?? [weights]).entries()) {
      for (const [g, points] of groups.entries()) {
        const file = name + (w ? `-${weight}` : '') + (g ? '-rare' : '');
        fs.writeFileSync(inSite('fonts', `${file}.woff2`), await subsetFont(original, String.fromCodePoint(...points), {
          targetFormat: 'woff2',
          keepFeatures: FONT_FEATURES,
          variationAxes: split && { wght: weight },
        }));
        cut.push(rule(weight, file, formatRange(points)));
      }
    }
  }
  fs.writeFileSync(cssFile,
    '/* The full fonts, for characters the cut-down files below lack. */\n' + full.join('\n') +
    '\n/* Cut down to the characters the site uses (_tools/reduce/reduce.mjs). */\n' + cut.join('\n'));
  console.log(`Fonts: ${faces.length} files cut down to the ${used.size} characters the site uses, as ${cut.length} files`);
}

/**************************** Libraries ************************************/

function committedVersion(file, pattern) {
  const version = fs.readFileSync(inSite(file), 'utf8').slice(0, 400).match(pattern)?.[1];
  if (!version) throw new Error(`couldn't read the version at the top of ${file}`);
  return version;
}

async function reduceBootstrap() {
  const installed = JSON.parse(fs.readFileSync(path.join(HERE, 'node_modules', 'bootstrap', 'package.json'), 'utf8')).version;
  for (const file of ['js/bootstrap.bundle.min.js', 'css/bootstrap.min.css']) {
    const version = committedVersion(file, /Bootstrap\s+v(\d+\.\d+\.\d+)/);
    if (version !== installed) throw new Error(`${file} is Bootstrap ${version}, but _tools/reduce/package.json has ${installed}`);
  }
  await esbuild.build({
    stdin: { contents: BOOTSTRAP.map(name => `import 'bootstrap/js/dist/${name}.js';`).join('\n'), resolveDir: HERE },
    bundle: true,
    minify: true,
    format: 'iife',
    charset: 'utf8',
    logLevel: 'warning',
    outfile: inSite('js', 'bootstrap.bundle.min.js'),
  });
  console.log(`Bootstrap ${installed}: JavaScript rebuilt with only ${BOOTSTRAP.join(', ')}`);
}

// jQuery 3's source isn't in a form esbuild can bundle, so it's built with jQuery's own build
// script, from a clone of the release. Only the built file is kept, in .cache/ (which the deploy
// workflow caches): the clone and its packages are about 200 MB.
function reduceJquery() {
  const version = committedVersion('js/jquery.min.js', /jQuery v(\d+\.\d+\.\d+)/);
  if (version !== JQUERY.version) throw new Error(`js/jquery.min.js is jQuery ${version}, but reduce.mjs builds ${JQUERY.version}`);

  const name = `jquery-${JQUERY.version}-without-${JQUERY.exclude.join('-').replace(/\//g, '_')}`;
  const built = path.join(CACHE, `${name}.min.js`);
  if (!fs.existsSync(built)) {
    const dir = path.join(CACHE, name);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(CACHE, { recursive: true });
    const run = (command, args, cwd) => execFileSync(command, args, { cwd, stdio: ['ignore', 'ignore', 'inherit'] });
    run('git', ['-c', 'advice.detachedHead=false', 'clone', '--quiet', '--depth', '1', '--branch', JQUERY.version,
      'https://github.com/jquery/jquery.git', dir], CACHE);
    run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--loglevel=error'], dir);
    run('npm', ['run', '--silent', 'build', '--', ...JQUERY.exclude.flatMap(module => ['--exclude', module])], dir);
    fs.copyFileSync(path.join(dir, 'dist', 'jquery.min.js'), built);
    fs.rmSync(dir, { recursive: true, force: true });
  }
  fs.copyFileSync(built, inSite('js', 'jquery.min.js'));
  console.log(`jQuery ${JQUERY.version}: built without ${JQUERY.exclude.join(', ')}`);
}

/**************************** The site's own scripts ************************************/

async function minifyScripts() {
  const scripts = files(inSite('js'), name => name.endsWith('.js') && !name.endsWith('.min.js'));
  for (const file of scripts) {
    const { code } = await esbuild.transform(fs.readFileSync(file, 'utf8'), { loader: 'js', minify: true, charset: 'utf8' });
    fs.writeFileSync(file, code);
  }
  console.log(`Scripts: ${scripts.length} minified`);
}

/**************************** CSS ************************************/

async function reduceStyles() {
  const stylesheets = files(inSite('css'), name => name.endsWith('.css'));
  const purged = await new PurgeCSS().purge({
    content: [`${site}/**/*.html`, `${site}/js/**/*.js`],
    css: stylesheets.filter(file => path.basename(file) !== 'fonts.css'),
    safelist: { standard: KEEP_CLASSES },
    variables: false,
    keyframes: true,
    fontFace: false,
  });
  for (const { file, css } of purged) fs.writeFileSync(file, css);
  for (const file of stylesheets) {
    const { code } = await esbuild.transform(fs.readFileSync(file, 'utf8'), { loader: 'css', minify: true, charset: 'utf8' });
    fs.writeFileSync(file, code);
  }
  console.log(`CSS: unused rules removed from ${purged.length} stylesheets, and ${stylesheets.length} minified`);
}

/**************************** Office Assistant ************************************/

// The Office Assistant's files are fetched with ?v=<version> (_includes/clippy.html, js/clippy.js),
// so a deploy never mixes cached files from two builds. The build writes the build time as that
// version, which made every deploy send a returning reader all of them again, about 330 KB with
// Clippy's sprite sheet. Here each file gets a hash of its deployed bytes instead, in the page's
// CLIPPY_PAGE.versions, so it only changes when the file does. It runs after the scripts and CSS
// are reduced, as those change the bytes.
const ASSISTANT_FILES = ['js/jquery.min.js', 'js/clippy.js', 'js/office-assistant.js', 'css/clippy.css'];
const VERSIONS_PLACEHOLDER = 'versions: {},';

function versionAssistant() {
  const assistant = [...ASSISTANT_FILES.map(file => inSite(file)), ...files(inSite('agents'), () => true)];
  const versions = {};
  for (const file of assistant.sort()) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('base64url').slice(0, 10);
    versions['/' + path.relative(site, file).split(path.sep).join('/')] = hash;
  }
  const json = JSON.stringify(versions).replace(/</g, '\\u003c');

  let pages = 0;
  for (const file of files(site, name => name.endsWith('.html'))) {
    const html = fs.readFileSync(file, 'utf8');
    if (!html.includes('window.CLIPPY_PAGE')) continue;
    if (html.split(VERSIONS_PLACEHOLDER).length !== 2) {
      throw new Error(`${path.relative(site, file)} loads the Office Assistant but hasn't one "${VERSIONS_PLACEHOLDER}" to fill in`);
    }
    fs.writeFileSync(file, html.replace(VERSIONS_PLACEHOLDER, `versions: ${json},`));
    pages++;
  }
  if (!pages) throw new Error('found no page that loads the Office Assistant');
  console.log(`Office Assistant: ${assistant.length} files versioned by their contents on ${pages} pages`);
}

/**************************** HTML ************************************/

// Runs of whitespace are cut to one space, but never removed: the minifier's rules for when a space
// can't show got some of the site's wrong (the footer's inline-block icons, and badges that are
// images in links), and removing them saved only 0.2% more once gzipped. <pre> and <textarea> are
// left as they are. Comments go, except the theme's license and credit. Inline scripts and styles
// are minified too. Attribute quotes and optional closing tags stay: dropping them saved under 1%.
const HTML_OPTIONS = {
  collapseWhitespace: true,
  conservativeCollapse: true,
  removeComments: true,
  ignoreCustomComments: [/^!/, /Beautiful Jekyll \| MIT license/, /keep my open source work credited/],
  collapseBooleanAttributes: true,
  removeDefaultTypeAttributes: true,
  removeRedundantAttributes: true,
  useShortDoctype: true,
  minifyCSS: true,
  minifyJS: true,
};

// The minifier leaves JSON in <script> alone, so the structured data and speculation rules are
// minified here. '<' is escaped so that a string can never close the <script> early.
function minifyJSONScripts(html) {
  return html.replace(/(<script type="(?:application\/ld\+json|speculationrules)">)([\s\S]*?)(<\/script>)/g,
    (_, open, json, close) => open + JSON.stringify(JSON.parse(json)).replace(/</g, '\\u003c') + close);
}

async function minifyPages() {
  const pages = files(site, name => name.endsWith('.html'));
  const total = { bytes: [0, 0], gzip: [0, 0] };
  for (const file of pages) {
    const html = fs.readFileSync(file, 'utf8');
    let minified;
    try {
      minified = await minifyHTML(minifyJSONScripts(html), HTML_OPTIONS);
    } catch (error) {
      throw new Error(`couldn't minify ${path.relative(site, file)}: ${error.message}`);
    }
    fs.writeFileSync(file, minified);
    total.bytes[0] += Buffer.byteLength(html);
    total.bytes[1] += Buffer.byteLength(minified);
    total.gzip[0] += zlib.gzipSync(html, { level: 9 }).length;
    total.gzip[1] += zlib.gzipSync(minified, { level: 9 }).length;
  }
  console.log(`HTML: ${pages.length} pages minified`);
  return { pages: pages.length, ...total };
}

/**************************** Inline stylesheets ************************************/

// A page can't be drawn until its stylesheets arrive, and the browser only asks for them once the
// page's <head> has arrived: a round trip more before anything shows, about 150 ms on a slow phone
// connection. The site's stylesheets are about 11 KB gzipped, so each page gets its own copy in a
// <style>, in the same place, at the cost of sending them again with every page rather than once
// per visit. GitHub Pages only lets a browser keep them for 10 minutes anyway. The files stay, for
// anything else that links to them. This runs after the pages are minified, so the minifier doesn't
// work through the same CSS on every page. None of the stylesheets has a relative url(), which
// would point somewhere else from a page.
function inlineStyles() {
  const cache = new Map();
  const styleOf = href => {
    if (!cache.has(href)) {
      const file = inSite(href);
      if (!fs.existsSync(file)) throw new Error(`a page links to ${href}, which the site doesn't have`);
      const css = fs.readFileSync(file, 'utf8').trim();
      if (/<\/style/i.test(css)) throw new Error(`${href} contains "</style", so it can't go in a <style>`);
      if (/url\(\s*(?!['"]?(?:data:|\/|https?:|#))/i.test(css)) throw new Error(`${href} has a relative url(), which would break in a page`);
      cache.set(href, `<style>${css}</style>`);
    }
    return cache.get(href);
  };

  const pages = files(site, name => name.endsWith('.html'));
  let inlined = 0;
  for (const file of pages) {
    const html = fs.readFileSync(file, 'utf8');
    const result = html.replace(/<link rel="stylesheet" href="(\/css\/[^"?#]+\.css)"\s*\/?>/g, (_, href) => styleOf(href));
    if (result !== html) {
      fs.writeFileSync(file, result);
      inlined++;
    }
  }
  console.log(`Stylesheets: copied into ${inlined} of ${pages.length} pages (${[...cache.keys()].join(', ')})`);
}

/**************************** Checks ************************************/

// The files every page preloads (_includes/head.html), from the home page.
function preloads() {
  const html = fs.readFileSync(inSite('index.html'), 'utf8');
  return [...html.matchAll(/<link rel="preload" href="(\/[^"]+)"/g)].map(([, href]) => href);
}

// Every page preloads two font files by name, so they must still exist. And a browser treats a
// rule whose unicode-range it can't read as covering every character, so check each one.
function checkOutput() {
  for (const href of preloads()) {
    if (!fs.existsSync(inSite(href))) throw new Error(`index.html preloads ${href}, which the reduced site doesn't have`);
  }
  const span = 'U\\+[0-9A-F]{1,6}(-[0-9A-F]{1,6})?';
  const valid = new RegExp(`^${span}(,\\s*${span})*$`, 'i');
  for (const [, range] of fs.readFileSync(inSite('css', 'fonts.css'), 'utf8').matchAll(/unicode-range:\s*([^;}]+)/g)) {
    if (!valid.test(range.trim())) throw new Error(`css/fonts.css has a unicode-range browsers can't read: ${range.slice(0, 80)}`);
  }
}

// Sizes before and after, gzipped as GitHub Pages sends them. The fonts are two lines, all of them
// and the two every page preloads: a page only downloads the few its text needs.
function report(before, html) {
  const after = sizes();
  const kb = bytes => `${(bytes / 1024).toFixed(1).padStart(6)} KB`;
  const fontSize = (found, test) => [...found].reduce((sum, [file, size]) =>
    sum + (/^fonts\/[^/]+\.woff2$/.test(file) && test(file) ? size.gzip : 0), 0);
  for (const [file, was] of before) {
    const now = after.get(file) ?? { gzip: 0 };
    if (!file.startsWith('fonts/') && now.gzip !== was.gzip) {
      console.log(`  ${file.padEnd(32)} ${kb(was.gzip)} -> ${kb(now.gzip)}`);
    }
  }
  const preloaded = preloads();
  for (const [label, test] of [['fonts/', () => true], ['fonts/ (the two preloaded)', file => preloaded.includes(`/${file}`)]]) {
    console.log(`  ${label.padEnd(32)} ${kb(fontSize(before, test))} -> ${kb(fontSize(after, test))}`);
  }
  console.log(`  ${`HTML (${html.pages} pages)`.padEnd(32)} ${kb(html.gzip[0])} -> ${kb(html.gzip[1])}` +
    `, or ${kb(html.bytes[0]).trim()} -> ${kb(html.bytes[1]).trim()} uncompressed`);
}

async function main() {
  if (!fs.existsSync(inSite('index.html'))) throw new Error(`${site} has no index.html: build the site first`);
  if (fs.existsSync(inSite('fonts', 'full'))) throw new Error(`${site} has already been reduced: build it again first`);
  const before = sizes();
  await reduceFonts();
  await reduceBootstrap();
  reduceJquery();
  await minifyScripts();
  await reduceStyles();
  versionAssistant();
  checkOutput();
  const html = await minifyPages();
  inlineStyles();
  report(before, html);
}

main().catch(error => {
  console.error(`reduce: ${error.message}`);
  process.exit(1);
});
