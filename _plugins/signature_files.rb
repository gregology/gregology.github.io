module Jekyll
  # A file copied unchanged from the source tree to a URL of its own: a signed source file
  # (`_posts/<file>.md`, `resume.md`) or its detached signature (`<file>.md.sig`).
  class SignedFile < StaticFile
    def initialize(site, relative_path, url)
      super(site, site.source, File.dirname(relative_path), File.basename(relative_path))
      @signed_file_url = url
    end

    def url
      @signed_file_url
    end

    def destination(dest)
      @site.in_dest_dir(dest, @signed_file_url)
    end
  end

  # Publishes every signed post and `signed: true` page as two files beside its .md version:
  # the source file exactly as it was signed, and its signature. /2026/11/some-post/ gets
  # /2026/11/some-post.source.md and /2026/11/some-post.source.md.sig. Sets `signed_source_url`
  # and `signature_url` for _includes/signature.html. A file without a .sig yet is skipped.
  class SignatureFileGenerator < Generator
    safe true
    priority :low

    def generate(site)
      signed = site.posts.docs.map { |post| [post, post.relative_path] } +
               site.pages.select { |page| page.data['signed'] }.map { |page| [page, page.path] }

      signed.each do |item, relative_path|
        signature = "#{relative_path}.sig"
        next unless File.file?(site.in_source_dir(signature))

        source_url = source_url_for(item.url)
        signature_url = "#{source_url}.sig"
        item.data['signed_source_url'] = source_url
        item.data['signature_url'] = signature_url
        site.static_files << SignedFile.new(site, relative_path, source_url)
        site.static_files << SignedFile.new(site, signature, signature_url)
      end
    end

    private

    # Same rule as the .md versions in markdown_page_generator.rb, with .source.md
    def source_url_for(url)
      return '/index.source.md' if url == '/'

      url.sub(%r{/$}, '') + '.source.md'
    end
  end
end
