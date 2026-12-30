// EPorner (18+) scraper extension for VyseTV (https://www.eporner.com)
// Uses EPorner's official public JSON API v2 for browsing/search + /xhr/video/ for direct MP4 streams.

var BASE = 'https://www.eporner.com';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function hashToBase36(hex) {
  if (!hex || hex.length < 32) return '';
  var out = '';
  for (var i = 0; i < 32; i += 8) {
    var chunk = parseInt(hex.slice(i, i + 8), 16);
    out += chunk.toString(36);
  }
  return out;
}

async function fetchJson(url) {
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 12000 });
  if (res.status !== 200 || !res.text) return null;
  try {
    return JSON.parse(res.text);
  } catch (_) {
    return null;
  }
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var catalogId = String(q.catalogId || q.id || 'eporner_latest');
  var skip = Number(q.skip || extra.skip || 0);
  var page = Number(q.page || 0) || (skip > 0 ? Math.floor(skip / 24) + 1 : 1);
  if (page < 1) page = 1;

  var order = catalogId === 'eporner_top' ? 'top-rated' : 'latest';
  var url =
    BASE +
    '/api/v2/video/search/?per_page=24&page=' +
    page +
    '&thumbsize=big&order=' +
    order +
    (search ? '&query=' + encodeURIComponent(search) : '');

  var data = await fetchJson(url);
  var list = (data && Array.isArray(data.videos) && data.videos) || [];
  var metas = [];
  for (var i = 0; i < list.length; i++) {
    var v = list[i];
    if (!v || !v.id) continue;
    metas.push({
      id: String(v.id),
      type: 'movie',
      name: String(v.title || v.id),
      poster: (v.default_thumb && v.default_thumb.src) || '',
      posterShape: 'landscape',
      description: String(v.length_min || '')
    });
  }
  return { metas: metas };
}

async function getMeta(args) {
  var id = String((args && args.id) || '').trim();
  if (!id) return { meta: null };
  var v = await fetchJson(BASE + '/api/v2/video/id/?id=' + encodeURIComponent(id) + '&thumbsize=big');
  if (!v || !v.id) return { meta: null };
  var poster = (v.default_thumb && v.default_thumb.src) || '';
  return {
    meta: {
      id: String(v.id),
      type: 'movie',
      name: String(v.title || id),
      poster: poster,
      background: poster,
      description: String(v.keywords || '')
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

    var embedUrl = BASE + '/embed/' + encodeURIComponent(own) + '/';
    var res = await http(embedUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 12000 });
    if (res.status !== 200 || !res.text) return [];

    var vidMatch = res.text.match(/vid\s*=\s*'([^']+)'/);
    var hashMatch = res.text.match(/hash\s*=\s*'([^']+)'/);
    if (!vidMatch || !hashMatch) return [];

    var b36 = hashToBase36(hashMatch[1]);
    var xhrUrl =
      BASE +
      '/xhr/video/' +
      encodeURIComponent(vidMatch[1]) +
      '?hash=' +
      encodeURIComponent(b36) +
      '&domain=www.eporner.com&fallback=false&embed=true&supportedFormats=dash,mp4';

    var data = await fetchJson(xhrUrl);
    var mp4 = data && data.sources && data.sources.mp4;
    if (!mp4 || typeof mp4 !== 'object') return [];

    var out = [];
    var labels = Object.keys(mp4);
    for (var i = 0; i < labels.length; i++) {
      var k = labels[i];
      var entry = mp4[k];
      if (!entry || !entry.src) continue;
      out.push({
        name: 'EPorner',
        title: (entry.labelShort || k) + ' MP4',
        url: String(entry.src),
        type: 'mp4',
        quality: String(entry.labelShort || k),
        headers: { 'User-Agent': UA, Referer: BASE + '/' }
      });
    }
    out.sort(function (a, b) {
      return (parseInt(b.quality, 10) || 0) - (parseInt(a.quality, 10) || 0);
    });
    return out;
  } catch (e) {
    console.log('[EPorner] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
