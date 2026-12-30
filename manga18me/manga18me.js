// Manga18Me scraper extension for VyseTV (https://manga18.me)
var cheerio = require('cheerio');
var BASE = 'https://manga18.me';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
function absUrl(u) { if (!u) return ''; var s = String(u).trim(); if (/^https?:\/\//i.test(s)) return s; if (s.indexOf('//')===0) return 'https:' + s; return BASE + (s.charAt(0)==='/'?s:'/'+s); }
function normId(u) { var s = String(u||'').trim().replace(/^https?:\/\/[^/]+/i, ''); return s ? (s.charAt(0)==='/'?s:'/'+s) : ''; }
async function getCatalog(args) {
  try {
    var q = args || {}; var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var url = search ? BASE + '/search?q=' + encodeURIComponent(search) + '&page=' + page : BASE + '/list-manga/' + page;
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) res = await http(BASE + '/', { headers: { 'User-Agent': UA } });
    var $ = cheerio.load(res.text);
    var metas = []; var seen = {};
    $('a[href^="/manga/"]').each(function (_, el) {
      var id = normId($(el).attr('href') || '');
      if (!id || seen[id] || /\/chapter-/i.test(id)) return;
      var img = $(el).find('img').first();
      var title = (img.attr('alt') || $(el).attr('title') || $(el).text() || '').replace(/\s+/g, ' ').trim();
      if (!title || title.length < 2) return;
      seen[id] = true;
      metas.push({ id: id, type: 'manga', name: title, poster: absUrl(img.attr('data-src') || img.attr('src') || ''), posterShape: 'poster' });
    });
    return { metas: metas };
  } catch (e) { return { metas: [] }; }
}
async function getMeta(args) {
  var id = normId((args && args.id) || '');
  var res = await http(absUrl(id), { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var $ = cheerio.load(res.text);
  var videos = []; var seen = {};
  $('a[href*="/chapter-"]').each(function (_, el) {
    var cid = normId($(el).attr('href') || '');
    if (!cid || seen[cid]) return;
    seen[cid] = true;
    var cname = $(el).text().replace(/\s+/g, ' ').trim() || 'Chapter';
    var nm = cname.match(/([0-9]+(?:\.[0-9]+)?)/);
    videos.push({ id: cid, title: cname, season: 1, episode: nm ? parseFloat(nm[1]) : (videos.length + 1) });
  });
  videos.sort(function (a, b) { return a.episode - b.episode; });
  return { meta: { id: id, type: 'manga', name: ($('h1').first().text() || id).trim(), poster: absUrl($('meta[property="og:image"]').attr('content') || ''), videos: videos } };
}
async function getPages(args) {
  var cid = normId((args && args.id) || (typeof args === 'string' ? args : ''));
  var res = await http(absUrl(cid), { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return [];
  var $ = cheerio.load(res.text);
  var pages = []; var seen = {};
  $('img').each(function (_, el) {
    var u = absUrl($(el).attr('data-src') || $(el).attr('src') || '');
    if (!u || seen[u] || !/\/chapters\//i.test(u)) return;
    seen[u] = true;
    pages.push({ imageUrl: u, link: u, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } });
  });
  return pages;
}
module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
