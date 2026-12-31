// Hentai.ht scraper extension for VyseTV (https://hentai.ht)
// Ported from Tadami/Aniyomi HentaiHt source (JSON API + age cookie + GUpload XOR decryptor)

var BASE = 'https://hentai.ht';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var cachedAgeCookie = '';

async function getAgeCookie() {
  if (cachedAgeCookie) return cachedAgeCookie;
  try {
    var r = await http(BASE + '/api/v1/age-confirmation', {
      method: 'POST',
      headers: { 'User-Agent': UA, Origin: BASE, Referer: BASE + '/', Accept: 'application/json', 'Content-Type': 'application/json' },
      body: '{}'
    });
    var sc = (r.headers && r.headers['set-cookie']) || '';
    var m = String(sc).match(/(__Secure-hht_age=[^;,\s]+)/i);
    if (m) cachedAgeCookie = m[1];
  } catch (_) {}
  return cachedAgeCookie;
}

async function apiGet(path) {
  var ck = await getAgeCookie();
  var hdrs = { 'User-Agent': UA, Referer: BASE + '/', Accept: 'application/json' };
  if (ck) hdrs.Cookie = ck;
  var r = await http(BASE + path, { headers: hdrs });
  if (r.status === 403) {
    cachedAgeCookie = '';
    ck = await getAgeCookie();
    if (ck) hdrs.Cookie = ck;
    r = await http(BASE + path, { headers: hdrs });
  }
  if (r.status !== 200 || !r.text) return null;
  try { return JSON.parse(r.text); } catch (_) { return null; }
}

async function extractGUpload(src, label) {
  try {
    var r = await http(src, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (r.status !== 200 || !r.text) return [];
    var pM = r.text.match(/var\s+_p\s*=\s*\[([^\]]+)\]/);
    var cM = r.text.match(/var\s+_cfg\s*=\s*_dp\(['"]([^'"]+)['"]\)/);
    if (pM && cM) {
      var key = pM[1].split(',').map(function (s) { return s.trim().replace(/^['"]|['"]$/g, ''); }).join('');
      var parts = cM[1].split('~');
      if (parts.length >= 2 && key) {
        var raw = atob(parts[1]);
        var out = '';
        for (var i = 0; i < raw.length; i++) out += String.fromCharCode(raw.charCodeAt(i) ^ key.charCodeAt(i % key.length));
        var uM = out.match(/"videoUrl"\s*:\s*"([^"]+)"/);
        if (uM) {
          var u = uM[1].replace(/\\\//g, '/');
          return [{ name: 'Hentai.ht', title: label, quality: '1080p', url: u, type: u.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4', headers: { Referer: src, Origin: 'https://gupload.site', 'User-Agent': UA } }];
        }
      }
    }
    var m3 = r.text.match(/https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4)[^"'\s<>]*/i);
    if (m3) return [{ name: 'Hentai.ht', title: label, quality: 'Auto', url: m3[0], type: m3[0].indexOf('.m3u8') >= 0 ? 'hls' : 'mp4', headers: { Referer: src, 'User-Agent': UA } }];
    return [];
  } catch (_) { return []; }
}

function imageHeaders(ck) {
  var h = { 'User-Agent': UA, Referer: BASE + '/' };
  if (ck) h.Cookie = ck;
  return h;
}

function toMetaItem(t, ck) {
  if (!t) return null;
  var slug = t.slug || '';
  var routeId = t.routeId || t.id || '';
  if (!slug && !routeId) return null;
  var item = {
    id: routeId && slug ? (routeId + '|' + slug) : String(routeId || slug),
    type: 'series',
    name: String(t.name || t.english || slug),
    poster: t.coverFull || t.cover || '',
    posterShape: 'poster'
  };
  if (item.poster) item.posterHeaders = imageHeaders(ck);
  return item;
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var catalogId = String(q.catalogId || q.id || 'hentaiht_popular');
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 60) + 1 : 1);
    if (page < 1) page = 1;
    var data;
    var list = [];
    var hasNext = false;
    if (search) {
      data = await apiGet('/api/v1/catalog/search?q=' + encodeURIComponent(search));
      list = (data && data.titles) || [];
    } else if (genre) {
      data = await apiGet('/api/v1/catalog?page=' + page + '&tag=' + encodeURIComponent(genre));
      list = (data && data.titles) || [];
      hasNext = !!(data && data.page < data.totalPages);
    } else if (catalogId === 'hentaiht_latest') {
      data = await apiGet('/api/v1/catalog/releases?page=' + page);
      list = ((data && data.releases) || []).map(function (r) { return r && r.title; });
      hasNext = !!(data && data.page < data.totalPages);
    } else {
      data = await apiGet('/api/v1/catalog/home');
      list = (data && data.popular) || [];
    }
    var ck = await getAgeCookie();
    var seen = {};
    var metas = [];
    for (var i = 0; i < list.length; i++) {
      var m = toMetaItem(list[i], ck);
      if (!m || seen[m.id]) continue;
      seen[m.id] = true;
      metas.push(m);
    }
    var out = { metas: metas };
    if (hasNext) out.nextPageToken = String(page + 1);
    return out;
  } catch (e) { return { metas: [] }; }
}

async function getMeta(args) {
  try {
    var raw = String((args && args.id) || '').trim();
    if (!raw) return { meta: null };
    var parts = raw.split('|');
    var routeId = parts.length > 1 ? parts[0] : (/^\d+$/.test(raw) ? raw : '');
    var slug = parts.length > 1 ? parts[1] : raw;
    var data = routeId ? await apiGet('/api/v1/catalog/titles/' + encodeURIComponent(routeId)) : null;
    if (!data || !data.title) return { meta: null };
    var ck = await getAgeCookie();
    var t = data.title;
    var eps = t.episodes || data.episodes || [];
    var videos = eps.map(function (ep, i) {
      var n = Number(ep.number || (i + 1));
      return { id: '/api/v1/playback/' + encodeURIComponent(t.slug) + '/' + n, title: ep.label || ('Episode ' + n), season: 1, episode: n };
    });
    if (!videos.length && Array.isArray(t.activeEpisodes)) {
      videos = t.activeEpisodes.map(function (n) { return { id: '/api/v1/playback/' + encodeURIComponent(t.slug) + '/' + n, title: 'Episode ' + n, season: 1, episode: Number(n) }; });
    }
    videos.sort(function (a, b) { return a.episode - b.episode; });
    var meta = {
      id: raw,
      type: 'series',
      name: t.name || slug,
      poster: t.coverFull || t.cover || '',
      description: data.synopsis || '',
      genres: Array.isArray(t.tags) ? t.tags : [],
      videos: videos
    };
    if (t.banner) meta.background = t.banner;
    if (meta.poster || meta.background) meta.posterHeaders = imageHeaders(ck);
    return { meta: meta };
  } catch (e) { return { meta: null }; }
}

async function getStreams(id) {
  try {
    var epPath = String(id || '').trim();
    if (!epPath) return [];
    if (epPath.charAt(0) !== '/') epPath = '/api/v1/playback/' + epPath;
    var streams = [];
    var seen = {};
    var variants = ['uncensored', 'censored'];
    for (var i = 0; i < variants.length; i++) {
      var c = variants[i];
      var data = await apiGet(epPath + '?language=ENG%20SUB&censorship=' + c);
      if (!data) continue;
      var label = 'Hentai.ht ' + (data.quality || '1080p') + ' (' + (data.censorship || c) + ')';
      if (data.asset && data.asset.manifestUrl) {
        var mp = String(data.asset.manifestUrl);
        var url = /^https?:\/\//i.test(mp) ? mp : BASE + mp;
        if (!seen[url]) {
          seen[url] = true;
          streams.push({ name: 'Hentai.ht', title: label, quality: data.quality || '1080p', url: url, type: url.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4', headers: { Origin: BASE, Referer: BASE + '/', 'User-Agent': UA } });
        }
      } else if (data.embed && data.embed.url && data.embed.provider === 'gupload') {
        var gu = await extractGUpload(data.embed.url, label);
        for (var j = 0; j < gu.length; j++) {
          if (!seen[gu[j].url]) { seen[gu[j].url] = true; streams.push(gu[j]); }
        }
      }
    }
    return streams;
  } catch (e) { return []; }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
