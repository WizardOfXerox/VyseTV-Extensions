// Ecchi-Doujin scraper extension for VyseTV (https://ecchi-doujin.com) [MangaThemesia]
var cheerio = require('cheerio');
var BASE = 'https://ecchi-doujin.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
function absUrl(u) { if (!u) return ''; var s = String(u).trim(); if (!s || s.indexOf('data:')===0) return ''; if (/^https?:\/\//i.test(s)) return s; if (s.indexOf('//')===0) return 'https:' + s; return BASE + (s.charAt(0)==='/'?s:'/'+s); }
function normId(u) { var s = String(u||'').trim().replace(/^https?:\/\/[^/]+/i, ''); return s ? (s.charAt(0)==='/'?s:'/'+s) : ''; }
async function getCatalog(args) {
  try {
    var q = args || {}; var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var url = search
      ? BASE + '/page/' + page + '/?s=' + encodeURIComponent(search)
      : BASE + '/manga/?page=' + page + '&order=update';
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) res = await http(BASE + '/page/' + page + '/', { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = []; var seen = {};
    $('.bs, .utao, .listupd .bsx, article').each(function (_, el) {
      var a = $(el).find('a[href]').first();
      var id = normId(a.attr('href') || '');
      if (!id || id === '/' || seen[id] || /\/(?:page|tag|genre|category|wp-)\//i.test(id)) return;
      var img = $(el).find('img').first();
      var title = ($(el).find('.tt, h2, h3, .bigor .tt').first().text() || a.attr('title') || img.attr('alt') || '').replace(/\s+/g, ' ').trim();
      var poster = absUrl(img.attr('data-src') || img.attr('data-lazy-src') || img.attr('src') || '');
      if (!title) return;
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
    var res = await http(absUrl(id), { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { meta: null };
    var $ = cheerio.load(res.text);
    var videos = []; var seen = {};
    $('#chapterlist li a, .eplister ul li a, .clstyle li a, .bxcl ul li a').each(function (_, el) {
      var cid = normId($(el).attr('href') || '');
      if (!cid || seen[cid]) return;
      seen[cid] = true;
      var cname = ($(el).find('.chapternum').text() || $(el).text()).replace(/\s+/g, ' ').trim() || 'Chapter';
      var nm = cname.match(/([0-9]+(?:\.[0-9]+)?)/);
      videos.push({ id: cid, title: cname, season: 1, episode: nm ? parseFloat(nm[1]) : (videos.length + 1) });
    });
    videos.reverse();
    return { meta: { id: id, type: 'manga', name: ($('h1.entry-title, h1').first().text() || id).trim(), poster: absUrl($('.thumb img').first().attr('data-src') || $('.thumb img').first().attr('src') || $('meta[property="og:image"]').attr('content') || ''), videos: videos } };
  } catch (e) { return { meta: null }; }
}
async function getPages(args) {
  try {
    var cid = normId((args && args.id) || (typeof args === 'string' ? args : ''));
    var res = await http(absUrl(cid), { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var html = res.text;
    var pages = []; var seen = {};
    var tsM = html.match(/ts_reader\.run\((\{[\s\S]*?\})\);/);
    if (tsM) {
      try {
        var obj = JSON.parse(tsM[1]);
        var srcs = (obj.sources && obj.sources[0] && obj.sources[0].images) || [];
        srcs.forEach(function (u) {
          u = absUrl(u);
          if (u && !seen[u]) { seen[u] = true; pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } }); }
        });
        if (pages.length) return pages;
      } catch (_) {}
    }
    var $ = cheerio.load(html);
    $('#readerarea img, .reading-content img, .chapter-content img').each(function (_, el) {
      var u = absUrl($(el).attr('data-src') || $(el).attr('data-lazy-src') || $(el).attr('src') || '');
      if (!u || seen[u] || /\/(?:logo|avatar|banner|icon|loading)/i.test(u)) return;
      seen[u] = true;
      pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } });
    });
    return pages;
  } catch (e) { return []; }
}
module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
