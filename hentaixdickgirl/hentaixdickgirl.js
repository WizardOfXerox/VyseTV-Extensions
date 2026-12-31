// HentaiXDickgirl scraper extension for VyseTV (https://hentaixdickgirl.com)
// Madara / WP-Manga template — ported from Tadami/Tachiyomi

var cheerio = require('cheerio');

var BASE = 'https://hentaixdickgirl.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s || s.indexOf('data:') === 0) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function normId(u) {
  var s = String(u || '').trim().replace(/^https?:\/\/[^/]+/i, '');
  if (!s) return '';
  return s.charAt(0) === '/' ? s : '/' + s;
}

function pickImg($el) {
  var img = $el.find('img').first();
  return absUrl(img.attr('data-src') || img.attr('data-lazy-src') || img.attr('data-cfsrc') || (img.attr('srcset') || '').split(' ')[0] || img.attr('src') || '');
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 20) + 1 : 1);
    if (page < 1) page = 1;
    var url;
    if (search) {
      url = BASE + '/page/' + page + '/?s=' + encodeURIComponent(search) + '&post_type=wp-manga';
    } else {
      url = page > 1 ? BASE + '/page/' + page + '/' : BASE + '/';
    }
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 20000 });
    if (res.status !== 200 || !res.text) {
      url = search ? BASE + '/?s=' + encodeURIComponent(search) + '&post_type=wp-manga' : BASE + '/page/' + (page > 1 ? page : 2) + '/';
      res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' }, timeout: 20000 });
    }
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = [];
    var seen = {};
    var sel = '.page-item-detail, .c-tabs-item__content, .manga__item, .row.c-tabs-item__content, article.post, .comic-item, .manga-item';
    $(sel).each(function (_, el) {
      var a = $(el).find('.post-title a, h3 a, h2 a, .item-thumb a, a').first();
      var href = a.attr('href') || '';
      var id = normId(href);
      if (!id || id === '/' || seen[id] || /\/(?:wp-login|tag|genre|category|page)\//i.test(id)) return;
      seen[id] = true;
      var title = ($(el).find('.post-title a, h3 a, h2 a').first().text() || a.attr('title') || $(el).find('img').first().attr('alt') || '').replace(/\s+/g, ' ').trim();
      if (!title) return;
      metas.push({ id: id, type: 'manga', name: title, poster: pickImg($(el)), posterShape: 'poster' });
    });
    if (!metas.length) {
      $('a[href*="/manga/"]').each(function (_, el) {
        var href = $(el).attr('href') || '';
        var id = normId(href);
        if (!id || id === '/manga/' || seen[id] || /\/page\//i.test(id) || /\/chapter/i.test(id)) return;
        var title = ($(el).attr('title') || $(el).find('img').first().attr('alt') || $(el).text() || '').replace(/\s+/g, ' ').trim();
        if (!title || title.length < 2) return;
        seen[id] = true;
        metas.push({ id: id, type: 'manga', name: title, poster: pickImg($(el)), posterShape: 'poster' });
      });
    }
    return { metas: metas };
  } catch (e) {
    return { metas: [] };
  }
}

async function getMeta(args) {
  try {
    var id = normId((args && args.id) || '');
    if (!id) return { meta: null };
    var pageUrl = absUrl(id);
    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { meta: null };
    var $ = cheerio.load(res.text);
    var title = ($('.post-title h1, h1.entry-title, h1').first().text() || id).replace(/\s+/g, ' ').trim();
    var poster = absUrl($('.summary_image img').first().attr('data-src') || $('.summary_image img').first().attr('src') || $('meta[property="og:image"]').attr('content') || '');
    var desc = ($('.summary__content p, .description-summary').first().text() || $('meta[name="description"]').attr('content') || '').replace(/\s+/g, ' ').trim();
    var genres = [];
    $('.genres-content a, .tags-content a').each(function (_, el) {
      var t = $(el).text().trim();
      if (t && genres.indexOf(t) < 0) genres.push(t);
    });
    function parseCh($doc) {
      var out = [];
      var seen = {};
      $doc('li.wp-manga-chapter a, .chapter-list a, .listing-chapters_wrap a, a[href*="chapter"]').each(function (_, el) {
        var href = $doc(el).attr('href') || '';
        var cid = normId(href);
        if (!cid || seen[cid] || cid === id) return;
        seen[cid] = true;
        var cname = $doc(el).text().replace(/\s+/g, ' ').trim() || 'Chapter';
        var nm = cname.match(/([0-9]+(?:\.[0-9]+)?)/);
        out.push({ id: cid, title: cname, season: 1, episode: nm ? parseFloat(nm[1]) : (out.length + 1) });
      });
      return out;
    }
    var videos = parseCh($);
    if (!videos.length) {
      var ajaxUrl = pageUrl.replace(/\/+$/, '') + '/ajax/chapters/';
      var ar = await http(ajaxUrl, { method: 'POST', headers: { 'User-Agent': UA, Referer: pageUrl, 'X-Requested-With': 'XMLHttpRequest' } });
      if (ar.status === 200 && ar.text) videos = parseCh(cheerio.load(ar.text));
    }
    if (!videos.length) {
      var pid = $('#manga-chapters-holder').attr('data-id') || $('.wp-manga-action-button[data-post]').attr('data-post') || '';
      if (pid) {
        var ar2 = await http(BASE + '/wp-admin/admin-ajax.php', {
          method: 'POST',
          headers: { 'User-Agent': UA, Referer: pageUrl, 'X-Requested-With': 'XMLHttpRequest', 'Content-Type': 'application/x-www-form-urlencoded' },
          body: 'action=manga_get_chapters&manga=' + encodeURIComponent(pid)
        });
        if (ar2.status === 200 && ar2.text) videos = parseCh(cheerio.load(ar2.text));
      }
    }
    videos.reverse();
    return { meta: { id: id, type: 'manga', name: title, poster: poster, description: desc, genres: genres, videos: videos } };
  } catch (e) {
    return { meta: null };
  }
}

async function getPages(args) {
  try {
    var cid = normId((args && args.id) || (typeof args === 'string' ? args : ''));
    if (!cid) return [];
    var pageUrl = absUrl(cid);
    if (pageUrl.indexOf('style=list') < 0 && pageUrl.indexOf('?') < 0) pageUrl += '?style=list';
    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var $ = cheerio.load(res.text);
    var pages = [];
    var seen = {};
    $('.reading-content img, .page-break img, .wp-manga-chapter-img, #readerarea img, .chapter-content img').each(function (_, el) {
      var raw = $(el).attr('data-src') || $(el).attr('data-lazy-src') || $(el).attr('data-cfsrc') || $(el).attr('src') || '';
      var u = absUrl(raw);
      if (!u || seen[u] || /\/(?:logo|avatar|banner|icon|loading|placeholder)/i.test(u)) return;
      seen[u] = true;
      pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } });
    });
    return pages;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
