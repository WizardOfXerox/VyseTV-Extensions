// ShortTV Short Dramas scraper extension for VyseTV (https://www.shorttv.live)
// Supports Trending & All Short Dramas, genre categories, live search, free episodes, and 1080p/720p/480p HLS streams.

var cheerio = require('cheerio');

var BASE = 'https://www.shorttv.live';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

var GENRE_PATHS = {
  'mafia romance': '/dramas/mafia-romance-200044',
  'elite families': '/dramas/elite-families-200037',
  'office politics': '/dramas/office-politics-200041',
  'celebrities': '/dramas/celebrities-200040',
  'domestic life': '/dramas/domestic-life-200039',
  'family': '/dramas/family-200033',
  'school days': '/dramas/school-days-200042',
  'cultivation fantasy': '/dramas/cultivation-fantasy-200032',
  'future tech': '/dramas/future-tech-200028',
  'apocalyptic crisis': '/dramas/apocalyptic-crisis-200030',
  'game world': '/dramas/game-world-200035',
  'esports': '/dramas/esports-200036',
  'era of change': '/dramas/era-of-change-200034',
  'mutation': '/dramas/mutation-200029'
};

function isNumericId(v) {
  return /^\d+$/.test(String(v || '').trim()) || /^tt\d+$/i.test(String(v || '').trim());
}

function absUrl(u) {
  if (!u || typeof u !== 'string') return '';
  var s = u.trim().replace(/&amp;/g, '&');
  if (!s || s.indexOf('data:') === 0) return '';
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (/^https?:\/\//i.test(s)) return s;
  return BASE + (s.charAt(0) === '/' ? '' : '/') + s;
}

function extractNuxtArray(html) {
  var $ = cheerio.load(html);
  var raw = $('#__NUXT_DATA__').html() || '';
  if (!raw) return null;
  try {
    var arr = JSON.parse(raw);
    return Array.isArray(arr) ? arr : null;
  } catch (_) {
    return null;
  }
}

function nuxtVal(arr, v) {
  return typeof v === 'number' && v >= 0 && v < arr.length ? arr[v] : v;
}

function titleFromSlug(slug) {
  return String(slug || '')
    .replace(/-\d+$/, '')
    .split('-')
    .filter(Boolean)
    .map(function (w) {
      return w.charAt(0).toUpperCase() + w.slice(1);
    })
    .join(' ');
}

function parseDramaCards(html) {
  var $ = cheerio.load(html);
  var bySlug = {};
  var order = [];

  function record(slug, name, poster) {
    if (!slug) return;
    if (!bySlug[slug]) {
      bySlug[slug] = { id: slug, type: 'shorts', name: '', poster: '', posterShape: 'poster' };
      order.push(slug);
    }
    var item = bySlug[slug];
    if (name && (!item.name || item.name.length < name.length)) item.name = name;
    if (poster && (!item.poster || item.poster.indexOf('shortweb-banner') >= 0)) item.poster = poster;
  }

  $('a[href*="/drama/"]').each(function (_, el) {
    var $a = $(el);
    var href = ($a.attr('href') || '').split('?')[0].split('#')[0];
    var m = /^\/drama\/([A-Za-z0-9_-]+)$/.exec(href);
    if (!m) return;
    var slug = m[1];
    var img = $a.find('img').first();
    var text = $a.find('.card-subtitle, .search-card-title, p, h2, h3').first().text().trim() || $a.text().trim();
    if (!text && img.length) text = (img.attr('alt') || '').trim();

    var poster = '';
    if (img.length) poster = absUrl(img.attr('src') || img.attr('data-src') || '');
    if (!poster) {
      var p = $a.parent();
      for (var hop = 0; hop < 3 && p.length; hop++) {
        var cardImg = p.find('img').first();
        if (cardImg.length) {
          poster = absUrl(cardImg.attr('src') || cardImg.attr('data-src') || '');
          if (!text) text = (cardImg.attr('alt') || '').trim();
          if (poster) break;
        }
        p = p.parent();
      }
    }
    record(slug, text, poster);
  });

  $('a[href*="/episode/"]').each(function (_, el) {
    var $a = $(el);
    var href = ($a.attr('href') || '').split('?')[0].split('#')[0];
    var m = /^\/episode\/([A-Za-z0-9_-]+)-\d+$/.exec(href);
    if (!m) return;
    var slug = m[1];
    var img = $a.find('img').first();
    if (!img.length) return;
    var poster = absUrl(img.attr('src') || img.attr('data-src') || '');
    var name = (img.attr('alt') || '').trim();
    if (bySlug[slug]) record(slug, name, poster);
  });

  var out = [];
  for (var i = 0; i < order.length; i++) {
    var item = bySlug[order[i]];
    if (!item.name) item.name = titleFromSlug(item.id);
    if (item.name) out.push(item);
  }
  return out;
}

function parseEpisodeEntries(html) {
  var arr = extractNuxtArray(html);
  if (!arr) return [];
  var eps = [];
  var seen = {};
  for (var i = 0; i < arr.length; i++) {
    var x = arr[i];
    if (!x || typeof x !== 'object' || Array.isArray(x) || !('episodeNum' in x) || !('encryptedVideoUrl' in x)) continue;
    var num = Number(nuxtVal(arr, x.episodeNum));
    var vidRaw = nuxtVal(arr, x.encryptedVideoUrl);
    if (!num || isNaN(num) || typeof vidRaw !== 'string' || vidRaw.indexOf('{') < 0) continue;
    var urls = null;
    try {
      urls = JSON.parse(vidRaw);
    } catch (_) {
      urls = null;
    }
    if (!urls || (!urls.video_1080 && !urls.video_720 && !urls.video_480)) continue;
    if (seen[num]) continue;
    seen[num] = true;
    eps.push({
      episode: num,
      cover: absUrl(String(nuxtVal(arr, x.frameExtractionCover) || '')),
      urls: urls
    });
  }
  eps.sort(function (a, b) {
    return a.episode - b.episode;
  });
  return eps;
}

async function fetchHtml(url) {
  var res = await http(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: BASE + '/' },
    timeout: 12000
  });
  return res.status === 200 && res.text ? res.text : '';
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'shorttv_trending');

  var page = q.pageToken ? parseInt(String(q.pageToken), 10) : 0;
  if (!page || isNaN(page)) {
    var skip = Number(q.skip || extra.skip || 0);
    page = skip > 0 ? Math.floor(skip / 24) + 1 : Number(q.page || 1);
  }
  if (!page || page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + '/search/' + encodeURIComponent(search);
  } else if (genre && GENRE_PATHS[genre.toLowerCase()]) {
    url = BASE + GENRE_PATHS[genre.toLowerCase()] + (page > 1 ? '?page=' + page : '');
  } else if (catalogId === 'shorttv_trending' && page === 1 && !genre) {
    url = BASE + '/';
  } else {
    url = BASE + '/dramas' + (page > 1 ? '?page=' + page : '');
  }

  var html = await fetchHtml(url);
  if (!html) return { metas: [] };
  var metas = parseDramaCards(html);
  var hasNext = !search && ((catalogId === 'shorttv_trending' && page === 1) || metas.length >= 20);
  return {
    metas: metas,
    nextPageToken: hasNext ? String(page + 1) : undefined
  };
}

async function getMeta(args) {
  var q = args || {};
  var slug = String(q.id || '').split('::')[0].trim();
  if (!slug || isNumericId(slug)) return { meta: null };

  var both = await Promise.all([
    fetchHtml(BASE + '/drama/' + encodeURIComponent(slug)),
    fetchHtml(BASE + '/episode/' + encodeURIComponent(slug) + '-1')
  ]);
  var dramaHtml = both[0];
  var epHtml = both[1];
  if (!dramaHtml && !epHtml) return { meta: null };

  var $d = cheerio.load(dramaHtml || epHtml);
  var name = $d('h1').first().text().trim() || titleFromSlug(slug);
  var poster = absUrl($d('meta[property="og:image"]').attr('content') || '');
  var desc = ($d('meta[name="description"]').attr('content') || '').trim();

  var epEntries = parseEpisodeEntries(epHtml || dramaHtml);
  var videos = [];
  for (var i = 0; i < epEntries.length; i++) {
    var e = epEntries[i];
    videos.push({
      id: slug + '::' + e.episode,
      title: 'Episode ' + e.episode,
      season: 1,
      episode: e.episode,
      thumbnail: e.cover || poster
    });
  }

  return {
    meta: {
      id: slug,
      type: 'shorts',
      name: name,
      poster: poster,
      background: poster,
      description: desc,
      videos: videos
    }
  };
}

async function getStreams(idOrQuery, mediaType, season, episode, fullQuery) {
  var query =
    typeof idOrQuery === 'object' && idOrQuery !== null
      ? idOrQuery
      : fullQuery && typeof fullQuery === 'object'
      ? fullQuery
      : { ownId: idOrQuery, type: mediaType, season: season, episode: episode };

  try {
    var rawOwn = String(query.ownId || (typeof idOrQuery === 'string' && !isNumericId(idOrQuery) ? idOrQuery : '') || '').trim();
    var targetEp = Number(query.episode || episode || 1);

    if (rawOwn.indexOf('::') >= 0) {
      var parts = rawOwn.split('::');
      rawOwn = parts[0];
      var parsedEp = parseInt(parts[1], 10);
      if (!isNaN(parsedEp) && parsedEp > 0) targetEp = parsedEp;
    }

    if (!rawOwn) {
      var title = String(query.title || query.name || '').trim();
      if (!title) return [];
      var cat = await getCatalog({ search: title });
      var metas = (cat && cat.metas) || [];
      var hit =
        typeof rankMatches === 'function'
          ? (rankMatches(metas, query, function (m) {
              return m.name;
            }) || [])[0] || null
          : metas[0] || null;
      if (!hit) return [];
      rawOwn = hit.id;
    }

    var html = await fetchHtml(BASE + '/episode/' + encodeURIComponent(rawOwn) + '-' + targetEp);
    var epEntries = parseEpisodeEntries(html);
    var picked = null;
    for (var i = 0; i < epEntries.length; i++) {
      if (epEntries[i].episode === targetEp) {
        picked = epEntries[i];
        break;
      }
    }
    if (!picked && epEntries.length) picked = epEntries[0];
    if (!picked) return [];

    var u = picked.urls;
    var quals = [];
    if (u.video_1080) quals.push({ label: '1080p', url: u.video_1080 });
    if (u.video_720) quals.push({ label: '720p', url: u.video_720 });
    if (u.video_480) quals.push({ label: '480p', url: u.video_480 });
    if (!quals.length) return [];

    return [
      {
        name: 'ShortTV · HLS',
        title: 'Episode ' + picked.episode + ' (' + quals.map(function (q) { return q.label; }).join(' / ') + ')',
        url: quals[0].url,
        type: 'hls',
        quality: quals[0].label,
        qualities: quals,
        headers: { 'User-Agent': UA, Referer: BASE + '/' }
      }
    ];
  } catch (e) {
    console.log('[ShortTV] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
