// Hentaigasm scraper extension for VyseTV (https://hentaigasm.com)
// Ported from Tadami/Aniyomi Hentaigasm source (JWPlayer direct MP4 + mirror hosts)

var cheerio = require('cheerio');

var BASE = 'https://hentaigasm.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (/^https?:\/\//i.test(s)) return s.replace(/ /g, '%20');
  if (s.indexOf('//') === 0) return ('https:' + s).replace(/ /g, '%20');
  return (BASE + (s.charAt(0) === '/' ? s : '/' + s)).replace(/ /g, '%20');
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var url = search
      ? (page > 1 ? BASE + '/page/' + page + '/?s=' + encodeURIComponent(search) : BASE + '/?s=' + encodeURIComponent(search))
      : (page > 1 ? BASE + '/page/' + page + '/' : BASE + '/');
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = [];
    var seen = {};
    $('div.item, div.thumb, article, .clip-link').each(function (_, el) {
      var a = $(el).is('a') ? $(el) : $(el).find('a.clip-link, h2.title a, .thumb a, a').first();
      var href = a.attr('href') || '';
      if (!href || href.indexOf('hentaigasm.com/') < 0) return;
      var id = href.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+|\/+$/g, '');
      if (!id || /^(page|tag|category|genre|wp-)/i.test(id) || seen[id]) return;
      seen[id] = true;
      var img = $(el).find('img').first();
      var title = (a.attr('title') || img.attr('alt') || $(el).find('h2.title, .title').first().text() || id.replace(/-/g, ' ')).trim();
      var poster = absUrl(img.attr('src') || img.attr('data-src') || '');
      metas.push({ id: id, type: 'movie', name: title, poster: poster, posterShape: 'landscape' });
    });
    return { metas: metas };
  } catch (e) {
    return { metas: [] };
  }
}

async function getMeta(args) {
  var id = String((args && args.id) || '').replace(/^\/+|\/+$/g, '');
  if (!id) return { meta: null };
  var url = BASE + '/' + id + '/';
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var $ = cheerio.load(res.text);
  return {
    meta: {
      id: id,
      type: 'movie',
      name: ($('h1#title, h1.entry-title, h1').first().text() || $('meta[property="og:title"]').attr('content') || id).trim(),
      poster: absUrl($('meta[property="og:image"]').attr('content') || ''),
      description: ($('meta[property="og:description"]').attr('content') || '').trim(),
      videos: [{ id: id, title: 'Full Episode', season: 1, episode: 1 }]
    }
  };
}

async function getStreams(id) {
  try {
    var clean = String(id || '').replace(/^\/+|\/+$/g, '');
    var url = BASE + '/' + clean + '/';
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var streams = [];
    var seen = {};
    function add(raw, label) {
      var u = absUrl(raw);
      if (!u || !/^https?:\/\//i.test(u) || seen[u]) return;
      seen[u] = true;
      var host = (u.match(/^https?:\/\/([^/]+)/i) || [])[1] || 'MP4';
      streams.push({
        name: 'Hentaigasm',
        title: label || ('Hentaigasm (' + host + ')'),
        quality: 'HD',
        url: u,
        type: u.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4',
        headers: { Referer: BASE + '/', 'User-Agent': UA }
      });
    }
    var jwRe = /file\s*:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/gi;
    var m;
    while ((m = jwRe.exec(res.text)) !== null) add(m[1], 'Hentaigasm Stream');
    var dlRe = /href=["'](https?:\/\/[^"']+\.mp4[^"']*)["']/gi;
    while ((m = dlRe.exec(res.text)) !== null) add(m[1], 'Hentaigasm Mirror');
    return streams;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
