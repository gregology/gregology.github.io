POST_DIR = "_posts"

desc 'create new post'
# rake new My New Post
task :new do

  ARGV.each { |a| task a.to_sym do ; end }

  title = ARGV[1..-1].join(' ') || "New Title"
  slug = title.gsub(' ','-').downcase

  filename = "#{Time.new.strftime('%Y-%m-%d')}-#{slug}.md"
  permalink = "/#{Time.new.strftime('%Y/%m')}/#{slug}/"

  path = File.join(POST_DIR, filename)
  post = <<-HTML
---
title: "TITLE"
author: Greg
layout: post
permalink: PERMALINK
date: DATE
comments: True
licence: Creative Commons
categories:
  - category
tags:
  - tag
search_terms: []
---
HTML
  post \
    .gsub!('TITLE', title) \
    .gsub!('DATE', Time.new.to_s) \
    .gsub!('PERMALINK', permalink)
  File.open(path, 'w') do |file|
    file.puts post
  end
  puts "new post generated in #{path}"
  system "code #{path}"
end


desc 'collect Wikipedia edits'
task :wikipedia do
  require 'date'
  require 'json'
  require 'net/http'
  require 'nokogiri'

  edits = []

  years = (2005..Time.new.year).to_a
  years.each do | year |
    puts "collecting wikipedia edits from #{year}"
    url = "https://en.wikipedia.org/w/api.php?action=feedcontributions&user=gregology&year=#{year}"
    feed = Nokogiri::XML(Net::HTTP.get_response(URI.parse(url)).body)
    feed.remove_namespaces!
    edits += feed.xpath('/rss/channel/item').map do |item|
      item.element_children.to_h { |field| [field.name, field.text] }
    end
  end

  edits = edits.uniq
  puts "#{edits.count} edits collected"
  edits = edits.each {|edit| edit['pubDate'] = DateTime.parse(edit['pubDate']).to_s }
  edits = edits.sort_by { |edit| edit['pubDate'] }

  File.open('api/wikipedia.json', 'w+') do |file|
    file.puts edits.to_json
  end
end


desc 'collect Reddit posts'
task :reddit do
  require 'json'
  require 'open-uri'

  useragent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_5) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/83.0.4103.61 Safari/537.36'

  posts = []
  after = nil

  max_tries = 50
  max_tries.times do
    url = "https://www.reddit.com/user/gregologynet.json" + (after.nil? ? '' : "?after=#{after}")
    response = URI.open(url, 'User-Agent' => useragent).read
    new_posts = JSON.parse(response)

    puts "collected #{new_posts['data']['children'].count} posts from #{url}"
    posts += new_posts['data']['children']
    after = new_posts['data']['after']
    break unless after
  end

  File.open('api/reddit.json', 'w+') do |file|
    file.puts posts.to_json
  end
end


desc 'sign posts and pages marked signed: true that have no valid signature'
task :sign do
  sh 'script/sign_content.sh'
end

desc 'sign every post and signed page again'
task :resign do
  sh 'script/sign_content.sh --resign'
end

desc 'build the site, then make WebP copies of any images it shows that have none (needs Pillow)'
task :images do
  sh 'bundle exec jekyll build --quiet'
  sh 'python3 _tools/images/optimize.py'
end
