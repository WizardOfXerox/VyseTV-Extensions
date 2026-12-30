// Empire Webtoon scraper extension for VyseTV (https://webtoonempires-bl.com) [Madara]
var cheerio = require('cheerio');
var BASE = 'https://webtoonempires-bl.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
function absUrl(u) { if (!u) return ''; var s = String(u).trim(); if (!s || s.indexOf('data:')===0) return ''; if (/^https?:\/\//i.test(s)) return s; if (s.indexOf('//')===0) return 'https:' + s; return BASE + (s.charAt(0)==='/'?s:'/'+s); }
function normId(u) { var s = String(u||'').trim().replace(/^https?:\/\/[^/]+/i, ''); return s ? (s.charAt(0)==='/'?s:'/'+s) : ''; }
function pickImg($el) { var img = $el.find('img').first(); return absUrl(img.attr('data-src') || img.attr('data-lazy-src') || (img.attr('srcset')||'').split(' ')[0] || img.attr('src') || ''); }
async function getCatalog(args) {
  try {
    var q = args || {}; var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var urls = search
      ? [BASE + '/page/' + page + '/?s=' + encodeURIComponent(search) + '&post_type=wp-manga']
      : [BASE + '/manga/page/' + page + '/?m_orderby=latest', BASE + '/page/' + page + '/?m_orderby=latest', BASE + '/'];
    var res = null;
    for (var i = 0; i < urls.length; i++) {
      res = await http(urls[i], { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
      if (res.status === 200 && res.text && res.text.length > 2000) break;
    }
    if (!res || res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = []; var seen = {};
    $('.page-item-detail, .c-tabs-item__content, .manga__item, article.post, .comic-item, .manga-item').each(function (_, el) {
      var a = $(el).find('.post-title a, h3 a, h2 a, .item-thumb a, a').first();
      var id = normId(a.attr('href') || '');
      if (!id || id === '/' || seen[id] || /\/(?:wp-login|tag|genre|category|page)\//i.test(id)) return;
      var title = ($(el).find('.post-title a, h3 a, h2 a').first().text() || a.attr('title') || $(el).find('img').first().attr('alt') || '').replace(/\s+/g, ' ').trim();
      if (!title) return;
      seen[id] = true;
      metas.push({ id: id, type: 'manga', name: title, poster: pickImg($(el)), posterShape: 'poster' });
    });
    return { metas: metas };
  } catch (e) { return { metas: [] }; }
}
async function getMeta(args) {
  try {
    var id = normId((args && args.id) || '');
    if (!id) return { meta: null };
    var pageUrl = absUrl(id);
    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { meta: null };
    var $ = cheerio.load(res.text);
    function parseCh($d) {
      var out = []; var seen = {};
      $d('li.wp-manga-chapter a, .chapter-list a, .listing-chapters_wrap a').each(function (_, el) {
        var cid = normId($d(el).attr('href') || '');
        if (!cid || seen[cid] || cid === id) return;
        seen[cid] = true;
        var cname = $d(el).text().replace(/\s+/g, ' ').trim() || 'Chapter';
        var nm = cname.match(/([0-9]+(?:\.[0-9]+)?)/);
        out.push({ id: cid, title: cname, season: 1, episode: nm ? parseFloat(nm[1]) : (out.length + 1) });
      });
      return out;
    }
    var videos = parseCh($);
    if (!videos.length) {
      var ar = await http(pageUrl.replace(/\/+$/, '') + '/ajax/chapters/', { method: 'POST', headers: { 'User-Agent': UA, Referer: pageUrl, 'X-Requested-With': 'XMLHttpRequest' } });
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
    return { meta: { id: id, type: 'manga', name: ($('.post-title h1, h1').first().text() || id).trim(), poster: absUrl($('.summary_image img').first().attr('data-src') || $('.summary_image img').first().attr('src') || $('meta[property="og:image"]').attr('content') || ''), videos: videos } };
  } catch (e) { return { meta: null }; }
}
async function getPages(args) {
  try {
    var cid = normId((args && args.id) || (typeof args === 'string' ? args : ''));
    var pageUrl = absUrl(cid);
    if (pageUrl.indexOf('style=list') < 0 && pageUrl.indexOf('?') < 0) pageUrl += '?style=list';
    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var $ = cheerio.load(res.text);
    var pages = []; var seen = {};
    $('.reading-content img, .page-break img, .wp-manga-chapter-img, #readerarea img').each(function (_, el) {
      var u = absUrl($(el).attr('data-src') || $(el).attr('data-lazy-src') || $(el).attr('src') || '');
      if (!u || seen[u] || /\/(?:logo|avatar|banner|icon|loading|placeholder)/i.test(u)) return;
      seen[u] = true;
      pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } });
    });
    return pages;
  } catch (e) { return []; }
}
module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
