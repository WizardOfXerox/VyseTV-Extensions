// KissAsian scraper extension for VyseTV (https://kissasian.com.ci)
// Resolves regional Asian & Filipino drama/movie catalogs, episodes, dual-CDN HLS streams, and SRT/VTT subtitles.

var cheerio = require('cheerio');

var BASE = 'https://kissasian.com.ci';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u, base) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  var root = base || BASE;
  return root + (s.charAt(0) === '/' ? s : '/' + s);
}

function seriesSlug(href) {
  var m = String(href || '').match(/\/series\/([^/?#]+)/i);
  if (m) return m[1].replace(/^\/+|\/+$/g, '');
  var seg = String(href || '')
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/+|\/+$/g, '')
    .split('/')[0];
  return seg;
}

function episodeSlug(href) {
  var path = String(href || '')
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/+|\/+$/g, '');
  return path.split('/')[0] || '';
}

function episodeNum(slug, label) {
  var m = String(label || slug || '').match(/(?:episode|ep)[\s-]*(\d+(?:\.\d+)?)/i);
  if (m) return parseInt(m[1], 10);
  var tail = String(slug || '').match(/-(\d+)$/);
  return tail ? parseInt(tail[1], 10) : 1;
}

function countryPath(genre) {
  var g = String(genre || '').trim().toLowerCase();
  if (g.indexOf('china') >= 0) return '/country/china/';
  if (g.indexOf('japan') >= 0) return '/country/japan/';
  if (g.indexOf('thai') >= 0) return '/country/thailand/';
  if (g.indexOf('taiwan') >= 0) return '/country/taiwan/';
  if (g.indexOf('hong') >= 0) return '/country/hong-kong/';
  if (g.indexOf('phil') >= 0) return '/country/philippines/';
  return '/country/south-korea/';
}

function bgImageFromStyle(style) {
  var m = String(style || '').match(/url\(['"]?([^'")]+)['"]?\)/i);
  return m ? absUrl(m[1]) : '';
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'kissasian_kdrama');

  var page = q.pageToken ? parseInt(String(q.pageToken), 10) : 0;
  if (!page || isNaN(page)) {
    var skip = Number(q.skip || extra.skip || 0);
    page = skip > 0 ? Math.floor(skip / 24) + 1 : Number(q.page || 1);
  }
  if (!page || page < 1) page = 1;

  var url;
  if (search) {
    url =
      BASE +
      (page > 1 ? '/page/' + page + '/' : '/') +
      '?s=' +
      encodeURIComponent(search) +
      '&type=movies';
  } else if (genre) {
    url = BASE + countryPath(genre) + (page > 1 ? 'page/' + page + '/' : '');
  } else if (catalogId === 'kissasian_cdrama') {
    url = BASE + '/country/china/' + (page > 1 ? 'page/' + page + '/' : '');
  } else if (catalogId === 'kissasian_pinoy') {
    url = BASE + '/country/philippines/' + (page > 1 ? 'page/' + page + '/' : '');
  } else {
    url = BASE + '/country/south-korea/' + (page > 1 ? 'page/' + page + '/' : '');
  }

  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { metas: [] };

  var $ = cheerio.load(res.text);
  var seen = {};
  var metas = [];

  $('.content-left ul.list-episode-item li, .content-left a[href*="/series/"]').each(function (_, el) {
    var node = $(el);
    var a = node.is('a') ? node : node.find('a[href*="/series/"]').first();
    var href = a.attr('href') || '';
    var slug = seriesSlug(href);
    if (!slug || seen[slug]) return;
    seen[slug] = true;

    var img = node.find('img').first();
    var name = (
      node.find('h3.title, .title').first().text() ||
      a.attr('title') ||
      img.attr('alt') ||
      slug.replace(/-/g, ' ')
    ).trim();
    var poster = absUrl(
      img.attr('data-original') ||
        img.attr('data-src') ||
        img.attr('src') ||
        bgImageFromStyle(node.find('.cover').attr('style')) ||
        ''
    );

    metas.push({
      id: slug,
      type: 'series',
      name: name,
      poster: poster,
      posterShape: 'poster'
    });
  });

  var hasNext = $('.pagination li.next a, .nav-links a.next').length > 0;
  return {
    metas: metas,
    nextPageToken: hasNext && metas.length > 0 ? String(page + 1) : undefined
  };
}

async function getMeta(args) {
  var q = args || {};
  var raw = String(q.id || '').replace(/^\/?series\//i, '').trim();
  if (!raw) return { meta: null };
  var slug = raw.split('::')[0].split(':')[0];
  var pageUrl = BASE + '/series/' + slug + '/';

  var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };

  var $ = cheerio.load(res.text);
  var name = ($('h1').first().text() || slug.replace(/-/g, ' ')).trim();
  var poster = absUrl(
    $('.img img, .details .img img').first().attr('data-original') ||
      $('.img img, .details .img img').first().attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      ''
  );
  var background = absUrl($('meta[property="og:image"]').attr('content') || poster);

  var desc = '';
  $('.info p, .details p').each(function (_, el) {
    var t = $(el).text().trim();
    if (t && !/^(Description|Country|Status|Released|Genre)/i.test(t) && t.length > desc.length) {
      desc = t;
    }
  });
  if (!desc) desc = ($('meta[name="description"]').attr('content') || '').trim();

  var genres = [];
  var gSeen = {};
  $('a[href*="/genre/"], a[href*="/country/"]').each(function (_, el) {
    var g = $(el).text().trim();
    if (g && !gSeen[g] && g.length < 32) {
      gSeen[g] = true;
      genres.push(g);
    }
  });

  var epByNum = {};
  $('.all-episode a[href*="episode"], ul.list-episode-item-2 a[href*="episode"], a[href*="-episode-"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    var epSlug = episodeSlug(href);
    if (!epSlug) return;
    var num = episodeNum(epSlug, $(el).text());
    if (!epByNum[num]) {
      epByNum[num] = {
        id: slug + '::' + epSlug,
        title: 'Episode ' + num,
        season: 1,
        episode: num,
        thumbnail: background || poster
      };
    }
  });

  var videos = Object.keys(epByNum)
    .map(function (k) {
      return epByNum[k];
    })
    .sort(function (a, b) {
      return a.episode - b.episode;
    });

  return {
    meta: {
      id: slug,
      type: 'series',
      name: name,
      poster: poster,
      background: background || poster,
      description: desc,
      genres: genres,
      videos: videos
    }
  };
}

async function resolveEpisodeSlug(query) {
  var own = query && query.ownId ? String(query.ownId).trim() : '';
  if (own && !/^\d+$/.test(own) && !/^tt\d+$/i.test(own)) {
    if (own.indexOf('::') >= 0) return own.split('::')[1];
    return episodeSlug(own);
  }
  var title = String((query && (query.title || query.name)) || '').trim();
  if (!title) return '';
  var cat = await getCatalog({ search: title });
  var metas = (cat && cat.metas) || [];
  var hit =
    typeof rankMatches === 'function'
      ? (rankMatches(metas, query, function (m) {
          return m.name;
        }) || [])[0] || null
      : metas[0] || null;
  if (!hit) return '';
  var epNum = Number((query && query.episode) || 1);
  var metaRes = await getMeta({ id: hit.id });
  var vids = (metaRes && metaRes.meta && metaRes.meta.videos) || [];
  for (var i = 0; i < vids.length; i++) {
    if (Number(vids[i].episode) === epNum) return String(vids[i].id).split('::')[1] || '';
  }
  return vids[0] ? String(vids[0].id).split('::')[1] || '' : '';
}

async function fetchSubtitles(subApi, embUrl) {
  if (!subApi) return [];
  var originMatch = embUrl.match(/^(https?:\/\/[^/]+)/i);
  var origin = originMatch ? originMatch[1] : 'https://catalog.dramavibe.cfd';
  var res = await http(subApi, {
    headers: { 'User-Agent': UA, Referer: embUrl, Origin: origin, Accept: 'application/json' }
  });
  if (res.status !== 200 || !res.text) return [];
  try {
    var arr = JSON.parse(res.text);
    if (!Array.isArray(arr)) return [];
    var subs = [];
    for (var i = 0; i < arr.length; i++) {
      var item = arr[i];
      if (!item || !item.url) continue;
      var lang = String(item.lang || 'en').toLowerCase();
      subs.push({
        url: item.url,
        lang: lang,
        label: lang === 'en' ? 'English' : lang.toUpperCase()
      });
    }
    return subs;
  } catch (_) {
    return [];
  }
}

async function getStreams(idOrQuery, mediaType, season, episode, fullQuery) {
  var query =
    typeof idOrQuery === 'object' && idOrQuery !== null
      ? idOrQuery
      : fullQuery && typeof fullQuery === 'object'
      ? fullQuery
      : { ownId: idOrQuery, type: mediaType, season: season, episode: episode };
  try {
    var epSlug = await resolveEpisodeSlug(query);
    if (!epSlug) return [];

    var epUrl = BASE + '/' + epSlug + '/';
    var epRes = await http(epUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (epRes.status !== 200 || !epRes.text) return [];

    var $ = cheerio.load(epRes.text);
    var embeds = [];
    var seenEmb = {};
    $('iframe[src*="player_embed"], [data-video*="player_embed"]').each(function (_, el) {
      var u = $(el).attr('src') || $(el).attr('data-video') || '';
      if (u && !seenEmb[u]) {
        seenEmb[u] = true;
        embeds.push(absUrl(u));
      }
    });

    var out = [];
    for (var i = 0; i < embeds.length; i++) {
      var embUrl = embeds[i];
      var embRes = await http(embUrl, { headers: { 'User-Agent': UA, Referer: epUrl } });
      if (embRes.status !== 200 || !embRes.text) continue;

      var subMatch = embRes.text.match(/var\s+subApi\s*=\s*["']([^"']+)["']/);
      var epIdMatch = embRes.text.match(/player_source\.php\?episode=([^'"+\s]+)['"]\s*\+\s*(\d+)/) ||
        embRes.text.match(/episode=(\d+)/);
      var embEpId = epIdMatch ? (epIdMatch[2] || epIdMatch[1]) : '';
      if (!embEpId) continue;

      var embOrigin = (embUrl.match(/^(https?:\/\/[^/]+)/i) || ['', 'https://catalog.dramavibe.cfd'])[1];
      var srcUrl = embOrigin + '/player_source.php?episode=' + embEpId;

      var subtitles = await fetchSubtitles(subMatch ? subMatch[1] : '', embUrl);
      var srcRes = await http(srcUrl, {
        headers: { 'User-Agent': UA, Referer: embUrl, Accept: 'application/json' }
      });
      if (srcRes.status !== 200 || !srcRes.text) continue;

      var parsed;
      try {
        parsed = JSON.parse(srcRes.text);
      } catch (_) {
        parsed = null;
      }
      if (!parsed || !parsed.ok) continue;

      var list = Array.isArray(parsed.list) && parsed.list.length ? parsed.list : [parsed.src];
      for (var j = 0; j < list.length; j++) {
        var m3u8 = list[j];
        if (!m3u8) continue;
        out.push({
          url: m3u8,
          type: 'hls',
          quality: '1080p',
          server: 'KissAsian Drama CDN ' + (j + 1),
          headers: { Referer: embOrigin + '/', Origin: embOrigin, 'User-Agent': UA },
          subtitles: subtitles
        });
      }
    }

    return out;
  } catch (e) {
    console.log('[KissAsian] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
