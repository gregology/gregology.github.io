require 'nokogiri'

# The `feed_content` filter makes a post's HTML work in a feed reader, for feed.xml and
# atom.xml. A reader shows it away from the site, with none of our CSS or JavaScript:
#
# - links and media get full addresses, and #section links point at the section on the site
# - each album is replaced by a link to the post
# - each video is replaced by a link: to the post for our own, whose player is there, to
#   YouTube for a YouTube one, and to the file for a bare <video>
# - scripts, styles and the attributes only our CSS and JavaScript read are removed
# - highlighted code is plain text, without a <span> around every token
module FeedContent
  URL_ATTRS = %w[href src poster].freeze
  DROPPED_ATTRS = /\A(?:class|style|on.*|data-.*)\z/

  def feed_content(html, post_url)
    site_url = @context.registers[:site].config['url']
    post_url = "#{site_url}#{post_url}"
    doc = Nokogiri::HTML5.fragment(html.to_s)

    doc.css('script, style').each(&:remove)
    doc.css('photo-album').each { |album| link_from(album, "See the photos: #{album['aria-label']}", post_url) }
    doc.css('video-player').each do |player|
      length = player.at_css('.video-player-length')&.text
      link_to_video(player, post_url, length)
    end
    doc.css('.youtube-player').each { |player| link_to_video(player, player.at_css('a')['href']) }
    doc.css('video').each do |video|
      src = video['src'] || video.at_css('source')&.[]('src')
      link_to_video(video, src) if src
    end
    doc.css('pre').each { |pre| (pre.at_css('code') || pre).then { |code| code.content = code.text } }

    doc.css('*').each do |element|
      element.attribute_nodes.each { |attr| attr.remove if attr.name.match?(DROPPED_ATTRS) }
      URL_ATTRS.each { |name| element[name] = full_url(element[name], site_url, post_url) if element[name] }
    end

    # Characters XML doesn't allow, even escaped
    doc.to_html.strip.gsub(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/, '')
  end

  private

  def link_to_video(element, url, length = nil)
    link_from(element, "Watch the video#{" (#{length})" if length}", url)
  end

  def link_from(element, text, url)
    link = element.document.create_element('a', text, 'href' => url)
    if element.ancestors('p').empty?
      paragraph = element.document.create_element('p')
      paragraph.add_child(link)
      link = paragraph
    end
    element.replace(link)
  end

  def full_url(url, site_url, post_url)
    url = url.strip.gsub(' ', '%20')
    case url
    when %r{\A(?:[a-z][a-z0-9+.-]*:|//)}i then url
    when %r{\A/} then "#{site_url}#{url}"
    else "#{post_url}#{url}"
    end
  end
end

Liquid::Template.register_filter(FeedContent)
