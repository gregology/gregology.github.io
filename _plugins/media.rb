require 'fileutils'
require 'json'
require 'net/http'

# Albums, images and videos from the media service (gregology/media), by name:
#
#   {% assign video = include.id | media: 'video' %}
#
# gives what the service says about it, with the files' addresses changed to this site's hostname for
# them. _includes/album.html, image.html and video_player.html are made from it. `media` in
# _config.yml says where the service is.
#
# The build stops if a name isn't public there, so a post never goes out with a hole in it. If the
# service can't be reached, what it said last time is used. That's kept in .jekyll-cache/media/,
# which the deploy workflow restores before each build.
module Media
  Error = Class.new(StandardError)
  Unreachable = Class.new(Error)

  KEPT = File.join('.jekyll-cache', 'media').freeze
  NAME = /\A[a-z0-9]+(?:-[a-z0-9]+)*\z/
  TRIES = 3
  PATIENCE = { open_timeout: 5, read_timeout: 15 }.freeze # In seconds

  class << self
    attr_accessor :found

    def find(site, kind, name)
      raise Error, "#{name.inspect} isn't the name of an #{kind}" unless name.to_s.match?(NAME)

      found[[kind, name]] ||= JSON.parse(with_our_addresses(site, read(site, kind, name)))
    end

    private

    def with_our_addresses(site, json)
      files = site.config['media']['files']
      json.gsub(%("#{files['theirs']}/), %("#{files['ours']}/))
    end

    def read(site, kind, name)
      url = "#{site.config['media'].fetch(kind)}/#{name}.json"
      kept = site.in_source_dir(File.join(KEPT, kind, "#{name}.json"))
      json = fetch(url)
      FileUtils.mkdir_p(File.dirname(kept))
      File.write(kept, json)
      json
    rescue Unreachable => e
      raise unless File.file?(kept)

      Jekyll.logger.warn 'Media:', "#{e.message}. Using what it said last time"
      File.read(kept, encoding: 'UTF-8')
    end

    def fetch(url, tries = TRIES)
      uri = URI(url)
      answer = Net::HTTP.start(uri.host, uri.port, use_ssl: uri.scheme == 'https', **PATIENCE) do |http|
        http.get(uri.request_uri, 'User-Agent' => 'gregology.net-build') # clar.ke refuses Ruby's own name
      end
      case answer.code
      when '200' then answer.body.force_encoding('UTF-8')
      when '404' then raise Error, "Nothing public is at #{url}"
      else raise Unreachable, "#{url} answered #{answer.code}"
      end
    rescue SystemCallError, SocketError, IOError, Timeout::Error, OpenSSL::SSL::SSLError, Unreachable => e
      raise e.is_a?(Unreachable) ? e : Unreachable.new("#{url} can't be reached (#{e.message})") if tries == 1

      sleep 2
      fetch(url, tries - 1)
    end
  end

  module Filter
    def media(name, kind)
      Media.find(@context.registers[:site], kind, name)
    rescue Error => e
      # Jekyll adds which file it's in
      raise Jekyll::Errors::FatalException, "Media: #{e.message}"
    end

    # 3:15, or 1:03:15
    def clock(seconds)
      minutes, seconds = seconds.to_i.divmod(60)
      hours, minutes = minutes.divmod(60)
      hours.zero? ? format('%d:%02d', minutes, seconds) : format('%d:%02d:%02d', hours, minutes, seconds)
    end
  end
end

# Asked again for each build, which `jekyll serve` does after every change
Jekyll::Hooks.register(:site, :after_reset) { Media.found = {} }
Liquid::Template.register_filter(Media::Filter)
