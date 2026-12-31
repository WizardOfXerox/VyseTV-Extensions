// KissKH extension for VyseTV (https://kisskh.co)
// Clean JSON API across K-Drama, C-Drama, Asian Dramas, Hollywood Movies, and Anime,
// with pure-JS AES-128-CBC kkey generation and TMDB searchBest matching.

var BASES = ['https://kisskh.co', 'https://kisskh.ovh', 'https://kisskh.do', 'https://kisskh.id', 'https://kisskh.la'];
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

var COUNTRY_IDS = {
  'south korea': 2,
  korea: 2,
  china: 3,
  japan: 4,
  thailand: 6,
  taiwan: 7,
  'hong kong': 5,
  philippines: 8,
  malaysia: 1
};

// --- KissKH AES-128-CBC kkey generator (ported from KissKHKeyGenerator) ---
var ROUND_KEYS = [
  0x4f6bdaa3, -0x61d07350, 0x7f5e722d, -0x61210cec,
  0x536620a8, -0x32b653e8, -0x4de821cb, 0x2cc92d21,
  -0x73412227, 0x41f771c1, -0xc1f500c, -0x20d67d2b,
  0x2dadde47, 0x6c5aaf86, -0x6045ff8e, 0x409382a7,
  -0x6417db2, -0x6a1bd238, 0xa5e2dba, 0x4acdaf1d,
  0x54c72698, -0x3edcf4b0, -0x3482d916, -0x7e4f7609,
  -0x6c9fb16c, 0x524345c4, -0x66c19cd2, 0x188eead9,
  -0x351884c7, -0x675bc103, 0x19a5dd3, 0x1914b70a,
  -0x4fb1e313, 0x28ea2210, 0x29707fc3, 0x3064c8c9,
  -0x17593e17, -0x3fb31c07, -0x16c363c6, -0x26a7ab0d,
  -0x4b793324, 0x74ca2f25, -0x62094ce1, 0x44aee7ec
];

var AES_TABLES = (function () {
  var t0 = new Array(256), t1 = new Array(256), t2 = new Array(256), t3 = new Array(256), sbox = new Array(256);
  var d = new Array(256);
  for (var i = 0; i < 256; i++) d[i] = i < 128 ? (i << 1) & 0xff : ((i << 1) ^ 0x11b) & 0xff;
  var y = 0, x = 0;
  for (var n = 0; n < 256; n++) {
    var s = x ^ (x << 1) ^ (x << 2) ^ (x << 3) ^ (x << 4);
    s = ((s >>> 8) ^ (s & 0xff) ^ 0x63) & 0xff;
    sbox[y] = s;
    var xVal = d[y], xVal2 = d[d[xVal]];
    var t = ((0x101 * d[s]) ^ (0x1010100 * s)) | 0;
    t0[y] = (t << 24) | (t >>> 8);
    t1[y] = (t << 16) | (t >>> 16);
    t2[y] = (t << 8) | (t >>> 24);
    t3[y] = t;
    if (y !== 0) {
      y = xVal ^ d[d[d[xVal2 ^ xVal]]];
      x = x ^ d[d[x]];
    } else {
      y = 1;
      x = 1;
    }
  }
  return { t0: t0, t1: t1, t2: t2, t3: t3, sbox: sbox };
})();

function encryptBlock(words, off) {
  var t0 = AES_TABLES.t0, t1 = AES_TABLES.t1, t2 = AES_TABLES.t2, t3 = AES_TABLES.t3, sbox = AES_TABLES.sbox;
  var iv0 = off === 0 ? 0x1504af3 : words[off - 4];
  var iv1 = off === 0 ? 0x56e619cf : words[off - 3];
  var iv2 = off === 0 ? 0x2e42bba6 : words[off - 2];
  var iv3 = off === 0 ? -0x73c08f07 : words[off - 1];
  words[off] ^= iv0;
  words[off + 1] ^= iv1;
  words[off + 2] ^= iv2;
  words[off + 3] ^= iv3;

  var s0 = words[off] ^ ROUND_KEYS[0];
  var s1 = words[off + 1] ^ ROUND_KEYS[1];
  var s2 = words[off + 2] ^ ROUND_KEYS[2];
  var s3 = words[off + 3] ^ ROUND_KEYS[3];
  var k = 4;
  for (var r = 1; r < 10; r++) {
    var n0 = t0[(s0 >>> 24) & 0xff] ^ t1[(s1 >>> 16) & 0xff] ^ t2[(s2 >>> 8) & 0xff] ^ t3[s3 & 0xff] ^ ROUND_KEYS[k++];
    var n1 = t0[(s1 >>> 24) & 0xff] ^ t1[(s2 >>> 16) & 0xff] ^ t2[(s3 >>> 8) & 0xff] ^ t3[s0 & 0xff] ^ ROUND_KEYS[k++];
    var n2 = t0[(s2 >>> 24) & 0xff] ^ t1[(s3 >>> 16) & 0xff] ^ t2[(s0 >>> 8) & 0xff] ^ t3[s1 & 0xff] ^ ROUND_KEYS[k++];
    var n3 = t0[(s3 >>> 24) & 0xff] ^ t1[(s0 >>> 16) & 0xff] ^ t2[(s1 >>> 8) & 0xff] ^ t3[s2 & 0xff] ^ ROUND_KEYS[k++];
    s0 = n0; s1 = n1; s2 = n2; s3 = n3;
  }
  words[off] = ((sbox[(s0 >>> 24) & 0xff] << 24) | (sbox[(s1 >>> 16) & 0xff] << 16) | (sbox[(s2 >>> 8) & 0xff] << 8) | sbox[s3 & 0xff]) ^ ROUND_KEYS[k++];
  words[off + 1] = ((sbox[(s1 >>> 24) & 0xff] << 24) | (sbox[(s2 >>> 16) & 0xff] << 16) | (sbox[(s3 >>> 8) & 0xff] << 8) | sbox[s0 & 0xff]) ^ ROUND_KEYS[k++];
  words[off + 2] = ((sbox[(s2 >>> 24) & 0xff] << 24) | (sbox[(s3 >>> 16) & 0xff] << 16) | (sbox[(s0 >>> 8) & 0xff] << 8) | sbox[s1 & 0xff]) ^ ROUND_KEYS[k++];
  words[off + 3] = ((sbox[(s3 >>> 24) & 0xff] << 24) | (sbox[(s0 >>> 16) & 0xff] << 16) | (sbox[(s1 >>> 8) & 0xff] << 8) | sbox[s2 & 0xff]) ^ ROUND_KEYS[k++];
}

function jsHash(str) {
  var h = 0;
  for (var i = 0; i < str.length; i++) {
    h = (((h << 5) - h) | 0) + str.charCodeAt(i);
    h = h | 0;
  }
  return h;
}

function generateKey(epId, isSub) {
  var guid = isSub ? 'VgV52sWhwvBSf8BsM3BRY9weWiiCbtGp' : '62f176f3bb1b5b8e70e39932ad34a0c7';
  var before = '|' + epId + '||mg3c3b04ba|2.8.10|' + guid + '|4830201|kisskh|kisskh|kisskh|kisskh|kisskh|kisskh|00|';
  var finalStr = '|' + jsHash(before) + before;
  var pad = 16 - (finalStr.length % 16);
  var padded = finalStr + new Array(pad + 1).join(String.fromCharCode(pad));
  var words = new Array(padded.length >> 2);
  for (var w = 0; w < words.length; w++) words[w] = 0;
  for (var i = 0; i < padded.length; i++) {
    words[i >> 2] |= (padded.charCodeAt(i) & 0xff) << (24 - (i % 4) * 8);
  }
  for (var off = 0; off < words.length; off += 4) encryptBlock(words, off);
  var hex = '';
  for (var j = 0; j < padded.length; j++) {
    var b = (words[j >> 2] >>> (24 - (j % 4) * 8)) & 0xff;
    hex += (b < 16 ? '0' : '') + b.toString(16).toUpperCase();
  }
  return hex;
}

async function fetchApiJson(path) {
  for (var i = 0; i < BASES.length; i++) {
    var base = BASES[i];
    try {
      var r = await http(base + path, {
        method: 'GET',
        headers: { 'User-Agent': UA, Referer: base + '/', Origin: base, Accept: 'application/json' },
        timeout: 12000
      });
      if (r.status === 200 && r.text) {
        return { base: base, data: JSON.parse(r.text) };
      }
    } catch (_) {}
  }
  return null;
}

function itemType(rawType, epCount) {
  var t = String(rawType || '').toLowerCase();
  if (t.indexOf('movie') >= 0 || (t.indexOf('hollywood') >= 0 && Number(epCount || 0) === 1)) return 'movie';
  return 'series';
}

function toMeta(item) {
  if (!item || !item.id || !item.title) return null;
  var t = itemType(item.type, item.episodesCount);
  return {
    id: 'kkh_' + item.id,
    type: t,
    name: String(item.title).trim(),
    poster: String(item.thumbnail || '').trim(),
    posterShape: 'poster',
    description: item.episodesCount ? item.episodesCount + ' episodes' : ''
  };
}

function parseDramaId(raw) {
  var s = String(raw || '').trim();
  if (s.indexOf('kkh_') === 0) s = s.slice(4);
  if (s.indexOf('::') >= 0) s = s.split('::')[0];
  var m = s.match(/(\d+)/);
  return m ? m[1] : '';
}

function isTmdbOrImdbId(v) {
  var s = String(v || '').trim();
  return /^\d+$/.test(s) || /^tt\d+$/i.test(s);
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'kisskh_series');
  var reqType = String(q.type || extra.type || '').toLowerCase();
  var skip = Number(q.skip || extra.skip || 0);
  var page = Number(q.page || 0) || (skip > 0 ? Math.floor(skip / 24) + 1 : 1);
  if (page < 1) page = 1;

  if (search) {
    var tCode = catalogId === 'kisskh_movies' || reqType === 'movie' ? 2 : catalogId === 'kisskh_anime' ? 3 : 0;
    var sr = await fetchApiJson('/api/DramaList/Search?q=' + encodeURIComponent(search) + '&type=' + tCode);
    if (!sr || !Array.isArray(sr.data)) return { metas: [] };
    var sm = [];
    for (var i = 0; i < sr.data.length; i++) {
      var m = toMeta(sr.data[i]);
      if (m) sm.push(m);
    }
    return { metas: sm };
  }

  var apiType = 0;
  if (catalogId === 'kisskh_movies' || reqType === 'movie') apiType = 2;
  else if (catalogId === 'kisskh_anime') apiType = 3;
  else if (catalogId === 'kisskh_series') apiType = 1;
  var country = catalogId === 'kisskh_pinoy' ? 8 : (COUNTRY_IDS[genre.toLowerCase()] || 0);
  var res = await fetchApiJson('/api/DramaList/List?page=' + page + '&type=' + apiType + '&sub=0&country=' + country + '&status=0&order=2&pageSize=24');
  if (!res || !res.data || !Array.isArray(res.data.data)) return { metas: [] };

  var metas = [];
  for (var j = 0; j < res.data.data.length; j++) {
    var card = toMeta(res.data.data[j]);
    if (card) metas.push(card);
  }
  return { metas: metas };
}

async function getMeta(args) {
  var q = args || {};
  var dramaId = parseDramaId(q.id);
  if (!dramaId) return { meta: null };
  var res = await fetchApiJson('/api/DramaList/Drama/' + dramaId + '?isq=false');
  if (!res || !res.data) return { meta: null };
  var d = res.data;
  var mType = itemType(d.type, d.episodesCount);
  var vids = [];
  var eps = Array.isArray(d.episodes) ? d.episodes : [];
  for (var i = 0; i < eps.length; i++) {
    var ep = eps[i];
    if (!ep || !ep.id) continue;
    var num = Number(ep.number != null ? ep.number : i + 1);
    vids.push({
      id: 'kkh_' + dramaId + '::' + ep.id,
      title: mType === 'movie' && eps.length === 1 ? (d.title || 'Movie') : 'Episode ' + String(ep.number || i + 1).replace(/\.0$/, ''),
      season: 1,
      episode: isFinite(num) ? num : i + 1,
      thumbnail: d.thumbnail || ''
    });
  }
  vids.sort(function (a, b) {
    return a.episode - b.episode;
  });

  return {
    meta: {
      id: 'kkh_' + dramaId,
      type: mType,
      name: String(d.title || '').trim(),
      poster: String(d.thumbnail || '').trim(),
      background: String(d.thumbnail || '').trim(),
      description: String(d.description || '').trim(),
      genres: d.country ? [String(d.country)] : [],
      videos: vids
    }
  };
}

async function resolveEpId(query, fallback) {
  var own = String((query && query.ownId) || fallback || '').trim();
  if (own && !isTmdbOrImdbId(own)) {
    if (own.indexOf('::') >= 0) return own.split('::')[1];
    var dId = parseDramaId(own);
    if (dId) {
      var metaDirect = await getMeta({ id: 'kkh_' + dId });
      var vidsDirect = (metaDirect && metaDirect.meta && metaDirect.meta.videos) || [];
      var targetEp = Number((query && query.episode) || 1);
      for (var i = 0; i < vidsDirect.length; i++) {
        if (Number(vidsDirect[i].episode) === targetEp) return String(vidsDirect[i].id).split('::')[1] || '';
      }
      return vidsDirect[0] ? String(vidsDirect[0].id).split('::')[1] || '' : '';
    }
  }

  var title = String((query && (query.title || query.name)) || '').trim();
  if (!title) return '';
  var sr = await fetchApiJson('/api/DramaList/Search?q=' + encodeURIComponent(title) + '&type=0');
  var list = (sr && Array.isArray(sr.data) ? sr.data : []).map(toMeta).filter(Boolean);
  if (!list.length) return '';

  var hit =
    typeof rankMatches === 'function'
      ? (rankMatches(list, query, function (m) {
          return m.name;
        }) || [])[0] || list[0]
      : list[0];
  if (!hit) return '';

  var metaRes = await getMeta({ id: hit.id });
  var vids = (metaRes && metaRes.meta && metaRes.meta.videos) || [];
  var epNum = Number((query && query.episode) || 1);
  for (var j = 0; j < vids.length; j++) {
    if (Number(vids[j].episode) === epNum) return String(vids[j].id).split('::')[1] || '';
  }
  return vids[0] ? String(vids[0].id).split('::')[1] || '' : '';
}

async function getStreams(idOrQuery, mediaType, season, episode, fullQuery) {
  var query =
    typeof idOrQuery === 'object' && idOrQuery !== null
      ? idOrQuery
      : fullQuery && typeof fullQuery === 'object'
      ? fullQuery
      : {
          ownId: isTmdbOrImdbId(idOrQuery) ? '' : idOrQuery,
          type: mediaType,
          season: season,
          episode: episode,
          isTv: mediaType !== 'movie'
        };
  try {
    var epId = await resolveEpId(query, typeof idOrQuery === 'string' ? idOrQuery : '');
    if (!epId) return [];

    var kVid = generateKey(epId, false);
    var res = await fetchApiJson('/api/DramaList/Episode/' + epId + '.png?err=false&ts=&time=&kkey=' + kVid);
    if (!res || !res.data || !res.data.Video) return [];
    var videoUrl = String(res.data.Video).trim();
    if (videoUrl.indexOf('//') === 0) videoUrl = 'https:' + videoUrl;
    if (!/^https?:\/\//i.test(videoUrl)) return [];

    var subs = [];
    try {
      var kSub = generateKey(epId, true);
      var subRes = await fetchApiJson('/api/Sub/' + epId + '?kkey=' + kSub);
      if (subRes && Array.isArray(subRes.data)) {
        for (var i = 0; i < subRes.data.length; i++) {
          var s = subRes.data[i];
          if (!s || !s.src) continue;
          // Encrypted .txt/.txt1 subtitle payloads cannot be decrypted as direct URLs inside VyseTV's player.
          if (/\.txt\d*(?:$|\?)/i.test(s.src)) continue;
          subs.push({
            url: s.src,
            lang: String(s.land || 'en').toLowerCase(),
            label: String(s.label || s.land || 'Sub'),
            headers: { Referer: res.base + '/', Origin: res.base }
          });
        }
      }
    } catch (_) {}

    return [
      {
        name: 'KissKH',
        title: 'KissKH (' + (videoUrl.indexOf('.m3u8') >= 0 ? 'HLS' : 'MP4') + ')',
        url: videoUrl,
        type: videoUrl.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4',
        quality: 'Auto',
        headers: { Referer: res.base + '/', Origin: res.base },
        subtitles: subs
      }
    ];
  } catch (e) {
    console.log('[KissKH] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
