// haho.moe scraper extension for VyseTV (https://haho.moe)
// Ported from Tadami/Aniyomi HahoMoe source

var cheerio = require('cheerio');

var BASE = 'https://haho.moe';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var HDRS = { 'User-Agent': UA, Referer: BASE + '/', Cookie: 'loop-view=thumb' };

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s || s.indexOf('data:') === 0) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function animeSlug(idOrUrl) {
  var m = String(idOrUrl || '').match(/\/anime\/([^/?#]+)/i);
  if (m) return m[1];
  return String(idOrUrl || '').replace(/^\/+|\/+$/g, '').split('?')[0];
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var catalogId = String(q.catalogId || q.id || 'hahomoe_popular');
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 24) + 1 : 1);
    if (page < 1) page = 1;

    var sort = catalogId === 'hahomoe_latest' ? 'rel-d' : 'vdy-d';
    var url = BASE + '/anime?page=' + page + '&s=' + sort;
    var queryStr = '';
    if (search) queryStr += search;
    if (genre) queryStr += (queryStr ? ' ' : '') + 'genre:' + genre.toLowerCase();
    if (queryStr) url += '&q=' + encodeURIComponent(queryStr);

    var res = await http(url, { headers: HDRS, timeout: 19000 });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = [];
    var seen = {};
    $('ul.anime-loop.loop > li > a').each(function (_, el) {
      var href = $(el).attr('href') || '';
      var slug = animeSlug(href);
      if (!slug || seen[slug]) return;
      seen[slug] = true;
      var title = ($(el).find('div.label > span, div span.thumb-title').first().text() || slug).trim();
      var img = $(el).find('img').first();
      metas.push({
        id: slug,
        type: 'series',
        name: title,
        poster: absUrl(img.attr('src') || img.attr('data-src') || ''),
        posterShape: 'poster'
      });
    });
    return { metas: metas };
  } catch (e) {
    return { metas: [] };
  }
}

async function getMeta(args) {
  try {
    var slug = animeSlug((args && args.id) || '');
    if (!slug) return { meta: null };
    var res = await http(BASE + '/anime/' + encodeURIComponent(slug) + '?s=srt-d', { headers: HDRS, timeout: 19000 });
    if (res.status !== 200 || !res.text) return { meta: null };
    var $ = cheerio.load(res.text);
    var title = ($('li.breadcrumb-item.active').first().text() || $('h1').first().text() || slug).trim();
    var poster = absUrl($('img.cover-image.img-thumbnail').first().attr('src') || $('meta[property="og:image"]').attr('content') || '');
    var desc = $('div.card-body').first().text().trim();
    var genres = [];
    $('li.genre span.value, div.genre-tree ul > li > a').each(function (_, el) {
      var t = $(el).text().trim();
      if (t && genres.indexOf(t) < 0) genres.push(t);
    });
    var videos = [];
    $('ul.episode-loop > li > a').each(function (_, el) {
      var href = $(el).attr('href') || '';
      var epM = href.match(/\/anime\/([^/?#]+\/[^/?#]+)/i);
      var epId = epM ? epM[1] : href.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+/, '');
      if (!epId) return;
      var numStr = $(el).find('div.episode-number, div.episode-slug').first().text().trim() || 'Episode 1';
      var epNum = parseFloat(numStr.replace(/^Episode\s*/i, '')) || (videos.length + 1);
      var epTitle = $(el).find('div.episode-label, div.episode-title').first().text().trim();
      if (epTitle && epTitle.toLowerCase() === 'no title') epTitle = '';
      videos.push({
        id: epId,
        title: epTitle ? numStr + ': ' + epTitle : numStr,
        season: 1,
        episode: epNum
      });
    });
    videos.sort(function (a, b) { return a.episode - b.episode; });
    return {
      meta: {
        id: slug,
        type: 'series',
        name: title,
        poster: poster,
        description: desc,
        genres: genres,
        videos: videos
      }
    };
  } catch (e) {
    return { meta: null };
  }
}

async function getStreams(id) {
  try {
    var clean = String(id || '').replace(/^\/+|\/+$/g, '');
    if (!clean) return [];
    var epUrl = clean.indexOf('anime/') === 0 ? BASE + '/' + clean : BASE + '/anime/' + clean;
    var res = await http(epUrl, { headers: HDRS, timeout: 19000 });
    if (res.status !== 200 || !res.text) return [];
    var $ = cheerio.load(res.text);
    var iframe = $('iframe').first().attr('src') || '';
    if (!iframe) return [];
    var iframeUrl = absUrl(iframe);
    var ir = await http(iframeUrl, { headers: { 'User-Agent': UA, Referer: epUrl }, timeout: 19000 });
    if (ir.status !== 200 || !ir.text) return [];
    var $i = cheerio.load(ir.text);
    var streams = [];
    $i('source').each(function (_, el) {
      var src = absUrl($i(el).attr('src') || '');
      if (!src) return;
      var q = ($i(el).attr('title') || $i(el).attr('size') || '720p').trim();
      streams.push({
        name: 'haho.moe',
        title: 'haho.moe ' + q,
        quality: q,
        url: src,
        type: src.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4',
        headers: { Referer: iframeUrl, 'User-Agent': UA }
      });
    });
    return streams;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
