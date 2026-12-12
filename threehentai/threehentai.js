// 3Hentai scraper extension for VyseTV (https://3hentai.net)
// Recreated from Tadami/Tachiyomi Hentai3 source:
// - English & All Doujin catalogs, tag & search queries, and full-resolution page resolution

var cheerio = require('cheerio');

var BASE = 'https://3hentai.net';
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

function galleryId(idOrUrl) {
  var m = String(idOrUrl || '').match(/\/d\/(\d+)/i);
  if (m) return m[1];
  var s = String(idOrUrl || '').trim();
  return /^\d+$/.test(s) ? s : '';
}

var LANG_GENRES = { english: true, japanese: true, chinese: true, korean: true, spanish: true, indonesian: true };

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var catalogId = String(q.catalogId || q.id || 'threehentai_english');
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 25) + 1 : 1);
    if (!page || page < 1) page = 1;

    var url;
    if (search) {
      var langFilter = catalogId === 'threehentai_english' ? ' language:english' : '';
      url = BASE + '/search?q=' + encodeURIComponent(search + langFilter) + '&sort=popular' + (page > 1 ? '&page=' + page : '');
    } else if (genre) {
      var gl = genre.toLowerCase();
      if (LANG_GENRES[gl]) {
        url = BASE + '/language/' + gl + '/' + (page > 1 ? page + '/' : '') + '?sort=popular';
      } else {
        var tagQ = 'tags:' + "'" + gl + "'" + (catalogId === 'threehentai_english' ? ' language:english' : '');
        url = BASE + '/search?q=' + encodeURIComponent(tagQ) + '&sort=popular' + (page > 1 ? '&page=' + page : '');
      }
    } else if (catalogId === 'threehentai_english') {
      url = BASE + '/language/english/' + (page > 1 ? page + '/' : '') + '?sort=popular';
    } else {
      url = BASE + '/search?q=' + encodeURIComponent('pages:>0') + '&sort=popular&page=' + page;
    }

    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };

    var $ = cheerio.load(res.text);
    var seen = {};
    var metas = [];

    $('a[href*="/d/"]').each(function (_, el) {
      var gid = galleryId($(el).attr('href') || '');
      if (!gid || seen[gid]) return;
      var title = $(el).find('div.title').first().text().trim() || $(el).attr('title') || '';
      if (!title) return;
      seen[gid] = true;

      var img = $(el).find('img').first();
      var poster = absUrl(img.attr('data-src') || img.attr('src') || '');

      metas.push({
        id: gid,
        type: 'manga',
        name: title,
        poster: poster,
        posterShape: 'poster'
      });
    });

    return { metas: metas };
  } catch (e) {
    console.log('[3Hentai] getCatalog error:', String(e && e.message ? e.message : e));
    return { metas: [] };
  }
}

async function getMeta(args) {
  try {
    var q = args || {};
    var gid = galleryId(q.id || '');
    if (!gid) return { meta: null };
    var pageUrl = BASE + '/d/' + gid;

    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { meta: null };

    var $ = cheerio.load(res.text);
    var title = ($('h1 > span').first().text() || $('h1').first().text() || 'Doujin ' + gid).trim();
    var poster = absUrl(
      $('img[src*="thumbnail"]').first().attr('src') ||
        $('img[src*="cover"]').first().attr('src') ||
        $('meta[property="og:image"]').attr('content') ||
        ''
    );

    var tags = [];
    $('a[href*="/tags/"]').each(function (_, el) {
      var t = $(el).text().trim();
      if (t && tags.indexOf(t) < 0) tags.push(t);
    });
    var pageCount = $('img[src*="t."]').not('[src*="cover"]').not('[src*="thumb"]').length || 1;

    return {
      meta: {
        id: gid,
        type: 'manga',
        name: title,
        poster: poster,
        background: poster,
        description: tags.slice(0, 12).join(', '),
        genres: tags.slice(0, 12),
        videos: [
          {
            id: gid,
            title: 'Full Gallery (' + pageCount + ' pages)',
            episode: 1,
            season: 1
          }
        ]
      }
    };
  } catch (e) {
    console.log('[3Hentai] getMeta error:', String(e && e.message ? e.message : e));
    return { meta: null };
  }
}

async function getStreams(idOrQuery) {
  try {
    var raw = typeof idOrQuery === 'object' && idOrQuery !== null ? idOrQuery.ownId || idOrQuery.id : idOrQuery;
    var gid = galleryId(raw);
    if (!gid) return [];
    var pageUrl = BASE + '/d/' + gid;

    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];

    var $ = cheerio.load(res.text);
    var seen = {};
    var pages = [];
    var pageHeaders = { Referer: pageUrl, 'User-Agent': UA };

    $('img:not([class])').each(function (_, el) {
      var src = absUrl($(el).attr('data-src') || $(el).attr('src') || '');
      if (!src || /thumb|cover|logo|avatar/i.test(src)) return;
      if (!/\/d\d+\/\d+t?\.(?:jpg|jpeg|png|webp|gif)/i.test(src)) return;
      var full = src.replace(/(\/\d+)t(\.(?:jpg|jpeg|png|webp|gif)(?:\?.*)?)$/i, '$1$2');
      if (seen[full]) return;
      seen[full] = true;
      pages.push({ url: full, headers: pageHeaders });
    });

    return pages;
  } catch (e) {
    console.log('[3Hentai] getStreams error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
