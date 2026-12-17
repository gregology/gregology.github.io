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

desc 'sign posts and pages marked signed: true that have no valid signature'
task :sign do
  sh 'script/sign_content.sh'
end

desc 'sign every post and signed page again'
task :resign do
  sh 'script/sign_content.sh --resign'
end

desc 'build the site, then shrink its fonts, CSS, JavaScript and HTML as the deploy does (needs Node 22 and git)'
task :reduce do
  sh 'bundle exec jekyll build --quiet'
  sh 'npm ci --prefix _tools/reduce --no-audit --no-fund --loglevel=error'
  sh 'node _tools/reduce/reduce.mjs _site'
end

desc 'build the site, then make WebP copies of any images it shows that have none (needs Pillow)'
task :images do
  sh 'bundle exec jekyll build --quiet'
  sh 'python3 _tools/images/optimize.py'
end
