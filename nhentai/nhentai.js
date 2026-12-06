// nHentai (.xxx) scraper extension for VyseTV
// Resolves full-resolution doujin pages via nhentai.xxx's g_th map in a single request per chapter.

var cheerio = require('cheerio');

var BASE = 'https://nhentai.xxx';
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

function galleryId(href) {
  var m = String(href || '').match(/\/g\/(\d+)/i);
  return m ? m[1] : (/^\d+$/.test(String(href || '').trim()) ? String(href || '').trim() : '');
}

var LANG_GENRES = { english: true, japanese: true, chinese: true };

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'nhentai_english');
  var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 24) + 1 : 1);
  if (page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + '/search/?q=' + encodeURIComponent(search) + (page > 1 ? '&page=' + page : '');
  } else if (genre) {
    var slug = genre.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    var prefix = LANG_GENRES[slug] ? '/language/' : '/tag/';
    url = BASE + prefix + encodeURIComponent(slug) + '/' + (page > 1 ? '?page=' + page : '');
  } else {
    url = BASE + (catalogId === 'nhentai_english' ? '/language/english/' : '/') + (page > 1 ? '?page=' + page : '');
  }

  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { metas: [] };

  var $ = cheerio.load(res.text);
  var seen = {};
  var metas = [];

  $('.gallery_item, .gallery').each(function (_, el) {
    var a = $(el).find('a[href*="/g/"]').first();
    var gid = galleryId(a.attr('href') || '');
    if (!gid || seen[gid]) return;
    seen[gid] = true;

    var img = $(el).find('img').first();
    var poster = absUrl(img.attr('data-src') || img.attr('src') || '');
    var name = ($(el).find('.caption').first().text() || a.attr('title') || img.attr('alt') || ('Gallery ' + gid)).trim();

    metas.push({
      id: gid,
      type: 'manga',
      name: name,
      poster: poster,
      posterShape: 'poster'
    });
  });

  return { metas: metas };
}

async function getMeta(args) {
  var q = args || {};
  var gid = galleryId(q.id || '');
  if (!gid) return { meta: null };
  var pageUrl = BASE + '/g/' + gid + '/';

  var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };

  var $ = cheerio.load(res.text);
  var name = ($('h1').first().text() || 'Gallery ' + gid).trim();
  var poster = absUrl(
    $('#cover img, .cover img').first().attr('data-src') ||
      $('#cover img, .cover img').first().attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      ''
  );
  var thumbCount = $('#thumbs_append .gt_th').length || $('a[href*="/g/' + gid + '/"]').length || 1;
  var tags = [];
  $('.tag_name').each(function (_, el) {
    var t = $(el).text().trim();
    if (t) tags.push(t);
  });

  return {
    meta: {
      id: gid,
      type: 'manga',
      name: name,
      poster: poster,
      background: poster,
      description: tags.slice(0, 12).join(', '),
      videos: [
        {
          id: gid,
          title: 'Full Gallery (' + thumbCount + ' pages)',
          episode: 1,
          season: 1
        }
      ]
    }
  };
}

function extFromCode(code) {
  var c = String(code || '').charAt(0).toLowerCase();
  if (c === 'w') return 'webp';
  if (c === 'p') return 'png';
  if (c === 'g') return 'gif';
  return 'jpg';
}

async function getStreams(idOrQuery, mediaType, season, episode) {
  try {
    var raw =
      typeof idOrQuery === 'object' && idOrQuery !== null
        ? idOrQuery.ownId || idOrQuery.id
        : idOrQuery;
    var gid = galleryId(raw || '');
    if (!gid) return [];
    var readerUrl = BASE + '/g/' + gid + '/1/';
    var res = await http(readerUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/g/' + gid + '/' } });
    if (res.status !== 200 || !res.text) return [];

    var dirMatch = res.text.match(/https?:\/\/[^"'\s<>]+\/1\.(?:webp|jpg|png|gif)/i);
    if (!dirMatch) return [];
    var dir = dirMatch[0].replace(/\/1\.(?:webp|jpg|png|gif)$/i, '');

    var gthMatch = res.text.match(/g_th\s*=\s*\$\.parseJSON\('([^']+)'\)/);
    if (gthMatch && gthMatch[1]) {
      var parsed = JSON.parse(gthMatch[1]);
      var fl = parsed && parsed.fl ? parsed.fl : {};
      var nums = Object.keys(fl)
        .map(function (k) {
          return parseInt(k, 10);
        })
        .filter(function (n) {
          return !isNaN(n) && n > 0;
        })
        .sort(function (a, b) {
          return a - b;
        });
      return nums.map(function (n) {
        return {
          url: dir + '/' + n + '.' + extFromCode(fl[String(n)]),
          headers: { Referer: readerUrl, 'User-Agent': UA }
        };
      });
    }

    return [{ url: dirMatch[0], headers: { Referer: readerUrl, 'User-Agent': UA } }];
  } catch (e) {
    console.log('[nHentai] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
