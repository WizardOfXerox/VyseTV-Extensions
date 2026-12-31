// MiniOppai scraper extension for VyseTV (https://minioppai.org) [ID, 18+]
// Ported from Tadami/Aniyomi MiniOppai source (Dean-Edwards unpacker for streampai.my.id -> direct MP4)

var cheerio = require('cheerio');

var BASE = 'https://minioppai.org';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function normId(u) {
  var s = String(u || '').trim().replace(/^https?:\/\/[^/]+/i, '');
  return s ? (s.charAt(0) === '/' ? s : '/' + s) : '';
}

function unpack(html) {
  var m = String(html || '').match(/\}\('(.*)',(\d+),(\d+),'(.*)'\.split\('\|'\)/);
  if (!m) return html;
  var payload = m[1];
  var radix = parseInt(m[2], 10) || 62;
  var sym = m[4].split('|');
  var alpha = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return payload.replace(/\b\w+\b/g, function (k) {
    var idx = 0;
    if (radix <= 36) idx = parseInt(k, radix);
    else {
      for (var i = 0; i < k.length; i++) {
        var v = alpha.indexOf(k.charAt(i));
        if (v < 0 || v >= radix) return k;
        idx = idx * radix + v;
      }
    }
    return idx >= 0 && idx < sym.length && sym[idx] ? sym[idx] : k;
  });
}

async function getCatalog(args) {
  try {
    var q = args || {}; var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var genre = String(q.genre || extra.genre || '').trim();
    var catalogId = String(q.catalogId || q.id || 'minioppai_popular');
    var page = Number(q.page || 0) || (Number(q.skip || extra.skip || 0) > 0 ? Math.floor(Number(q.skip || extra.skip) / 20) + 1 : 1);
    if (page < 1) page = 1;
    var order = catalogId === 'minioppai_popular' ? 'popular' : 'update';
    var url;
    if (search) {
      url = BASE + '/page/' + page + '/?s=' + encodeURIComponent(search);
    } else if (genre) {
      var gSlug = genre.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
      url = BASE + '/anime/?genre[]=' + encodeURIComponent(gSlug) + '&order=' + order + '&page=' + page;
    } else {
      url = BASE + '/anime/?page=' + page + '&order=' + order;
    }
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = []; var seen = {};
    $('.bs, .listupd .bsx, article').each(function (_, el) {
      var a = $(el).find('a[href*="/anime/"], a[href]').first();
      var id = normId(a.attr('href') || '');
      if (!id || id === '/' || id === '/anime/' || seen[id] || /\/list-mode\/|\/page\//i.test(id)) return;
      var img = $(el).find('img').first();
      var title = ($(el).find('h2, h3').first().text() || a.attr('title') || img.attr('alt') || $(el).find('.tt').first().text() || '').replace(/\s+/g, ' ').trim();
      var poster = absUrl(img.attr('data-src') || img.attr('src') || '');
      if (!title) return;
      seen[id] = true;
      metas.push({ id: id, type: 'series', name: title, poster: poster, posterShape: 'poster' });
    });
    var out = { metas: metas };
    if (metas.length >= 16) out.nextPageToken = String(page + 1);
    return out;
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
    $('.eplister li a, .episodelist a').each(function (_, el) {
      var eid = normId($(el).attr('href') || '');
      if (!eid || seen[eid]) return;
      seen[eid] = true;
      var cname = ($(el).find('.epl-title, .epl-num').text() || $(el).text()).replace(/\s+/g, ' ').trim() || 'Episode';
      var nm = cname.match(/([0-9]+(?:\.[0-9]+)?)/);
      videos.push({ id: eid, title: cname, season: 1, episode: nm ? parseFloat(nm[1]) : (videos.length + 1) });
    });
    videos.sort(function (a, b) { return a.episode - b.episode; });
    return { meta: { id: id, type: 'series', name: ($('h1.entry-title, h1').first().text() || id).trim(), poster: absUrl($('.thumb img').first().attr('data-src') || $('.thumb img').first().attr('src') || $('meta[property="og:image"]').attr('content') || ''), videos: videos } };
  } catch (e) { return { meta: null }; }
}

async function getStreams(id) {
  try {
    var epUrl = absUrl(normId(id));
    var res = await http(epUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var $ = cheerio.load(res.text);
    var streams = []; var seen = {};
    var embedUrls = [];
    $('iframe[src]').each(function (_, el) {
      var s = $(el).attr('src') || '';
      if (s && s.indexOf('facebook') < 0) embedUrls.push(absUrl(s));
    });
    $('select.mirror option[value], .mobius option[value]').each(function (_, el) {
      var v = $(el).attr('value') || '';
      if (v && v.length > 20) {
        try {
          var dec = atob(v);
          var im = dec.match(/src=["']([^"']+)["']/i);
          if (im) embedUrls.push(absUrl(im[1]));
        } catch (_) {}
      }
    });
    for (var i = 0; i < embedUrls.length; i++) {
      var eu = embedUrls[i];
      if (!/streampai|mp4|m3u8/i.test(eu)) continue;
      var er = await http(eu, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
      if (er.status !== 200 || !er.text) continue;
      var unp = er.text.indexOf('eval(function(p,a,c,k,e') >= 0 ? unpack(er.text) : er.text;
      var re = /\\?['"]file\\?['"]\s*:\s*\\?['"](https?:[^'"]+)\\?['"]/gi;
      var m;
      while ((m = re.exec(unp)) !== null) {
        var u = m[1].replace(/\\\//g, '/');
        if (seen[u]) continue;
        seen[u] = true;
        var qm = u.match(/(\d{3,4}p)/i);
        streams.push({ name: 'MiniOppai', title: 'MiniOppai ' + (qm ? qm[1] : 'MP4'), quality: qm ? qm[1] : '480p', url: u, type: u.indexOf('.m3u8') >= 0 ? 'hls' : 'mp4', headers: { Referer: eu, 'User-Agent': UA } });
      }
    }
    return streams;
  } catch (e) { return []; }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
