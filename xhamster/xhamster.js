// xHamster scraper extension for VyseTV (https://xhamster.com)
// Extracts catalog, metadata, and direct HLS/MP4 streams from window.initials

var cheerio = require('cheerio');

var BASE = 'https://xhamster.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function unescapeUrl(u) {
  return String(u || '').replace(/\\\//g, '/').replace(/\\u002F/gi, '/');
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var catalogId = String(q.catalogId || q.id || 'xhamster_popular');
    var page = Number(q.page || 0) || 1;
    var url;
    if (search) {
      url = BASE + '/search/' + encodeURIComponent(search) + (page > 1 ? '?page=' + page : '');
    } else if (catalogId === 'xhamster_latest' || catalogId === 'xhamster_newest') {
      url = BASE + '/newest' + (page > 1 ? '/' + page : '');
    } else {
      url = BASE + '/best/weekly' + (page > 1 ? '/' + page : '');
    }
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = [];
    var seen = {};
    $('a[href*="/videos/"]').each(function (_, el) {
      var href = $(el).attr('href') || '';
      var m = href.match(/\/videos\/([a-z0-9-]+-xh[a-zA-Z0-9]+)$/i) || href.match(/\/videos\/([^/?#]+-[a-zA-Z0-9]{6,})$/i);
      if (!m) return;
      var id = '/videos/' + m[1];
      if (seen[id]) return;
      var img = $(el).find('img').first();
      var title = (img.attr('alt') || $(el).attr('title') || $(el).text() || '').replace(/\s+/g, ' ').trim();
      if (!title || title.length < 2 || /top creator|best videos|newest/i.test(title)) return;
      seen[id] = true;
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
      name: ($('h1').first().text() || $('meta[property="og:title"]').attr('content') || 'Video').trim(),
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
    var streams = [];
    var seen = {};
    function add(u, label, q, type) {
      u = unescapeUrl(u);
      if (!u || !/^https?:\/\//i.test(u) || seen[u]) return;
      seen[u] = true;
      streams.push({
        name: 'xHamster',
        title: label,
        quality: q,
        url: u,
        type: type || (u.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4'),
        headers: { Referer: BASE + '/', 'User-Agent': UA }
      });
    }
    var mInit = res.text.match(/window\.initials\s*=\s*(\{.+?\});<\/script>/);
    if (mInit) {
      try {
        var init = JSON.parse(mInit[1]);
        var xh = init.xplayerSettings && init.xplayerSettings.sources;
        if (xh) {
          if (xh.standard && xh.standard.h264) {
            xh.standard.h264.forEach(function (s) {
              var u = s.url || s.fallback;
              var q = s.quality || s.label || 'MP4';
              if (u) add(u, 'xHamster ' + q + ' MP4', String(q), 'mp4');
            });
          }
          if (xh.hls) {
            ['h264', 'av1'].forEach(function (codec) {
              var h = xh.hls[codec];
              if (h && h.url) add(h.url, 'xHamster HLS (' + codec + ')', 'Auto', 'hls');
            });
          }
        }
      } catch (_) {}
    }
    if (!streams.length) {
      var m3 = res.text.match(/https?:\/\/[^"'\\\s]+\.m3u8[^"'\\\s]*/i);
      if (m3) add(m3[0], 'xHamster HLS', 'Auto', 'hls');
      var mp = res.text.match(/https?:\/\/[^"'\\\s]+\/\d+p\.h264\.mp4[^"'\\\s]*/i);
      if (mp) add(mp[0], 'xHamster MP4', 'MP4', 'mp4');
    }
    streams.sort(function (a, b) {
      if (a.type !== b.type) return a.type === 'mp4' ? -1 : 1;
      return (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0);
    });
    return streams;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
