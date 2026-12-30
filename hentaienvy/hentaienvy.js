// HentaiEnvy gallery scraper extension for VyseTV (https://hentaienvy.com)
// HentaiFox / AsmHentai / NHentai-clone template

var cheerio = require('cheerio');

var BASE = 'https://hentaienvy.com';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s || s.indexOf('data:') === 0) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

function extFromCode(c) {
  c = String(c || '').charAt(0).toLowerCase();
  if (c === 'w') return 'webp';
  if (c === 'p') return 'png';
  if (c === 'g') return 'gif';
  return 'jpg';
}

async function getCatalog(args) {
  try {
    var q = args || {};
    var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var url = search
      ? BASE + '/search/?q=' + encodeURIComponent(search) + (page > 1 ? '&page=' + page : '')
      : BASE + (page > 1 ? '/?page=' + page : '/');
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var $ = cheerio.load(res.text);
    var metas = [];
    var seen = {};
    $('.preview_item, .thumb, .gallery, div.caption').each(function (_, el) {
      var a = $(el).find('a[href*="/g/"], a[href*="/gallery/"]').first();
      if (!a.length) return;
      var href = a.attr('href') || '';
      var m = href.match(/\/(?:g|gallery)\/(\d+)/i);
      if (!m) return;
      var id = (href.indexOf('/gallery/') >= 0 ? '/gallery/' : '/g/') + m[1] + '/';
      if (seen[id]) return;
      seen[id] = true;
      var img = $(el).find('img').first();
      var title = ($(el).find('.caption, h2, .title').first().text() || img.attr('alt') || a.attr('title') || 'Gallery ' + m[1]).replace(/\s+/g, ' ').trim();
      metas.push({ id: id, type: 'manga', name: title, poster: absUrl(img.attr('data-src') || img.attr('src') || ''), posterShape: 'poster' });
    });
    return { metas: metas };
  } catch (e) {
    return { metas: [] };
  }
}

async function getMeta(args) {
  var id = String((args && args.id) || '').trim();
  if (!id) return { meta: null };
  var url = absUrl(id);
  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var $ = cheerio.load(res.text);
  var title = ($('.info h1, h1').first().text() || id).trim();
  var poster = absUrl($('.cover img').first().attr('data-src') || $('.cover img').first().attr('src') || $('meta[property="og:image"]').attr('content') || '');
  var genres = [];
  $('.tags a, ul.tags a').each(function (_, el) {
    var t = $(el).contents().filter(function () { return this.nodeType === 3; }).text().trim();
    if (t && genres.indexOf(t) < 0) genres.push(t);
  });
  return { meta: { id: id, type: 'manga', name: title, poster: poster, genres: genres, videos: [{ id: id, title: 'Gallery', season: 1, episode: 1 }] } };
}

async function getPages(args) {
  try {
    var id = String((args && args.id) || (typeof args === 'string' ? args : '')).trim();
    if (!id) return [];
    var url = absUrl(id);
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (res.status !== 200 || !res.text) return [];
    var html = res.text;
    var $ = cheerio.load(html);
    var pages = [];
    // Pattern 1: g_th JSON + image_dir/gallery_id (HentaiFox/HentaiEra/HentaiEnvy/HentaiRox/HentaiZap)
    var gthM = html.match(/g_ths*=s*$.parseJSON(['"]([^'"]+)['"])/) || html.match(/vars+g_ths*=s*({[^;]+})/);
    var dirM = html.match(/name="image_dir"[^>]*value="([^"]+)"/) || html.match(/id="image_dir"[^>]*value="([^"]+)"/);
    var gidM = html.match(/name="gallery_id"[^>]*value="([^"]+)"/) || html.match(/id="gallery_id"[^>]*value="([^"]+)"/);
    var loadDir = (html.match(/name="load_dir"[^>]*value="([^"]+)"/) || [])[1] || (dirM && dirM[1]) || '';
    var loadId = (html.match(/name="load_id"[^>]*value="([^"]+)"/) || [])[1] || (gidM && gidM[1]) || '';
    var server = (html.match(/name="load_server"[^>]*value="([^"]+)"/) || [])[1] || '';
    if (gthM && loadDir && loadId) {
      try {
        var gth = JSON.parse(gthM[1].replace(/\'/g, "'"));
        var keys = Object.keys(gth).sort(function (a, b) { return parseInt(a, 10) - parseInt(b, 10); });
        var cdnBase = '';
        if (!cdnBase) {
          var firstImg = absUrl($('.gallery_thumb img, .preview_thumb img, .thumbs img').first().attr('data-src') || $('.gallery_thumb img, .preview_thumb img, .thumbs img').first().attr('src') || '');
          var cm = firstImg.match(/^(https?:\/\/[^/]+)\//i);
          if (cm) cdnBase = cm[1];
        }
        if (cdnBase) {
          for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            var ext = extFromCode(String(gth[k]).split(',')[0]);
            var imgUrl = cdnBase + '/' + loadDir + '/' + loadId + '/' + k + '.' + ext;
            pages.push({ imageUrl: imgUrl, link: imgUrl, index: i, headers: { Referer: BASE + '/', 'User-Agent': UA } });
          }
          if (pages.length) return pages;
        }
      } catch (_) {}
    }
    // Pattern 2: derive full-res URLs from thumbnail URLs (strip trailing 't' before extension)
    var seen = {};
    $('.gallery_thumb img, .preview_thumb img, .thumbs img, .thumb img').each(function (_, el) {
      var raw = absUrl($(el).attr('data-src') || $(el).attr('src') || '');
      if (!raw || /cover|logo|avatar/i.test(raw)) return;
      var full = raw.replace(/(\d+)t\.(jpg|jpeg|png|webp|gif)$/i, '$1.$2');
      if (seen[full]) return;
      seen[full] = true;
      pages.push({ imageUrl: full, link: full, index: pages.length, headers: { Referer: BASE + '/', 'User-Agent': UA } });
    });
    return pages;
  } catch (e) {
    return [];
  }
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
