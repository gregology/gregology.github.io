// Works out where a request for a missing path should go. The Worker (index.js) only runs when
// no file in _site matches, so everything here is about addresses that would otherwise 404.
//
// A request is tried against, in order:
//   1. the gone list: addresses taken down on purpose          -> 410
//   2. the redirect list: redirect_from and _data aliases      -> 301
//   3. rewrite rules: unambiguous fixes, such as /2026-02-x/   -> 301
//   4. guess rules: the best single match, such as a typo      -> 302
// A rule only ever proposes a path, and the path is used only if the site has it, so a rule
// can't send anyone to another 404. Guesses also have to be the only match.
//
// To add a rule, add an entry to REWRITES or GUESSES and a case to test/resolve.test.mjs.

// Not .ico: requests for other sites' favicons are probes, not links
const MEDIA = /\.(jpe?g|png|gif|webp|svg|bmp|pdf|mp3|mp4|m4a|mov|ogg|wav)$/i;
const OLD_PAGE_EXTENSION = /\.(php|html?|aspx?|cfm|shtml|jsp)$/i;

// Unambiguous fixes. Each takes the path and returns paths it may have meant. They are
// applied up to three deep, so /glog/tag/x/feed/ is fixed by glog-prefix then feed-suffix.
export const REWRITES = [
  {
    // Text a link parser swept into the URL: "/page/)", "/page/.", a wiki citation's "|title=…"
    name: 'trailing-junk',
    apply: (p) => [p.replace(/(\|.*|[\s\u00a0)\]}>.,;:!'"*_]+)$/u, '')],
  },
  {
    name: 'repeated-segment',
    apply: (p) => [p.replace(/\/{2,}/g, '/').replace(/(\/[^/]+)\1+(?=\/|$)/g, '$1')],
  },
  {
    // /2026-02-14-slug (a post's file name) and /2026-02-slug, for /2026/02/slug/
    name: 'dash-for-slash',
    apply: (p) => {
      const m = p.match(/^\/(\d{4})-(\d{2})-(?:(\d{2})-)?(.+)$/);
      return m ? [`/${m[1]}/${m[2]}/${m[4]}`] : [];
    },
  },
  {
    // WordPress day permalinks: /glog/2010/05/15/slug/ and /2010/05/15/slug/
    name: 'wordpress-date',
    apply: (p) => {
      const m = p.match(/^\/(?:glog\/)?(\d{4})\/(\d{2})\/\d{2}\/([^/]+)/);
      return m ? [`/${m[1]}/${m[2]}/${m[3]}/`] : [];
    },
  },
  {
    // The WordPress blog lived under /glog/
    name: 'glog-prefix',
    apply: (p) => {
      const m = p.match(/^\/glog(\/.+)$/i);
      return m ? [m[1]] : [];
    },
  },
  {
    // WordPress month and year archives, for the year's heading on /posts/
    name: 'date-archive',
    apply: (p, site) => {
      const m = p.match(/^\/(?:glog\/)?(\d{4})(?:\/\d{2})?\/?$/);
      return m && site.years.has(m[1]) ? [`/posts/#${m[1]}-ref`] : [];
    },
  },
  {
    // WordPress endpoints added to a page: /post/feed/, /post/comment-page-2/, /post/amp/
    name: 'wordpress-suffix',
    apply: (p) => {
      const m = p.match(/^(.*?\/)(?:feed|rss|atom|amp|embed|trackback|comment-page-\d+|page\/\d+)\/?$/);
      return m ? [m[1]] : [];
    },
  },
  {
    // WordPress gave each photo in a post a page of its own: /2013/09/post/photo-name/
    name: 'wordpress-attachment',
    apply: (p) => {
      const m = p.match(/^(\/\d{4}\/\d{2}\/[^/]+\/)[^/.]+\/?$/);
      return m ? [m[1]] : [];
    },
  },
  {
    // WordPress resized copies: photo-150x150.jpg for photo.jpg
    name: 'wordpress-thumbnail',
    apply: (p) => {
      const m = p.match(/^(.+)-\d+x\d+(\.\w+)$/);
      return m ? [m[1] + m[2]] : [];
    },
  },
  {
    // photo.jpg for photo.jpeg, and the other way round
    name: 'image-extension',
    apply: (p) => {
      const m = p.match(/^(.+)\.(jpe?g)$/i);
      if (!m) return [];
      return ['jpg', 'jpeg', 'JPG', 'JPEG'].filter((e) => e !== m[2]).map((e) => `${m[1]}.${e}`);
    },
  },
  {
    // A relative link resolved against a post: /2007/07/post/wp-content/uploads/x.jpg
    name: 'relative-link',
    apply: (p, site) => {
      const found = [];
      for (const root of site.roots) {
        const i = p.indexOf(`/${root}/`, 1);
        if (i > 0) found.push(p.slice(i));
      }
      return found;
    },
  },
  {
    name: 'category-to-tag',
    apply: (p) => {
      const m = p.match(/^\/(?:category|tags)\/([^/]+)\/?$/i);
      return m ? [`/tag/${m[1].toLowerCase()}/`] : [];
    },
  },
  {
    // The site before WordPress: /Gregtionary/dicktionary.php, /index.html. Its rewrites
    // aren't offered to the guesses, which judge the extension themselves (slugOf).
    name: 'old-extension',
    guessFrom: false,
    apply: (p) => {
      const m = p.match(/^(.*?)(\/index)?\.\w+$/);
      if (!m || !OLD_PAGE_EXTENSION.test(p)) return [];
      return m[2] ? [`${m[1]}/`] : [m[1]];
    },
  },
];

// Best guesses, used only when no rewrite fits. Each returns paths the site has; a guess is
// taken only if it is the one path offered.
export const GUESSES = [
  {
    // The page's name exists in one place only: /koumpounophobia/, a post under the wrong date
    name: 'unique-slug',
    apply: (p, site) => site.slugs.get(slugOf(p)) || [],
  },
  {
    // An image or document under another folder: /gregsguidetochivalry/index.1.jpg
    name: 'unique-file',
    apply: (p, site) => {
      const name = p.slice(p.lastIndexOf('/') + 1);
      if (!MEDIA.test(name)) return [];
      const found = site.files.get(name.toLowerCase()) || [];
      if (found.length < 2) return found;
      // Several with that name: keep those under a folder named like the request's
      const folder = p.split('/').slice(-2, -1)[0]?.toLowerCase();
      return folder ? found.filter((f) => f.toLowerCase().includes(`/${folder}/`)) : [];
    },
  },
  {
    // A link that stopped at a space in the file name: /uploads/2017/08/Fat for "Fat Cat Rowing A Boat.gif"
    name: 'truncated-file',
    apply: (p, site) => {
      const i = p.lastIndexOf('/');
      const start = p.slice(i + 1);
      if (start.length < 3) return [];
      const names = site.folders.get(p.slice(0, i + 1)) || [];
      return names.filter((n) => n.startsWith(`${start} `)).map((n) => p.slice(0, i + 1) + n);
    },
  },
  {
    // A typo in the page's name: /reference/phlem/ for /reference/phlegm/
    name: 'similar-slug',
    apply: (p, site) => {
      const slug = slugOf(p);
      if (!slug || !/^[a-z0-9-]{4,}$/.test(slug) || OLD_PAGE_EXTENSION.test(p)) return [];
      const allowed = Math.min(2, Math.max(1, Math.floor(slug.length / 6)));
      let best = allowed + 1;
      let found = [];
      for (const [other, pages] of site.slugs) {
        if (Math.abs(other.length - slug.length) > allowed) continue;
        const d = editDistance(slug, other, best);
        if (d < best) [best, found] = [d, [...pages]];
        else if (d === best) found.push(...pages);
      }
      return best <= allowed ? found : [];
    },
  },
];

// The last segment of a path, lower case, without an old page extension: the page's name.
// Most requests for .php files are scanners trying /about.php or /wp-admin/x.php, so a name
// from one counts only if it is long, in a folder, and not under WordPress's /wp-… folders,
// as with /Gregtionary/dicktionary.php.
function slugOf(p) {
  const segment = p.replace(/\/+$/, '').split('/').pop() || '';
  if (!OLD_PAGE_EXTENSION.test(segment)) return segment.toLowerCase();
  const name = segment.replace(OLD_PAGE_EXTENSION, '');
  const inFolder = p.lastIndexOf('/') > 0;
  return name.length >= 6 && inFolder && !p.startsWith('/wp-') ? name.toLowerCase() : null;
}

// Damerau-Levenshtein distance, giving up once every route costs more than `limit`
export function editDistance(a, b, limit = Infinity) {
  let before = null;
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    let smallest = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (before && i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1);
      current.push(d);
      smallest = Math.min(smallest, d);
    }
    if (smallest > limit) return smallest;
    [before, previous] = [previous, current];
  }
  return previous[b.length];
}

// Indexes the paths the site serves (from build-index.mjs) for the rules above
export function buildSite(paths) {
  const all = new Set(paths.filter((p) => p !== '/404'));
  const lower = new Map();
  const slugs = new Map();
  const files = new Map();
  const folders = new Map();
  const roots = new Set();
  const years = new Set();
  const push = (map, key, value) => (map.get(key) || map.set(key, []).get(key)).push(value);

  for (const path of paths) {
    if (path === '/404') continue;
    push(lower, path.toLowerCase(), path);
    const top = path.split('/')[1];
    if (/^\d{4}$/.test(top)) years.add(top);
    else if (path.indexOf('/', 1) > 0 && !path.endsWith('/')) roots.add(top);

    // Generated copies and data files aren't pages anyone links to by name
    if (/^\/(img\/sized|comments)\//.test(path)) continue;
    if (path.endsWith('/')) {
      const slug = path.slice(0, -1).split('/').pop();
      if (slug) push(slugs, slug.toLowerCase(), path);
    } else {
      const i = path.lastIndexOf('/');
      push(files, path.slice(i + 1).toLowerCase(), path);
      push(folders, path.slice(0, i + 1), path.slice(i + 1));
    }
  }

  return {
    slugs, files, folders, years, roots: [...roots],
    // The path the site serves for p, allowing for the trailing slash, or failing that the
    // one path that differs only in case
    find(p) {
      const [path, hash = ''] = p.split(/(?=#)/);
      for (const option of [path, path.endsWith('/') ? path.slice(0, -1) : `${path}/`]) {
        if (all.has(option)) return option + hash;
      }
      for (const option of [path, path.endsWith('/') ? path.slice(0, -1) : `${path}/`]) {
        const same = lower.get(option.toLowerCase());
        if (same?.length === 1) return same[0] + hash;
      }
      return null;
    },
  };
}

function decode(path) {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

export function createResolver({ paths, redirects = {}, gone = [] }) {
  const site = buildSite(paths);
  const goneList = gone.map((g) => ({ pattern: new RegExp(g.path), note: g.note }));

  // Returns { status, location?, rule, note? }, or null for a plain 404
  return function resolve(rawPath) {
    const path = decode(rawPath);

    for (const g of goneList) {
      if (g.pattern.test(path)) return { status: 410, rule: 'gone', note: g.note };
    }

    const alt = path.endsWith('/') ? path.slice(0, -1) : `${path}/`;
    const listed = redirects[path] ?? redirects[rawPath] ?? redirects[alt];
    if (listed) return { status: 301, location: listed, rule: 'redirect-list' };

    // The same path in another case: /Reference/Phlegm/
    const sameButCase = site.find(path);
    if (sameButCase && sameButCase !== path) return { status: 301, location: sameButCase, rule: 'case' };

    // Rewrites, breadth first: every path one fix away, then two, then three
    const seen = new Set([path]);
    let frontier = [{ path, rules: [] }];
    const tried = [path];
    for (let depth = 0; depth < 3 && frontier.length; depth++) {
      const next = [];
      for (const { path: from, rules } of frontier) {
        for (const rule of REWRITES) {
          for (const candidate of rule.apply(from, site)) {
            if (!candidate || seen.has(candidate)) continue;
            seen.add(candidate);
            const chain = [...rules, rule.name];
            const found = site.find(candidate);
            if (found) return { status: 301, location: found, rule: chain.join('+') };
            next.push({ path: candidate, rules: chain });
            if (chain.every((name) => REWRITES.find((r) => r.name === name).guessFrom !== false)) tried.push(candidate);
          }
        }
      }
      frontier = next;
    }

    // Guesses, against the path as asked and every rewrite of it
    for (const rule of GUESSES) {
      const found = new Set();
      for (const candidate of tried) for (const f of rule.apply(candidate, site)) found.add(f);
      if (found.size === 1) return { status: 302, location: [...found][0], rule: rule.name };
    }

    return null;
  };
}
