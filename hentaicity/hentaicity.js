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

function parseVideos($) {
  var items = [];
  var seen = {};
  $('a[href*="/video/"]:has(img)').each(function (_, el) {
    var href = $(el).attr('href') || '';
    if (!href) return;
    var id = href.replace(/^https?:\/\/[^/]+/i, '');
    if (seen[id]) return;
    seen[id] = true;
    var img = $(el).find('img').first();
    var title = (img.attr('alt') || $(el).attr('title') || $(el).text() || '').replace(/\s+/g, ' ').trim();
    if (!title) return;
    items.push({ id: id, title: title, poster: absUrl(img.attr('data-src') || img.attr('src') || '') });
  });
  return items;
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
      ? BASE + '/search/videos/' + encodeURIComponent(search) + '/' + page + '.html'
      : BASE + '/videos/straight/' + catSlug + '-' + (isLatest ? 'recent' : 'popular') + pStr + '.html';
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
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
          id: 'series::' + encodeURIComponent(info.seriesName),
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
    var seriesName = decodeURIComponent(id.slice(8)).trim();
    var targetKey = seriesName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    var sr = await http(BASE + '/search/videos/' + encodeURIComponent(seriesName) + '/1.html', { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (sr.status !== 200 || !sr.text) return { meta: null };
    var $s = cheerio.load(sr.text);
    var items = parseVideos($s);
    var matched = [];
    var seen = {};
    var poster = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var info = parseSeriesInfo(it.title);
      if (!info || info.seriesKey !== targetKey || seen[it.id]) continue;
      seen[it.id] = true;
      if (!poster && it.poster) poster = it.poster;
      matched.push({
        id: it.id,
        title: 'Episode ' + info.epNum + (info.note ? ' (' + info.note + ')' : ''),
        season: 1,
        episode: info.epNum
      });
    }
    matched.sort(function (a, b) {
      if (a.episode !== b.episode) return a.episode - b.episode;
      return a.title.localeCompare(b.title);
    });
    if (!matched.length) return { meta: null };
    return {
      meta: {
        id: id,
        type: 'series',
        name: seriesName,
        poster: poster,
        videos: matched
      }
    };
  }

  var url = /^https?:\/\//i.test(id) ? id : BASE + (id.charAt(0) === '/' ? id : '/' + id);
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var $ = cheerio.load(res.text);
  return {
    meta: {
      id: id,
      type: 'movie',
      name: ($('h1, .video-title, .title').first().text() || 'Video').trim(),
      poster: absUrl($('meta[property="og:image"]').attr('content') || $('video').attr('poster') || ''),
      description: ($('meta[property="og:description"]').attr('content') || '').trim(),
      videos: [{ id: id, title: 'Full Video', season: 1, episode: 1 }]
    }
  };
}

async function getStreams(id) {
  try {
    var path = String(id || '').trim();
    var url = /^https?:\/\//i.test(path) ? path : BASE + (path.charAt(0) === '/' ? path : '/' + path);
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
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
    var m;
    while ((m = re.exec(res.text)) !== null) add(m[1].replace(/\\\//g, '/'), 'HentaiCity Stream');
    return streams;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
