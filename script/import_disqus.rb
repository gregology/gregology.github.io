# Turns a Disqus export into one JSON file of comments per page, in comments/.
#
#   bundle exec rake "comments:import[path/to/gregology-export.xml.gz]"
#
# Spam is skipped. A deleted comment is kept, without its author or text, only when it has
# replies, so they still read as replies. Commenters' email and IP addresses are never
# written, if the export includes them. A thread whose link doesn't match a page on the site
# is listed at the end, with how many comments it has; map it in script/disqus_url_map.yml,
# or for one run with --map old=new.
# Running it again rewrites the files it wrote before, so the output stays in step with
# the latest export.

require 'fileutils'
require 'json'
require 'jekyll'
require 'nokogiri'
require 'optparse'
require 'uri'
require 'yaml'
require 'zlib'
require_relative '../_plugins/archived_comments'

SITE_HOSTS = %w[gregology.net www.gregology.net gregology.github.io www.gregology.github.io].freeze

def normalize_path(path)
  path = path.to_s.sub(/[?#].*\z/, '')
  path = "/#{path}" unless path.start_with?('/')
  path = path.sub(%r{/index\.html?\z}, '/').sub(/\.html?\z/, '')
  path.end_with?('/') ? path : "#{path}/"
end

MAP_FILE = File.join(__dir__, 'disqus_url_map.yml')
maps = File.exist?(MAP_FILE) ? YAML.safe_load_file(MAP_FILE) || {} : {}
OptionParser.new do |o|
  o.banner = 'Usage: import_disqus.rb [--map OLD=NEW ...] EXPORT.xml[.gz]'
  o.on('--map OLD=NEW', 'Send the thread at link or path OLD to the page at path NEW') do |pair|
    old, new = pair.split('=', 2)
    maps[old] = new
  end
end.parse!
export = ARGV.fetch(0) { abort 'Give the path to the Disqus export (.xml or .xml.gz)' }

# Every page that can show comments, and the old paths that redirect to one
site = Jekyll::Site.new(Jekyll.configuration('quiet' => true))
site.reset
site.read
urls = {}
(site.posts.docs + site.pages).each do |doc|
  next if doc.url.end_with?('.md', '.txt', '.xml', '.json')

  urls[normalize_path(doc.url)] = doc.url
  Array(doc.data['redirect_from']).each { |old| urls[normalize_path(old)] ||= doc.url }
end

raw = File.binread(export)
raw = Zlib.gunzip(raw) if raw.start_with?("\x1F\x8B".b)
xml = Nokogiri::XML(raw) { |config| config.strict.nonet }
xml.remove_namespaces!

page_for_thread = {}
unmatched = {}
xml.xpath('/disqus/thread').each do |t|
  link = t.at_xpath('link')&.text.to_s.strip
  uri = begin
    URI.parse(link)
  rescue URI::InvalidURIError
    nil
  end
  path = normalize_path(uri&.path)
  target = maps[link] || maps[path]
  target ||= urls[path] if uri && SITE_HOSTS.include?(uri.host.to_s.downcase)
  if target
    page_for_thread[t['id']] = { url: normalize_path(target), link: link }
  else
    unmatched[t['id']] = link
  end
end

# Display names, to turn Disqus mentions (@username:disqus) back into names
names = xml.xpath('/disqus/post/author[username]').to_h do |a|
  [a.at_xpath('username').text.strip, a.at_xpath('name')&.text.to_s.strip]
end

def tidy(html, names)
  html
    # Comments imported into Disqus from WordPress have their character references escaped
    # twice, often without the semicolon: "don&amp;#8217t"
    .gsub(/&amp;#(\d{2,6});?/) { "&##{Regexp.last_match(1)};" }
    .gsub(/@([\w-]+):disqus/) do
      name = names[Regexp.last_match(1)].to_s
      "@#{CGI.escapeHTML(name.empty? ? Regexp.last_match(1) : name)}"
    end
end

skipped = Hash.new(0)
comments = []
xml.xpath('/disqus/post').each do |p|
  next skipped[:spam] += 1 if p.at_xpath('isSpam')&.text == 'true'

  deleted = p.at_xpath('isDeleted')&.text == 'true'
  comment = {
    'id' => p['id'],
    'parent' => p.at_xpath('parent')&.[]('id'),
    'thread' => p.at_xpath('thread')&.[]('id'),
    'created_at' => p.at_xpath('createdAt')&.text.to_s.strip
  }
  if deleted
    comment['deleted'] = true
  else
    name = p.at_xpath('author/name')&.text.to_s.strip
    comment['author'] = name.empty? ? 'Guest' : name
    comment['message_html'] = tidy(ArchivedComments.sanitize(p.at_xpath('message')&.text), names)
  end
  comments << comment
end

# Keep a deleted comment only while a comment that is kept replies to it
loop do
  parents = comments.map { |c| c['parent'] }.compact.to_set
  pruned = comments.reject { |c| c['deleted'] && !parents.include?(c['id']) }
  break if pruned.size == comments.size

  skipped[:deleted] += comments.size - pruned.size
  comments = pruned
end

unmatched_counts = Hash.new(0)
by_page = Hash.new { |h, k| h[k] = { threads: {}, comments: [] } }
comments.each do |c|
  thread = page_for_thread[c['thread']]
  next unmatched_counts[c['thread']] += 1 unless thread

  page = by_page[thread[:url]]
  page[:threads][c['thread']] = thread[:link]
  page[:comments] << c.except('thread')
end

previous = Dir.glob(File.join(ArchivedComments::DIR, '**', '*.json')).select do |f|
  JSON.parse(File.read(f))['source'] == 'disqus'
rescue JSON::ParserError
  false
end
written = by_page.sort.map do |url, page|
  file = ArchivedComments.relative_path(url)
  FileUtils.mkdir_p(File.dirname(file))
  File.write(file, JSON.pretty_generate(
    'url' => url,
    'source' => 'disqus',
    'disqus_threads' => page[:threads].sort.map { |id, link| { 'id' => id, 'link' => link } },
    'comments' => page[:comments].sort_by { |c| [c['created_at'], c['id'].to_i] }
  ) + "\n")
  file
end
(previous - written).each { |f| File.delete(f) }

kept = by_page.values.sum { |p| p[:comments].count { |c| !c['deleted'] } }
puts "Wrote #{kept} comments to #{written.size} files in #{ArchivedComments::DIR}/"
puts "Removed #{(previous - written).size} files that no longer have comments" if (previous - written).any?
puts "Skipped #{skipped[:spam]} spam and #{skipped[:deleted]} deleted comments"
lost = unmatched_counts.select { |_, n| n.positive? }
unless lost.empty?
  puts "\n#{lost.values.sum} comments are on threads that match no page (map them in script/disqus_url_map.yml):"
  lost.sort_by { |_, n| -n }.each { |id, n| puts format('%5d  %s', n, unmatched[id]) }
end
