// HStream scraper extension for VyseTV (https://hstream.moe)
// Supports getCatalog (Popular, Recently Uploaded, Search, Genres),
// getMeta (series details + episode list), and getStreams (4K/1080p/720p DASH + 720p MP4).

var cheerio = require('cheerio');

var BASE = 'https://hstream.moe';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function isPlaceholderImg(src) {
  return !src || /default-avatar|cropped-HS/i.test(String(src));
}

function normalizeSeriesSlug(href) {
  var m = String(href || '').match(/\/hentai\/([^/?#]+)/i);
  if (!m) return '';
  var seg = m[1].replace(/^\/+|\/+$/g, '');
  var lastDash = seg.lastIndexOf('-');
  if (lastDash > 0) {
    var tail = seg.slice(lastDash + 1);
    if (/^\d+$/.test(tail)) return seg.slice(0, lastDash);
  }
  return seg;
}

function extractEpisodeNum(href) {
  var m = String(href || '').match(/\/hentai\/[^/?#]+-(\d+)(?:\/|$)/i);
  if (m) return parseInt(m[1], 10);
  return 1;
}

function cleanTitle(raw) {
  return String(raw || '').replace(/\s*-\s*\d+\s*$/, '').trim();
}

function genreSlug(g) {
  return String(g || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-');
}

function buildCookieHeader(setCookieRaw) {
  var raw = String(setCookieRaw || '');
  var xsrfMatch = raw.match(/XSRF-TOKEN=([^;\s,]+)/i);
  var sessMatch = raw.match(/hstream_session=([^;\s,]+)/i);
  var xsrfRaw = xsrfMatch ? xsrfMatch[1] : '';
  var sessRaw = sessMatch ? sessMatch[1] : '';
  var parts = [];
  if (xsrfRaw) parts.push('XSRF-TOKEN=' + xsrfRaw);
  if (sessRaw) parts.push('hstream_session=' + sessRaw);
  var decodedXsrf = '';
  if (xsrfRaw) {
    try {
      decodedXsrf = decodeURIComponent(xsrfRaw);
    } catch (_) {
      decodedXsrf = xsrfRaw;
    }
  }
  return {
    cookie: parts.join('; '),
    xsrf: decodedXsrf
  };
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'hstream_popular');
  var order = catalogId === 'hstream_latest' ? 'recently-uploaded' : 'view-count';

  var page = q.pageToken ? parseInt(String(q.pageToken), 10) : 0;
  if (!page || isNaN(page)) {
    var skip = Number(q.skip || extra.skip || 0);
    page = skip > 0 ? Math.floor(skip / 24) + 1 : Number(q.page || 1);
  }
  if (!page || page < 1) page = 1;

  var url = BASE + '/search?order=' + encodeURIComponent(order) + '&page=' + page;
  if (search) url += '&search=' + encodeURIComponent(search);
  if (genre) url += '&tags%5B0%5D=' + encodeURIComponent(genreSlug(genre));

  var res = await http(url, { headers: { 'User-Agent': UA } });
  if (res.status !== 200 || !res.text) return { metas: [] };

  var $ = cheerio.load(res.text);
  var seen = {};
  var metas = [];

  $('div.group > a[href*="/hentai/"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    var slug = normalizeSeriesSlug(href);
    if (!slug || seen[slug]) return;
    seen[slug] = true;

    var img = $(el).find('img').first();
    var rawTitle = img.attr('alt') || $(el).text() || slug.replace(/-/g, ' ');
    var title = cleanTitle(rawTitle);
    var ep = extractEpisodeNum(href);
    var src = img.attr('src') || img.attr('data-src') || '';
    if (isPlaceholderImg(src)) src = '';
    var poster = src
      ? absUrl(src)
      : BASE + '/images/hentai/' + slug + '/cover-ep-' + ep + '.webp';
    var background = /gallery-ep-/.test(poster)
      ? poster.replace(/-thumbnail(?=\.\w+(?:[?#].*)?$)/i, '')
      : poster;

    metas.push({
      id: slug,
      type: 'series',
      name: title,
      poster: poster,
      background: background,
      posterShape: 'poster'
    });
  });

  var hasNext = $('span[aria-current]').next('a').length > 0 || $('a[rel="next"]').length > 0;
  return {
    metas: metas,
    nextPageToken: hasNext ? String(page + 1) : undefined
  };
}

async function getMeta(args) {
  var q = args || {};
  var rawId = String(q.id || '').replace(/^\/?hentai\//i, '').trim();
  if (!rawId) return { meta: null };
  var slug = rawId.split(':')[0];
  var pageUrl = BASE + '/hentai/' + slug;

  var res = await http(pageUrl, { headers: { 'User-Agent': UA } });
  if (res.status !== 200 || !res.text) return { meta: null };

  var $ = cheerio.load(res.text);
  var rawTitle = $('h1').first().text() || slug.replace(/-/g, ' ');
  var name = cleanTitle(rawTitle) || rawTitle.trim();

  var desc =
    $('p.leading-relaxed').first().text().trim() ||
    $('p.leading-tight').first().text().trim() ||
    $('meta[name="twitter:description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    '';

  var coverSrc = '';
  $('img[src*="/cover-ep-"]').each(function (_, el) {
    var s = $(el).attr('src') || '';
    if (!isPlaceholderImg(s)) {
      coverSrc = s;
      return false;
    }
  });
  if (!coverSrc) {
    $('img[src*="/images/hentai/"]').each(function (_, el) {
      var s = $(el).attr('src') || '';
      if (!isPlaceholderImg(s)) {
        coverSrc = s;
        return false;
      }
    });
  }

  var bgSrc =
    $('meta[property="og:image"]').attr('content') ||
    $('meta[property="og:image:secure_url"]').attr('content') ||
    $('meta[name="twitter:image"]').attr('content') ||
    '';
  if (isPlaceholderImg(bgSrc)) bgSrc = '';
  if (!bgSrc) {
    $('img[src*="/gallery-ep-"]').each(function (_, el) {
      var s = $(el).attr('src') || '';
      if (!isPlaceholderImg(s)) {
        bgSrc = s.replace(/-thumbnail(?=\.\w+(?:[?#].*)?$)/i, '');
        return false;
      }
    });
  }

  var poster = absUrl(coverSrc || bgSrc);
  var background = absUrl(bgSrc || coverSrc);

  var genres = [];
  var genreSeen = {};
  $('a[href*="/search?tags"], ul.list-none > li > a').each(function (_, el) {
    var g = $(el).text().trim();
    if (g && !genreSeen[g]) {
      genreSeen[g] = true;
      genres.push(g);
    }
  });

  var epMap = {};
  $('a[href*="/hentai/' + slug + '-"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    var ep = extractEpisodeNum(href);
    if (!epMap[ep]) {
      var epImg = $(el).find('img').first().attr('src') || '';
      if (isPlaceholderImg(epImg)) epImg = '';
      epMap[ep] = {
        id: slug + ':' + ep,
        title: 'Episode ' + ep,
        season: 1,
        episode: ep,
        thumbnail: epImg ? absUrl(epImg) : (background || poster)
      };
    }
  });

  var videos = Object.keys(epMap)
    .map(function (k) {
      return epMap[k];
    })
    .sort(function (a, b) {
      return a.episode - b.episode;
    });

  if (videos.length === 0) {
    videos.push({
      id: slug + ':1',
      title: 'Episode 1',
      season: 1,
      episode: 1,
      thumbnail: background || poster
    });
  }

  return {
    meta: {
      id: slug,
      type: 'series',
      name: name,
      poster: poster,
      background: background,
      description: desc.trim(),
      genres: genres,
      videos: videos
    }
  };
}

async function resolveEpisodeStreams(epUrl) {
  var pageRes = await http(epUrl, { headers: { 'User-Agent': UA } });
  if (pageRes.status !== 200 || !pageRes.text) return [];

  var auth = buildCookieHeader(pageRes.headers['set-cookie']);
  if (!auth.xsrf) return [];

  var $ = cheerio.load(pageRes.text);
  var eId = $('input#e_id').attr('value') || '';
  if (!eId) {
    var m = pageRes.text.match(/id=["']e_id["'][^>]*value=["']([^"']+)["']/i);
    eId = m ? m[1] : '';
  }
  if (!eId) return [];

  var apiRes = await http(BASE + '/player/api', {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      Referer: pageRes.url || epUrl,
      Origin: BASE,
      'X-Requested-With': 'XMLHttpRequest',
      'X-XSRF-TOKEN': auth.xsrf,
      Cookie: auth.cookie
    },
    body: JSON.stringify({ episode_id: String(eId) })
  });

  if (apiRes.status !== 200 || !apiRes.text) return [];
  var data;
  try {
    data = JSON.parse(apiRes.text);
  } catch (_) {
    return [];
  }

  var streamPath = data && data.stream_url ? String(data.stream_url).replace(/^\/+|\/+$/g, '') : '';
  if (!streamPath) return [];

  var domains = [];
  if (Array.isArray(data.stream_domains)) {
    for (var i = 0; i < data.stream_domains.length; i++) {
      if (data.stream_domains[i]) domains.push(String(data.stream_domains[i]).replace(/\/+$/, ''));
    }
  }
  if (Array.isArray(data.asia_stream_domains)) {
    for (var j = 0; j < data.asia_stream_domains.length; j++) {
      var d = String(data.asia_stream_domains[j] || '').replace(/\/+$/, '');
      if (d && domains.indexOf(d) === -1) domains.push(d);
    }
  }
  if (domains.length === 0) return [];

  var primary = domains[0];
  var baseStream = primary + '/' + streamPath;
  var reqHeaders = { Referer: BASE + '/', Origin: BASE };
  var has2160i = Number(data.interpolated_uhd || 0) === 1;
  var has1080i = Number(data.interpolated || 0) === 1;
  var legacy = Number(data.legacy || 0) !== 0;

  function buildSubs(streamRoot) {
    var list = [
      {
        url: streamRoot + '/eng.ass',
        lang: 'en',
        format: 'ass',
        label: 'English',
        headers: reqHeaders
      }
    ];
    if (data.extra_subtitles && typeof data.extra_subtitles === 'object') {
      var codes = Object.keys(data.extra_subtitles);
      for (var sIdx = 0; sIdx < codes.length; sIdx++) {
        var code = codes[sIdx];
        if (!code || code === 'en') continue;
        list.push({
          url: streamRoot + '/autotrans/' + code + '.ass',
          lang: code,
          format: 'ass',
          label: String(data.extra_subtitles[code] || code) + ' (Auto)',
          headers: reqHeaders
        });
      }
    }
    return list;
  }

  var subs = buildSubs(baseStream);
  var thumbs = baseStream + '/thumbs.vtt';
  var out = [];
  if (legacy) {
    out.push({
      name: 'HStream',
      title: 'HStream 720p MP4 (H.264)',
      url: baseStream + '/x264.720p.mp4',
      type: 'mp4',
      quality: '720p',
      headers: reqHeaders,
      subtitles: subs
    });
    var legacyRes = ['2160', '1080'];
    for (var k = 0; k < legacyRes.length; k++) {
      out.push({
        name: 'HStream',
        title: 'HStream ' + legacyRes[k] + 'p AV1 WebM',
        url: baseStream + '/av1.' + legacyRes[k] + '.webm',
        type: 'mp4',
        quality: legacyRes[k] + 'p',
        headers: reqHeaders,
        subtitles: subs
      });
    }
    return out;
  }

  // Non-legacy HStream episodes always host 2160p/1080p (AV1) and 720p (H.264) DASH,
  // plus optional 48fps interpolated streams under 1080i/2160i.
  out.push({
    name: 'HStream',
    title: 'HStream 4K UHD (2160p AV1)',
    url: baseStream + '/2160/manifest.mpd',
    type: 'dash',
    quality: '2160p',
    headers: reqHeaders,
    subtitles: subs,
    thumbsVtt: thumbs
  });
  if (has2160i) {
    out.push({
      name: 'HStream 48fps',
      title: 'HStream 4K UHD 48fps (Interpolated AV1)',
      url: baseStream + '/2160i/manifest.mpd',
      type: 'dash',
      quality: '2160p',
      headers: reqHeaders,
      subtitles: subs,
      thumbsVtt: thumbs
    });
  }
  out.push({
    name: 'HStream',
    title: 'HStream 1080p (AV1)',
    url: baseStream + '/1080/manifest.mpd',
    type: 'dash',
    quality: '1080p',
    headers: reqHeaders,
    subtitles: subs,
    thumbsVtt: thumbs
  });
  if (has1080i) {
    out.push({
      name: 'HStream 48fps',
      title: 'HStream 1080p 48fps (Interpolated AV1)',
      url: baseStream + '/1080i/manifest.mpd',
      type: 'dash',
      quality: '1080p',
      headers: reqHeaders,
      subtitles: subs,
      thumbsVtt: thumbs
    });
  }
  out.push({
    name: 'HStream',
    title: 'HStream 720p (H.264 DASH)',
    url: baseStream + '/720/manifest.mpd',
    type: 'dash',
    quality: '720p',
    headers: reqHeaders,
    subtitles: subs,
    thumbsVtt: thumbs
  });

  // Direct H.264 MP4 (lightest CPU load, universally supported).
  out.push({
    name: 'HStream MP4',
    title: 'HStream 720p MP4 (H.264 Direct)',
    url: baseStream + '/x264.720p.mp4',
    type: 'mp4',
    quality: '720p',
    headers: reqHeaders,
    subtitles: subs,
    thumbsVtt: thumbs
  });

  if (domains.length > 1) {
    var backup = domains[1] + '/' + streamPath;
    out.push({
      name: 'HStream Mirror',
      title: 'HStream 1080p DASH Mirror',
      url: backup + '/1080/manifest.mpd',
      type: 'dash',
      quality: '1080p',
      headers: reqHeaders,
      subtitles: buildSubs(backup),
      thumbsVtt: backup + '/thumbs.vtt'
    });
  }

  return out;
}

async function getStreams(id, mediaType, season, episode) {
  var raw = String(id || '').trim();
  if (!raw || /^\d+$/.test(raw) || /^tt\d+$/i.test(raw)) {
    return [];
  }

  var slug = raw.replace(/^\/?hentai\//i, '');
  var ep = episode != null ? parseInt(String(episode), 10) : NaN;
  if (slug.indexOf(':') > 0) {
    var parts = slug.split(':');
    slug = parts[0];
    if (isNaN(ep)) ep = parseInt(parts[parts.length - 1], 10);
  }
  if (!slug) return [];
  if (isNaN(ep) || ep < 1) ep = 1;

  var epUrl = BASE + '/hentai/' + slug + '-' + ep;
  var streams = await resolveEpisodeStreams(epUrl);
  if (streams.length === 0) {
    streams = await resolveEpisodeStreams(BASE + '/hentai/' + slug);
  }
  return streams;
}

module.exports = {
  getCatalog: getCatalog,
  getMeta: getMeta,
  getStreams: getStreams
};
