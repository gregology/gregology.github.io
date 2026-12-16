require 'cgi'
require 'json'
require 'set'

# A page or post's `redirect_from` front matter lists old paths that should lead to it.
# GitHub Pages can't answer with a real redirect, so each old path gets a small page that
# sends the browser on: "/old/" becomes old/index.html and "/old" becomes old.html.
module Jekyll
  class RedirectPage < PageWithoutAFile
    def initialize(site, from, to)
      super(site, site.source, '', 'redirect.html')
      # The old path itself, so Jekyll writes "/old" to old.html rather than old/index.html
      data['permalink'] = from.start_with?('/') ? from : "/#{from}"
      self.content = self.class.html(to)
      data['layout'] = nil
      data['sitemap'] = false
      data['redirect_to'] = to
    end

    # location.replace keeps the old address out of the history, so Back doesn't land on
    # this page and bounce forward again, and carries over the #anchor of the old link.
    # The refresh covers browsers without JavaScript.
    def self.html(to)
      url = CGI.escapeHTML(to)
      <<~HTML
        <!DOCTYPE html>
        <html lang="en">
        <meta charset="utf-8">
        <title>Redirecting…</title>
        <link rel="canonical" href="#{url}">
        <meta name="robots" content="noindex">
        <script>location.replace(#{to.to_json.gsub('</', '<\/')} + location.search + location.hash)</script>
        <meta http-equiv="refresh" content="0; url=#{url}">
        <p>This page has moved to <a href="#{url}">#{url}</a>.</p>
        </html>
      HTML
    end
  end

  class RedirectGenerator < Generator
    safe true
    # After the other generators, so redirect pages get no markdown twin
    priority :lowest

    def generate(site)
      # Paths are case-sensitive on GitHub Pages, so /Gazillion and /gazillion are both kept
      taken = (site.pages + site.posts.docs + site.static_files).map { |item| item.url.to_s }.to_set
      (site.posts.docs + site.pages).each do |doc|
        Array(doc.data['redirect_from']).each do |from|
          page = RedirectPage.new(site, from.to_s, site.config['url'] + doc.url)
          if taken.include?(page.url)
            Jekyll.logger.warn 'Redirects:', "#{from} in #{doc.relative_path} is already a page, so it isn't redirected"
            next
          end
          taken << page.url
          site.pages << page
        end
      end
    end
  end
end
