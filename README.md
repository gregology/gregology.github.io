# Gregology

A simple Jekyll blog for [Gregology.net](https://gregology.net).

## Theme
Base theme [beautiful-jekyll](https://github.com/daattali/beautiful-jekyll) created by [@daattali](https://github.com/daattali).

## Local development
Install the Ruby dependencies locally and run the built-in Jekyll server:

```bash
bundle install
bundle exec jekyll serve
```

## Deployment
Publishing is handled by GitHub Actions in `.github/workflows/pages.yml`. Pushing to `master` triggers a workflow that:

1. Installs Ruby and the gems defined in `Gemfile.lock`.
2. Fetches every published comment from the comments service ([gregology/comments](https://github.com/gregology/comments), `https://comments.gregology.net`) into `_data/comments.json` with `_tools/comments/comments.py snapshot`. If the service can't be reached, it builds with the last snapshot a run saved in the Actions cache.
3. Builds the site with `bundle exec jekyll build`.
4. Shrinks the built site's fonts, CSS, JavaScript and HTML with `_tools/reduce/reduce.mjs` (see `DECISIONS.md`). `rake reduce` does the same locally, to preview what will be deployed; it needs Node 22 and git.
5. Checks that every link in `_site/llms.txt` resolves to a file under `_site`, failing the build if any don't.
6. Tests the 404 Worker's rules with `node --test worker/test/*.test.mjs`.
7. Deploys the generated `_site` folder to Cloudflare with `wrangler deploy`, as the static assets of the `gregology-net` Worker (`wrangler.jsonc`), with `worker/index.js` for requests that match no file. It redirects old and mistyped addresses and otherwise serves the 404 page (see `DECISIONS.md`); `_data/redirects.yml` lists old addresses and removed pages. gregology.net and www.gregology.net are that Worker's custom domains, and a Redirect Rule in the zone sends www to gregology.net. `_headers` sets the headers Cloudflare sends with every file.
8. Sends the comments service the pages that show a comment form, and tells it the build is live (`comments.py deployment`). From then on the service sends pages only what has changed since.

The workflow needs three repository secrets: `CLOUDFLARE_API_TOKEN`, a token that can edit Workers scripts and read account settings, `CLOUDFLARE_ACCOUNT_ID`, and `COMMENTS_TOKEN`, this site's token for the comments service.

Comments aren't in git. To build locally with them, run `COMMENTS_TOKEN=… python3 _tools/comments/comments.py snapshot` first. A snapshot that's never reported as deployed changes nothing.

## Markdown twins and llms.txt
`_plugins/markdown_page_generator.rb` writes a `.md` twin of every post and of every page linked internally from `navbar-links` in `_config.yml`. To twin a page that isn't in the nav, add `markdown_twin: true` to its front matter. The generator is the only place that decides twin URLs: it exposes them as `markdown_url` on the source page or post, and `llms.txt` links to those. `llms-full.txt` has no template; the plugin builds it from the rendered twins after the site renders.

## Timeline
`timeline.md` is plain markdown: a `## year` heading, an optional `### month` heading (end it with `?` when unsure), then one milestone per line, each starting with an emoji. `js/timeline.js` lays those out as a line down the page and draws Greg's Clock above it; `css/timeline.css` styles both. The line and the clock are coloured by where Greg was living, which comes from the `PLACES` list in `js/timeline.js`, so a move needs a line there as well as in `timeline.md`.

## Includes
[_includes](https://github.com/gregology/gregology.github.io/tree/master/_includes) contains tools for instagram, youtube, flickr, and generic video players. I have tried to make them as generic as possible with usage examples so they can be used elsewhere. I'm working on my javascript / jekyll skills so please let me know of any improvements.

## Office Assistant
Add `clippy_help` to a page's front matter and the Office Assistant pops up with that message once the page has finished loading. Add `clippy_choices` to ask a question with clickable answers; each answer can have a `reply`, an `animation` and a `url`:

```yaml
clippy_help: It looks like you're trying to use the Internet but got lost
clippy_choices:
  - label: Get help with using the Internet
    reply: "Step 1: turn it off. Step 2: turn it back on."
    animation: GetTechy
  - label: Just use the Internet without help
```

A page can script the assistant by defining `window.clippyReady = function (agent) { ... }` (see `reference/gazillion.md`). Visitors can click it to search, right-click (or long-press) for Hide / Options / Choose Assistant / Animate!, and pick Clippit, Links, Rocky, F1 or The Genius. The code lives in `js/clippy.js` and `js/office-assistant.js`; the characters in `agents/` are built with `_tools/clippy/build_agents.py`.

## License
The jekyll theme, HTML, CSS and JavaScript is licensed under GPLv3 (unless stated otherwise in the file).
