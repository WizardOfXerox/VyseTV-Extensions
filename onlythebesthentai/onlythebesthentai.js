// Only The Best Hentai scraper extension for VyseTV (https://onlythebesthentai.com)
var cheerio = require('cheerio');
var BASE = 'https://onlythebesthentai.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
function absUrl(u) { if (!u) return ''; var s = String(u).trim(); if (!s || s.indexOf('data:')===0) return ''; if (/^https?:\/\//i.test(s)) return s; if (s.indexOf('//')===0) return 'https:' + s; return BASE + (s.charAt(0)==='/'?s:'/'+s); }
function normId(u) { var s = String(u||'').trim().replace(/^https?:\/\/[^/]+/i, ''); return s ? (s.charAt(0)==='/'?s:'/'+s) : ''; }
function pickImg($el) { var i = $el.find('img').first(); return absUrl(i.attr('data-src') || i.attr('data-lazy-src') || i.attr('data-original') || (i.attr('srcset')||'').split(' ')[0] || i.attr('src') || ''); }
async function getCatalog(args) {
  try {
    var q = args || {}; var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var url = search
      ? BASE + '/?s=' + encodeURIComponent(search) + (page>1?'&page='+page:'')
      : BASE + (page>1?'/page/'+page+'/':'/');
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = []; var seen = {};
    $('.page-item-detail, .c-tabs-item__content, .bs, .utao, .manga-item, .comic-item, .thumb, .gallery, article, .post, .item').each(function (_, el) {
      var a = $(el).find('.post-title a, h2 a, h3 a, .tt a, a[href]:has(img), a[href]').first();
      var href = a.attr('href') || '';
      var id = normId(href);
      if (!id || id === '/' || seen[id] || /\/(?:wp-login|tag|tags|genre|category|author|page|search|about|contact|dmca|privacy|terms|login|register)\b/i.test(id)) return;
      if (/^https?:\/\//i.test(href) && href.indexOf(BASE.replace(/^https?:\/\/(?:www\.)?/i,'')) < 0) return;
      var title = ($(el).find('.post-title, h2, h3, .tt, .caption, .title').first().text() || a.attr('title') || $(el).find('img').first().attr('alt') || '').replace(/\s+/g, ' ').trim();
      var poster = pickImg($(el));
      if (!title || title.length < 2 || !poster) return;
      seen[id] = true;
      metas.push({ id: id, type: 'manga', name: title, poster: poster, posterShape: 'poster' });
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
    var videos = []; var seen = {};
    function grab($d) {
      $d('li.wp-manga-chapter a, #chapterlist li a, .eplister li a, .chapter-list a, .listing-chapters_wrap a, a[href*="/chapter"]').each(function (_, el) {
        var cid = normId($d(el).attr('href') || '');
        if (!cid || seen[cid] || cid === id) return;
        seen[cid] = true;
        var cname = $d(el).text().replace(/\s+/g, ' ').trim() || 'Chapter';
        var nm = cname.match(/([0-9]+(?:\.[0-9]+)?)/);
        videos.push({ id: cid, title: cname, season: 1, episode: nm ? parseFloat(nm[1]) : (videos.length + 1) });
      });
    }
    grab($);
    if (!videos.length) {
      var ar = await http(pageUrl.replace(/\/+$/, '') + '/ajax/chapters/', { method: 'POST', headers: { 'User-Agent': UA, Referer: pageUrl, 'X-Requested-With': 'XMLHttpRequest' } });
      if (ar.status === 200 && ar.text) grab(cheerio.load(ar.text));
    }
    if (!videos.length) videos.push({ id: id, title: 'Read', season: 1, episode: 1 });
    else videos.reverse();
    return { meta: { id: id, type: 'manga', name: ($('.post-title h1, h1').first().text() || id).trim(), poster: absUrl($('.summary_image img, .cover img').first().attr('data-src') || $('.summary_image img, .cover img').first().attr('src') || $('meta[property="og:image"]').attr('content') || ''), videos: videos } };
  } catch (e) { return { meta: null }; }
}
async function getPages(args) {
  try {
    var cid = normId((args && args.id) || (typeof args === 'string' ? args : ''));
    var pageUrl = absUrl(cid);
    if (pageUrl.indexOf('style=list') < 0 && pageUrl.indexOf('?') < 0) pageUrl += '?style=list';
    var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var html = res.text;
    var pages = []; var seen = {};
    var tsM = html.match(/ts_reader\.run\((\{[\s\S]*?\})\);/);
    if (tsM) {
      try {
        var obj = JSON.parse(tsM[1]);
        ((obj.sources && obj.sources[0] && obj.sources[0].images) || []).forEach(function (u) {
          u = absUrl(u);
          if (u && !seen[u]) { seen[u] = true; pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } }); }
        });
        if (pages.length) return pages;
      } catch (_) {}
    }
    var $ = cheerio.load(html);
    $('.reading-content img, .page-break img, .wp-manga-chapter-img, #readerarea img, .chapter-content img, .entry-content img, .gallery_thumb img, .images img, .container-chapter-reader img').each(function (_, el) {
      var raw = $(el).attr('data-src') || $(el).attr('data-lazy-src') || $(el).attr('data-original') || $(el).attr('src') || '';
      var u = absUrl(raw);
      if (!u || seen[u] || /\/(?:logo|avatar|banner|icon|loading|placeholder|emoji|badge|ads?\b)/i.test(u)) return;
      if (!/\.(?:jpe?g|png|webp)/i.test(u)) return;
      seen[u] = true;
      pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } });
    });
    return pages;
  } catch (e) { return []; }
}
module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
