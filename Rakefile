POST_DIR = "_posts"

desc 'create new post'
# rake new My New Post
task :new do
  require 'rubygems'
  require 'chronic'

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


desc 'create YouTube channel video posts'
task :ytvids do
  require 'yaml'
  require 'yt'
  creds = YAML.load_file('_creds.yml')
  api_key = creds["google"]["api_key"]
  Yt.configure do |config|
    config.api_key = api_key
  end

  playlist = Yt::Playlist.new id: 'PL-3STrNltv3dVQBJPtpfRxdF3oKZeoIvp'
  puts playlist.title

  playlist.playlist_items.each do |video|
    filename = (video.published_at.strftime("%Y-%m-%d") + " " + video.title.downcase).parameterize + ".md"
    permalink = "/" + video.published_at.strftime("%Y/%m") + "/" + video.title.downcase.parameterize
    path = File.join(POST_DIR, filename)

    unless File.exist?(path)
      post = <<-HTML
---
title: "TITLE"
author: Greg
layout: post
permalink: PERMALINK
published_at: DATE
comments: True
licence: Creative Commons
categories:
  - YouTube
tags:
  - sailing
---

{% include youtube_player.html id='VIDEO_ID' %}

DESCRIPTION

HTML
      post \
        .gsub!('TITLE', video.title) \
        .gsub!('DATE', video.published_at.to_s) \
        .gsub!('PERMALINK', permalink) \
        .gsub!('VIDEO_ID', video.video_id) \
        .gsub!('DESCRIPTION', video.description)
      File.open(path, 'w') do |file|
        file.puts post
      end
      puts "new post generated in #{path}"
    end
  end
end


desc 'collect Wikipedia edits'
task :wikipedia do
  require 'json'
  require 'net/http'
  require 'active_support/core_ext/hash'

  edits = []

  years = (2005..Time.new.year).to_a
  years.each do | year |
    puts "collecting wikipedia edits from #{year}"
    url = "https://en.wikipedia.org/w/api.php?action=feedcontributions&user=gregology&year=#{year}"
    s = Net::HTTP.get_response(URI.parse(url)).body
    new_edits = Hash.from_xml(s)
    edits += new_edits['rss']['channel']['item']
  end

  edits = edits.uniq
  puts "#{edits.count} edits collected"
  edits = edits.each {|edit| edit['pubDate'] = edit['pubDate'].to_datetime.to_s }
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
    response = open(url, 'User-Agent' => useragent).read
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


namespace :comments do
  desc 'import comments from a Disqus export: rake "comments:import[path/to/export.xml.gz]"'
  task :import, [:export] do |_, args|
    abort 'Usage: rake "comments:import[path/to/export.xml.gz]"' unless args[:export]
    ruby 'script/import_disqus.rb', args[:export], *args.extras
  end
end
