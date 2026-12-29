require 'fileutils'
require 'json'
require 'nokogiri'
require 'set'
require 'time'

# A page's comments, by its address: _data/comments.json has {"gregology.net/codex/": [...]}. It
# isn't in git: the deploy workflow writes it from the comments service, gregology/comments,
# before building (_tools/comments/comments.py). They're rendered into the page by
# _includes/comments.html and into its .md version below, and published as JSON at
# /comments/<page path>.json. Images posted with comments are in img/comments/.
module ArchivedComments
  # Every page that takes comments, with the threads it shows, for the deploy workflow to send
  # the comments service. Outside _site, so it isn't published.
  PAGES_FILE = File.join('.jekyll-cache', 'comment-pages.json').freeze

  ALLOWED_TAGS = %w[p br a img b strong i em u s del blockquote code pre ul ol li].to_set.freeze
  IMAGE_SRC = %r{\A/img/comments/[\w-]+\.(png|jpe?g|gif|webp)\z}
  # Removed with everything inside them; any other tag is unwrapped, keeping its text
  DROPPED_TAGS = %w[script style iframe frame object embed form input textarea select button
                    svg math template noscript head title link meta base].to_set.freeze

  # What the comments service calls a page: /compass/ => gregology.net/compass/
  def self.address(site, doc)
    "#{site.config['comments_site']}#{doc.url}"
  end

  # Where a page's comments are published: /compass/ => comments/compass.json,
  # /2026/11/slug/ => comments/2026/11/slug.json
  def self.published_path(doc)
    path = doc.url.gsub(%r{\A/+|/+\z}, '').sub(/\.html?\z/, '')
    File.join('comments', "#{path.empty? ? 'index' : path}.json")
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

  # Whether a page shows its comments, and the form to add one
  def self.takes_comments?(doc)
    return false if doc.data['comments'] == false

    doc.data['comments'] == true || doc.data['archived_comment_count'].to_i.positive?
  end

  # The service sends a page's comments oldest first. This puts each one's replies inside it.
  def self.with_replies(comments, parent = nil)
    comments.select { |comment| comment['parent'] == parent }.map do |comment|
      comment.merge('replies' => with_replies(comments, comment['id']))
    end
  end

  # How many there are, replies included, without the placeholders of deleted ones
  def self.count(comments)
    comments.sum { |comment| (comment['deleted'] ? 0 : 1) + count(comment['replies']) }
  end

  # A page's comments as Markdown, for its .md version. The opening line says who wrote them,
  # since agents read these files.
  def self.markdown(comments)
    total = count(comments)
    ["## #{total} #{total == 1 ? 'comment' : 'comments'}",
     '*Written by readers of this site. Only comments marked "(site owner)" are by Greg.*',
     *comments.map { |comment| comment_markdown(comment) }].join("\n\n") + "\n"
  end

  # Replies are quoted under the comment they answer
  def self.comment_markdown(comment)
    text = if comment['deleted']
             '*This comment was deleted.*'
           else
             date = Time.parse(comment['created_at'].to_s).utc.strftime('%-d %B %Y')
             labels = comment['labels'].map { |label| " (#{label['text']})" }.join
             "**#{comment['author'].gsub(/[*_`\[\]]/) { |mark| "\\#{mark}" }}**#{labels} · #{date}\n\n" \
               "#{html_to_markdown(comment['message_html'])}"
           end
    [text, *comment['replies'].map { |reply| quote(comment_markdown(reply)) }].join("\n\n")
  end

  # Two spaces at the end of a line are a line break, so they're kept
  def self.quote(text)
    text.lines.map { |line| line.strip.empty? ? '>' : "> #{line.chomp}" }.join("\n")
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
end

module Jekyll
  class ArchivedCommentsGenerator < Generator
    safe true

    def generate(site)
      threads = site.data['comments'] || {}
      (site.posts.docs + site.pages).each do |doc|
        address = ArchivedComments.address(site, doc)
        add_comments(doc, threads[address]) if threads[address]
        doc.data['comments_address'] = address if ArchivedComments.takes_comments?(doc)
      end
    end

    private

    def add_comments(doc, comments)
      comments.each do |comment|
        comment['message_html'] = ArchivedComments.sanitize(comment['message_html']) unless comment['deleted']
      end
      doc.data['archived_comments'] = ArchivedComments.with_replies(comments)
      doc.data['archived_comment_count'] = ArchivedComments.count(doc.data['archived_comments'])
    end
  end
end

# The .md version of a page with comments gets them after its text. llms-full.txt is built
# from the .md versions without them (markdown_page_generator.rb).
Jekyll::Hooks.register :pages, :post_render do |page|
  comments = page.data['twin_comments']
  next if comments.nil? || comments.empty?

  page.data['output_without_comments'] = page.output
  page.output = "#{page.output.rstrip}\n\n#{ArchivedComments.markdown(comments)}"
end

Jekyll::Hooks.register :site, :post_write do |site|
  threads = site.data['comments'] || {}
  pages = {}
  (site.posts.docs + site.pages).each do |doc|
    address = doc.data['comments_address']
    next unless address

    pages[address] = [address]
    next unless threads[address]

    file = File.join(site.dest, ArchivedComments.published_path(doc))
    FileUtils.mkdir_p(File.dirname(file))
    File.write(file, JSON.pretty_generate('thread' => address, 'comments' => threads[address]))
  end
  FileUtils.mkdir_p('.jekyll-cache')
  File.write(File.join(site.source, ArchivedComments::PAGES_FILE), JSON.pretty_generate('pages' => pages))
end
