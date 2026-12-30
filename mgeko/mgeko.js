// Mgeko scraper extension for VyseTV (https://www.mgeko.cc)
// Plugs into VyseTV's Manga reader via PluginComics (Latest, Popular, Search, Chapters, Pages).

var cheerio = require('cheerio');

var BASE = 'https://www.mgeko.cc';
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

function slugFromMangaHref(href) {
  var m = String(href || '').match(/\/manga\/([^/?#]+)/i);
  return m ? m[1] : '';
}

function chapSlugFromHref(href) {
  var m = String(href || '').match(/\/reader\/en\/([^/?#]+)/i);
  return m ? m[1] : '';
}

async function fetchText(url) {
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 12000 });
  return res.status === 200 && res.text ? res.text : null;
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var catalogId = String(q.catalogId || q.id || 'mgeko_latest');
  var skip = Number(q.skip || extra.skip || 0);
  var page = Number(q.page || 0) || (skip > 0 ? Math.floor(skip / 30) + 1 : 1);
  if (page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + '/search/?search=' + encodeURIComponent(search);
  } else if (catalogId === 'mgeko_popular') {
    url = BASE + '/browse-comics/?results=' + page + '&filter=Views';
  } else {
    url = BASE + '/jumbo/manga/?page=' + page;
  }

  var html = await fetchText(url);
  if (!html) return { metas: [] };

  var $ = cheerio.load(html);
  var seen = {};
  var metas = [];

  $('li.novel-item, .manga-item, article').each(function (_, el) {
    var a = $(el).find('a[href*="/manga/"]').first();
    var slug = slugFromMangaHref(a.attr('href') || '');
    if (!slug || seen[slug]) return;
    seen[slug] = true;
    var img = $(el).find('img').first();
    var poster = absUrl(img.attr('data-src') || img.attr('src') || '');
    var name = (
      $(el).find('.novel-title, h4, h3, .title').first().text() ||
      a.attr('title') ||
      img.attr('alt') ||
      slug
    )
      .replace(/\s+/g, ' ')
      .trim();
    metas.push({ id: slug, type: 'manga', name: name, poster: poster, posterShape: 'poster' });
  });

  // Fallback anchor scan if layout differs
  if (!metas.length) {
    $('a[href^="/manga/"]').each(function (_, el) {
      var slug = slugFromMangaHref($(el).attr('href') || '');
      if (!slug || seen[slug]) return;
      seen[slug] = true;
      var img = $(el).find('img').first();
      var poster = absUrl(img.attr('data-src') || img.attr('src') || '');
      var name = ($(el).attr('title') || img.attr('alt') || $(el).text() || slug).replace(/\s+/g, ' ').trim();
      metas.push({ id: slug, type: 'manga', name: name, poster: poster, posterShape: 'poster' });
    });
  }

  return { metas: metas.slice(0, 60) };
}

function extractChapterNum(text, fallback) {
  var m = String(text || '').match(/chapter[\s-]*([0-9]+(?:\.[0-9]+)?)/i);
  return m ? parseFloat(m[1]) : fallback;
}

async function getMeta(args) {
  var slug = String((args && args.id) || '').replace(/^\/+|\/+$/g, '').replace(/^manga\//i, '');
  if (!slug) return { meta: null };
  var infoHtml = await fetchText(BASE + '/manga/' + slug + '/');
  if (!infoHtml) return { meta: null };

  var $ = cheerio.load(infoHtml);
  var name = ($('h1').first().text() || slug).replace(/\s+/g, ' ').trim();
  var poster = absUrl(
    $('.fixed-img img, figure.cover img, meta[property="og:image"]').first().attr('data-src') ||
      $('.fixed-img img, figure.cover img').first().attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      ''
  );
  var desc = ($('.description, .summary__content, meta[name="description"]').first().text() || $('meta[name="description"]').attr('content') || '').trim();
  var genres = [];
  $('.categories a, a[href*="genre"]').each(function (_, el) {
    var g = $(el).text().trim();
    if (g && genres.indexOf(g) < 0) genres.push(g);
  });

  // Load full chapter list
  var chHtml = (await fetchText(BASE + '/manga/' + slug + '/all-chapters/')) || infoHtml;
  var $$ = cheerio.load(chHtml);
  var raw = [];
  var seen = {};
  $$('a[href*="/reader/en/"]').each(function (_, el) {
    var cid = chapSlugFromHref($$(el).attr('href') || '');
    if (!cid || seen[cid]) return;
    seen[cid] = true;
    var title = ($$(el).find('.chapter-title').first().text() || $$(el).text() || cid).replace(/\s+/g, ' ').trim();
    raw.push({ cid: cid, title: title });
  });
  raw.reverse();

  var videos = [];
  for (var i = 0; i < raw.length; i++) {
    videos.push({
      id: raw[i].cid,
      title: raw[i].title,
      episode: extractChapterNum(raw[i].title + ' ' + raw[i].cid, i + 1),
      season: 1
    });
  }

  return {
    meta: {
      id: slug,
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
    var cid = own.replace(/^\/+|\/+$/g, '').replace(/^reader\/en\//i, '');
    if (!cid) return [];
    var html = await fetchText(BASE + '/reader/en/' + cid + '/');
    if (!html) return [];

    var $ = cheerio.load(html);
    var out = [];
    var seen = {};
    $('#chapter-reader img.mgr-page, #chapter-reader img').each(function (_, el) {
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
    console.log('[Mgeko] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
