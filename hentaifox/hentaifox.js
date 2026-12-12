// HentaiFox scraper extension for VyseTV (https://hentaifox.com)
// Recreated from Tadami/Tachiyomi HentaiFox source:
// - Latest & English galleries, tag filtering, search, and g_th full-res page map

var cheerio = require('cheerio');

var BASE = 'https://hentaifox.com';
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
  var m = String(idOrUrl || '').match(/\/gallery\/(\d+)/i);
  if (m) return m[1];
  var s = String(idOrUrl || '').trim();
  return /^\d+$/.test(s) ? s : '';
}

function extFromCode(code) {
  var c = String(code || '').charAt(0).toLowerCase();
  if (c === 'w') return 'webp';
  if (c === 'p') return 'png';
  if (c === 'g') return 'gif';
  return 'jpg';
}

var LANG_MAP = { english: '/language/english/', japanese: '/language/japanese/', chinese: '/language/chinese/', korean: '/language/korean/' };

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var catalogId = String(q.catalogId || q.id || 'hentaifox_latest');
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 30) + 1 : 1);
    if (!page || page < 1) page = 1;

    var url;
    if (search) {
      url = BASE + '/search/?q=' + encodeURIComponent(search) + (page > 1 ? '&page=' + page : '');
    } else if (genre) {
      var slug = genre.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      var prefix = LANG_MAP[slug] || ('/tag/' + encodeURIComponent(slug) + '/');
      url = BASE + prefix + (page > 1 ? 'pag/' + page + '/' : '');
    } else if (catalogId === 'hentaifox_english') {
      url = BASE + '/language/english/' + (page > 1 ? 'pag/' + page + '/' : '');
    } else {
      url = BASE + '/' + (page > 1 ? 'pag/' + page + '/' : '');
    }

    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };

    var $ = cheerio.load(res.text);
    var seen = {};
    var metas = [];

    $('.thumb').each(function (_, el) {
      var a = $(el).find('a[href*="/gallery/"]').first();
      var gid = galleryId(a.attr('href') || '');
      if (!gid || seen[gid]) return;
      seen[gid] = true;

      var title = (
        $(el).find('.caption .gallery_title a, h2.gallery_title a, h2 a').first().text() ||
        a.attr('title') ||
        'Gallery ' + gid
      ).trim();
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
    console.log('[HentaiFox] getCatalog error:', String(e && e.message ? e.message : e));
    return { metas: [] };
  }
}

async function getMeta(args) {
  try {
    var q = args || {};
    var gid = galleryId(q.id || '');
    if (!gid) return { meta: null };
    var pageUrl = BASE + '/gallery/' + gid + '/';

    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { meta: null };

    var $ = cheerio.load(res.text);
    var title = ($('.info h1, h1').first().text() || 'Gallery ' + gid).trim();
    var poster = absUrl(
      $('.cover img').first().attr('data-src') ||
        $('.cover img').first().attr('src') ||
        $('meta[property="og:image"]').attr('content') ||
        ''
    );

    var tags = [];
    $('ul.tags a').each(function (_, el) {
      var t = $(el).contents().filter(function () { return this.nodeType === 3; }).text().trim();
      if (t && tags.indexOf(t) < 0) tags.push(t);
    });

    var pageCount = 1;
    var gthMatch = res.text.match(/g_th\s*=\s*\$\.parseJSON\('([^']+)'\)/);
    if (gthMatch && gthMatch[1]) {
      try {
        pageCount = Object.keys(JSON.parse(gthMatch[1])).length || 1;
      } catch (_) {}
    }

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
    console.log('[HentaiFox] getMeta error:', String(e && e.message ? e.message : e));
    return { meta: null };
  }
}

async function getStreams(idOrQuery) {
  try {
    var raw = typeof idOrQuery === 'object' && idOrQuery !== null ? idOrQuery.ownId || idOrQuery.id : idOrQuery;
    var gid = galleryId(raw);
    if (!gid) return [];
    var pageUrl = BASE + '/gallery/' + gid + '/';

    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];

    var dirMatch = res.text.match(/https?:\/\/[^"'\s<>]+\/1t\.(?:webp|jpg|png|gif)/i);
    if (!dirMatch) return [];
    var dir = dirMatch[0].replace(/\/1t\.(?:webp|jpg|png|gif)$/i, '');

    var gthMatch = res.text.match(/g_th\s*=\s*\$\.parseJSON\('([^']+)'\)/);
    if (!gthMatch || !gthMatch[1]) return [];

    var gth = JSON.parse(gthMatch[1]);
    var nums = Object.keys(gth)
      .map(function (k) { return parseInt(k, 10); })
      .filter(function (n) { return !isNaN(n) && n > 0; })
      .sort(function (a, b) { return a - b; });

    var headers = { Referer: pageUrl, 'User-Agent': UA };
    return nums.map(function (n) {
      return {
        url: dir + '/' + n + '.' + extFromCode(gth[String(n)]),
        headers: headers
      };
    });
  } catch (e) {
    console.log('[HentaiFox] getStreams error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
