// Hentai Haven scraper extension for VyseTV (https://hentaihaven.com)
// Recreated from Tadami/Aniyomi HentaiHaven source:
// - WordPress catalog & genre browsing + search
// - Multi-episode resolution (/video/<slug>/episode-N) and standalone video fallback
// - player.php x-secure-token (ROT13 + Base64 x3) -> api.php AJAX -> Octopus HLS/MP4 streams

var cheerio = require('cheerio');

var BASE = 'https://hentaihaven.com';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u, base) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s || s.indexOf('data:') === 0) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  var root = base || BASE;
  return root + (s.charAt(0) === '/' ? s : '/' + s);
}

function seriesSlug(href) {
  var m = String(href || '').match(/\/video\/([^/?#]+)/i);
  if (m) return m[1].replace(/^\/+|\/+$/g, '');
  return String(href || '')
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/+|\/+$/g, '');
}

function genreSlug(g) {
  return String(g || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function rot13(str) {
  return String(str || '').replace(/[a-zA-Z]/g, function (c) {
    var base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

function b64DecodeLatin1(str) {
  var clean = String(str || '').replace(/\s+/g, '');
  while (clean.length % 4) clean += '=';
  return atob(clean);
}

function utf8FromLatin1(latin1) {
  try {
    return decodeURIComponent(
      Array.prototype.map
        .call(latin1, function (c) {
          return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
        })
        .join('')
    );
  } catch (_) {
    return latin1;
  }
}

function decodeToken(token) {
  try {
    var clean = String(token || '').replace(/^sha512-/i, '');
    var step1 = b64DecodeLatin1(rot13(clean));
    var step2 = b64DecodeLatin1(rot13(step1));
    var step3 = b64DecodeLatin1(rot13(step2));
    return JSON.parse(utf8FromLatin1(step3));
  } catch (e) {
    return null;
  }
}

function parseEpisodeNum(href, text) {
  var m = String(href || '').match(/episode-(\d+)/i) || String(text || '').match(/episode\s*(\d+)/i);
  return m ? parseInt(m[1], 10) : 1;
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 20) + 1 : 1);
    if (!page || page < 1) page = 1;

    var url;
    if (search) {
      url = BASE + '/page/' + page + '/?s=' + encodeURIComponent(search);
    } else if (genre) {
      url = BASE + '/genre/' + encodeURIComponent(genreSlug(genre)) + '/page/' + page + '/';
    } else {
      url = BASE + '/page/' + page + '/';
    }

    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };

    var $ = cheerio.load(res.text);
    var seen = {};
    var metas = [];

    $('div.item, div.c-tabs-item__content, div.page-item-detail, div.col-6.col-md-3').each(function (_, el) {
      var a = $(el).find('a[href*="/video/"]').first();
      if (!a.length) a = $(el).find('a').first();
      var href = a.attr('href') || '';
      var slug = seriesSlug(href);
      if (!slug || seen[slug]) return;
      seen[slug] = true;

      var title = (
        $(el).find('h3 a, .post-title a, a[title]').first().text() ||
        a.attr('title') ||
        a.text() ||
        slug.replace(/-/g, ' ')
      ).trim();

      var img = $(el).find('img').first();
      var poster = absUrl(img.attr('data-src') || img.attr('data-lazy-src') || img.attr('src') || '');

      metas.push({
        id: slug,
        type: 'series',
        name: title,
        poster: poster,
        posterShape: 'poster'
      });
    });

    return { metas: metas };
  } catch (e) {
    console.log('[HentaiHaven] getCatalog error:', String(e && e.message ? e.message : e));
    return { metas: [] };
  }
}

async function getMeta(args) {
  try {
    var q = args || {};
    var slug = seriesSlug(q.id || '');
    if (!slug) return { meta: null };
    var seriesUrl = BASE + '/video/' + slug + '/';

    var res = await http(seriesUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { meta: null };

    var $ = cheerio.load(res.text);
    var title = ($('h1, .post-title h1, .entry-title').first().text() || slug.replace(/-/g, ' ')).trim();
    var imgEl = $('.summary_image img, .c-poster img').first();
    var poster = absUrl(
      imgEl.attr('data-src') ||
        imgEl.attr('src') ||
        $('meta[property="og:image"]').attr('content') ||
        ''
    );
    var desc = (
      $('.description-summary, .manga-excerpt, .entry-content').first().text() ||
      $('meta[property="og:description"]').attr('content') ||
      ''
    ).trim();

    var genres = [];
    $('.genres-content a, .tag-links a, a[href*="/genre/"]').each(function (_, el) {
      var g = $(el).text().trim();
      if (g && genres.indexOf(g) < 0) genres.push(g);
    });

    var seenEp = {};
    var videos = [];
    $('a[href*="/episode-"]').each(function (_, el) {
      var href = absUrl($(el).attr('href') || '');
      if (!href || seenEp[href]) return;
      seenEp[href] = true;
      var num = parseEpisodeNum(href, $(el).text());
      videos.push({
        id: slug + ':ep:' + num,
        title: 'Episode ' + num,
        episode: num,
        season: 1
      });
    });

    videos.sort(function (a, b) {
      return a.episode - b.episode;
    });
    if (!videos.length) {
      videos.push({ id: slug + ':ep:0', title: 'Episode 1', episode: 1, season: 1 });
    }

    return {
      meta: {
        id: slug,
        type: 'series',
        name: title,
        poster: poster,
        background: poster,
        description: desc,
        genres: genres,
        videos: videos
      }
    };
  } catch (e) {
    console.log('[HentaiHaven] getMeta error:', String(e && e.message ? e.message : e));
    return { meta: null };
  }
}

async function resolveEpisodePage(epUrl) {
  var epRes = await http(epUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (epRes.status !== 200 || !epRes.text) return [];
  var $ = cheerio.load(epRes.text);
  var iframeSrc = $('iframe[src*="player.php"]').first().attr('src') || '';
  if (!iframeSrc) return [];

  var playerUrl = absUrl(iframeSrc);
  var playerRes = await http(playerUrl, { headers: { 'User-Agent': UA, Referer: epUrl } });
  if (playerRes.status !== 200 || !playerRes.text) return [];

  var m = playerRes.text.match(/name=["']x-secure-token["']\s+content=["']([^"']+)["']/i);
  if (!m) return [];

  var cfg = decodeToken(m[1]);
  if (!cfg || !cfg.uri || !cfg.en || !cfg.iv) return [];

  var apiBase = absUrl(cfg.uri);
  var apiUrl = apiBase.replace(/\/+$/, '') + '/api.php';
  var formBody =
    'action=zarat_get_data_player_ajax&a=' +
    encodeURIComponent(cfg.en) +
    '&b=' +
    encodeURIComponent(cfg.iv);

  var apiRes = await http(apiUrl, {
    method: 'POST',
    headers: {
      'User-Agent': UA,
      Referer: epUrl,
      Origin: BASE,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: formBody
  });
  if (apiRes.status !== 200 || !apiRes.text) return [];

  var parsed = JSON.parse(apiRes.text);
  var sources = parsed && parsed.data && Array.isArray(parsed.data.sources) ? parsed.data.sources : [];
  var streamHeaders = {
    'User-Agent': UA,
    Referer: BASE + '/',
    Origin: BASE
  };

  return sources
    .filter(function (s) {
      return s && s.src;
    })
    .map(function (s) {
      var u = String(s.src);
      var isHls = u.indexOf('.m3u8') >= 0 || (s.type && s.type.indexOf('mpegURL') >= 0);
      var label = s.label || (isHls ? 'Auto' : 'Direct MP4');
      return {
        name: 'Hentai Haven',
        title: 'Hentai Haven — ' + label,
        url: u,
        type: isHls ? 'hls' : 'mp4',
        quality: label,
        headers: streamHeaders
      };
    });
}

async function getStreams(id, mediaType, season, episode) {
  try {
    var raw = typeof id === 'object' && id !== null ? id.ownId || id.id : id;
    var s = String(raw || '').trim();
    if (!s || /^\d+$/.test(s) || /^tt\d+$/i.test(s)) return [];

    var slug = s;
    var ep = episode != null ? parseInt(String(episode), 10) : NaN;
    var marker = s.indexOf(':ep:');
    if (marker > 0) {
      slug = s.slice(0, marker);
      ep = parseInt(s.slice(marker + 4), 10);
    }
    slug = seriesSlug(slug);
    if (!slug) return [];

    if (!isNaN(ep) && ep > 0) {
      var out = await resolveEpisodePage(BASE + '/video/' + slug + '/episode-' + ep);
      if (out.length) return out;
    }
    return await resolveEpisodePage(BASE + '/video/' + slug + '/');
  } catch (e) {
    console.log('[HentaiHaven] getStreams error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
