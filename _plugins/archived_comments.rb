require 'fileutils'
require 'json'
require 'nokogiri'
require 'set'
require 'time'

# A page's comments are in comments/<page path>.json. They aren't in git: the deploy workflow
# writes them from the comments service, gregology/gregology_api, before building
# (_tools/comments/comments.py). The files are published as they are, rendered into the page
# by _includes/comments.html, and into its .md version below. Images posted with comments are
# in img/comments/.
module ArchivedComments
  DIR = 'comments'.freeze
  # The pages that take comments, for the deploy workflow to send the comments service.
  # Outside _site, so it isn't published.
  THREADS_FILE = File.join('.jekyll-cache', 'comment-threads.json').freeze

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

  # Whether _includes/comments.html shows a comments section, and so a comment form
  def self.takes_comments?(doc)
    return false if doc.data['comments'] == false

    doc.data['comments'] == true || doc.data['archived_comment_count'].to_i.positive?
  end

  # A page's comments as Markdown, for its .md version. Replies are quoted under the comment
  # they answer. The opening line says who wrote them, since agents read these files.
  def self.markdown(comments, count)
    lines = ["## #{count} #{count == 1 ? 'comment' : 'comments'}", '',
             '*Written by readers of this site. Only comments marked "(site owner)" are by Greg.*', '']
    comments.each do |c|
      text = if c['deleted']
               '*This comment was deleted.*'
             else
               date = Time.parse(c['created_at'].to_s).utc.strftime('%-d %B %Y')
               labels = (c['labels'] || []).map { |label| " (#{label['text']})" }.join
               "**#{c['author'].to_s.gsub(/[*_`\[\]]/) { "\\#{Regexp.last_match(0)}" }}**#{labels} · #{date}\n\n" \
                 "#{html_to_markdown(c['message_html'])}"
             end
      prefix = '> ' * c['depth'].to_i
      # Trailing spaces are kept (two of them are a line break), except on blank quoted lines
      quoted = text.lines.map { |line| prefix + line.chomp }
      lines << quoted.map { |line| line.delete('>').strip.empty? ? line.rstrip : line }.join("\n") << ''
    end
    lines.join("\n")
  end

  # Comment HTML (ALLOWED_TAGS only, already sanitised) as Markdown
  def self.html_to_markdown(html)
    blocks(Nokogiri::HTML5.fragment(html.to_s)).strip.gsub(/\n{3,}/, "\n\n")
  end

  def self.blocks(node)
    node.children.map do |child|
      next inline(child) unless child.element?

      case child.name
      when 'p' then "#{inline_children(child).strip}\n\n"
      when 'blockquote' then "#{blocks(child).strip.lines.map { |l| "> #{l.chomp}".rstrip }.join("\n")}\n\n"
      when 'pre' then "```\n#{child.text.chomp}\n```\n\n"
      when 'ul', 'ol'
        items = child.element_children.each_with_index.map do |li, i|
          "#{child.name == 'ol' ? "#{i + 1}." : '-'} #{blocks(li).strip.gsub("\n", "\n   ")}"
        end
        "#{items.join("\n")}\n\n"
      when 'img' then "#{inline(child)}\n\n"
      else inline(child)
      end
    end.join
  end

  def self.inline_children(node)
    node.children.map { |child| inline(child) }.join
  end

  def self.inline(node)
    return node.text.gsub(/\s*\n\s*/, ' ') if node.text?
    return '' unless node.element?

    inner = inline_children(node)
    case node.name
    when 'br' then "  \n"
    when 'b', 'strong' then "**#{inner}**"
    when 'i', 'em' then "*#{inner}*"
    when 's', 'del' then "~~#{inner}~~"
    when 'code' then "`#{node.text}`"
    when 'a' then node['href'] ? "[#{inner}](#{node['href']})" : inner
    when 'img' then "![#{node['alt']}](#{node['src']})"
    when 'p', 'blockquote', 'pre', 'ul', 'ol', 'li' then blocks(node)
    else inner
    end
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
      threads = []
      (site.posts.docs + site.pages).each do |doc|
        read_comments(site, doc)
        threads << doc.url if ArchivedComments.takes_comments?(doc)
      end
      site.data['comment_threads'] = threads.sort
    end

    private

    def read_comments(site, doc)
      relative = ArchivedComments.relative_path(doc.url)
      file = File.join(site.source, relative)
      return unless File.file?(file)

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

# The .md version of a page with comments gets them after its text. llms-full.txt is built
# from the .md versions without them (markdown_page_generator.rb).
Jekyll::Hooks.register :pages, :post_render do |page|
  comments = page.data['twin_comments']
  next if comments.nil? || comments.empty?

  page.data['output_without_comments'] = page.output
  count = comments.count { |c| !c['deleted'] }
  page.output = "#{page.output.rstrip}\n\n#{ArchivedComments.markdown(comments, count)}"
end

Jekyll::Hooks.register :site, :post_write do |site|
  file = File.join(site.source, ArchivedComments::THREADS_FILE)
  FileUtils.mkdir_p(File.dirname(file))
  File.write(file, JSON.pretty_generate(site.data['comment_threads'] || []))
end
