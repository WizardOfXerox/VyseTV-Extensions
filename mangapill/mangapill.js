// MangaPill scraper extension for VyseTV (https://mangapill.com)
// Plugs into VyseTV's Manga/Comics reader via PluginComics (Popular, Latest, New, Search, Genres).

var cheerio = require('cheerio');

var BASE = 'https://mangapill.com';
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

function encodeMangaId(href) {
  var m = String(href || '').match(/\/manga\/([^/?#]+\/[^/?#]+)/i);
  return m ? m[1].replace(/\//g, '~') : '';
}

function decodeMangaPath(id) {
  return String(id || '').replace(/^\/+|\/+$/g, '').replace(/^manga\//i, '').replace(/~/g, '/');
}

function encodeChapId(href) {
  var m = String(href || '').match(/\/chapters\/([^/?#]+\/[^/?#]+)/i);
  return m ? m[1].replace(/\//g, '~') : '';
}

function decodeChapPath(id) {
  return String(id || '').replace(/^\/+|\/+$/g, '').replace(/^chapters\//i, '').replace(/~/g, '/');
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'mangapill_popular');
  var skip = Number(q.skip || extra.skip || 0);
  var page = Number(q.page || 0) || (skip > 0 ? Math.floor(skip / 50) + 1 : 1);
  if (page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + '/search?page=' + page + '&q=' + encodeURIComponent(search);
  } else if (genre) {
    url = BASE + '/search?page=' + page + '&genre=' + encodeURIComponent(genre);
  } else if (catalogId === 'mangapill_latest') {
    url = BASE + '/chapters';
  } else if (catalogId === 'mangapill_new') {
    url = BASE + '/mangas/new';
  } else {
    url = BASE + '/search?page=' + page + '&status=publishing';
  }

  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 12000 });
  if (res.status !== 200 || !res.text) return { metas: [] };

  var $ = cheerio.load(res.text);
  var seen = {};
  var metas = [];

  $('.grid > div').each(function (_, el) {
    var a = $(el).find('a[href^="/manga/"]').first();
    var href = a.attr('href') || '';
    var id = encodeMangaId(href);
    if (!id || seen[id]) return;
    seen[id] = true;

    var img = $(el).find('img').first();
    var poster = absUrl(img.attr('data-src') || img.attr('src') || '');
    var name = ($(el).find('div.line-clamp-2').first().text() || img.attr('alt') || id).replace(/\s+/g, ' ').trim();

    metas.push({
      id: id,
      type: 'manga',
      name: name,
      poster: poster,
      posterShape: 'poster'
    });
  });

  return { metas: metas };
}

function extractChapterNum(title, fallback) {
  var m = String(title || '').match(/chapter\s*([0-9]+(?:\.[0-9]+)?)/i) || String(title || '').match(/(\d+(?:\.\d+)?)\s*$/);
  return m ? parseFloat(m[1]) : fallback;
}

async function getMeta(args) {
  var q = args || {};
  var path = decodeMangaPath(q.id);
  if (!path) return { meta: null };
  var url = BASE + '/manga/' + path;
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 12000 });
  if (res.status !== 200 || !res.text) return { meta: null };

  var $ = cheerio.load(res.text);
  var name = ($('h1').first().text() || path).replace(/\s+/g, ' ').trim();
  var poster = absUrl(
    $('div.container > div:first-child > div:first-child > img').first().attr('data-src') ||
      $('div.container img').first().attr('data-src') ||
      $('meta[property="og:image"]').attr('content') ||
      ''
  );
  var desc = (
    $('div.container > div:first-child > div:last-child > div:nth-child(2) > p').first().text() ||
    $('meta[name="description"]').attr('content') ||
    ''
  ).trim();
  var genres = [];
  $('a[href*="genre="]').each(function (_, el) {
    var g = $(el).text().trim();
    if (g && genres.indexOf(g) < 0) genres.push(g);
  });

  var raw = [];
  var seen = {};
  $('#chapters a[href^="/chapters/"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    var cid = encodeChapId(href);
    if (!cid || seen[cid]) return;
    seen[cid] = true;
    raw.push({ cid: cid, title: $(el).text().replace(/\s+/g, ' ').trim() || cid });
  });
  raw.reverse();

  var videos = [];
  for (var i = 0; i < raw.length; i++) {
    videos.push({
      id: raw[i].cid,
      title: raw[i].title,
      episode: extractChapterNum(raw[i].title, i + 1),
      season: 1
    });
  }

  return {
    meta: {
      id: decodeMangaPath(q.id).replace(/\//g, '~'),
      type: 'manga',
      name: name,
      poster: poster,
      background: poster,
      description: desc,
      genres: genres,
      videos: videos
    }
  };
}

async function getStreams(idOrQuery) {
  try {
    var own =
      typeof idOrQuery === 'object' && idOrQuery !== null
        ? String(idOrQuery.ownId || idOrQuery.id || '').trim()
        : String(idOrQuery || '').trim();
    var cPath = decodeChapPath(own);
    if (!cPath) return [];
    var url = BASE + '/chapters/' + cPath;
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 12000 });
    if (res.status !== 200 || !res.text) return [];

    var $ = cheerio.load(res.text);
    var seen = {};
    var out = [];
    $('picture img, img.js-page').each(function (_, el) {
      var imgUrl = absUrl($(el).attr('data-src') || $(el).attr('src') || '');
      if (!imgUrl || seen[imgUrl]) return;
      seen[imgUrl] = true;
      out.push({
        url: imgUrl,
        headers: { Referer: BASE + '/', 'User-Agent': UA }
      });
    });
    return out;
  } catch (e) {
    console.log('[MangaPill] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
