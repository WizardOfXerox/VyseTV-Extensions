// Pornhub scraper extension for VyseTV (https://www.pornhub.com)
// Recreated from Tadami/Aniyomi Pornhub source:
// - Most Viewed, Top Rated, Most Recent catalogs, search, and category browsing
// - Balanced JSON extraction for mediaDefinitions (HLS + direct/remote MP4)

var cheerio = require('cheerio');

var BASE = 'https://www.pornhub.com';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var COOKIE = 'age_verified=1; accessAgeDisclaimerPH=1; accessAgeDisclaimerUK=1; accessPH=1';

function hdrs(referer) {
  return {
    'User-Agent': UA,
    Cookie: COOKIE,
    Referer: referer || BASE + '/',
    Origin: BASE
  };
}

function viewkeyOf(idOrUrl) {
  var s = String(idOrUrl || '').trim();
  if (!s) return '';
  var m = s.match(/viewkey=([a-zA-Z0-9_-]+)/i);
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{6,32}$/.test(s) ? s : '';
}

function categorySlug(g) {
  return String(g || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractBalancedArray(src, keyMarker) {
  var idx = src.indexOf(keyMarker);
  if (idx < 0) return null;
  var start = src.indexOf('[', idx + keyMarker.length);
  if (start < 0) return null;
  var depth = 0;
  var inStr = false;
  var esc = false;
  for (var i = start; i < src.length; i++) {
    var ch = src.charAt(i);
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === '\\') {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
    } else if (ch === '[') {
      depth++;
    } else if (ch === ']') {
      depth--;
      if (depth === 0) {
        return src.slice(start, i + 1);
      }
    }
  }
  return null;
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var catalogId = String(q.catalogId || q.id || 'pornhub_popular');
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 24) + 1 : 1);
    if (!page || page < 1) page = 1;

    var order = catalogId === 'pornhub_latest' ? 'mr' : catalogId === 'pornhub_top' ? 'tr' : 'mv';
    var url;
    if (search) {
      url = BASE + '/video/search?search=' + encodeURIComponent(search) + '&o=' + order + (page > 1 ? '&page=' + page : '');
    } else if (genre) {
      url = BASE + '/categories/' + encodeURIComponent(categorySlug(genre)) + '?o=' + order + (page > 1 ? '&page=' + page : '');
    } else {
      url = BASE + '/video?o=' + order + (page > 1 ? '&page=' + page : '');
    }

    var res = await http(url, { headers: hdrs() });
    if (res.status !== 200 || !res.text) return { metas: [] };

    var $ = cheerio.load(res.text);
    var seen = {};
    var metas = [];

    $('ul.videos li.pcVideoListItem, li.pcVideoListItem, div.videoBox').each(function (_, el) {
      var a = $(el).find('div.phimage a, a[href*="/view_video.php"]').first();
      var href = a.attr('href') || '';
      var vkey = viewkeyOf(href) || viewkeyOf($(el).attr('data-video-vkey') || '');
      if (!vkey || seen[vkey]) return;
      seen[vkey] = true;

      var title = (
        a.attr('title') ||
        $(el).find('span.title a').first().text() ||
        $(el).find('span.title').first().text() ||
        'Video ' + vkey
      ).trim();

      var img = $(el).find('img').first();
      var poster =
        img.attr('data-mediumthumb') ||
        img.attr('data-image') ||
        img.attr('data-thumb_url') ||
        img.attr('data-src') ||
        img.attr('src') ||
        '';
      if (poster.indexOf('blank.gif') >= 0 || poster.indexOf('placeholder') >= 0) poster = '';
      if (!poster) {
        var dp = img.attr('data-path') || $(el).find('[data-path]').first().attr('data-path') || '';
        if (dp) poster = dp.replace('{index}', '1');
      }
      if (poster && poster.indexOf('//') === 0) poster = 'https:' + poster;

      metas.push({
        id: vkey,
        type: 'movie',
        name: title,
        poster: poster,
        posterShape: 'landscape'
      });
    });

    return { metas: metas };
  } catch (e) {
    console.log('[Pornhub] getCatalog error:', String(e && e.message ? e.message : e));
    return { metas: [] };
  }
}

async function getMeta(args) {
  try {
    var q = args || {};
    var vkey = viewkeyOf(q.id || '');
    if (!vkey) return { meta: null };
    var pageUrl = BASE + '/view_video.php?viewkey=' + encodeURIComponent(vkey);

    var res = await http(pageUrl, { headers: hdrs() });
    if (res.status !== 200 || !res.text) return { meta: null };

    var $ = cheerio.load(res.text);
    var title = (
      $('h1.title span.inlineFree').first().text() ||
      $('h1.title').first().text() ||
      $('meta[property="og:title"]').attr('content') ||
      vkey
    ).trim();
    var poster =
      $('meta[property="og:image"]').attr('content') ||
      $('img#videoElementPoster').attr('src') ||
      '';
    var genres = [];
    $('.categoriesWrapper a, .tagsWrapper a').each(function (_, el) {
      var g = $(el).text().trim();
      if (g && genres.indexOf(g) < 0) genres.push(g);
    });

    return {
      meta: {
        id: vkey,
        type: 'movie',
        name: title,
        poster: poster,
        background: poster,
        description: ($('.userInfo a.bolded').first().text() || '').trim(),
        genres: genres.slice(0, 12),
        videos: [{ id: vkey, title: title, episode: 1, season: 1 }]
      }
    };
  } catch (e) {
    console.log('[Pornhub] getMeta error:', String(e && e.message ? e.message : e));
    return { meta: null };
  }
}

async function getStreams(id) {
  try {
    var raw = typeof id === 'object' && id !== null ? id.ownId || id.id : id;
    var vkey = viewkeyOf(raw);
    if (!vkey || /^\d+$/.test(vkey) || /^tt\d+$/i.test(vkey)) return [];

    var pageUrl = BASE + '/view_video.php?viewkey=' + encodeURIComponent(vkey);
    var res = await http(pageUrl, { headers: hdrs() });
    if (res.status !== 200 || !res.text) return [];

    var rawArr = extractBalancedArray(res.text, '"mediaDefinitions"');
    if (!rawArr) return [];

    var defs = JSON.parse(rawArr);
    var out = [];
    var seen = {};
    var streamHeaders = hdrs(pageUrl);

    for (var i = 0; i < defs.length; i++) {
      var item = defs[i];
      if (!item || !item.videoUrl) continue;
      var fmt = String(item.format || '').toLowerCase();
      var vUrl = String(item.videoUrl).replace(/\\\//g, '/');

      if (fmt === 'mp4' && item.remote === true) {
        try {
          var rRes = await http(vUrl, { headers: streamHeaders });
          if (rRes.status === 200 && rRes.text) {
            var remoteDefs = JSON.parse(rRes.text);
            if (Array.isArray(remoteDefs)) {
              for (var k = 0; k < remoteDefs.length; k++) {
                var rd = remoteDefs[k];
                if (!rd || !rd.videoUrl) continue;
                var ru = String(rd.videoUrl).replace(/\\\//g, '/');
                if (seen[ru]) continue;
                seen[ru] = true;
                var rq = rd.quality ? String(rd.quality) + 'p' : 'MP4';
                out.push({
                  name: 'Pornhub',
                  title: 'Pornhub ' + rq + ' MP4',
                  url: ru,
                  type: 'mp4',
                  quality: rq,
                  headers: streamHeaders
                });
              }
            }
          }
        } catch (_) {}
        continue;
      }

      if (seen[vUrl]) continue;
      seen[vUrl] = true;
      var qLabel = '';
      if (Array.isArray(item.quality) && item.quality.length) {
        qLabel = Math.max.apply(null, item.quality.map(Number).filter(Boolean)) + 'p';
      } else if (item.height) {
        qLabel = String(item.height) + 'p';
      } else if (item.quality) {
        qLabel = String(item.quality) + 'p';
      } else {
        qLabel = fmt === 'hls' ? 'HLS' : 'MP4';
      }

      out.push({
        name: 'Pornhub',
        title: 'Pornhub ' + qLabel + (fmt === 'hls' ? ' HLS' : ' MP4'),
        url: vUrl,
        type: fmt === 'hls' ? 'hls' : 'mp4',
        quality: qLabel,
        headers: streamHeaders
      });
    }

    return out;
  } catch (e) {
    console.log('[Pornhub] getStreams error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
