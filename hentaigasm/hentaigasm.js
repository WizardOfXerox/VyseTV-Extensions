// Hentaigasm scraper extension for VyseTV (https://hentaigasm.com)
// Ported from Tadami/Aniyomi Hentaigasm source (JWPlayer direct MP4 + mirror hosts)

var cheerio = require('cheerio');

var BASE = 'https://hentaigasm.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (/^https?:\/\//i.test(s)) return s.replace(/ /g, '%20');
  if (s.indexOf('//') === 0) return ('https:' + s).replace(/ /g, '%20');
  return (BASE + (s.charAt(0) === '/' ? s : '/' + s)).replace(/ /g, '%20');
}

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function titleFromSlug(slug) {
  return String(slug || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, function (c) { return c.toUpperCase(); })
    .trim();
}

// Group episode posts sharing the same base series (e.g. foo-1-subbed, foo-2-subbed -> foo)
function parseEpisodeInfo(slug, rawTitle) {
  var s = String(slug || '').replace(/^\/+|\/+$/g, '').toLowerCase();
  var variants = [];
  if (/(?:^|-)raw$/.test(s)) {
    variants.push('Raw');
    s = s.replace(/-raw$/, '');
  } else if (/(?:^|-)dubbed$/.test(s)) {
    variants.push('Dubbed');
    s = s.replace(/-dubbed$/, '');
  } else if (/(?:^|-)english-subbed$/.test(s)) {
    variants.push('Subbed');
    s = s.replace(/-english-subbed$/, '');
  } else if (/(?:^|-)subbed$/.test(s)) {
    variants.push('Subbed');
    s = s.replace(/-subbed$/, '');
  }

  var epNum = 1;
  var em = s.match(/^(.*?)-(?:episode-|ep-)?(\d+(?:\.\d+)?)$/);
  if (em && em[1]) {
    epNum = parseFloat(em[2]);
    s = em[1];
  } else {
    var em2 = s.match(/^(.*?)-season-(\d+)$/);
    if (em2 && em2[1]) {
      epNum = parseFloat(em2[2]);
      s = em2[1];
    }
  }

  if (/(?:^|-)(?:uncensored|unensored)$/.test(s)) {
    variants.unshift('Uncensored');
    s = s.replace(/-(?:uncensored|unensored)$/, '');
  }
  s = s.replace(/^-+|-+$/g, '');

  var cleanTitle = String(rawTitle || '')
    .replace(/\s+/g, ' ')
    .replace(/\s*(?:English\s+)?(?:Subbed|Dubbed|Raw)\s*$/i, '')
    .replace(/\s*(?:Episode|Ep\.?)\s*\d+(?:\.\d+)?\s*$/i, '')
    .replace(/\s+\d+(?:\.\d+)?\s*$/, '')
    .replace(/\s*(?:Uncensored|Unensored)\s*$/i, '')
    .trim();

  var baseSlug = s || slugify(cleanTitle) || String(slug || '').toLowerCase();
  var baseName = cleanTitle || titleFromSlug(baseSlug);
  return {
    baseSlug: baseSlug,
    baseName: baseName,
    epNum: isFinite(epNum) && epNum > 0 ? epNum : 1,
    variant: variants.join(' · ')
  };
}

function parseCardList($) {
  var items = [];
  var seen = {};
  $('div.item, div.thumb, article, .clip-link').each(function (_, el) {
    var a = $(el).is('a') ? $(el) : $(el).find('a.clip-link, h2.title a, .thumb a, a').first();
    var href = a.attr('href') || '';
    if (!href || href.indexOf('hentaigasm.com/') < 0) return;
    var id = href.replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+|\/+$/g, '');
    if (!id || /^(page|tag|category|genre|wp-)/i.test(id) || seen[id]) return;
    seen[id] = true;
    var img = $(el).find('img').first();
    var title = (a.attr('title') || img.attr('alt') || $(el).find('h2.title, .title').first().text() || id.replace(/-/g, ' ')).trim();
    var poster = absUrl(img.attr('src') || img.attr('data-src') || '');
    items.push({ id: id, title: title, poster: poster });
  });
  return items;
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var catalogId = String(q.catalogId || q.id || 'hentaigasm_latest');
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 20) + 1 : 1);
    if (page < 1) page = 1;
    var url;
    if (search) {
      url = page > 1 ? BASE + '/page/' + page + '/?s=' + encodeURIComponent(search) : BASE + '/?s=' + encodeURIComponent(search);
    } else if (genre) {
      var gSlug = slugify(genre);
      url = page > 1 ? BASE + '/genre/' + gSlug + '/page/' + page + '/' : BASE + '/genre/' + gSlug + '/';
    } else if (catalogId === 'hentaigasm_popular') {
      url = page > 1 ? BASE + '/page/' + page + '/?orderby=views' : BASE + '/?orderby=views';
    } else {
      url = page > 1 ? BASE + '/page/' + page + '/' : BASE + '/';
    }
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var rawItems = parseCardList($);
    var metas = [];
    var bySeries = {};
    for (var i = 0; i < rawItems.length; i++) {
      var it = rawItems[i];
      var info = parseEpisodeInfo(it.id, it.title);
      if (bySeries[info.baseSlug]) {
        if (!bySeries[info.baseSlug].poster && it.poster) bySeries[info.baseSlug].poster = it.poster;
        continue;
      }
      var meta = {
        id: 'series::' + info.baseSlug,
        type: 'series',
        name: info.baseName,
        poster: it.poster,
        posterShape: 'landscape'
      };
      bySeries[info.baseSlug] = meta;
      metas.push(meta);
    }
    var out = { metas: metas };
    if (rawItems.length >= 16) out.nextPageToken = String(page + 1);
    return out;
  } catch (e) {
    return { metas: [] };
  }
}

async function getMeta(args) {
  var rawId = String((args && args.id) || '').replace(/^\/+|\/+$/g, '');
  if (!rawId) return { meta: null };

  if (rawId.indexOf('series::') === 0) {
    var baseSlug = rawId.slice(8).replace(/^\/+|\/+$/g, '');
    var searchName = titleFromSlug(baseSlug);
    var searchUrl = BASE + '/?s=' + encodeURIComponent(searchName);
    var sr = await http(searchUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (sr.status !== 200 || !sr.text) return { meta: null };
    var $s = cheerio.load(sr.text);
    var cards = parseCardList($s);
    var matched = [];
    var seenEp = {};
    var poster = '';
    var name = searchName;
    for (var i = 0; i < cards.length; i++) {
      var c = cards[i];
      var info = parseEpisodeInfo(c.id, c.title);
      if (info.baseSlug !== baseSlug) continue;
      if (seenEp[c.id]) continue;
      seenEp[c.id] = true;
      if (!poster && c.poster) poster = c.poster;
      if (info.baseName) name = info.baseName;
      matched.push({
        id: c.id,
        title: 'Episode ' + info.epNum + (info.variant ? ' (' + info.variant + ')' : ''),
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
        id: rawId,
        type: 'series',
        name: name,
        poster: poster,
        videos: matched
      }
    };
  }

  var url = BASE + '/' + rawId + '/';
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var $ = cheerio.load(res.text);
  return {
    meta: {
      id: rawId,
      type: 'movie',
      name: ($('h1#title, h1.entry-title, h1').first().text() || $('meta[property="og:title"]').attr('content') || rawId).trim(),
      poster: absUrl($('meta[property="og:image"]').attr('content') || ''),
      description: ($('meta[property="og:description"]').attr('content') || '').trim(),
      videos: [{ id: rawId, title: 'Full Episode', season: 1, episode: 1 }]
    }
  };
}

async function getStreams(id) {
  try {
    var clean = String(id || '').replace(/^\/+|\/+$/g, '');
    var url = BASE + '/' + clean + '/';
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var streams = [];
    var seen = {};
    function variantFor(u, slug) {
      var probe = (String(u || '') + ' ' + String(slug || '')).toLowerCase();
      if (/(?:^|[^a-z])raw(?:[^a-z]|$)/.test(probe)) return { label: 'Raw', hardsub: false };
      if (/(?:^|[^a-z])dubbed(?:[^a-z]|$)/.test(probe)) return { label: 'Dubbed', hardsub: false };
      if (/(?:^|[^a-z])subbed(?:[^a-z]|$)/.test(probe)) return { label: 'Hardsub EN', hardsub: true };
      return { label: '', hardsub: false };
    }
    function add(raw, label) {
      var u = absUrl(raw);
      if (!u || !/^https?:\/\//i.test(u) || seen[u]) return;
      seen[u] = true;
      var host = (u.match(/^https?:\/\/([^/]+)/i) || [])[1] || 'MP4';
      var v = variantFor(u, clean);
      var baseLabel = label || ('Hentaigasm (' + host + ')');
      var entry = {
        name: 'Hentaigasm',
        title: v.label ? (baseLabel + ' · ' + v.label) : baseLabel,
        quality: 'HD',
        url: u,
        type: u.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4',
        headers: { Referer: BASE + '/', 'User-Agent': UA }
      };
      if (v.hardsub) entry.hardsub = true;
      streams.push(entry);
    }
    var jwRe = /file\s*:\s*["'](https?:\/\/[^"']+\.mp4[^"']*)["']/gi;
    var m;
    while ((m = jwRe.exec(res.text)) !== null) add(m[1], 'Hentaigasm Stream');
    var dlRe = /href=["'](https?:\/\/[^"']+\.mp4[^"']*)["']/gi;
    while ((m = dlRe.exec(res.text)) !== null) add(m[1], 'Hentaigasm Mirror');
    return streams;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
