// XoxoComic scraper extension for VyseTV (https://xoxocomic.com)
// Plugs directly into VyseTV's Manga/Comics reader via PluginComics.

var cheerio = require('cheerio');

var BASE = 'https://xoxocomic.com';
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

function comicSlug(href) {
  var m = String(href || '').match(/\/comic\/([^/?#]+)/i);
  return m ? m[1] : '';
}

var GENRE_PATHS = {
  'marvel': '/marvel-comic',
  'dc comics': '/dc-comics-comic',
  'dark horse': '/dark-horse-comic',
  'action': '/action-comic',
  'adventure': '/adventure-comic',
  'anthology': '/anthology-comic',
  'comedy': '/comedy-comic',
  'crime': '/crime-comic',
  'drama': '/drama-comic',
  'fantasy': '/fantasy-comic',
  'fighting': '/fighting-comic',
  'graphic novels': '/graphic-novels-comic',
  'historical': '/historical-comic',
  'horror': '/horror-comic',
  'leading ladies': '/leading-ladies-comic',
  'lgbtq': '/lgbtq-comic',
  'manga': '/manga-comic'
};

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'xoxocomic_popular');
  var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 24) + 1 : 1);
  if (page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + '/search-comic?keyword=' + encodeURIComponent(search) + (page > 1 ? '&page=' + page : '');
  } else if (genre) {
    var path = GENRE_PATHS[genre.toLowerCase()] || ('/' + genre.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-comic');
    url = BASE + path + (page > 1 ? '?page=' + page : '');
  } else {
    url = BASE + (catalogId === 'xoxocomic_hot' ? '/hot-comic' : '/popular-comic') + (page > 1 ? '?page=' + page : '');
  }

  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { metas: [] };

  var $ = cheerio.load(res.text);
  var seen = {};
  var metas = [];

  $('.item').each(function (_, el) {
    var a = $(el).find('a[href*="/comic/"]').first();
    var href = a.attr('href') || '';
    if (!href || /\/issue-/i.test(href)) return;
    var slug = comicSlug(href);
    if (!slug || seen[slug]) return;
    seen[slug] = true;

    var img = $(el).find('img').first();
    var poster = absUrl(img.attr('data-src') || img.attr('data-original') || img.attr('src') || '');
    var name = (a.attr('title') || img.attr('alt') || $(el).find('h3 a').first().text() || slug).trim();

    metas.push({
      id: slug,
      type: 'manga',
      name: name,
      poster: poster,
      posterShape: 'poster'
    });
  });

  return { metas: metas };
}

function extractIssueNum(title, seg) {
  var m = String(seg || title || '').match(/(?:issue-|#)(\d+(?:\.\d+)?)/i) || String(title || '').match(/(\d+(?:\.\d+)?)\s*$/);
  return m ? parseFloat(m[1]) : 1;
}

async function getMeta(args) {
  var q = args || {};
  var slug = comicSlug(q.id || '') || String(q.id || '').split('/')[0];
  if (!slug) return { meta: null };
  var pageUrl = BASE + '/comic/' + slug;

  var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };

  var $ = cheerio.load(res.text);
  var name = ($('h1').first().text() || slug).trim();
  var poster = absUrl(
    $('.detail-info img, .col-image img').first().attr('data-src') ||
      $('.detail-info img, .col-image img').first().attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      ''
  );
  var desc = ($('.detail-content p, meta[name="description"]').first().text() || $('meta[name="description"]').attr('content') || '').trim();

  var videos = [];
  var seen = {};
  $('a[href*="/comic/' + slug + '/"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    var m = href.match(/\/comic\/[^/?#]+\/([^/?#]+)/i);
    if (!m) return;
    var seg = m[1];
    var chapId = slug + '/' + seg;
    if (seen[chapId]) return;
    seen[chapId] = true;
    var title = $(el).text().trim() || seg.replace(/-/g, ' ');
    videos.push({
      id: chapId,
      title: title,
      episode: extractIssueNum(title, seg),
      season: 1
    });
  });

  videos.reverse();
  return {
    meta: {
      id: slug,
      type: 'manga',
      name: name,
      poster: poster,
      background: poster,
      description: desc,
      videos: videos
    }
  };
}

async function getStreams(idOrQuery, mediaType, season, episode) {
  try {
    var own =
      typeof idOrQuery === 'object' && idOrQuery !== null
        ? String(idOrQuery.ownId || idOrQuery.id || '').trim()
        : String(idOrQuery || '').trim();
    if (!own) return [];
    var url = BASE + '/comic/' + own.replace(/^\/+|\/+$/g, '') + '/all';
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];

    var $ = cheerio.load(res.text);
    var seen = {};
    var out = [];
    $('.page-chapter img, .reading-detail img').each(function (_, el) {
      var imgUrl = absUrl($(el).attr('data-original') || $(el).attr('data-src') || $(el).attr('src') || '');
      if (!imgUrl || seen[imgUrl]) return;
      seen[imgUrl] = true;
      out.push({
        url: imgUrl,
        headers: { Referer: url, 'User-Agent': UA }
      });
    });
    return out;
  } catch (e) {
    console.log('[XoxoComic] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
