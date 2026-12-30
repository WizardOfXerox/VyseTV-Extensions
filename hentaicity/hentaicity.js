// HentaiCity scraper extension for VyseTV (https://www.hentaicity.com)
// Ported from Tadami/Aniyomi HentaiCity source

var cheerio = require('cheerio');

var BASE = 'https://www.hentaicity.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s || s.indexOf('data:') === 0) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var catalogId = String(q.catalogId || q.id || 'hentaicity_popular');
    var page = Number(q.page || 0) || 1;
    var pStr = page <= 1 ? '' : '-' + page;
    var url = search
      ? BASE + '/search/videos/' + encodeURIComponent(search) + '/' + page + '.html'
      : BASE + '/videos/straight/' + (catalogId === 'hentaicity_recent' ? 'all-recent' : 'all-popular') + pStr + '.html';
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = [];
    var seen = {};
    $('a[href*="/video/"]:has(img)').each(function (_, el) {
      var href = $(el).attr('href') || '';
      if (!href) return;
      var id = href.replace(/^https?:\/\/[^/]+/i, '');
      if (seen[id]) return;
      seen[id] = true;
      var img = $(el).find('img').first();
      var title = (img.attr('alt') || $(el).attr('title') || $(el).text() || '').replace(/\s+/g, ' ').trim();
      if (!title) return;
      metas.push({ id: id, type: 'movie', name: title, poster: absUrl(img.attr('data-src') || img.attr('src') || ''), posterShape: 'landscape' });
    });
    return { metas: metas };
  } catch (e) {
    return { metas: [] };
  }
}

async function getMeta(args) {
  var id = String((args && args.id) || '').trim();
  if (!id) return { meta: null };
  var url = /^https?:\/\//i.test(id) ? id : BASE + (id.charAt(0) === '/' ? id : '/' + id);
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var $ = cheerio.load(res.text);
  return {
    meta: {
      id: id,
      type: 'movie',
      name: ($('h1, .video-title, .title').first().text() || 'Video').trim(),
      poster: absUrl($('meta[property="og:image"]').attr('content') || $('video').attr('poster') || ''),
      description: ($('meta[property="og:description"]').attr('content') || '').trim(),
      videos: [{ id: id, title: 'Full Video', season: 1, episode: 1 }]
    }
  };
}

async function getStreams(id) {
  try {
    var path = String(id || '').trim();
    var url = /^https?:\/\//i.test(path) ? path : BASE + (path.charAt(0) === '/' ? path : '/' + path);
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var $ = cheerio.load(res.text);
    var streams = [];
    var seen = {};
    function add(u, label, type) {
      u = absUrl(u);
      if (!u || seen[u]) return;
      seen[u] = true;
      streams.push({ name: 'HentaiCity', title: label, quality: 'Auto', url: u, type: type || (u.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4'), headers: { Referer: BASE + '/', 'User-Agent': UA } });
    }
    $('source[src*=".m3u8"], source[src*=".mp4"]').each(function (_, el) {
      add($(el).attr('src'), 'HentaiCity ' + ($(el).attr('label') || $(el).attr('res') || 'Stream'));
    });
    var vsrc = $('video[src]').attr('src');
    if (vsrc) add(vsrc, 'HentaiCity MP4', 'mp4');
    var re = /(?:file|src|video_url|contentUrl)["']?\s*[:=]\s*["'](https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4)[^"'\s<>]*)["']/gi;
    var m;
    while ((m = re.exec(res.text)) !== null) add(m[1].replace(/\\\//g, '/'), 'HentaiCity Stream');
    return streams;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
