// Everia.club photo/gallery extension for VyseTV (https://everia.club)
var cheerio = require('cheerio');
var BASE = 'https://everia.club';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
function absUrl(u) { if (!u) return ''; var s = String(u).trim(); if (!s || s.indexOf('data:')===0) return ''; if (/^https?:\/\//i.test(s)) return s; if (s.indexOf('//')===0) return 'https:' + s; return BASE + (s.charAt(0)==='/'?s:'/'+s); }
function normId(u) { return String(u||'').trim().replace(/^https?:\/\/[^/]+/i, ''); }
function pickImg($el) { var i = $el.find('img').first(); return absUrl(i.attr('data-src') || i.attr('data-lazy-src') || i.attr('data-original') || (i.attr('srcset')||'').split(' ')[0] || i.attr('src') || ''); }
async function getCatalog(args) {
  try {
    var q = args || {}; var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var url = search
      ? (BASE + (page>1?'/page/'+page+'/':'/') + '?s=' + encodeURIComponent(search))
      : (BASE + (page>1?'/page/'+page+'/':'/'));
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = []; var seen = {};
    $('article, .post, .item, .item-box, .columns .column, .entry-card, .grid-item').each(function (_, el) {
      var a = $(el).find('h2 a, h3 a, .entry-title a, .item-title a, a[href]:has(img), a[href]').first();
      var href = a.attr('href') || '';
      var id = normId(href);
      if (!id || id === '/' || seen[id] || /\/(?:page|tag|category|author|wp-|search|about|contact|dmca|privacy|terms)/i.test(id)) return;
      if (/^https?:\/\//i.test(href) && href.indexOf(BASE.replace(/^https?:\/\/(?:www\.)?/i,'')) < 0) return;
      var title = ($(el).find('h2, h3, .entry-title, .item-title, .title').first().text() || a.attr('title') || $(el).find('img').first().attr('alt') || '').replace(/\s+/g, ' ').trim();
      var poster = pickImg($(el));
      if (!title || !poster) return;
      seen[id] = true;
      metas.push({ id: id, type: 'manga', name: title, poster: poster, posterShape: 'poster' });
    });
    return { metas: metas };
  } catch (e) { return { metas: [] }; }
}
async function getMeta(args) {
  var id = normId((args && args.id) || '');
  if (!id) return { meta: null };
  var res = await http(absUrl(id), { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var $ = cheerio.load(res.text);
  return { meta: { id: id, type: 'manga', name: ($('h1').first().text() || $('meta[property="og:title"]').attr('content') || id).trim(), poster: absUrl($('meta[property="og:image"]').attr('content') || ''), videos: [{ id: id, title: 'Gallery Set', season: 1, episode: 1 }] } };
}
async function getPages(args) {
  try {
    var id = normId((args && args.id) || (typeof args === 'string' ? args : ''));
    if (!id) return [];
    var res = await http(absUrl(id), { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var $ = cheerio.load(res.text);
    var pages = []; var seen = {};
    $('.entry-content img, .article-fulltext img, .post-content img, .single-content img, .gallery img, .images img, .item-content img, main img').each(function (_, el) {
      var raw = $(el).attr('data-src') || $(el).attr('data-lazy-src') || $(el).attr('data-original') || $(el).attr('src') || '';
      var u = absUrl(raw);
      if (!u || seen[u] || /\/(?:logo|avatar|banner|icon|loading|placeholder|thumb|related|emoji|badge|button)/i.test(u)) return;
      if (!/\.(?:jpe?g|png|webp)/i.test(u)) return;
      seen[u] = true;
      pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } });
    });
    return pages;
  } catch (e) { return []; }
}
module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
