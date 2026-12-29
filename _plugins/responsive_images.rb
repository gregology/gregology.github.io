# frozen_string_literal: true

require 'set'

# Gives each <img> in the built HTML what a browser needs to load it quickly:
#
# - srcset and sizes pointing at the WebP copies in img/sized/, so a phone gets a
#   400 or 800 px copy instead of a 4 MB original. A sizes the <img> already has is kept. The copies and their sizes are
#   listed in _data/images.json, which `rake images` (_tools/images/optimize.py) writes.
# - width and height, so the page doesn't jump as images arrive. A percentage
#   width moves into a style, where it still sets the display size.
# - loading="lazy" on every image but the first in the page's content, which is
#   usually on screen straight away, and decoding="async" on all of them.
# - object-fit: cover where the width and height make a different shape from the
#   photo (WordPress thumbnails cropped to squares), so it's cropped, not squashed.
#
# Sources are left as they are, so the markdown twins and the feed keep the
# original image URLs, and links to the full-size originals still work.
module ResponsiveImages
  # The content column (col-lg-8 offset-lg-2 col-md-10 offset-md-1) less its 24 px
  # gutter at each Bootstrap 5 breakpoint, from the widest down.
  COLUMN = [[1400, 856], [1200, 736], [992, 616], [768, 576], [576, 516]].freeze
  GUTTER = 24
  PROTECTED = %r{<(pre|code|script|noscript|textarea)\b.*?</\1>}mi
  IMG = /<img\b[^>]*>/i
  ATTR = /([^\s=\/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/
  CONTENT_START = /<article\b|<div class="col-lg-8 offset-lg-2/

  class << self
    attr_accessor :unlisted

    def process(output, manifest)
      protected_ranges = output.to_enum(:scan, PROTECTED).map { Regexp.last_match.offset(0) }
      content_start = output =~ CONTENT_START
      seen_in_content = 0
      output.gsub(IMG) do |tag|
        at = Regexp.last_match.begin(0)
        next tag if protected_ranges.any? { |from, to| at >= from && at < to }

        in_content = content_start && at > content_start
        seen_in_content += 1 if in_content
        rewrite(tag, manifest, in_content, seen_in_content == 1)
      end
    end

    def rewrite(tag, manifest, in_content, first)
      attrs = parse(tag)
      src = attrs['src'].to_s
      local = src.start_with?('/') && !src.start_with?('//')
      entry = local && manifest[unescape(src.split(/[?#]/).first)]
      unlisted << src if local && !entry && src =~ /\.(jpe?g|png|gif|webp)\z/i

      size_attrs(attrs, entry) if entry
      attrs['sizes'] ||= sizes(nil, nil) if attrs['srcset'] # Such as one from _includes/image.html
      if in_content
        if first
          attrs.delete('loading') if attrs['loading'] == 'lazy'
        else
          attrs['loading'] ||= 'lazy'
          attrs.delete('fetchpriority')
        end
        attrs['decoding'] ||= 'async'
      end
      build(attrs, tag.end_with?('/>'))
    end

    def size_attrs(attrs, entry)
      w, h = entry['width'], entry['height']
      percent = attrs['width'].to_s[/\A(\d+(?:\.\d+)?)%\z/, 1]&.to_f
      shown = attrs['width'].to_s =~ /\A\d+\z/ ? attrs['width'].to_i : nil
      if shown && attrs['height'].to_s =~ /\A\d+\z/
        box = shown.to_f / attrs['height'].to_i
        if (box / (w.to_f / h) - 1).abs > 0.03
          add_style(attrs, "aspect-ratio: #{attrs['width']} / #{attrs['height']}; object-fit: cover")
        end
      elsif shown
        attrs['height'] = (shown * h.to_f / w).round.to_s
      else
        add_style(attrs, "width: #{attrs['width']}") if percent
        attrs['width'], attrs['height'] = w.to_s, h.to_s
      end

      srcset = entry['srcset']
      return if srcset.empty?

      fallback = srcset.select { |sw, _| sw <= 800 }.last || srcset.first
      attrs['src'] = fallback[1]
      attrs['srcset'] = srcset.map { |sw, path| "#{path} #{sw}w" }.join(', ')
      attrs['sizes'] ||= sizes(shown, percent)
    end

    # How wide the image is shown, for the browser to pick a copy before layout. An <img> that
    # sets its own sizes keeps them: the navbar avatar's width comes from CSS, not its attributes.
    def sizes(shown, percent)
      if shown && shown < COLUMN.first[1]
        "(max-width: #{shown + GUTTER}px) calc(100vw - #{GUTTER}px), #{shown}px"
      else
        f = (percent || 100) / 100.0
        COLUMN.map { |min, col| "(min-width: #{min}px) #{(col * f).round}px" }
              .push(f == 1 ? "calc(100vw - #{GUTTER}px)" : "calc(#{(f * 100).round}vw - #{(GUTTER * f).round}px)")
              .join(', ')
      end
    end

    # %XX escapes only: unlike CGI.unescape, a + stays a + in a path
    def unescape(path)
      path.gsub(/%(\h\h)/) { Regexp.last_match(1).hex.chr }.force_encoding('UTF-8')
    end

    def add_style(attrs, css)
      attrs['style'] = [attrs['style'].to_s.strip.chomp(';'), css].reject(&:empty?).join('; ')
    end

    def parse(tag)
      inner = tag.sub(/\A<img\b/i, '').sub(%r{/?>\z}, '')
      inner.scan(ATTR).each_with_object({}) do |(name, dq, sq, bare), h|
        name = name.downcase
        h[name] = dq || sq || bare || nil unless h.key?(name)
      end
    end

    def build(attrs, self_closing)
      parts = attrs.map do |name, value|
        value.nil? ? name : %(#{name}="#{value.gsub('"', '&quot;')}")
      end
      "<img #{parts.join(' ')}#{self_closing ? ' />' : '>'}"
    end
  end
end

Jekyll::Hooks.register :site, :pre_render do
  ResponsiveImages.unlisted = Set.new
end

Jekyll::Hooks.register [:pages, :documents], :post_render do |doc|
  next unless doc.output_ext == '.html' && doc.output.include?('<img')

  doc.output = ResponsiveImages.process(doc.output, doc.site.data['images'] || {})
end

Jekyll::Hooks.register :site, :post_write do
  missing = ResponsiveImages.unlisted.to_a
  unless missing.empty?
    Jekyll.logger.warn 'Images:', "#{missing.size} with no WebP copies, run `rake images`: #{missing.first(5).join(', ')}"
  end
end
