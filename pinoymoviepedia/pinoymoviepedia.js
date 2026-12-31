// Pinoymoviepedia scraper extension for VyseTV (https://pinoymoviepedia.ru)
// Filipino/Pinoy movies & Tagalog-dubbed cinema via no_ajax DooPlay embed containers.
// Primary extractor: abstream.to (direct HLS master.m3u8 + sprite thumbsVtt).
// Backup extractor: voe.sx (redirect + ROT13/base64/shift-3 JSON decoder).

var cheerio = require('cheerio');

var BASE = 'https://pinoymoviepedia.ru';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

var B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';

function base64Decode(input) {
  var str = String(input || '').replace(/[^A-Za-z0-9+/=]/g, '');
  var output = '';
  var i = 0;
  while (i < str.length) {
    var e1 = B64_CHARS.indexOf(str.charAt(i++));
    var e2 = B64_CHARS.indexOf(str.charAt(i++));
    var e3 = B64_CHARS.indexOf(str.charAt(i++));
    var e4 = B64_CHARS.indexOf(str.charAt(i++));
    var c1 = (e1 << 2) | (e2 >> 4);
    var c2 = ((e2 & 15) << 4) | (e3 >> 2);
    var c3 = ((e3 & 3) << 6) | e4;
    output += String.fromCharCode(c1);
    if (e3 !== 64 && e3 >= 0) output += String.fromCharCode(c2);
    if (e4 !== 64 && e4 >= 0) output += String.fromCharCode(c3);
  }
  return output;
}

function rot13(s) {
  return String(s || '').replace(/[a-zA-Z]/g, function (c) {
    var base = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - base + 13) % 26) + base);
  });
}

function decodeVoePayload(encoded) {
  try {
    var step1 = rot13(encoded);
    var step2 = step1.replace(/(@\$|\^\^|~@|%\?|\*~|!!|#&)/g, '');
    var step3 = base64Decode(step2);
    var step4 = '';
    for (var i = 0; i < step3.length; i++) {
      step4 += String.fromCharCode(step3.charCodeAt(i) - 3);
    }
    var step5 = step4.split('').reverse().join('');
    var step6 = base64Decode(step5);
    var obj = JSON.parse(step6);
    return obj && typeof obj === 'object' ? obj : null;
  } catch (_) {
    return null;
  }
}

function absUrl(u, base) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  var root = base || BASE;
  return root + (s.charAt(0) === '/' ? s : '/' + s);
}

function movieSlug(href) {
  var m = String(href || '').match(/\/movies\/([^/?#]+)/i);
  return m ? m[1].replace(/^\/+|\/+$/g, '') : '';
}

function cleanPoster(src) {
  var s = absUrl(src);
  if (!s || /dt_backdrop|no_poster|blank\.gif/i.test(s)) return '';
  return s;
}

function isAdultTitle(title, href) {
  var txt = (String(title || '') + ' ' + String(href || '')).toLowerCase();
  return /\b(vivamax|vmx|pinay[\s-]+sexy|bold|erotic|jugjugan|sarap|boldstar)\b/.test(txt);
}

function originOf(url) {
  var m = String(url || '').match(/^(https?:\/\/[^/]+)/i);
  return m ? m[1] : '';
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'pinoymoviepedia_movies');

  var page = q.pageToken ? parseInt(String(q.pageToken), 10) : 0;
  if (!page || isNaN(page)) {
    var skip = Number(q.skip || extra.skip || 0);
    page = skip > 0 ? Math.floor(skip / 24) + 1 : Number(q.page || 1);
  }
  if (!page || page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + (page > 1 ? '/page/' + page + '/' : '/') + '?s=' + encodeURIComponent(search);
  } else if (/^\d{4}$/.test(genre)) {
    url = BASE + '/release/' + genre + '/' + (page > 1 ? 'page/' + page + '/' : '');
  } else {
    url = BASE + '/movies/' + (page > 1 ? 'page/' + page + '/' : '');
  }

  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { metas: [] };

  var $ = cheerio.load(res.text);
  var seen = {};
  var metas = [];

  function pushCard(href, title, poster, year) {
    var slug = movieSlug(href);
    var cleanTitle = String(title || '').replace(/\s+/g, ' ').trim();
    if (!slug || !cleanTitle || seen[slug]) return;
    if (catalogId !== 'pinoymoviepedia_all' && isAdultTitle(cleanTitle, href)) return;
    seen[slug] = true;
    metas.push({
      id: 'pmp_' + slug,
      type: 'movie',
      name: cleanTitle,
      poster: cleanPoster(poster),
      posterShape: 'poster',
      releaseInfo: year || ''
    });
  }

  if (search) {
    $('.result-item article').each(function (_, el) {
      var node = $(el);
      var a = node.find('.title a[href*="/movies/"]').first();
      var img = node.find('img').first();
      var year = node.find('.year').first().text().trim();
      pushCard(a.attr('href'), a.text() || img.attr('alt'), img.attr('data-src') || img.attr('src'), year);
    });
  } else {
    $('article.item').each(function (_, el) {
      var node = $(el);
      var a = node.find('a[href*="/movies/"]').first();
      var img = node.find('img').first();
      var title = node.find('.data h3, h3.title').first().text() || img.attr('alt') || a.attr('title');
      var year = node.find('.data span').first().text().trim();
      pushCard(a.attr('href'), title, img.attr('data-src') || img.attr('src'), year);
    });
  }

  return {
    metas: metas.slice(0, 60),
    nextPageToken: metas.length >= 16 ? String(page + 1) : undefined
  };
}

async function getMeta(args) {
  var rawId = String((args && args.id) || args || '').trim();
  var slug = rawId.replace(/^pmp_/, '').replace(/^\/+|\/+$/g, '');
  if (!slug) return { meta: null };

  var pageUrl = BASE + '/movies/' + slug + '/';
  var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };

  var $ = cheerio.load(res.text);
  var name = $('h1').first().text().trim() || slug.replace(/-/g, ' ');
  var poster = cleanPoster($('.poster img').first().attr('data-src') || $('.poster img').first().attr('src'));
  var bg = cleanPoster($('meta[property="og:image"]').attr('content')) || poster;
  var desc = $('.wp-content p').first().text().trim() || $('meta[name="description"]').attr('content') || '';
  var yearMatch = ($('.date').first().text() + ' ' + name).match(/\b(19\d{2}|20\d{2})\b/);
  var genres = [];
  $('.sgeneros a').each(function (_, el) {
    var g = $(el).text().trim();
    if (g) genres.push(g);
  });

  return {
    meta: {
      id: 'pmp_' + slug,
      type: 'movie',
      name: name,
      poster: poster,
      background: bg,
      description: desc,
      releaseInfo: yearMatch ? yearMatch[1] : '',
      genres: genres
    }
  };
}

async function extractAbstream(embedUrl, referer) {
  var res = await http(embedUrl, { headers: { 'User-Agent': UA, Referer: referer } });
  if (res.status !== 200 || !res.text) return [];
  var origin = originOf(embedUrl);
  var m3u8s = res.text.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/g) || [];
  var seen = {};
  var subs = [];
  var thumbsVtt = '';
  var vttMatches = res.text.match(/(?:https?:\/\/[^\s"'<>\\]+|\/[^\s"'<>\\]+)\.(?:vtt|srt)[^\s"'<>\\]*/gi) || [];
  for (var v = 0; v < vttMatches.length; v++) {
    var raw = vttMatches[v];
    if (/\/srt\/empty\.srt/i.test(raw)) continue;
    var full = raw.charAt(0) === '/' ? origin + raw : raw;
    if (/_sli\.vtt/i.test(full)) {
      if (!thumbsVtt) thumbsVtt = full;
      continue;
    }
    subs.push({
      url: full,
      lang: 'en',
      label: 'English',
      headers: { Referer: origin + '/', Origin: origin, 'User-Agent': UA }
    });
  }

  var out = [];
  for (var i = 0; i < m3u8s.length; i++) {
    var u = m3u8s[i];
    if (seen[u]) continue;
    seen[u] = true;
    var item = {
      url: u,
      type: 'hls',
      quality: 'Auto',
      server: 'PinoyMoviepedia ABStream',
      headers: { Referer: origin + '/', Origin: origin, 'User-Agent': UA },
      subtitles: subs
    };
    if (thumbsVtt) item.thumbsVtt = thumbsVtt;
    out.push(item);
  }
  return out;
}

async function extractVoe(embedUrl, referer) {
  var res = await http(embedUrl, { headers: { 'User-Agent': UA, Referer: referer } });
  if (res.status !== 200 || !res.text) return [];
  var html = res.text;
  var curUrl = res.url || embedUrl;

  var redirMatch = html.match(/window\.location\.href\s*=\s*['"]([^'"]+)['"]/);
  if (redirMatch && redirMatch[1]) {
    var nextUrl = absUrl(redirMatch[1], originOf(curUrl));
    var res2 = await http(nextUrl, { headers: { 'User-Agent': UA, Referer: curUrl } });
    if (res2.status === 200 && res2.text) {
      html = res2.text;
      curUrl = res2.url || nextUrl;
    }
  }

  var origin = originOf(curUrl);
  var jsonMatch = html.match(/<script[^>]*type=["']application\/json["'][^>]*>\s*\[\s*"([^"]+)"\s*\]\s*<\/script>/i);
  if (jsonMatch && jsonMatch[1]) {
    var decoded = decodeVoePayload(jsonMatch[1]);
    if (decoded && decoded.source) {
      var src = String(decoded.source);
      return [
        {
          url: src,
          type: src.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4',
          quality: 'Auto',
          server: 'PinoyMoviepedia VOE',
          headers: { Referer: origin + '/', Origin: origin, 'User-Agent': UA }
        }
      ];
    }
  }

  var direct = html.match(/'hls'\s*:\s*'([^']+)'/);
  if (direct && direct[1]) {
    var decodedHls = base64Decode(direct[1]);
    if (/^https?:\/\//i.test(decodedHls)) {
      return [
        {
          url: decodedHls,
          type: 'hls',
          quality: 'Auto',
          server: 'PinoyMoviepedia VOE',
          headers: { Referer: origin + '/', Origin: origin, 'User-Agent': UA }
        }
      ];
    }
  }
  return [];
}

async function resolveSlug(query) {
  var own = String((query && query.ownId) || '').trim();
  if (own && own.indexOf('pmp_') === 0) return own.slice(4);
  if (own && !/^tt\d+|^tmdb:|^movie\//i.test(own) && own.indexOf('-') >= 0) return own;

  var title = String((query && (query.title || query.name)) || '').trim();
  if (!title) return '';
  var res = await getCatalog({ search: title, catalogId: 'pinoymoviepedia_all' });
  var metas = (res && res.metas) || [];
  if (!metas.length) return '';
  var hit =
    typeof rankMatches === 'function'
      ? (rankMatches(metas, query, function (m) {
          return m.name;
        }) || [])[0] || metas[0]
      : metas[0];
  return hit && hit.id ? hit.id.replace(/^pmp_/, '') : '';
}

async function getStreams(idOrQuery, mediaType, season, episode, fullQuery) {
  var query =
    typeof idOrQuery === 'object' && idOrQuery !== null
      ? idOrQuery
      : fullQuery && typeof fullQuery === 'object'
      ? fullQuery
      : { ownId: String(idOrQuery || ''), type: mediaType || 'movie' };

  try {
    var slug = await resolveSlug(query);
    if (!slug) return [];

    var pageUrl = BASE + '/movies/' + slug + '/';
    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];

    var $ = cheerio.load(res.text);
    var iframes = [];
    var seen = {};
    $('div[id^="source-player-"] iframe, iframe[src*="abstream"], iframe[src*="voe.sx"]').each(function (_, el) {
      var u = absUrl($(el).attr('src') || $(el).attr('data-src'));
      if (u && !seen[u]) {
        seen[u] = true;
        iframes.push(u);
      }
    });

    var out = [];
    for (var i = 0; i < iframes.length; i++) {
      var emb = iframes[i];
      try {
        if (/abstream\./i.test(emb)) {
          var ab = await extractAbstream(emb, pageUrl);
          for (var j = 0; j < ab.length; j++) out.push(ab[j]);
        } else if (/voe\.sx/i.test(emb)) {
          var voe = await extractVoe(emb, pageUrl);
          for (var k = 0; k < voe.length; k++) out.push(voe[k]);
        }
      } catch (_) {}
    }
    return out;
  } catch (e) {
    console.log('[PinoyMoviepedia] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
