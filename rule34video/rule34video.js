// Rule34Video (18+) scraper extension for VyseTV (https://rule34video.com)
// Supports getCatalog (Latest, Top Rated, Search), getMeta, and direct 1080p/720p/480p/360p MP4 streams.

var cheerio = require('cheerio');

var BASE = 'https://rule34video.com';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s || s.indexOf('data:') === 0) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function encodeId(href) {
  var m = String(href || '').match(/\/video\/(\d+)\/([^/?#]*)/i);
  return m ? m[1] + (m[2] ? '~' + m[2] : '') : '';
}

function decodePath(id) {
  var s = String(id || '').replace(/^\/+|\/+$/g, '');
  var parts = s.split('~');
  return '/video/' + parts[0] + '/' + (parts[1] ? parts[1] + '/' : '');
}

async function fetchText(url) {
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 12000 });
  return res.status === 200 && res.text ? res.text : null;
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var catalogId = String(q.catalogId || q.id || 'rule34video_latest');
  var skip = Number(q.skip || extra.skip || 0);
  var page = Number(q.page || 0) || (skip > 0 ? Math.floor(skip / 24) + 1 : 1);
  if (page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + '/search/' + encodeURIComponent(search).replace(/%20/g, '-') + '/' + (page > 1 ? page + '/' : '');
  } else if (catalogId === 'rule34video_top') {
    url = BASE + '/top-rated/' + (page > 1 ? page + '/' : '');
  } else {
    url = BASE + '/latest-updates/' + (page > 1 ? page + '/' : '');
  }

  var html = await fetchText(url);
  if (!html) return { metas: [] };

  var $ = cheerio.load(html);
  var seen = {};
  var metas = [];

  $('.item.thumb, .item, a[href*="/video/"]').each(function (_, el) {
    var a = $(el).is('a') ? $(el) : $(el).find('a[href*="/video/"]').first();
    var id = encodeId(a.attr('href') || '');
    if (!id || seen[id]) return;
    seen[id] = true;

    var img = $(el).find('img').first();
    var poster =
      absUrl(img.attr('data-original')) ||
      absUrl(img.attr('data-src')) ||
      absUrl(img.attr('data-rd-src')) ||
      absUrl(img.attr('data-rd-jpg')) ||
      absUrl(img.attr('src'));
    var title = (
      $(el).find('.thumb_title, .title').first().text() ||
      a.attr('title') ||
      img.attr('alt') ||
      id
    )
      .replace(/\s+/g, ' ')
      .trim();

    metas.push({
      id: id,
      type: 'movie',
      name: title,
      poster: poster,
      posterShape: 'landscape'
    });
  });

  return { metas: metas.slice(0, 40) };
}

function extractVideosFromHtml(html, referer) {
  var urls = {};
  var texts = {};
  var m;
  var urlRe = /video_(url|alt_url\d*)\s*:\s*'([^']+)'/g;
  while ((m = urlRe.exec(html)) !== null) {
    urls[m[1]] = m[2];
  }
  var txtRe = /video_(url|alt_url\d*)_text\s*:\s*'([^']+)'/g;
  while ((m = txtRe.exec(html)) !== null) {
    texts[m[1]] = m[2];
  }
  var out = [];
  var keys = Object.keys(urls);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    var u = urls[k];
    if (!u || u.indexOf('http') !== 0) continue;
    var label = texts[k] || 'HD';
    out.push({
      name: 'Rule34Video',
      title: label + ' MP4',
      url: u,
      type: 'mp4',
      quality: label,
      headers: { 'User-Agent': UA, Referer: referer }
    });
  }
  out.sort(function (a, b) {
    return (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0);
  });
  return out;
}

async function getMeta(args) {
  var id = String((args && args.id) || '').trim();
  if (!id) return { meta: null };
  var url = BASE + decodePath(id);
  var html = await fetchText(url);
  if (!html) return { meta: null };

  var $ = cheerio.load(html);
  var name = ($('h1').first().text() || $('meta[property="og:title"]').attr('content') || id).replace(/\s+/g, ' ').trim();
  var poster = absUrl($('meta[property="og:image"]').attr('content') || '');
  var desc = ($('meta[name="description"]').attr('content') || '').trim();
  return {
    meta: {
      id: id,
      type: 'movie',
      name: name,
      poster: poster,
      background: poster,
      description: desc
    }
  };
}

async function getStreams(idOrQuery) {
  try {
    var own =
      typeof idOrQuery === 'object' && idOrQuery !== null
        ? String(idOrQuery.ownId || idOrQuery.id || '').trim()
        : String(idOrQuery || '').trim();
    if (!own) return [];
    var url = BASE + decodePath(own);
    var html = await fetchText(url);
    return html ? extractVideosFromHtml(html, url) : [];
  } catch (e) {
    console.log('[Rule34Video] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
