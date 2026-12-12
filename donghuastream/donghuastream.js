// DonghuaStream scraper extension for VyseTV (https://donghuastream.org)
// Supports getCatalog (Ongoing, Latest, Movies, Search, Genres), getMeta, and
// getStreams via Ok.ru (1080p MP4/HLS), Dailymotion (HLS), Rumble (MP4/HLS), and Odysee.

var cheerio = require('cheerio');

var BASE = 'https://donghuastream.org';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s || s.indexOf('data:') === 0) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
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
  return String(id || '').replace(/^\/+|\/+$/g, '').replace(/~/g, '/');
}

function isNumericId(v) {
  return /^\d+$/.test(String(v || '').trim()) || /^tt\d+$/i.test(String(v || '').trim());
}

async function fetchSite(path) {
  var url = BASE + path;
  var res = await http(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: BASE + '/' },
    timeout: 12000
  });
  if (res.status !== 200 || !res.text) return null;
  return res.text;
}

function parseCatalogHtml(html, mediaType) {
  var $ = cheerio.load(html);
  var metas = [];
  var seen = {};
  $('article.bs, .listupd .bs, .bs').each(function (_, el) {
    var a = $(el).find('a[href]').first();
    var href = a.attr('href') || '';
    var p = pathFromHref(href);
    if (!p || p.indexOf('anime/') !== 0 || seen[p]) return;
    seen[p] = true;

    var title = (
      $(el).find('.tt h2').first().text() ||
      $(el).find('.tt').first().text() ||
      a.attr('title') ||
      p
    )
      .replace(/\s+/g, ' ')
      .trim();
    var img = $(el).find('img').first();
    var poster = absUrl(img.attr('data-src') || img.attr('data-lazy-src') || img.attr('src') || '');
    var statusText = $(el).find('.epx').first().text().trim();

    metas.push({
      id: encodeId(p),
      type: mediaType || 'series',
      name: decodeEntities(title),
      poster: poster,
      posterShape: 'poster',
      description: statusText
    });
  });
  return metas;
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'donghuastream_latest');
  var skip = Number(q.skip || extra.skip || 0);
  var page = Number(q.page || 0) || (skip > 0 ? Math.floor(skip / 20) + 1 : 1);
  if (page < 1) page = 1;

  var path;
  if (search) {
    path = (page > 1 ? '/page/' + page + '/' : '/') + '?s=' + encodeURIComponent(search);
  } else if (genre) {
    var slug = genre.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    path = '/genres/' + slug + '/' + (page > 1 ? 'page/' + page + '/' : '');
  } else if (catalogId === 'donghuastream_ongoing') {
    path = '/anime/?status=ongoing&order=update&page=' + page;
  } else if (catalogId === 'donghuastream_movies') {
    path = '/anime/?type=movie&order=update&page=' + page;
  } else {
    path = '/anime/?order=update&page=' + page;
  }

  var html = await fetchSite(path);
  if (!html) return { metas: [] };
  return { metas: parseCatalogHtml(html, catalogId === 'donghuastream_movies' ? 'movie' : 'series') };
}

function extractEpisodeNumber(numText, titleText, indexFallback) {
  var m = String(numText || '').match(/(\d+(?:\.\d+)?)/) || String(titleText || '').match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : indexFallback;
}

async function getMeta(args) {
  var q = args || {};
  var path = decodeIdPath(q.id);
  if (!path) return { meta: null };
  var html = await fetchSite('/' + path + '/');
  if (!html) return { meta: null };

  var $ = cheerio.load(html);
  var name = decodeEntities($('h1.entry-title').first().text() || path).trim();
  var poster = absUrl(
    $('.thumb img').first().attr('data-src') ||
      $('.thumb img').first().attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      ''
  );
  var desc = decodeEntities($('.entry-content p, .synp p').first().text() || '').trim();
  var genres = [];
  $('.genxed a').each(function (_, el) {
    var g = $(el).text().trim();
    if (g) genres.push(g);
  });

  var videos = [];
  var seen = {};
  var raw = [];
  $('.eplister ul li a[href]').each(function (_, el) {
    raw.push(el);
  });
  raw.reverse();

  for (var i = 0; i < raw.length; i++) {
    var el = raw[i];
    var href = $(el).attr('href') || '';
    var epPath = pathFromHref(href);
    if (!epPath || seen[epPath]) continue;
    seen[epPath] = true;
    var numStr = $(el).find('.epl-num').text().trim();
    var titleStr = $(el).find('.epl-title').text().trim() || 'Episode ' + (i + 1);
    videos.push({
      id: encodeId(path) + '::' + encodeId(epPath),
      title: decodeEntities(titleStr),
      season: 1,
      episode: extractEpisodeNumber(numStr, titleStr, i + 1),
      thumbnail: poster
    });
  }

  return {
    meta: {
      id: encodeId(path),
      type: q.type === 'movie' ? 'movie' : 'series',
      name: name,
      poster: poster,
      background: poster,
      description: desc,
      genres: genres,
      videos: videos
    }
  };
}

function extractMirrors(html) {
  var $ = cheerio.load(html);
  var mirrors = [];
  var seen = {};
  $('select.mirror option').each(function (_, el) {
    var val = String($(el).attr('value') || '').trim();
    var label = $(el).text().trim();
    if (!val) return;
    var decoded = val.indexOf('http') === 0 || val.indexOf('<iframe') >= 0 ? val : decodeBase64(val);
    var m = decoded.match(/src=["']([^"']+)["']/i);
    var url = m ? m[1] : /^https?:|^\/\//.test(decoded) ? decoded : '';
    if (!url) return;
    if (url.indexOf('//') === 0) url = 'https:' + url;
    if (seen[url]) return;
    seen[url] = true;
    mirrors.push({ label: label, embedUrl: url });
  });
  return mirrors;
}

async function resolveDailymotion(embedUrl, label) {
  var m = /[?&]video=([a-zA-Z0-9]+)|\/(?:embed\/)?video\/([a-zA-Z0-9]+)/i.exec(embedUrl);
  var vid = m ? m[1] || m[2] : '';
  if (!vid) return [];
  var r = await http('https://www.dailymotion.com/player/metadata/video/' + vid, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: 'https://www.dailymotion.com/' },
    timeout: 10000
  });
  if (r.status !== 200 || !r.text) return [];
  try {
    var data = JSON.parse(r.text);
    var q = data && data.qualities && data.qualities.auto;
    if (!Array.isArray(q) || !q[0] || !q[0].url) return [];
    return [
      {
        name: 'DonghuaStream · Dailymotion',
        title: label || 'Dailymotion HLS',
        url: q[0].url,
        type: 'hls',
        quality: 'Auto',
        headers: { 'User-Agent': UA, Referer: 'https://www.dailymotion.com/' }
      }
    ];
  } catch (_) {
    return [];
  }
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
    var rankQ = { full: '1080p', hd: '720p', sd: '480p', low: '360p' };
    if (Array.isArray(meta.videos)) {
      for (var i = meta.videos.length - 1; i >= 0; i--) {
        var v = meta.videos[i];
        if (!v || !v.url) continue;
        var qn = String(v.name || '').toLowerCase();
        if (qn === 'mobile' || qn === 'lowest') continue;
        out.push({
          name: 'DonghuaStream · Ok.ru',
          title: (label || 'Ok.ru') + ' (' + (rankQ[qn] || 'HD') + ')',
          url: v.url,
          type: 'mp4',
          quality: rankQ[qn] || 'HD',
          headers: { 'User-Agent': UA, Referer: 'https://ok.ru/' }
        });
      }
    }
    if (meta.hlsManifestUrl) {
      out.push({
        name: 'DonghuaStream · Ok.ru HLS',
        title: (label || 'Ok.ru') + ' (HLS)',
        url: meta.hlsManifestUrl,
        type: 'hls',
        quality: 'Auto',
        headers: { 'User-Agent': UA, Referer: 'https://ok.ru/' }
      });
    }
    return out;
  } catch (_) {
    return [];
  }
}

async function resolveRumble(embedUrl, label) {
  var m = /\/embed\/([a-zA-Z0-9]+)/i.exec(embedUrl);
  if (!m) return [];
  var r = await http('https://rumble.com/embedJS/u3/?request=video&ver=2&v=' + m[1], {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: 'https://rumble.com/' },
    timeout: 10000
  });
  if (r.status !== 200 || !r.text) return [];
  try {
    var data = JSON.parse(r.text);
    var out = [];
    var ua = data && data.ua;
    if (ua && ua.mp4) {
      var resOrder = ['1080', '720', '480', '360'];
      for (var i = 0; i < resOrder.length; i++) {
        var k = resOrder[i];
        if (ua.mp4[k] && ua.mp4[k].url) {
          out.push({
            name: 'DonghuaStream · Rumble',
            title: (label || 'Rumble') + ' (' + k + 'p)',
            url: ua.mp4[k].url,
            type: 'mp4',
            quality: k + 'p',
            headers: { 'User-Agent': UA, Referer: 'https://rumble.com/' }
          });
        }
      }
    }
    if (ua && ua.hls && ua.hls.auto && ua.hls.auto.url) {
      out.push({
        name: 'DonghuaStream · Rumble HLS',
        title: (label || 'Rumble') + ' (HLS)',
        url: ua.hls.auto.url,
        type: 'hls',
        quality: 'Auto',
        headers: { 'User-Agent': UA, Referer: 'https://rumble.com/' }
      });
    }
    return out;
  } catch (_) {
    return [];
  }
}

async function resolveMirror(m) {
  var u = m.embedUrl;
  if (/dailymotion\.com|dai\.ly/i.test(u)) return resolveDailymotion(u, m.label);
  if (/ok\.ru|odnoklassniki\.ru/i.test(u)) return resolveOkRu(u, m.label);
  if (/rumble\.com/i.test(u)) return resolveRumble(u, m.label);
  return [];
}

async function getStreams(idOrQuery, mediaType, season, episode, fullQuery) {
  var query =
    typeof idOrQuery === 'object' && idOrQuery !== null
      ? idOrQuery
      : fullQuery && typeof fullQuery === 'object'
      ? fullQuery
      : { ownId: isNumericId(idOrQuery) ? '' : idOrQuery, type: mediaType, season: season, episode: episode };
  try {
    var epPath = '';
    var own = String(query.ownId || (typeof idOrQuery === 'string' && !isNumericId(idOrQuery) ? idOrQuery : '') || '').trim();
    if (own) {
      if (own.indexOf('::') >= 0) epPath = decodeIdPath(own.split('::')[1]);
      else {
        var metaDirect = await getMeta({ id: own, type: query.isTv === false ? 'movie' : 'series' });
        var vidsDirect = (metaDirect && metaDirect.meta && metaDirect.meta.videos) || [];
        var epTarget = Number(query.episode || 1);
        for (var i = 0; i < vidsDirect.length; i++) {
          if (Number(vidsDirect[i].episode) === epTarget) {
            epPath = decodeIdPath(String(vidsDirect[i].id).split('::')[1] || '');
            break;
          }
        }
        if (!epPath && vidsDirect[0]) epPath = decodeIdPath(String(vidsDirect[0].id).split('::')[1] || '');
      }
    } else if (query.title || query.name) {
      var cat = await getCatalog({ search: String(query.title || query.name) });
      var metas = (cat && cat.metas) || [];
      var hit =
        typeof rankMatches === 'function'
          ? (rankMatches(metas, query, function (m) {
              return m.name;
            }) || [])[0] || metas[0]
          : metas[0];
      if (hit) {
        var metaRes = await getMeta({ id: hit.id, type: hit.type });
        var vids = (metaRes && metaRes.meta && metaRes.meta.videos) || [];
        var epNum = Number(query.episode || 1);
        for (var j = 0; j < vids.length; j++) {
          if (Number(vids[j].episode) === epNum) {
            epPath = decodeIdPath(String(vids[j].id).split('::')[1] || '');
            break;
          }
        }
        if (!epPath && vids[0]) epPath = decodeIdPath(String(vids[0].id).split('::')[1] || '');
      }
    }
    if (!epPath) return [];

    var epHtml = await fetchSite('/' + epPath + '/');
    if (!epHtml) return [];
    var mirrors = extractMirrors(epHtml);
    if (!mirrors.length) return [];

    var lists = await Promise.all(mirrors.slice(0, 12).map(resolveMirror));
    var out = [];
    for (var x = 0; x < lists.length; x++) {
      for (var y = 0; y < lists[x].length; y++) out.push(lists[x][y]);
    }
    return out;
  } catch (e) {
    console.log('[DonghuaStream] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
