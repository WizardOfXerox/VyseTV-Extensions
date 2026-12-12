// XVideos scraper extension for VyseTV (https://www.xvideos.com)
// Recreated from Tadami/Aniyomi Xvideos source:
// - Best (/best/<n>), New (/new/<n>), tag browse (/tags/<slug>/<n>), and search (/?k=<q>&p=<n>)
// - Extracts HLS + High/Low MP4 streams from html5player configuration

var cheerio = require('cheerio');

var BASE = 'https://www.xvideos.com';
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

function videoPath(idOrUrl) {
  var s = String(idOrUrl || '').trim();
  if (!s) return '';
  if (s.indexOf(BASE) === 0) s = s.slice(BASE.length);
  var m = s.match(/(\/video\.[^?#\s]+)/i);
  return m ? m[1] : '';
}

function tagSlug(g) {
  return String(g || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var catalogId = String(q.catalogId || q.id || 'xvideos_best');

    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 24) + 1 : 1);
    if (!page || page < 1) page = 1;
    var p0 = page - 1;

    var url;
    if (search) {
      url = BASE + '/?k=' + encodeURIComponent(search) + '&p=' + p0;
    } else if (genre) {
      url = BASE + '/tags/' + encodeURIComponent(tagSlug(genre)) + '/' + p0;
    } else if (catalogId === 'xvideos_new') {
      url = BASE + '/new/' + page;
    } else {
      url = BASE + '/best/' + p0;
    }

    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };

    var $ = cheerio.load(res.text);
    var seen = {};
    var metas = [];

    $('div.mozaique > div.thumb-block, div#content div.thumb-block').each(function (_, el) {
      var a = $(el).find('div.thumb-inside div.thumb a').first();
      if (!a.length) a = $(el).find('a[href*="/video."]').first();
      var path = videoPath(a.attr('href') || '');
      if (!path || seen[path]) return;
      seen[path] = true;

      var title = (
        $(el).find('div.thumb-under p.title a').first().attr('title') ||
        $(el).find('div.thumb-under p.title a').first().text() ||
        $(el).find('p.title').first().text() ||
        'Video'
      ).trim();

      var img = $(el).find('div.thumb-inside img, img').first();
      var poster =
        img.attr('data-src') ||
        img.attr('data-src-med') ||
        img.attr('src') ||
        '';
      if (poster.indexOf('blank.gif') >= 0) poster = '';
      poster = absUrl(poster);

      metas.push({
        id: path,
        type: 'movie',
        name: title,
        poster: poster,
        posterShape: 'landscape'
      });
    });

    return { metas: metas };
  } catch (e) {
    console.log('[XVideos] getCatalog error:', String(e && e.message ? e.message : e));
    return { metas: [] };
  }
}

async function getMeta(args) {
  try {
    var q = args || {};
    var path = videoPath(q.id || '');
    if (!path) return { meta: null };

    var res = await http(BASE + path, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { meta: null };

    var $ = cheerio.load(res.text);
    var title = (
      $('h2.page-title').first().text() ||
      $('meta[property="og:title"]').attr('content') ||
      'Video'
    ).trim();
    var poster = $('meta[property="og:image"]').attr('content') || '';
    var genres = [];
    $('div.video-tags-list a.btn').each(function (_, el) {
      var t = $(el).text().trim();
      if (t && t !== '+' && genres.indexOf(t) < 0) genres.push(t);
    });

    return {
      meta: {
        id: path,
        type: 'movie',
        name: title,
        poster: poster,
        background: poster,
        description: ($('p.metadata').first().text() || '').trim(),
        genres: genres.slice(0, 12),
        videos: [{ id: path, title: title, episode: 1, season: 1 }]
      }
    };
  } catch (e) {
    console.log('[XVideos] getMeta error:', String(e && e.message ? e.message : e));
    return { meta: null };
  }
}

async function getStreams(id) {
  try {
    var raw = typeof id === 'object' && id !== null ? id.ownId || id.id : id;
    var path = videoPath(raw);
    if (!path) return [];

    var pageUrl = BASE + path;
    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];

    var html = res.text;
    var hls = (html.match(/html5player\.setVideoHLS\(['"]([^'"]+)['"]\)/) || [])[1] || '';
    var high = (html.match(/html5player\.setVideoUrlHigh\(['"]([^'"]+)['"]\)/) || [])[1] || '';
    var low = (html.match(/html5player\.setVideoUrlLow\(['"]([^'"]+)['"]\)/) || [])[1] || '';

    var playHeaders = {
      'User-Agent': UA,
      Referer: pageUrl
    };

    var out = [];
    if (hls) {
      out.push({
        name: 'XVideos',
        title: 'XVideos HLS (Adaptive)',
        url: hls,
        type: 'hls',
        quality: 'HLS',
        headers: playHeaders
      });
    }
    if (high) {
      out.push({
        name: 'XVideos',
        title: 'XVideos High MP4',
        url: high,
        type: 'mp4',
        quality: 'High',
        headers: playHeaders
      });
    }
    if (low) {
      out.push({
        name: 'XVideos',
        title: 'XVideos Low MP4',
        url: low,
        type: 'mp4',
        quality: 'Low',
        headers: playHeaders
      });
    }
    return out;
  } catch (e) {
    console.log('[XVideos] getStreams error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
