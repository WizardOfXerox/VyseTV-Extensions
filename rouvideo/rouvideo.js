// RouVideo (肉視頻) scraper extension for VyseTV (https://rou.video)
// TanStack Router SSR HTML + ev:{d,k} decoder -> /api/hls/<id>

var cheerio = require('cheerio');

var BASE = 'https://rou.video';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function decodeEv(html) {
  try {
    var m = String(html || '').match(/ev:\$R\[\d+\]=\{d:"([^"]+)",k:(\d+)\}/) ||
            String(html || '').match(/ev:\{d:"([^"]+)",k:(\d+)\}/);
    if (!m) return null;
    var k = parseInt(m[2], 10);
    var raw = atob(m[1]);
    var out = '';
    for (var i = 0; i < raw.length; i++) {
      out += String.fromCharCode(raw.charCodeAt(i) - k);
    }
    return JSON.parse(out);
  } catch (e) {
    return null;
  }
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var catalogId = String(q.catalogId || q.id || 'rouvideo_popular');
    var skip = Number(q.skip || extra.skip || 0) || 0;
    var page = Number(q.page || q.pageToken || 0) || (skip > 0 ? Math.floor(skip / 24) + 1 : 1);
    if (page < 1) page = 1;
    var url = search
      ? BASE + '/search?q=' + encodeURIComponent(search) + '&page=' + page
      : BASE + '/v?order=' + (catalogId === 'rouvideo_latest' ? 'createdAt' : 'likeCount') + '&page=' + page;
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = [];
    var seen = {};
    $('a[href^="/v/"]').each(function (_, el) {
      var href = $(el).attr('href') || '';
      var m = href.match(/^\/v\/([a-z0-9]{8,})(?:\/|$|\?)/i);
      if (!m) return;
      var id = m[1];
      if (seen[id]) return;
      var img = $(el).find('img').first();
      var title = (img.attr('alt') || $(el).attr('title') || $(el).text() || '').replace(/\s+/g, ' ').trim();
      var poster = absUrl(img.attr('src') || img.attr('data-src') || '');
      if (!title || !poster) return;
      seen[id] = true;
      metas.push({ id: id, type: 'movie', name: title, poster: poster, posterShape: 'landscape' });
    });
    var out = { metas: metas };
    if (metas.length >= 20) out.nextPageToken = String(page + 1);
    return out;
  } catch (e) {
    return { metas: [] };
  }
}

async function getMeta(args) {
  try {
    var id = String((args && args.id) || '').replace(/^.*\/v\//, '').replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '');
    if (!id) return { meta: null };
    var res = await http(BASE + '/v/' + encodeURIComponent(id), { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { meta: null };
    var $ = cheerio.load(res.text);
    var title = ($('meta[property="og:title"]').attr('content') || $('h1').first().text() || id).replace(/\s*-\s*[肉肉][視视][頻频].*$/, '').trim();
    var poster = absUrl($('meta[property="og:image"]').attr('content') || '');
    var desc = ($('meta[name="description"]').attr('content') || '').trim();
    return {
      meta: {
        id: id,
        type: 'movie',
        name: title,
        poster: poster,
        description: desc,
        videos: [{ id: id, title: 'Full Video', season: 1, episode: 1 }]
      }
    };
  } catch (e) {
    return { meta: null };
  }
}

async function getStreams(id) {
  try {
    var clean = String(id || '').replace(/^.*\/v\//, '').replace(/[?#].*$/, '').replace(/^\/+|\/+$/g, '');
    if (!clean) return [];
    var pageUrl = BASE + '/v/' + encodeURIComponent(clean);
    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var ev = decodeEv(res.text);
    var vurl = (ev && ev.videoUrl) ? absUrl(ev.videoUrl) : (BASE + '/api/hls/' + encodeURIComponent(clean));
    var out = [{
      name: 'RouVideo',
      title: 'RouVideo HLS',
      quality: 'HD',
      url: vurl,
      type: 'hls',
      headers: { Referer: pageUrl, Origin: BASE, 'User-Agent': UA }
    }];
    if (ev && ev.thumbVTTUrl) out[0].thumbsVtt = absUrl(ev.thumbVTTUrl);
    return out;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
