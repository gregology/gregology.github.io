// gregology.net is static files (the Jekyll build in _site). This script runs only for requests
// that match no file: it redirects old and mistyped addresses (resolve.js), and otherwise
// answers with the 404 page. See DECISIONS.md "Missing pages are redirected by a Worker".
import paths from './generated/site-index.json';
import data from './generated/redirects.json';
import { createResolver } from './resolve.js';

const resolve = createResolver({ paths, ...data });

// Encodes each segment of a site path for a Location header, keeping any #fragment
function encodePath(path) {
  const [pathname, hash = ''] = path.split(/(?=#)/);
  return pathname.split('/').map(encodeURIComponent).join('/') + hash;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const readOnly = request.method === 'GET' || request.method === 'HEAD';
    const result = readOnly ? resolve(url.pathname) : null;
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (result) headers['X-Redirect-Rule'] = result.rule;

    if (result?.location) {
      const location = new URL(encodePath(result.location), url.origin);
      location.search = url.search; // the old redirect pages carried the query string over too
      headers.Location = location.href;
      // A 301 is a fix that won't change; a 302 is a guess that might
      headers['Cache-Control'] = result.status === 301 ? 'max-age=3600' : 'max-age=600';
      return new Response(null, { status: result.status, headers });
    }

    const status = result?.status ?? 404;
    headers['Cache-Control'] = 'max-age=600';
    if (result?.note) {
      headers['Content-Type'] = 'text/plain; charset=utf-8';
      return new Response(request.method === 'HEAD' ? null : result.note, { status, headers });
    }

    // The 404 page itself: 404.html is served at /404
    const page = await env.ASSETS.fetch(new URL('/404', url.origin));
    headers['Content-Type'] = 'text/html; charset=utf-8';
    const body = page.ok && request.method !== 'HEAD' ? page.body : null;
    return new Response(body, { status, headers });
  },
};
