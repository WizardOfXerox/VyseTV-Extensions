// Novelight LNReader-compatible plugin for VyseTV (https://novelight.net)

var fetchApi = require('@libs/fetch').fetchApi;
var NovelStatus = require('@libs/novelStatus').NovelStatus;
var cheerio = require('cheerio');

var BASE = 'https://novelight.net';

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
  $('a[href^="/book/"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    if (!href || href.indexOf('/book/chapter/') === 0 || seen[href]) return;
    seen[href] = true;
    var img = $(el).find('img').first();
    var name = ($(el).find('.title, h2, h3, h4').first().text() || img.attr('alt') || $(el).attr('title') || $(el).text()).replace(/\s+/g, ' ').trim();
    if (!name) return;
    out.push({
      name: name,
      cover: absUrl(img.attr('data-src') || img.attr('src') || ''),
      path: href.replace(/^\/+/, '')
    });
  });
  return out;
}

var plugin = {
  id: 'novelight',
  name: 'Novelight',
  site: BASE + '/',
  version: '1.0.0',
  icon: BASE + '/favicon.ico',
  filters: {},

  popularNovels: async function (page, opts) {
    var sort = opts && opts.showLatestNovels ? 'date' : 'popularity';
    var url = BASE + '/catalog/?ordering=' + sort + '&page=' + (page || 1);
    return parseList(await getHtml(url));
  },

  searchNovels: async function (query, page) {
    var url = BASE + '/catalog/?search=' + encodeURIComponent(String(query || '').trim()) + '&page=' + (page || 1);
    return parseList(await getHtml(url));
  },

  parseNovel: async function (novelPath) {
    var clean = String(novelPath || '').replace(/^\/+/, '');
    var html = await getHtml(BASE + '/' + clean);
    var $ = cheerio.load(html);
    var name = ($('h1').first().text() || clean).replace(/\s+/g, ' ').trim();
    var cover = absUrl($('.poster img, img.cover, meta[property="og:image"]').first().attr('src') || $('meta[property="og:image"]').attr('content') || '');
    var summary = ($('.text-info, .description, meta[name="description"]').first().text() || $('meta[name="description"]').attr('content') || '').trim();
    var genres = [];
    $('.tags a, .genres a').each(function (_, el) {
      var g = $(el).text().trim();
      if (g && genres.indexOf(g) < 0) genres.push(g);
    });
    var chapters = [];
    var seen = {};
    $('a[href^="/book/chapter/"]').each(function (_, el) {
      var href = $(el).attr('href') || '';
      if (!href || seen[href]) return;
      seen[href] = true;
      var chName = $(el).text().replace(/\s+/g, ' ').trim() || 'Chapter';
      var m = chName.match(/chapter\s*([0-9]+(?:\.[0-9]+)?)/i);
      chapters.push({
        name: chName,
        chapterNumber: m ? parseFloat(m[1]) : chapters.length + 1,
        path: href.replace(/^\/+/, '')
      });
    });
    chapters.reverse();
    return {
      path: clean,
      name: name,
      cover: cover,
      genres: genres.join(','),
      status: NovelStatus.Unknown,
      author: '',
      summary: summary,
      totalPages: 1,
      chapters: chapters
    };
  },

  parseChapter: async function (chapterPath) {
    var clean = String(chapterPath || '').replace(/^\/+/, '');
    var m = clean.match(/chapter\/(\d+)/i);
    if (m) {
      var res = await fetchApi(BASE + '/book/ajax/read-chapter/' + m[1], {
        headers: {
          Referer: BASE + '/' + clean,
          'X-Requested-With': 'XMLHttpRequest'
        }
      });
      if (res.ok) {
        try {
          var data = await res.json();
          var content = data && data.content ? String(data.content) : '';
          var inner = cheerio.load(content)('.chapter-text').first().html() || content;
          var stripped = inner.replace(/<[^>]+>/g, '').trim();
          if (stripped.length > 0 && stripped.toLowerCase() !== 'loading...') {
            return inner;
          }
          if (stripped.length === 0) {
            throw new Error('Chapter is locked / premium on Novelight');
          }
        } catch (e) {
          if (String(e && e.message).indexOf('locked') >= 0) throw e;
        }
      }
    }
    var html = await getHtml(BASE + '/' + clean);
    var $ = cheerio.load(html);
    var body = $('.chapter-text').first().html() || '';
    var text = body.replace(/<[^>]+>/g, '').trim();
    if (!text || text.toLowerCase() === 'loading...') {
      throw new Error('Chapter content is empty or locked');
    }
    return body;
  }
};

exports.default = plugin;
