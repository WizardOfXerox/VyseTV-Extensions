// AnimeXin scraper extension for VyseTV (https://animexin.dev)
// Supports getCatalog (Ongoing Donghua, Latest, Movies, Search, Genres),
// getMeta (series details + episode list), and getStreams (Dailymotion HLS, Odysee MP4, Ok.ru).

var cheerio = require('cheerio');

var BASES = ['https://animexin.dev'];
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u, base) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s || s.indexOf('data:') === 0) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  var root = base || BASES[0];
  return root + (s.charAt(0) === '/' ? s : '/' + s);
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x2F;/gi, '/');
}

function decodeBase64(b64) {
  try {
    return atob(String(b64 || '').trim());
  } catch (_) {
    return '';
  }
}

function pathFromHref(href) {
  return String(href || '')
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/+|\/+$/g, '');
}

function encodeId(path) {
  return pathFromHref(path).replace(/\//g, '~');
}

function decodeIdPath(id) {
  return String(id || '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/~/g, '/');
}

function isNumericId(v) {
  return /^\d+$/.test(String(v || '').trim()) || /^tt\d+$/i.test(String(v || '').trim());
}

function genreSlug(g) {
  return String(g || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractEpisodeNum(text, slug) {
  var m = String(text || '').match(/(\d+(?:\.\d+)?)/);
  if (m) return parseFloat(m[1]);
  var sm = String(slug || '').match(/-episode-(\d+(?:\.\d+)?)/i);
  if (sm) return parseFloat(sm[1]);
  return 1;
}

async function fetchSite(pathAndQuery, baseOverride) {
  var bases = baseOverride ? [baseOverride] : BASES;
  var lastErr = '';
  for (var i = 0; i < bases.length; i++) {
    var base = bases[i];
    var url = /^https?:\/\//i.test(pathAndQuery) ? pathAndQuery : base + pathAndQuery;
    try {
      var res = await http(url, {
        method: 'GET',
        headers: {
          'User-Agent': UA,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
          Referer: base + '/'
        },
        timeout: 25000
      });
      if (res.status === 200 && res.text) {
        return { base: base, url: url, html: res.text };
      }
      lastErr = 'HTTP ' + res.status + (res.error ? ' (' + res.error + ')' : '');
    } catch (e) {
      lastErr = String((e && e.message) || e || 'request failed');
    }
  }
  console.log('[AnimeXin] fetchSite failed for ' + pathAndQuery + ': ' + (lastErr || 'empty response'));
  return { error: lastErr || 'empty response' };
}

function parseCatalogCards(html, base, forcedType) {
  var $ = cheerio.load(html);
  var seen = {};
  var metas = [];

  $('article.bs').each(function (_, el) {
    var node = $(el);
    var a = node.find('a[itemprop="url"], a').first();
    var href = a.attr('href') || '';
    var path = pathFromHref(href);
    if (!path || seen[path]) return;
    seen[path] = true;

    var img = node.find('img').first();
    var h2 = node.find('h2').first().text().trim();
    var titleAttr = (a.attr('title') || img.attr('alt') || '').trim();
    var name = (h2 || titleAttr || path.split('/').pop().replace(/-/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!name) return;

    var poster = absUrl(
      img.attr('data-src') || img.attr('data-lazy-src') || img.attr('src') || '',
      base
    );
    var typez = node.find('.typez').first().text().trim().toLowerCase();
    var itemType = forcedType || (typez === 'movie' ? 'movie' : 'series');

    metas.push({
      id: encodeId(path),
      type: itemType,
      name: name,
      poster: poster,
      posterShape: 'poster'
    });
  });

  var hasNext = $('.hpage a.r, .pagination a.next, a.next.page-numbers').length > 0;
  return { metas: metas, hasNext: hasNext };
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'animexin_ongoing');

  var page = q.pageToken ? parseInt(String(q.pageToken), 10) : 0;
  if (!page || isNaN(page)) {
    var skip = Number(q.skip || extra.skip || 0);
    page = skip > 0 ? Math.floor(skip / 30) + 1 : Number(q.page || 1);
  }
  if (!page || page < 1) page = 1;

  var path;
  var forcedType = catalogId === 'animexin_movies' || q.type === 'movie' ? 'movie' : undefined;
  var qp = page > 1 ? 'page=' + page + '&' : '';
  if (search) {
    path = (page > 1 ? '/page/' + page + '/' : '/') + '?s=' + encodeURIComponent(search);
  } else if (genre) {
    path = '/anime/?' + qp + 'genre[]=' + encodeURIComponent(genreSlug(genre)) + '&order=update';
  } else if (catalogId === 'animexin_movies' || q.type === 'movie') {
    path = '/anime/?' + qp + 'type=movie&order=update';
  } else if (catalogId === 'animexin_latest') {
    path = '/anime/?' + qp + 'order=update';
  } else {
    path = '/anime/?' + qp + 'status=ongoing&order=update';
  }

  var pageRes = await fetchSite(path);
  if (!pageRes || pageRes.error) {
    throw new Error('AnimeXin catalog failed: ' + ((pageRes && pageRes.error) || 'unreachable'));
  }

  var parsed = parseCatalogCards(pageRes.html, pageRes.base, forcedType);
  return {
    metas: parsed.metas,
    nextPageToken: parsed.hasNext && parsed.metas.length > 0 ? String(page + 1) : undefined
  };
}

function extractMirrors(epHtml) {
  var mirrors = [];
  var $ = cheerio.load(epHtml);

  $('select.mirror option').each(function (_, el) {
    var b64 = ($(el).attr('value') || '').trim();
    var label = $(el).text().replace(/\s+/g, ' ').trim();
    if (!b64) return;
    var decoded = decodeBase64(b64);
    var src = /src=["']([^"']+)["']/i.exec(decoded);
    if (src && src[1]) {
      var u = src[1].trim();
      if (u.indexOf('//') === 0) u = 'https:' + u;
      mirrors.push({ label: label, embedUrl: decodeEntities(u) });
    }
  });

  if (!mirrors.length) {
    $('iframe[src]').each(function (_, el) {
      var u = ($(el).attr('src') || '').trim();
      if (u.indexOf('//') === 0) u = 'https:' + u;
      if (/^https?:\/\//i.test(u) && !/facebook|twitter|disqus|googlesyndication/i.test(u)) {
        mirrors.push({ label: 'Default Player', embedUrl: decodeEntities(u) });
      }
    });
  }
  return mirrors;
}

async function getMeta(args) {
  var q = args || {};
  var rawId = String(q.id || '').trim();
  if (!rawId || isNumericId(rawId)) return { meta: null };
  var seriesId = rawId.split('::')[0];
  var seriesPath = decodeIdPath(seriesId);
  if (!seriesPath) return { meta: null };

  var pageRes = await fetchSite('/' + seriesPath + '/');
  if (!pageRes || pageRes.error || !pageRes.html) return { meta: null };

  var $ = cheerio.load(pageRes.html);
  var name = (
    $('h1.entry-title, h1').first().text() ||
    seriesPath.split('/').pop().replace(/-/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();

  var poster = absUrl(
    $('.thumb img').first().attr('data-src') ||
      $('.thumb img').first().attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      '',
    pageRes.base
  );

  var desc = (
    $('.entry-content[itemprop="description"], .entry-content').first().text() ||
    $('meta[name="description"]').attr('content') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();

  var genres = [];
  var gSeen = {};
  $('.genxed a, .mgen a').each(function (_, el) {
    var g = $(el).text().trim();
    if (g && !gSeen[g]) {
      gSeen[g] = true;
      genres.push(g);
    }
  });

  var epMap = {};
  $('.eplister ul li a').each(function (_, el) {
    var a = $(el);
    var href = a.attr('href') || '';
    var epPath = pathFromHref(href);
    if (!epPath) return;
    var numText = a.find('.epl-num').first().text().trim();
    var num = extractEpisodeNum(numText, epPath);
    var epTitle = a.find('.epl-title').first().text().trim() || 'Episode ' + num;
    var key = String(num) + '::' + epPath;
    if (!epMap[num]) {
      epMap[num] = {
        id: seriesId + '::' + encodeId(epPath),
        title: epTitle,
        season: 1,
        episode: num,
        thumbnail: poster
      };
    } else if (!epMap[key]) {
      epMap[key] = {
        id: seriesId + '::' + encodeId(epPath),
        title: epTitle,
        season: 1,
        episode: num,
        thumbnail: poster
      };
    }
  });

  var videos = Object.keys(epMap)
    .filter(function (k) {
      return k.indexOf('::') < 0;
    })
    .map(function (k) {
      return epMap[k];
    })
    .sort(function (a, b) {
      return a.episode - b.episode;
    });

  if (videos.length === 0 && extractMirrors(pageRes.html).length > 0) {
    videos.push({
      id: seriesId + '::' + seriesId,
      title: name,
      season: 1,
      episode: 1,
      thumbnail: poster
    });
  }

  var speText = $('.spe').text().toLowerCase();
  var isMovie =
    q.type === 'movie' || (/type:\s*movie/i.test(speText) && videos.length <= 1);

  return {
    meta: {
      id: seriesId,
      type: isMovie ? 'movie' : 'series',
      name: name,
      poster: poster,
      background: poster,
      description: desc,
      genres: genres,
      videos: videos
    }
  };
}

function audioFromLabel(label) {
  var low = String(label || '').toLowerCase();
  if (low.indexOf('indones') >= 0 || /\bindo\b/.test(low)) return 'Indonesian';
  if (low.indexOf('english') >= 0 || /\beng\b/.test(low)) return 'English Sub';
  if (low.indexOf('all sub') >= 0) return 'Multi Sub';
  return undefined;
}

async function probeStreamOk(url, headers) {
  try {
    var h = Object.assign({ 'User-Agent': UA, Range: 'bytes=0-64' }, headers || {});
    var r = await http(url, { method: 'GET', headers: h, timeout: 6000 });
    return r.status === 200 || r.status === 206;
  } catch (_) {
    return false;
  }
}

async function resolveDailymotion(embedUrl, label) {
  var m = /[?&]video=([a-zA-Z0-9]+)|\/embed\/video\/([a-zA-Z0-9]+)|\/video\/([a-zA-Z0-9]+)/.exec(
    embedUrl
  );
  if (!m) return [];
  var id = m[1] || m[2] || m[3];
  var r = await http('https://www.dailymotion.com/player/metadata/video/' + id, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: 'https://geo.dailymotion.com/' },
    timeout: 10000
  });
  if (r.status !== 200 || !r.text) return [];
  try {
    var j = JSON.parse(r.text);
    if (j.error) return [];
    var subs = [];
    var subMap = (j.subtitles && j.subtitles.data) || {};
    var subKeys = Object.keys(subMap);
    for (var si = 0; si < subKeys.length; si++) {
      var sk = subKeys[si];
      var sItem = subMap[sk];
      if (!sItem || !Array.isArray(sItem.urls) || !sItem.urls.length) continue;
      subs.push({
        url: sItem.urls[0],
        lang: sk,
        label: sItem.label || sk.toUpperCase()
      });
    }
    var quals = j.qualities || {};
    var order = ['2160', '1440', '1080', '720', '480', 'auto'];
    for (var i = 0; i < order.length; i++) {
      var qKey = order[i];
      var arr = quals[qKey];
      if (!arr || !arr.length) continue;
      for (var k = 0; k < arr.length; k++) {
        var u = arr[k].url;
        if (!u) continue;
        var hdrs = {
          Referer: 'https://www.dailymotion.com/',
          Origin: 'https://www.dailymotion.com'
        };
        if (!(await probeStreamOk(u, hdrs))) continue;
        return [
          {
            name: 'AnimeXin · Dailymotion',
            title: label || 'Dailymotion',
            url: u,
            type: 'hls',
            quality: qKey === 'auto' ? 'Auto' : qKey + 'p',
            audio: audioFromLabel(label),
            headers: hdrs,
            subtitles: subs.length ? subs : undefined
          }
        ];
      }
    }
  } catch (_) {}
  return [];
}

async function resolveOdysee(embedUrl, label) {
  var r = await http(embedUrl, {
    method: 'GET',
    headers: { 'User-Agent': UA },
    timeout: 10000
  });
  if (r.status !== 200 || !r.text) return [];
  var m = /(https:\/\/player\.odycdn\.com\/[^"'\\\s<>]+\.(?:mp4|m3u8)[^"'\\\s<>]*)/i.exec(
    r.text
  );
  if (!m) return [];
  var u = decodeEntities(m[1]);
  if (!(await probeStreamOk(u))) return [];
  return [
    {
      name: 'AnimeXin · Odysee',
      title: label || 'Odysee',
      url: u,
      type: u.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4',
      quality: 'HD',
      audio: audioFromLabel(label)
    }
  ];
}

async function resolveOkRu(embedUrl, label) {
  var r = await http(embedUrl, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: 'https://ok.ru/' },
    timeout: 10000
  });
  if (r.status !== 200 || !r.text) return [];
  var m = /data-options="([^"]+)"/i.exec(r.text);
  if (!m) return [];
  try {
    var outer = JSON.parse(decodeEntities(m[1]));
    var rawMeta = outer && outer.flashvars && outer.flashvars.metadata;
    var meta = typeof rawMeta === 'string' ? JSON.parse(rawMeta) : rawMeta || {};
    var out = [];
    if (Array.isArray(meta.videos)) {
      var rankQ = { full: '1080p', hd: '720p', sd: '480p', low: '360p', lowest: '240p', mobile: '144p' };
      for (var i = meta.videos.length - 1; i >= 0; i--) {
        var v = meta.videos[i];
        if (!v || !v.url) continue;
        var qName = String(v.name || '').toLowerCase();
        if (qName === 'mobile' || qName === 'lowest') continue;
        out.push({
          name: 'AnimeXin · Ok.ru',
          title: (label || 'Ok.ru') + ' (' + (rankQ[qName] || 'HD') + ' MP4)',
          url: v.url,
          type: 'mp4',
          quality: rankQ[qName] || qName.toUpperCase() || 'HD',
          audio: audioFromLabel(label),
          headers: { 'User-Agent': UA, Referer: 'https://ok.ru/' }
        });
      }
    }
    if (meta.hlsManifestUrl) {
      out.push({
        name: 'AnimeXin · Ok.ru HLS',
        title: (label || 'Ok.ru') + ' (HLS)',
        url: meta.hlsManifestUrl,
        type: 'hls',
        quality: 'Auto',
        audio: audioFromLabel(label),
        headers: { 'User-Agent': UA, Referer: 'https://ok.ru/' }
      });
    }
    return out;
  } catch (_) {
    return [];
  }
}

async function resolveDood(embedUrl, label) {
  var originMatch = /^(https?:\/\/[^/]+)/i.exec(embedUrl);
  if (!originMatch) return [];
  var origin = originMatch[1];
  var r = await http(embedUrl, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: BASES[0] + '/' },
    timeout: 10000
  });
  if (r.status !== 200 || !r.text) return [];
  var pMatch = /\/pass_md5\/([^'"\s<>]+)/.exec(r.text);
  if (!pMatch) return [];
  var passRes = await http(origin + pMatch[0], {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: embedUrl },
    timeout: 10000
  });
  if (passRes.status !== 200 || !passRes.text || passRes.text.indexOf('http') !== 0) return [];
  var tokMatch = /[?&]token=([a-zA-Z0-9_-]+)/.exec(r.text);
  var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  var salt = '';
  for (var i = 0; i < 10; i++) salt += chars.charAt(Math.floor(Math.random() * chars.length));
  var finalUrl =
    passRes.text.trim() +
    salt +
    (tokMatch ? '?token=' + tokMatch[1] + '&expiry=' + Date.now() : '');
  var hdrs = { Referer: origin + '/' };
  if (!(await probeStreamOk(finalUrl, hdrs))) return [];
  return [
    {
      name: 'AnimeXin · Dood',
      title: label || 'Dood MP4',
      url: finalUrl,
      type: 'mp4',
      quality: 'HD',
      audio: audioFromLabel(label),
      headers: hdrs
    }
  ];
}

async function resolveMirror(mirror) {
  var u = mirror.embedUrl;
  if (/dailymotion\.com|dai\.ly/i.test(u)) return resolveDailymotion(u, mirror.label);
  if (/odysee\.com/i.test(u)) return resolveOdysee(u, mirror.label);
  if (/ok\.ru|odnoklassniki\.ru/i.test(u)) return resolveOkRu(u, mirror.label);
  if (/dood|d000d|ds2play|my3cloud|playmogo/i.test(u) || /\bdood\b/i.test(mirror.label || '')) {
    return resolveDood(u, mirror.label);
  }
  return [];
}

async function resolveEpisodePath(query, fallbackId) {
  var own = String((query && query.ownId) || fallbackId || '').trim();
  if (own && !isNumericId(own)) {
    if (own.indexOf('::') >= 0) {
      return decodeIdPath(own.split('::')[1]);
    }
    var metaDirect = await getMeta({ id: own, type: query && query.isTv === false ? 'movie' : 'series' });
    var vidsDirect = (metaDirect && metaDirect.meta && metaDirect.meta.videos) || [];
    var epTarget = Number((query && query.episode) || 1);
    for (var i = 0; i < vidsDirect.length; i++) {
      if (Number(vidsDirect[i].episode) === epTarget) {
        return decodeIdPath(String(vidsDirect[i].id).split('::')[1] || '');
      }
    }
    return vidsDirect[0] ? decodeIdPath(String(vidsDirect[0].id).split('::')[1] || '') : decodeIdPath(own);
  }

  var title = String((query && (query.title || query.name)) || '').trim();
  if (!title) return '';

  var hit = null;
  if (typeof searchBest === 'function') {
    hit = await searchBest(
      query,
      async function (text) {
        var cat = await getCatalog({ search: text });
        return (cat && cat.metas) || [];
      },
      function (item) {
        return item.name;
      }
    );
  } else {
    var cat = await getCatalog({ search: title });
    hit = cat.metas && cat.metas[0];
  }
  if (!hit) return '';

  var epNum = Number((query && query.episode) || 1);
  var metaRes = await getMeta({ id: hit.id, type: hit.type });
  var vids = (metaRes && metaRes.meta && metaRes.meta.videos) || [];
  for (var j = 0; j < vids.length; j++) {
    if (Number(vids[j].episode) === epNum) {
      return decodeIdPath(String(vids[j].id).split('::')[1] || '');
    }
  }
  return vids[0] ? decodeIdPath(String(vids[0].id).split('::')[1] || '') : '';
}

async function getStreams(idOrQuery, mediaType, season, episode, fullQuery) {
  var query =
    typeof idOrQuery === 'object' && idOrQuery !== null
      ? idOrQuery
      : fullQuery && typeof fullQuery === 'object'
      ? fullQuery
      : {
          ownId: isNumericId(idOrQuery) ? '' : idOrQuery,
          type: mediaType,
          season: season,
          episode: episode,
          isTv: mediaType !== 'movie'
        };
  try {
    var epPath = await resolveEpisodePath(query, typeof idOrQuery === 'string' ? idOrQuery : '');
    if (!epPath) return [];

    var epRes = await fetchSite('/' + epPath + '/');
    if (!epRes || epRes.error || !epRes.html) return [];

    var mirrors = extractMirrors(epRes.html);
    if (!mirrors.length) return [];

    var lists = await Promise.all(
      mirrors.slice(0, 20).map(function (m) {
        return resolveMirror(m);
      })
    );

    var streams = [];
    for (var i = 0; i < lists.length; i++) {
      for (var k = 0; k < lists[i].length; k++) streams.push(lists[i][k]);
    }

    streams.sort(function (a, b) {
      var rank = function (s) {
        var sc = 0;
        if (s.type === 'mp4') sc += 4;
        if (s.audio === 'English Sub') sc += 2;
        if (String(s.name).indexOf('Odysee') >= 0) sc += 1;
        return sc;
      };
      return rank(b) - rank(a);
    });

    return streams;
  } catch (e) {
    console.log('[AnimeXin] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
