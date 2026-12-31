// RoughPorn scraper extension for VyseTV (https://roughporn.me)
// Ported from Tadami/Aniyomi RoughPornMe source (JSON-LD contentUrl + MP4 fallback)

var cheerio = require('cheerio');

var BASE = 'https://roughporn.me';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var catalogId = String(q.catalogId || q.id || 'roughpornme_popular');
    var sort = catalogId === 'roughpornme_latest' ? 'latest' : 'popular';
    var page = Number(q.page || 0) || 1;
    var url = search
      ? BASE + '/en/search/' + page + '/?q=' + encodeURIComponent(search).replace(/%20/g, '+')
      : BASE + '/en/category/112853074/Brazil/' + sort + '/' + page + '/';
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = [];
    var seen = {};
    $('div.thumbs-container > div.thumb:has(a[href*="/video/"])').each(function (_, el) {
      var a = $(el).find('a[href*="/video/"]').first();
      var href = a.attr('href') || '';
      if (!href) return;
      var id = href.replace(/^https?:\/\/[^/]+/i, '');
      if (id.charAt(0) !== '/') id = '/' + id;
      if (seen[id]) return;
      seen[id] = true;
      var img = $(el).find('img').first();
      var title = ($(el).find('.info p').first().text() || img.attr('alt') || a.attr('title') || 'Video').trim();
      metas.push({ id: id, type: 'movie', name: title, poster: absUrl(img.attr('src') || img.attr('data-src') || ''), posterShape: 'landscape' });
    });
    return { metas: metas };
  } catch (e) {
    return { metas: [] };
  }
}

async function getMeta(args) {
  var id = String((args && args.id) || '').trim();
  if (!id) return { meta: null };
  var url = absUrl(id);
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var $ = cheerio.load(res.text);
  return {
    meta: {
      id: id,
      type: 'movie',
      name: ($('h1, .video-title, title').first().text() || 'Video').trim(),
      poster: absUrl($('meta[property="og:image"]').attr('content') || ''),
      description: ($('meta[name="description"]').attr('content') || '').trim(),
      videos: [{ id: id, title: 'Full Video', season: 1, episode: 1 }]
    }
  };
}

async function getStreams(id) {
  try {
    var url = absUrl(id);
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var m = res.text.match(/"contentUrl"\s*:\s*"([^"]+)"/) ||
            res.text.match(/<source[^>]+src=['"]([^'"]+\.mp4[^'"]*)['"]/i) ||
            res.text.match(/["'](https?:\/\/[^"'<>\s]+\.mp4[^"'<>\s]*)["']/i);
    if (!m) return [];
    var sUrl = m[1].replace(/\\\//g, '/');
    return [{ name: 'RoughPorn', title: 'RoughPorn MP4', quality: 'HD', url: sUrl, type: 'mp4', headers: { Referer: BASE + '/', 'User-Agent': UA } }];
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
