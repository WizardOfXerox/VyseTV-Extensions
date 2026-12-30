// PawRead LNReader-compatible plugin for VyseTV (https://pawread.com)

var fetchApi = require('@libs/fetch').fetchApi;
var NovelStatus = require('@libs/novelStatus').NovelStatus;
var cheerio = require('cheerio');

var BASE = 'https://pawread.com';

function absUrl(u) {
  if (!u) return '';
  var s = String(u).trim();
  if (s.indexOf('http') === 0) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  return BASE + (s.charAt(0) === '/' ? s : '/' + s);
}

async function getHtml(url) {
  var res = await fetchApi(url, { headers: { Referer: BASE + '/' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  return await res.text();
}

function parseList(html) {
  var $ = cheerio.load(html);
  var out = [];
  var seen = {};
  $('.list-comic, .book-item, .manga-item, a[href^="/novel/"]').each(function (_, el) {
    var a = $(el).is('a') ? $(el) : $(el).find('a[href^="/novel/"]').first();
    var href = a.attr('href') || '';
    var m = href.match(/^\/novel\/([^/?#]+)\/?$/);
    if (!m || seen[m[1]]) return;
    seen[m[1]] = true;
    var img = $(el).find('img').first();
    var name = ($(el).find('.txtA, .title, h3, h4').first().text() || img.attr('alt') || a.attr('title') || m[1]).replace(/\s+/g, ' ').trim();
    out.push({
      name: name,
      cover: absUrl(img.attr('data-src') || img.attr('src') || ''),
      path: 'novel/' + m[1] + '/'
    });
  });
  return out;
}

var plugin = {
  id: 'pawread',
  name: 'PawRead',
  site: BASE + '/',
  version: '1.0.0',
  icon: BASE + '/favicon.ico',
  filters: {},

  popularNovels: async function (page, opts) {
    var sort = opts && opts.showLatestNovels ? 'update' : 'click';
    return parseList(await getHtml(BASE + '/list/' + sort + '/?page=' + (page || 1)));
  },

  searchNovels: async function (query, page) {
    return parseList(await getHtml(BASE + '/search/?keywords=' + encodeURIComponent(String(query || '').trim()) + '&page=' + (page || 1)));
  },

  parseNovel: async function (novelPath) {
    var clean = String(novelPath || '').replace(/^\/+/, '');
    if (!/\/$/.test(clean)) clean += '/';
    var html = await getHtml(BASE + '/' + clean);
    var $ = cheerio.load(html);
    var name = ($('h1').first().text() || clean).replace(/\s+/g, ' ').trim();
    var cover = absUrl($('.comic-view img, .cover img, meta[property="og:image"]').first().attr('src') || $('meta[property="og:image"]').attr('content') || '');
    var summary = ($('#full-des, .txtDesc, meta[name="description"]').first().text() || $('meta[name="description"]').attr('content') || '').trim();
    var chapters = [];
    var seen = {};
    $('[onclick*="goC("]').each(function (_, el) {
      var oc = $(el).attr('onclick') || '';
      var idm = oc.match(/goC\(['"](\d+)['"]\)/);
      if (!idm) return;
      var chPath = clean + idm[1] + '.html';
      if (seen[chPath]) return;
      seen[chPath] = true;
      var chName = $(el).text().replace(/\s+/g, ' ').trim() || 'Chapter ' + (chapters.length + 1);
      var m = chName.match(/chapter\s*([0-9]+(?:\.[0-9]+)?)/i);
      chapters.push({
        name: chName,
        chapterNumber: m ? parseFloat(m[1]) : chapters.length + 1,
        path: chPath
      });
    });
    if (!chapters.length) {
      $('a[href$=".html"]').each(function (_, el) {
        var href = $(el).attr('href') || '';
        if (href.indexOf('/' + clean) !== 0 || seen[href]) return;
        seen[href] = true;
        var chName = $(el).text().replace(/\s+/g, ' ').trim() || 'Chapter';
        var m = chName.match(/chapter\s*([0-9]+(?:\.[0-9]+)?)/i);
        chapters.push({
          name: chName,
          chapterNumber: m ? parseFloat(m[1]) : chapters.length + 1,
          path: href.replace(/^\/+/, '')
        });
      });
    }
    return {
      path: clean,
      name: name,
      cover: cover,
      genres: '',
      status: NovelStatus.Unknown,
      author: '',
      summary: summary,
      totalPages: 1,
      chapters: chapters
    };
  },

  parseChapter: async function (chapterPath) {
    var clean = String(chapterPath || '').replace(/^\/+/, '');
    var html = await getHtml(BASE + '/' + clean);
    var $ = cheerio.load(html);
    var el = $('.chapter-content .main, .chapter-content').first();
    el.find('script, style, .adv, .ads').remove();
    var body = el.html() || '';
    if (!body) throw new Error('Chapter content is empty');
    return body;
  }
};

exports.default = plugin;
