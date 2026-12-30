// AnimeGG scraper extension for VyseTV (https://www.animegg.org)
// Supports getCatalog (Latest Releases, Popular Anime, Search), getMeta (Sub/Dub series),
// and getStreams via AnimeGG /embed/{id} -> videoSources direct MP4 (1080p/720p/480p).

var cheerio = require('cheerio');

var BASE = 'https://www.animegg.org';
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

function isNumericId(v) {
  return /^\d+$/.test(String(v || '').trim()) || /^tt\d+$/i.test(String(v || '').trim());
}

function cleanSlug(href) {
  return String(href || '')
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/+|\/+$/g, '')
    .replace(/^series\//i, '')
    .replace(/-episode-\d+.*$/i, '');
}

function encodeEpId(epPath) {
  return String(epPath || '')
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/[?#].*$/, '')
    .replace(/^\/+|\/+$/g, '');
}

function titleFromSlug(slug) {
  return String(slug || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, function (c) {
      return c.toUpperCase();
    })
    .trim();
}

async function fetchText(url, referer) {
  var res = await http(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: referer || BASE + '/' },
    timeout: 12000
  });
  return res.status === 200 && res.text ? res.text : null;
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var catalogId = String(q.catalogId || q.id || 'animegg_releases');

  var url;
  if (search) {
    url = BASE + '/search/?q=' + encodeURIComponent(search);
  } else if (catalogId === 'animegg_popular') {
    url = BASE + '/popular-series';
  } else {
    url = BASE + '/releases';
  }

  var html = await fetchText(url);
  if (!html) return { metas: [] };

  var $ = cheerio.load(html);
  var seen = {};
  var metas = [];

  $('a[href*="/series/"], a.mse, ul.popanime li a, .newest a[href*="-episode-"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    var slug = cleanSlug(href);
    if (!slug || seen[slug]) return;
    if (slug.indexOf('/') >= 0) return;
    seen[slug] = true;

    var img = $(el).find('img').first();
    var poster = absUrl(img.attr('data-src') || img.attr('src') || '');
    var rawTitle =
      $(el).find('.title, .anititle, strong, h2, h3').first().text().trim() ||
      $(el).attr('title') ||
      img.attr('alt') ||
      $(el).text().trim() ||
      titleFromSlug(slug);
    var title = rawTitle.replace(/\s+/g, ' ').replace(/\s*Episode\s*\d+.*$/i, '').trim() || titleFromSlug(slug);

    metas.push({
      id: slug,
      type: 'series',
      name: title,
      poster: poster,
      posterShape: 'poster'
    });
  });

  return { metas: metas.slice(0, 60) };
}

async function getMeta(args) {
  var q = args || {};
  var slug = cleanSlug(q.id);
  if (!slug) return { meta: null };
  var url = BASE + '/series/' + slug;
  var html = await fetchText(url);
  if (!html) return { meta: null };

  var $ = cheerio.load(html);
  var name = ($('h1').first().text() || titleFromSlug(slug)).replace(/\s+/g, ' ').trim();
  var poster = absUrl(
    $('.media-left img, .series-poster img, img.media-object').first().attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      ''
  );
  var desc = ($('.ptext, .series-description, meta[name="description"]').first().text() || $('meta[name="description"]').attr('content') || '').trim();
  var genres = [];
  $('.tag a, a[href*="/genres/"]').each(function (_, el) {
    var g = $(el).text().trim();
    if (g && genres.indexOf(g) < 0) genres.push(g);
  });

  var raw = [];
  var seen = {};
  $('a[href*="-episode-"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    var epPath = encodeEpId(href);
    if (!epPath || epPath.indexOf(slug + '-episode-') !== 0 || seen[epPath]) return;
    seen[epPath] = true;
    var numMatch = epPath.match(/-episode-(\d+)/i);
    var epNum = numMatch ? parseInt(numMatch[1], 10) : raw.length + 1;
    var label = $(el).find('strong').first().text().trim() || 'Episode ' + epNum;
    raw.push({
      id: slug + '::' + epPath,
      title: label,
      episode: epNum,
      season: 1
    });
  });
  raw.sort(function (a, b) {
    return a.episode - b.episode;
  });

  return {
    meta: {
      id: slug,
      type: 'series',
      name: name,
      poster: poster,
      background: poster,
      description: desc,
      genres: genres,
      videos: raw
    }
  };
}

function parseVideoSources(embedHtml, modeLabel, referer) {
  var out = [];
  var m = embedHtml.match(/videoSources\s*=\s*(\[[\s\S]*?\])\s*;/);
  if (!m) return out;
  var re = /\{[^}]*file\s*:\s*["']([^"']+)["'][^}]*label\s*:\s*["']([^"']+)["'][^}]*\}/g;
  var hit;
  while ((hit = re.exec(m[1])) !== null) {
    var src = absUrl(hit[1]);
    var label = String(hit[2] || 'Auto').trim();
    if (!src) continue;
    out.push({
      name: 'AnimeGG' + (modeLabel ? ' (' + modeLabel + ')' : ''),
      title: label + (modeLabel ? ' · ' + modeLabel : ''),
      url: src,
      quality: label,
      headers: { Referer: referer, 'User-Agent': UA }
    });
  }
  out.sort(function (a, b) {
    var ha = parseInt(a.quality, 10) || 0;
    var hb = parseInt(b.quality, 10) || 0;
    return hb - ha;
  });
  return out;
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
    if (own && own.indexOf('::') >= 0) {
      epPath = own.split('::')[1];
    } else if (own) {
      var epN = Number(query.episode || 1);
      epPath = cleanSlug(own) + '-episode-' + epN;
    } else if (query.title || query.name) {
      var cat = await getCatalog({ search: String(query.title || query.name) });
      var metas = (cat && cat.metas) || [];
      if (metas[0]) epPath = metas[0].id + '-episode-' + Number(query.episode || 1);
    }
    if (!epPath) return [];

    var epUrl = BASE + '/' + encodeEpId(epPath);
    var epHtml = await fetchText(epUrl);
    if (!epHtml) return [];

    var $ = cheerio.load(epHtml);
    var embeds = [];
    var seen = {};
    $('iframe[src*="/embed/"], a[data-id]').each(function (_, el) {
      var src = $(el).attr('src') || '';
      var did = $(el).attr('data-id') || '';
      var path = src && src.indexOf('/embed/') >= 0 ? src : did ? '/embed/' + did : '';
      if (!path || seen[path]) return;
      seen[path] = true;
      var txt = ($(el).text() || '').toLowerCase();
      var mode = txt.indexOf('dub') >= 0 ? 'Dub' : txt.indexOf('sub') >= 0 ? 'Sub' : '';
      embeds.push({ url: absUrl(path), mode: mode });
    });

    var lists = await Promise.all(
      embeds.slice(0, 4).map(async function (emb) {
        var eh = await fetchText(emb.url, epUrl);
        return eh ? parseVideoSources(eh, emb.mode, emb.url) : [];
      })
    );
    var out = [];
    for (var i = 0; i < lists.length; i++) {
      for (var j = 0; j < lists[i].length; j++) out.push(lists[i][j]);
    }
    return out;
  } catch (e) {
    console.log('[AnimeGG] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
