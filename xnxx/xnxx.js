// XNXX (18+) scraper extension for VyseTV (https://www.xnxx.com)
// Supports getCatalog (Best, Hits, Search), getMeta, and direct HLS/MP4 streams.

var cheerio = require('cheerio');

var BASE = 'https://www.xnxx.com';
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
  var m = String(href || '').match(/\/(video-[a-z0-9]+)\/([^/?#]*)/i);
  return m ? m[1] + (m[2] ? '~' + m[2] : '') : '';
}

function decodePath(id) {
  var s = String(id || '').replace(/^\/+|\/+$/g, '');
  var parts = s.split('~');
  return '/' + parts[0] + '/' + (parts[1] || 'v');
}

async function fetchText(url) {
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 12000 });
  return res.status === 200 && res.text ? res.text : null;
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var catalogId = String(q.catalogId || q.id || 'xnxx_best');
  var skip = Number(q.skip || extra.skip || 0);
  var page = Number(q.page || 0) || (skip > 0 ? Math.floor(skip / 36) : 0);

  var url;
  if (search) {
    url = BASE + '/search/' + encodeURIComponent(search) + (page > 0 ? '/' + page : '');
  } else if (catalogId === 'xnxx_hits') {
    url = BASE + '/hits' + (page > 0 ? '/' + page : '');
  } else {
    url = BASE + '/best' + (page > 0 ? '/' + page : '');
  }

  var html = await fetchText(url);
  if (!html) return { metas: [] };

  var $ = cheerio.load(html);
  var seen = {};
  var metas = [];

  $('.thumb-block').each(function (_, el) {
    var a = $(el).find('a[href*="/video-"]').first();
    var id = encodeId(a.attr('href') || '');
    if (!id || seen[id]) return;
    seen[id] = true;

    var img = $(el).find('img').first();
    var poster = absUrl(img.attr('data-src') || img.attr('src') || '');
    var title = (
      $(el).find('.thumb-under a').first().attr('title') ||
      $(el).find('.thumb-under a').first().text() ||
      a.attr('title') ||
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

async function getMeta(args) {
  var id = String((args && args.id) || '').trim();
  if (!id) return { meta: null };
  var url = BASE + decodePath(id);
  var html = await fetchText(url);
  if (!html) return { meta: null };

  var $ = cheerio.load(html);
  var name = ($('meta[property="og:title"]').attr('content') || $('h1').first().text() || id).replace(/\s+/g, ' ').trim();
  var poster = absUrl($('meta[property="og:image"]').attr('content') || '');
  return {
    meta: {
      id: id,
      type: 'movie',
      name: name,
      poster: poster,
      background: poster,
      description: ''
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
    if (!html) return [];

    var out = [];
    var hls = html.match(/html5player\.setVideoHLS\('([^']+)'\)/);
    var high = html.match(/html5player\.setVideoUrlHigh\('([^']+)'\)/);
    var low = html.match(/html5player\.setVideoUrlLow\('([^']+)'\)/);
    if (hls && hls[1]) {
      out.push({
        name: 'XNXX HLS',
        title: 'HLS Adaptive',
        url: hls[1],
        type: 'hls',
        quality: 'Auto',
        headers: { 'User-Agent': UA, Referer: BASE + '/' }
      });
    }
    if (high && high[1]) {
      out.push({
        name: 'XNXX',
        title: 'High MP4',
        url: high[1],
        type: 'mp4',
        quality: 'HD',
        headers: { 'User-Agent': UA, Referer: BASE + '/' }
      });
    }
    if (low && low[1]) {
      out.push({
        name: 'XNXX',
        title: 'Low MP4',
        url: low[1],
        type: 'mp4',
        quality: 'SD',
        headers: { 'User-Agent': UA, Referer: BASE + '/' }
      });
    }
    return out;
  } catch (e) {
    console.log('[XNXX] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
