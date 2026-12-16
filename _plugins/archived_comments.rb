require 'json'
require 'nokogiri'
require 'set'

# A page's comments live in comments/<page path>.json. The files are published as they are,
# so other code can fetch them, and rendered into the page at build time by
# _includes/comments.html. Images posted with comments are in img/comments/.
module ArchivedComments
  DIR = 'comments'.freeze

  # Deeper replies are indented no further than this
  MAX_DEPTH = 3

  ALLOWED_TAGS = %w[p br a img b strong i em u s del blockquote code pre ul ol li].to_set.freeze
  IMAGE_SRC = %r{\A/img/comments/[\w-]+\.(png|jpe?g|gif|webp)\z}
  # Removed with everything inside them; any other tag is unwrapped, keeping its text
  DROPPED_TAGS = %w[script style iframe frame object embed form input textarea select button
                    svg math template noscript head title link meta base].to_set.freeze

  # /compass/ => comments/compass.json, /2026/11/slug/ => comments/2026/11/slug.json
  def self.relative_path(url)
    path = url.to_s.sub(%r{\A/+}, '').sub(%r{/+\z}, '').sub(/\.html?\z/, '')
    path = 'index' if path.empty?
    File.join(DIR, "#{path}.json")
  end

  # Comments are stored as HTML. Keep only formatting, http(s)/mailto links and images in
  # img/comments/, so a comment can't run script or restyle the page however the JSON was made.
  def self.sanitize(html)
    fragment = Nokogiri::HTML5.fragment(html.to_s)
    clean_children(fragment)
    fragment.to_html.strip
  end

  def self.clean_children(node)
    node.children.to_a.each do |child|
      if child.text? || child.cdata?
        next
      elsif !child.element?
        child.remove
      elsif DROPPED_TAGS.include?(child.name.downcase)
        child.remove
      else
        clean_children(child)
        clean_element(child)
      end
    end
  end

  def self.clean_element(element)
    name = element.name.downcase
    href = element['href'].to_s.strip
    src = element['src'].to_s.strip
    element.attribute_nodes.each(&:remove)
    return element.replace(element.children) unless ALLOWED_TAGS.include?(name)
    return clean_image(element, src) if name == 'img'
    return unless name == 'a'

    if href.match?(/\A(https?:|mailto:)/i)
      element['href'] = href
      element['rel'] = 'nofollow ugc noopener'
    else
      element.replace(element.children)
    end
  end

  def self.clean_image(element, src)
    return element.remove unless src.match?(IMAGE_SRC)

    element['src'] = src
    element['alt'] = 'Image posted with the comment'
    element['loading'] = 'lazy'
  end

  # Replies follow the comment they answer, oldest first at each level
  def self.thread(comments)
    ids = comments.map { |c| c['id'] }.to_set
    replies = comments.group_by { |c| ids.include?(c['parent']) ? c['parent'] : nil }
    seen = Set.new
    out = []
    walk = lambda do |comment, depth|
      return if seen.include?(comment['id'])

      seen << comment['id']
      out << comment.merge('depth' => [depth, MAX_DEPTH].min)
      (replies[comment['id']] || []).sort_by { |r| r['created_at'].to_s }.each { |r| walk.call(r, depth + 1) }
    end
    (replies[nil] || []).sort_by { |c| c['created_at'].to_s }.each { |c| walk.call(c, 0) }
    out
  end
end

module Jekyll
  class ArchivedCommentsGenerator < Generator
    safe true

    def generate(site)
      (site.posts.docs + site.pages).each do |doc|
        relative = ArchivedComments.relative_path(doc.url)
        file = File.join(site.source, relative)
        next unless File.file?(file)

        comments = ArchivedComments.thread(JSON.parse(File.read(file)).fetch('comments', []))
        comments.each do |c|
          c['message_html'] = ArchivedComments.sanitize(c['message_html']) unless c['deleted']
        end
        doc.data['archived_comments'] = comments
        doc.data['archived_comment_count'] = comments.count { |c| !c['deleted'] }
        doc.data['archived_comments_url'] = "/#{relative}"
      end
    end
  end
end
