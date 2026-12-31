// Multporn scraper extension for VyseTV (https://multporn.net)
var cheerio = require('cheerio');
var BASE = 'https://multporn.net';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
function absUrl(u) { if (!u) return ''; var s = String(u).trim(); if (/^https?:\/\//i.test(s)) return s; if (s.indexOf('//')===0) return 'https:' + s; return BASE + (s.charAt(0)==='/'?s:'/'+s); }
function normId(u) { var s = String(u||'').trim().replace(/^https?:\/\/[^/]+/i, ''); return s ? (s.charAt(0)==='/'?s:'/'+s) : ''; }
async function getCatalog(args) {
  try {
    var q = args || {}; var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var url = search ? BASE + '/search?search_api_views_fulltext=' + encodeURIComponent(search) + '&page=' + (page-1) : BASE + '/comics?page=' + (page-1);
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = []; var seen = {};
    $('td').has('a[href^="/comics/"]').each(function (_, el) {
      var a = $(el).find('a[href^="/comics/"]:has(img)').first();
      if (!a.length) a = $(el).find('a[href^="/comics/"]').first();
      var id = normId(a.attr('href') || '');
      if (!id || id === '/comics/' || seen[id]) return;
      var img = $(el).find('img').first();
      var title = ($(el).find('strong a').first().text() || img.attr('title') || img.attr('alt') || a.text() || '').replace(/\s+/g, ' ').trim();
      if (!title || title.length < 2) return;
      seen[id] = true;
      metas.push({ id: id, type: 'manga', name: title, poster: absUrl(img.attr('src') || img.attr('data-src') || ''), posterShape: 'poster' });
    });
    if (!metas.length) {
      $('a[href^="/comics/"]:has(img)').each(function (_, el) {
        var id = normId($(el).attr('href') || '');
        if (!id || id === '/comics/' || seen[id]) return;
        var img = $(el).find('img').first();
        var title = (img.attr('title') || img.attr('alt') || $(el).attr('title') || '').replace(/\s+/g, ' ').trim();
        if (!title || title.length < 2) return;
        seen[id] = true;
        metas.push({ id: id, type: 'manga', name: title, poster: absUrl(img.attr('src') || img.attr('data-src') || ''), posterShape: 'poster' });
      });
    }
    return { metas: metas };
  } catch (e) { return { metas: [] }; }
}
async function getMeta(args) {
  var id = normId((args && args.id) || '');
  var res = await http(absUrl(id), { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var $ = cheerio.load(res.text);
  return { meta: { id: id, type: 'manga', name: ($('h1').first().text() || id).trim(), poster: absUrl($('meta[property="og:image"]').attr('content') || ''), videos: [{ id: id, title: 'Comic', season: 1, episode: 1 }] } };
}
async function getPages(args) {
  var id = normId((args && args.id) || (typeof args === 'string' ? args : ''));
  var res = await http(absUrl(id), { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return [];
  var $ = cheerio.load(res.text);
  var pages = []; var seen = {};
  var jb = res.text.match(/jb_config\.php[^"']+/i) || $('a[href*="juicebox"]').attr('href');
  if (jb) {
    var jbUrl = absUrl('/' + String(Array.isArray(jb)?jb[0]:jb).replace(/^\/+/, ''));
    var jr = await http(jbUrl, { headers: { 'User-Agent': UA, Referer: absUrl(id) } });
    if (jr.status === 200 && jr.text) {
      var re = /imageURL="([^"]+)"/g; var m;
      while ((m = re.exec(jr.text)) !== null) {
        var u = absUrl(m[1]);
        if (u && !seen[u]) { seen[u] = true; pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } }); }
      }
      if (pages.length) return pages;
    }
  }
  $('.field-item img, .content img').each(function (_, el) {
    var u = absUrl($(el).attr('src') || '');
    if (!u || seen[u] || /logo|avatar|banner|icon|styles\/thumbnail/i.test(u) || !/\.(?:jpe?g|png|webp)/i.test(u)) return;
    seen[u] = true;
    pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } });
  });
  return pages;
}
module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
