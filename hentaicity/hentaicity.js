// HentaiCity scraper extension for VyseTV (https://www.hentaicity.com)
// Ported from Tadami/Aniyomi HentaiCity source

var cheerio = require('cheerio');

var BASE = 'https://www.hentaicity.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s || s.indexOf('data:') === 0) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function genreSlug(g) {
  return String(g || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
}

// Parse "<Series Name> <EpNum> (optional note) - <desc>" so multi-episode series deduplicate into one card
function parseSeriesInfo(rawTitle) {
  var t = String(rawTitle || '').replace(/\s+/g, ' ').trim();
  var m = t.match(/^(.+?)\s+(\d+(?:\.\d+)?)(?:\s*\(([^)]+)\))?\s*[-–:]\s+(.+)$/);
  if (!m) return null;
  var series = m[1].trim();
  if (!series || series.length < 2) return null;
  return {
    seriesName: series,
    seriesKey: series.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
    epNum: parseFloat(m[2]) || 1,
    note: (m[3] || '').trim(),
    subtitle: m[4].trim()
  };
}

function normalizeVideoPath(href) {
  var id = String(href || '').replace(/^https?:\/\/[^/]+/i, '').trim();
  id = id.replace(/^\/click\/[^/]+\/video\//i, '/video/');
  return id;
}

function searchUrl(query, page) {
  var q = String(query || '').trim().toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!q) q = String(query || '').trim().toLowerCase();
  var encoded = encodeURIComponent(q).replace(/%20/g, '+');
  var p = Number(page || 1);
  if (p < 1) p = 1;
  return BASE + '/search/video/' + encoded + p + '.html';
}

function parseVideos($) {
  var items = [];
  var seen = {};
  $('a[href*="/video/"]:has(img)').each(function (_, el) {
    var href = $(el).attr('href') || '';
    if (!href) return;
    var id = normalizeVideoPath(href);
    if (!/^\/video\//i.test(id) || seen[id]) return;
    seen[id] = true;
    var img = $(el).find('img').first();
    var title = (img.attr('alt') || $(el).attr('title') || $(el).text() || '').replace(/\s+/g, ' ').trim();
    if (!title) return;
    items.push({ id: id, title: title, poster: absUrl(img.attr('data-src') || img.attr('src') || '') });
  });
  return items;
}

function cleanKey(s) {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function fetchPage(url) {
  var last = { status: 0, text: '' };
  for (var attempt = 0; attempt < 3; attempt++) {
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    last = res || { status: 0, text: '' };
    if (last.status === 200 && last.text) return last;
    if (last.status !== 503 && last.status !== 429 && last.status !== 502 && last.status !== 504 && last.status !== 0) {
      return last;
    }
    if (attempt < 2) await sleep(500 * (attempt + 1));
  }
  return last;
}

async function fetchVideoDetail(path) {
  var norm = normalizeVideoPath(path);
  var url = /^https?:\/\//i.test(norm) ? norm : BASE + (norm.charAt(0) === '/' ? norm : '/' + norm);
  var res = await fetchPage(url);
  if (res.status !== 200 || !res.text) return null;
  var $ = cheerio.load(res.text);
  return {
    path: norm,
    name: ($('h1, .video-title, .title').first().text() || '').replace(/\s+/g, ' ').trim(),
    poster: absUrl($('meta[property="og:image"]').attr('content') || $('video').attr('poster') || ''),
    description: ($('meta[property="og:description"]').attr('content') || $('.video-description, .description').first().text() || '').replace(/\s+/g, ' ').trim()
  };
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var catalogId = String(q.catalogId || q.id || 'hentaicity_popular');
    var isLatest = catalogId === 'hentaicity_latest' || catalogId === 'hentaicity_recent';
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 30) + 1 : 1);
    if (page < 1) page = 1;
    var pStr = page <= 1 ? '' : '-' + page;
    var catSlug = genre ? genreSlug(genre) : 'all';
    var url = search
      ? searchUrl(search, page)
      : BASE + '/videos/straight/' + catSlug + '-' + (isLatest ? 'recent' : 'popular') + pStr + '.html';
    var res = await fetchPage(url);
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var items = parseVideos($);
    var metas = [];
    var bySeries = {};
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var info = parseSeriesInfo(it.title);
      if (info && info.seriesKey) {
        if (bySeries[info.seriesKey]) {
          if (!bySeries[info.seriesKey].poster && it.poster) bySeries[info.seriesKey].poster = it.poster;
          continue;
        }
        var sm = {
          id: 'series::' + encodeURIComponent(info.seriesName) + '|' + encodeURIComponent(it.id),
          type: 'series',
          name: info.seriesName,
          poster: it.poster,
          posterShape: 'landscape'
        };
        bySeries[info.seriesKey] = sm;
        metas.push(sm);
      } else {
        metas.push({ id: it.id, type: 'movie', name: it.title, poster: it.poster, posterShape: 'landscape' });
      }
    }
    var out = { metas: metas };
    if (items.length >= 20) out.nextPageToken = String(page + 1);
    return out;
  } catch (e) {
    return { metas: [] };
  }
}

async function getMeta(args) {
  var id = String((args && args.id) || '').trim();
  if (!id) return { meta: null };

  if (id.indexOf('series::') === 0) {
    var raw = id.slice(8);
    var pipe = raw.indexOf('|');
    var seriesName = decodeURIComponent(pipe >= 0 ? raw.slice(0, pipe) : raw).trim();
    var fallbackPath = pipe >= 0 ? normalizeVideoPath(decodeURIComponent(raw.slice(pipe + 1))) : '';
    var targetKey = cleanKey(seriesName);
    var baseName = seriesName.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    var baseKey = cleanKey(baseName);

    var words = (baseName || seriesName).replace(/[^a-zA-Z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
    var queries = [words.join(' ')];
    if (words.length > 3) queries.push(words.slice(0, 3).join(' '));
    if (words.length > 2) queries.push(words.slice(0, 2).join(' '));

    var matched = [];
    var seen = {};
    var poster = '';
    var fbDetail = null;
    for (var qi = 0; qi < queries.length && matched.length === 0; qi++) {
      var sr = await fetchPage(searchUrl(queries[qi], 1));
      if (sr.status !== 200 || !sr.text) continue;
      var $s = cheerio.load(sr.text);
      var items = parseVideos($s);
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (seen[it.id]) continue;
        var info = parseSeriesInfo(it.title);
        var itemKey = info ? info.seriesKey : '';
        var itemBaseKey = info ? cleanKey(info.seriesName.replace(/\s*\([^)]*\)\s*/g, ' ')) : '';
        var matchesSeries = info && (itemKey === targetKey || (baseKey && itemBaseKey === baseKey));
        if (!matchesSeries) continue;
        seen[it.id] = true;
        if (!poster && it.poster) poster = it.poster;
        matched.push({
          id: it.id,
          title: 'Episode ' + info.epNum + (info.note ? ' (' + info.note + ')' : ''),
          overview: info.subtitle || undefined,
          season: 1,
          episode: info.epNum
        });
      }
    }

    if (fallbackPath && /^\/video\//i.test(fallbackPath) && !seen[fallbackPath]) {
      fbDetail = await fetchVideoDetail(fallbackPath);
      if (fbDetail) {
        if (!poster && fbDetail.poster) poster = fbDetail.poster;
        var fbInfo = parseSeriesInfo(fbDetail.name);
        var epNum = fbInfo ? fbInfo.epNum : 1;
        matched.push({
          id: fbDetail.path,
          title: 'Episode ' + epNum + (fbInfo && fbInfo.note ? ' (' + fbInfo.note + ')' : ''),
          overview: fbInfo ? fbInfo.subtitle : undefined,
          season: 1,
          episode: epNum
        });
      }
    }

    matched.sort(function (a, b) {
      if (a.episode !== b.episode) return a.episode - b.episode;
      return a.title.localeCompare(b.title);
    });
    if (!matched.length) return { meta: null };

    var detail = (fbDetail && fbDetail.path === matched[0].id)
      ? fbDetail
      : (await fetchVideoDetail(matched[0].id)) || fbDetail;
    return {
      meta: {
        id: id,
        type: 'series',
        name: seriesName,
        poster: poster || (detail && detail.poster) || (fbDetail && fbDetail.poster) || '',
        description: (detail && detail.description) || (fbDetail && fbDetail.description) || '',
        videos: matched
      }
    };
  }

  var detail = await fetchVideoDetail(id);
  if (!detail) return { meta: null };
  return {
    meta: {
      id: detail.path,
      type: 'movie',
      name: detail.name || 'Video',
      poster: detail.poster,
      description: detail.description,
      videos: [{ id: detail.path, title: 'Full Video', season: 1, episode: 1 }]
    }
  };
}

async function getStreams(id) {
  try {
    var path = String(id || '').trim();
    if (path.indexOf('series::') === 0) {
      var m = await getMeta({ id: path });
      if (!m || !m.meta || !m.meta.videos || !m.meta.videos.length) return [];
      path = m.meta.videos[0].id;
    }
    path = normalizeVideoPath(path);
    var url = /^https?:\/\//i.test(path) ? path : BASE + (path.charAt(0) === '/' ? path : '/' + path);
    var res = await fetchPage(url);
    if (res.status !== 200 || !res.text) return [];
    var $ = cheerio.load(res.text);
    var streams = [];
    var seen = {};
    function add(u, label, type) {
      u = absUrl(u);
      if (!u || seen[u]) return;
      seen[u] = true;
      streams.push({ name: 'HentaiCity', title: label, quality: 'Auto', url: u, type: type || (u.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4'), headers: { Referer: BASE + '/', 'User-Agent': UA } });
    }
    $('source[src*=".m3u8"], source[src*=".mp4"]').each(function (_, el) {
      add($(el).attr('src'), 'HentaiCity ' + ($(el).attr('label') || $(el).attr('res') || 'Stream'));
    });
    var vsrc = $('video[src]').attr('src');
    if (vsrc) add(vsrc, 'HentaiCity MP4', 'mp4');
    var re = /(?:file|src|video_url|contentUrl)["']?\s*[:=]\s*["'](https?:\/\/[^"'\s<>]+\.(?:m3u8|mp4)[^"'\s<>]*)["']/gi;
    var match;
    while ((match = re.exec(res.text)) !== null) add(match[1].replace(/\\\//g, '/'), 'HentaiCity Stream');
    return streams;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
