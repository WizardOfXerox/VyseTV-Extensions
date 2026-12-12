// hanime.tv scraper extension for VyseTV
// Recreated from Tadami/Aniyomi Hanime source:
// - Search/Popular/Latest catalog via /api/v11/search_hvs + native SHA-256 web2 signature
// - Episode metadata & AES-256-GCM handshake stream decryption via auth.hanime.tv/api/v11/handshake

var cheerio = require('cheerio');

var BASE = 'https://hanime.tv';
var CDN_BASE = 'https://guest.freeanimehentai.net';
var AUTH_URL = 'https://auth.hanime.tv/api/v11/handshake';
var CSRF_URL = 'https://ct.hanime.tv/csrf-token';
var UA =
  'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

var SALT_1 = 'Xkdi29';
var SALT_2 = 'mn2';
var HANDSHAKE_KEY_STR = 'htv-insecure-handshake-v1';
var HANDSHAKE_AAD_STR = 'htv-insecure-v1';

function utf8Encode(str) {
  var s = String(str || '');
  var out = [];
  for (var i = 0; i < s.length; i++) {
    var code = s.charCodeAt(i);
    if (code < 0x80) {
      out.push(code);
    } else if (code < 0x800) {
      out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < s.length) {
      var low = s.charCodeAt(++i);
      var cp = 0x10000 + (((code - 0xd800) << 10) | (low - 0xdc00));
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    } else {
      out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(out);
}

function utf8Decode(buf) {
  var bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  var out = '';
  for (var i = 0; i < bytes.length; ) {
    var b0 = bytes[i++];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
    } else if ((b0 & 0xe0) === 0xc0) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | (bytes[i++] & 0x3f));
    } else if ((b0 & 0xf0) === 0xe0) {
      out += String.fromCharCode(((b0 & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    } else {
      var cp =
        ((b0 & 0x07) << 18) |
        ((bytes[i++] & 0x3f) << 12) |
        ((bytes[i++] & 0x3f) << 6) |
        (bytes[i++] & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function bytesToHex(buf) {
  var u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  var s = '';
  for (var i = 0; i < u.length; i++) {
    s += (u[i] < 16 ? '0' : '') + u[i].toString(16);
  }
  return s;
}

function b64urlEncode(buf) {
  var u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  var bin = '';
  for (var i = 0; i < u.length; i += 8192) {
    bin += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64urlDecode(str) {
  var s = String(str || '').trim().replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  var bin = atob(s);
  var out = new Uint8Array(bin.length);
  for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function headerValue(headers, target) {
  if (!headers) return '';
  var want = String(target || '').toLowerCase();
  var keys = Object.keys(headers);
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === want) return String(headers[keys[i]] || '');
  }
  return '';
}

async function buildSignature() {
  var ts = String(Math.floor(Date.now() / 1000));
  var payload = ts + ',' + SALT_1 + ',' + BASE + ',' + SALT_2 + ',' + ts;
  var digest = await crypto.subtle.digest('SHA-256', utf8Encode(payload));
  return { ts: ts, sig: bytesToHex(digest) };
}

function apiHeaders(sigObj, extra) {
  var h = {
    'User-Agent': UA,
    Accept: 'application/json',
    'Accept-Language': 'en-US,en;q=0.9',
    Origin: BASE,
    Referer: BASE + '/',
    'x-signature': sigObj.sig,
    'x-time': sigObj.ts,
    'x-signature-version': 'web2'
  };
  if (extra) {
    var keys = Object.keys(extra);
    for (var i = 0; i < keys.length; i++) h[keys[i]] = extra[keys[i]];
  }
  return h;
}

var _cachedHits = null;
var _cachedAt = 0;

async function fetchSearchHits() {
  var now = Date.now();
  if (_cachedHits && _cachedHits.length > 0 && now - _cachedAt < 10 * 60 * 1000) {
    return _cachedHits;
  }
  var sig = await buildSignature();
  var res = await http(CDN_BASE + '/api/v11/search_hvs', { headers: apiHeaders(sig) });
  if (res.status !== 200 || !res.text) return [];
  var parsed = JSON.parse(res.text);
  var raw = Array.isArray(parsed) ? parsed : (parsed && Array.isArray(parsed.data) ? parsed.data : []);
  var slim = [];
  for (var i = 0; i < raw.length; i++) {
    var x = raw[i];
    if (!x || !x.slug || !x.name) continue;
    slim.push({
      id: x.id,
      name: String(x.name),
      slug: String(x.slug),
      cover_url: x.cover_url || x.poster_url || '',
      brand: x.brand || '',
      description: x.description || '',
      tags: Array.isArray(x.tags) ? x.tags : [],
      views: Number(x.views || 0),
      likes: Number(x.likes || 0),
      created_at_unix: Number(x.created_at_unix || 0),
      released_at_unix: Number(x.released_at_unix || 0),
      is_censored: x.is_censored
    });
  }
  _cachedHits = slim;
  _cachedAt = now;
  return slim;
}

function seriesTitle(rawTitle) {
  var t = String(rawTitle || '').trim();
  if (t.indexOf(' Ep ') >= 0) return t.split(' Ep ')[0].trim();
  var m = t.match(/\s(\d{1,3})$/);
  if (!m) return t;
  var before = t.slice(0, m.index);
  if (/\bSeason$/i.test(before.trim())) return t;
  if (/[\s\-×x]$/i.test(before)) return t;
  return before.trim() || t;
}

function parseEpisodeNum(rawTitle, slug) {
  var m = String(rawTitle || '').match(/\bEp\.?\s*(\d{1,3})/i) || String(rawTitle || '').match(/\s(\d{1,3})$/);
  if (m) return parseInt(m[1], 10);
  var sm = String(slug || '').match(/-(\d{1,3})$/);
  return sm ? parseInt(sm[1], 10) : 1;
}

function cleanDesc(htmlDesc) {
  return String(htmlDesc || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractSlug(id) {
  var s = String(id || '').trim();
  if (!s) return '';
  var m = s.match(/\/videos\/hentai\/([^/?#]+)/i);
  if (m) return m[1];
  return s.replace(/^\/+|\/+$/g, '');
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim().toLowerCase();
    var genre = String(q.genre || extra.genre || '').trim().toLowerCase();
    var catalogId = String(q.catalogId || q.id || 'hanime_popular');

    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 24) + 1 : 1);
    if (!page || page < 1) page = 1;

    var hits = await fetchSearchHits();
    if (!hits.length) return { metas: [] };

    var filtered = hits.filter(function (item) {
      if (search) {
        var inName = item.name.toLowerCase().indexOf(search) >= 0;
        var inBrand = item.brand.toLowerCase().indexOf(search) >= 0;
        var inTag = item.tags.some(function (tg) { return String(tg).toLowerCase().indexOf(search) >= 0; });
        if (!inName && !inBrand && !inTag) return false;
      }
      if (genre) {
        if (genre === 'uncensored') {
          if (item.is_censored === true) return false;
        } else {
          var hasG = item.tags.some(function (tg) { return String(tg).toLowerCase() === genre; });
          if (!hasG) return false;
        }
      }
      return true;
    });

    filtered.sort(function (a, b) {
      if (catalogId === 'hanime_latest') return b.created_at_unix - a.created_at_unix;
      if (catalogId === 'hanime_trending') return b.views - a.views;
      return b.likes - a.likes;
    });

    var seenSeries = {};
    var grouped = [];
    for (var i = 0; i < filtered.length; i++) {
      var h = filtered[i];
      var sName = seriesTitle(h.name);
      var key = sName.toLowerCase();
      if (seenSeries[key]) continue;
      seenSeries[key] = true;
      grouped.push({
        id: h.slug,
        type: 'series',
        name: sName,
        poster: h.cover_url || '',
        posterShape: 'poster'
      });
    }

    var pageSize = 24;
    var start = (page - 1) * pageSize;
    return { metas: grouped.slice(start, start + pageSize) };
  } catch (e) {
    console.log('[Hanime] getCatalog error:', String(e && e.message ? e.message : e));
    return { metas: [] };
  }
}

async function getMeta(args) {
  try {
    var q = args || {};
    var slug = extractSlug(q.id || '');
    if (!slug) return { meta: null };

    var hits = await fetchSearchHits();
    var targetHit = null;
    for (var i = 0; i < hits.length; i++) {
      if (hits[i].slug === slug) {
        targetHit = hits[i];
        break;
      }
    }

    var videos = [];
    if (targetHit) {
      var sTitle = seriesTitle(targetHit.name);
      var matches = hits.filter(function (h) {
        return seriesTitle(h.name).toLowerCase() === sTitle.toLowerCase();
      });
      matches.sort(function (a, b) {
        return parseEpisodeNum(a.name, a.slug) - parseEpisodeNum(b.name, b.slug);
      });
      for (var k = 0; k < matches.length; k++) {
        var ep = matches[k];
        videos.push({
          id: ep.slug,
          title: 'Episode ' + parseEpisodeNum(ep.name, ep.slug) + ' — ' + ep.name,
          episode: parseEpisodeNum(ep.name, ep.slug),
          season: 1
        });
      }
      if (!videos.length) {
        videos.push({ id: slug, title: 'Episode 1', episode: 1, season: 1 });
      }
      return {
        meta: {
          id: slug,
          type: 'series',
          name: sTitle,
          poster: targetHit.cover_url || '',
          background: targetHit.cover_url || '',
          description: cleanDesc(targetHit.description),
          genres: targetHit.tags.slice(0, 12),
          videos: videos
        }
      };
    }

    // Fallback to direct HTML parse if slug wasn't in cached search hits
    var pageRes = await http(BASE + '/videos/hentai/' + encodeURIComponent(slug), {
      headers: { 'User-Agent': UA, Referer: BASE + '/' }
    });
    if (pageRes.status !== 200 || !pageRes.text) return { meta: null };
    var $ = cheerio.load(pageRes.text);
    var title = seriesTitle($('h1.tv-title').first().text() || slug.replace(/-/g, ' '));
    var poster = $('img.hvpi-cover').first().attr('src') || '';
    var desc = $('div.hvpist-description p').text().trim();
    var genres = [];
    $('div.hvpis-text div.btn__content').each(function (_, el) {
      var t = $(el).text().trim();
      if (t) genres.push(t);
    });
    return {
      meta: {
        id: slug,
        type: 'series',
        name: title,
        poster: poster,
        background: poster,
        description: desc,
        genres: genres,
        videos: [{ id: slug, title: 'Episode 1', episode: 1, season: 1 }]
      }
    };
  } catch (e) {
    console.log('[Hanime] getMeta error:', String(e && e.message ? e.message : e));
    return { meta: null };
  }
}

async function importHandshakeKey() {
  var hash = await crypto.subtle.digest('SHA-256', utf8Encode(HANDSHAKE_KEY_STR));
  return await crypto.subtle.importKey('raw', hash, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function encryptHandshakeToken(slug, key) {
  var now = Math.floor(Date.now() / 1000);
  var plaintext = JSON.stringify({
    timestamp_unix: now,
    directive: 'htv_player_handshake',
    slug: slug
  });
  var iv = new Uint8Array(12);
  crypto.getRandomValues(iv);
  var aad = utf8Encode(HANDSHAKE_AAD_STR);
  var encryptedBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv, additionalData: aad, tagLength: 128 },
    key,
    utf8Encode(plaintext)
  );
  var enc = new Uint8Array(encryptedBuf);
  var data = enc.subarray(0, enc.length - 16);
  var tag = enc.subarray(enc.length - 16);
  var envelope = JSON.stringify({
    v: 1,
    alg: 'AES-256-GCM',
    iv: b64urlEncode(iv),
    tag: b64urlEncode(tag),
    data: b64urlEncode(data)
  });
  return b64urlEncode(utf8Encode(envelope));
}

async function decryptHandshakeToken(xtok, key) {
  var envJson = utf8Decode(b64urlDecode(xtok));
  var env = JSON.parse(envJson);
  var iv = b64urlDecode(env.iv);
  var tag = b64urlDecode(env.tag);
  var data = b64urlDecode(env.data);
  var combined = new Uint8Array(data.length + tag.length);
  combined.set(data, 0);
  combined.set(tag, data.length);
  var aad = utf8Encode(HANDSHAKE_AAD_STR);
  var plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: iv, additionalData: aad, tagLength: 128 },
    key,
    combined
  );
  return JSON.parse(utf8Decode(plainBuf));
}

async function getStreams(id, mediaType, season, episode) {
  try {
    var raw = typeof id === 'object' && id !== null ? id.ownId || id.id : id;
    var slug = extractSlug(raw);
    if (!slug || /^\d+$/.test(slug) || /^tt\d+$/i.test(slug)) return [];

    // Resolve episode slug if series slug + episode number were passed
    if (episode != null && Number(episode) > 1 && slug.indexOf('-') > 0) {
      try {
        var hits = await fetchSearchHits();
        var baseHit = hits.find(function (h) { return h.slug === slug; });
        if (baseHit) {
          var sTitle = seriesTitle(baseHit.name).toLowerCase();
          var wantedEp = Number(episode);
          var match = hits.find(function (h) {
            return seriesTitle(h.name).toLowerCase() === sTitle && parseEpisodeNum(h.name, h.slug) === wantedEp;
          });
          if (match) slug = match.slug;
        }
      } catch (_) {}
    }

    var csrf = '';
    try {
      var csrfRes = await http(CSRF_URL, {
        headers: { 'User-Agent': UA, Origin: BASE, Referer: BASE + '/' }
      });
      if (csrfRes.status === 200 && csrfRes.text) {
        var cObj = JSON.parse(csrfRes.text);
        if (cObj && cObj.csrf_token) csrf = String(cObj.csrf_token);
      }
    } catch (_) {}

    var key = await importHandshakeKey();
    var token = await encryptHandshakeToken(slug, key);
    var sig = await buildSignature();
    var reqHeaders = apiHeaders(sig, {
      'Content-Type': 'application/json'
    });
    if (csrf) reqHeaders['x-csrf-token'] = csrf;

    var hsRes = await http(AUTH_URL, {
      method: 'POST',
      headers: reqHeaders,
      body: JSON.stringify({ token: token })
    });

    var xtok = headerValue(hsRes.headers, 'x-token');
    if (!xtok) return [];

    var decrypted = await decryptHandshakeToken(xtok, key);
    var sources = (decrypted && Array.isArray(decrypted.sources)) ? decrypted.sources : [];
    var playHeaders = {
      'User-Agent': UA,
      Referer: BASE + '/',
      Origin: BASE
    };

    var out = [];
    for (var i = 0; i < sources.length; i++) {
      var srcObj = sources[i];
      if (!srcObj || !srcObj.src || srcObj.kind === 'promotion') continue;
      var u = String(srcObj.src);
      if (u.indexOf('http') !== 0) u = BASE + (u.charAt(0) === '/' ? u : '/' + u);
      var qual = srcObj.label || (srcObj.height ? srcObj.height + 'p' : 'Auto');
      out.push({
        name: 'hanime.tv',
        title: 'hanime.tv ' + qual,
        url: u,
        type: 'hls',
        quality: qual,
        headers: playHeaders
      });
    }
    return out;
  } catch (e) {
    console.log('[Hanime] getStreams error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
