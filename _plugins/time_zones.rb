require 'date'

# Reads the time zone in a post's `date` by its name, such as AFT (Afghanistan) or AEST (Australia).
# Jekyll ignores most names, and takes the time for this site's own (`timezone` in _config.yml).
#
# The date keeps its zone, so a page shows the day it was where the post was written. Jekyll still
# gives the feeds, the sitemap and search engines the same moment in the site's time. UTC isn't
# where anyone was, so those dates are shown in the site's time too.
#
# A name Ruby doesn't know stops the build.
module TimeZones
  def parse_date(input, msg = 'Input could not be parsed.')
    zone, offset = Date._parse(input).values_at(:zone, :offset)
    return super unless zone
    raise Jekyll::Errors::InvalidDateError, "Unknown time zone '#{zone}' in '#{input}': #{msg}" unless offset

    time = DateTime.parse(input).to_time
    offset.zero? ? time.localtime : time
  rescue Date::Error
    raise Jekyll::Errors::InvalidDateError, "Invalid date '#{input}': #{msg}"
  end
end

Jekyll::Utils.singleton_class.prepend(TimeZones)
