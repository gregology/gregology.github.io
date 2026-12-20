require 'json'
require 'set'
require 'fileutils'

# Collects every old address the 404 Worker (worker/) answers from a list rather than a rule:
#
# - a page or post's `redirect_from` front matter, the old paths that should lead to it (301)
# - the `aliases` in _data/redirects.yml, old paths with no page of their own (301)
# - the `gone` patterns in _data/redirects.yml, addresses taken down on purpose (410)
#
# and writes them to worker/generated/redirects.json, which `wrangler deploy` bundles into
# the Worker. No page is written at the old path: the Worker only runs when no file matches,
# so a page there would hide the redirect. See DECISIONS.md.
module Jekyll
  module Redirects
    OUTPUT = File.join('worker', 'generated', 'redirects.json')

    def self.normalize(path)
      path = path.to_s.strip
      path.start_with?('/') ? path : "/#{path}"
    end

    def self.collect(site)
      taken = (site.pages + site.posts.docs + site.static_files).map { |item| item.url.to_s }.to_set
      redirects = {}

      add = lambda do |from, to, origin|
        from = normalize(from)
        if taken.include?(from)
          Jekyll.logger.warn 'Redirects:', "#{from} in #{origin} is already a page, so it isn't redirected"
        elsif redirects.key?(from) && redirects[from] != to
          Jekyll.logger.warn 'Redirects:', "#{from} in #{origin} already leads to #{redirects[from]}, so it isn't redirected"
        else
          redirects[from] = to
        end
      end

      (site.posts.docs + site.pages).each do |doc|
        Array(doc.data['redirect_from']).each { |from| add.call(from, doc.url, doc.relative_path) }
      end

      data = site.data['redirects'] || {}
      (data['aliases'] || {}).each do |from, to|
        to = normalize(to)
        Jekyll.logger.warn 'Redirects:', "#{from} in _data/redirects.yml leads to #{to}, which isn't a page" unless taken.include?(to)
        add.call(from, to, '_data/redirects.yml')
      end

      gone = (data['gone'] || []).map do |entry|
        Regexp.new(entry['path']) # fails the build on a bad pattern
        { 'path' => entry['path'], 'note' => entry['note'] }.compact
      end

      { 'redirects' => redirects.sort.to_h, 'gone' => gone }
    end
  end

  Hooks.register :site, :post_write do |site|
    path = site.in_source_dir(Redirects::OUTPUT)
    FileUtils.mkdir_p(File.dirname(path))
    File.write(path, JSON.pretty_generate(Redirects.collect(site)) + "\n")
  end
end
