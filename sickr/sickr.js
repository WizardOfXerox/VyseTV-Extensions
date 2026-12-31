// SickR scraper extension for VyseTV (https://sick-r.com)
// Ported from Tadami/Aniyomi SickR source

var cheerio = require('cheerio');

var BASE = 'https://sick-r.com';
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
    var catalogId = String(q.catalogId || q.id || 'sickr_latest');
    var page = Number(q.page || 0) || 1;
    var url = search
      ? BASE + '/search/?q=' + encodeURIComponent(search).replace(/%20/g, '+') + (page > 1 ? '&from_videos=' + page : '')
      : BASE + '/' + (catalogId === 'sickr_popular' ? 'most-popular' : 'latest-updates') + '/' + page + '/';
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = [];
    var seen = {};
    $('div.item-video').each(function (_, el) {
      var a = $(el).find('a[href*="/videos/"]').first();
      var href = a.attr('href') || '';
      if (!href) return;
      var id = href.replace(/^https?:\/\/[^/]+/i, '');
      if (seen[id]) return;
      seen[id] = true;
      var img = $(el).find('img').first();
      var title = ($(el).find('.listing__item-title').first().text() || a.attr('title') || img.attr('alt') || 'Video').trim();
      var thumb = img.attr('data-original') || img.attr('data-webp') || img.attr('src') || '';
      metas.push({ id: id, type: 'movie', name: title, poster: absUrl(thumb), posterShape: 'landscape' });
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
      name: ($('h1.video-title, h1, title').first().text() || 'Video').trim(),
      poster: absUrl($('meta[property="og:image"]').attr('content') || ''),
      description: ($('div.video-description, .description').first().text() || $('meta[name="description"]').attr('content') || '').trim(),
      videos: [{ id: id, title: 'Full Video', season: 1, episode: 1 }]
    }
  };
}

async function getStreams(id) {
  try {
    var url = absUrl(id);
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var streams = [];
    var seen = {};
    function add(u, q) {
      if (!u || seen[u] || u.indexOf('preview') >= 0) return;
      seen[u] = true;
      streams.push({ name: 'SickR', title: 'SickR ' + q, quality: q, url: u, type: u.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4', headers: { Referer: BASE + '/', 'User-Agent': UA } });
    }
    var hd = res.text.match(/video_url_hd\s*:\s*['"]([^'"]+)['"]/);
    var sd = res.text.match(/video_url\s*:\s*['"]([^'"]+)['"]/);
    if (hd) add(hd[1], '720p');
    if (sd) add(sd[1], 'SD');
    if (!streams.length) {
      var re = /["'](https?:\/\/sick-r\.com\/get_file\/[^"'<>\s]+)["']/g;
      var m;
      while ((m = re.exec(res.text)) !== null) add(m[1], m[1].indexOf('720p') >= 0 ? '720p' : 'SD');
    }
    return streams;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
