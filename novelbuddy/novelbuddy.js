// NovelBuddy LNReader-compatible plugin for VyseTV (https://novelbuddy.com)
// Extracts JSON catalog, chapters, and clean HTML directly from Next.js __NEXT_DATA__.

var cheerio = require('cheerio');
var fetchApi = require('@libs/fetch').fetchApi;
var NovelStatus = require('@libs/novelStatus').NovelStatus;

var BASE = 'https://novelbuddy.com';

function normalizePath(href) {
  var s = String(href || '').trim();
  if (!s) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) {
    s = s.replace(/^https?:\/\/[^/]+/i, '');
  }
  return s.replace(/^\/+/, '');
}

async function fetchNextProps(url) {
  var res = await fetchApi(url, { headers: { Referer: BASE + '/' } });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + url);
  var html = await res.text();
  var $ = cheerio.load(html);
  var raw = $('#__NEXT_DATA__').html() || '';
  if (!raw) throw new Error('Missing __NEXT_DATA__ for ' + url);
  var parsed = JSON.parse(raw);
  return (parsed && parsed.props && parsed.props.pageProps) || {};
}

function mapNovels(items) {
  if (!Array.isArray(items)) return [];
  var seen = {};
  var out = [];
  for (var i = 0; i < items.length; i++) {
    var x = items[i];
    if (!x) continue;
    var path = normalizePath(x.url || x.slug);
    if (!path || seen[path]) continue;
    seen[path] = true;
    out.push({
      name: String(x.name || path),
      path: path,
      cover: String(x.cover || '')
    });
  }
  return out;
}

var plugin = {
  id: 'novelbuddy',
  name: 'NovelBuddy',
  site: BASE + '/',
  version: '1.0.1',
  icon: BASE + '/static/sites/novelbuddy-me/icons/favicon-32x32.png',
  filters: {
    sort: {
      label: 'Sort By',
      type: 'Picker',
      value: 'views',
      options: [
        { label: 'Most Popular', value: 'views' },
        { label: 'Recently Updated', value: 'updated_at' },
        { label: 'Top Rated', value: 'rating' },
        { label: 'Name (A-Z)', value: 'name' }
      ]
    },
    status: {
      label: 'Status',
      type: 'Picker',
      value: 'all',
      options: [
        { label: 'All', value: 'all' },
        { label: 'Ongoing', value: 'ongoing' },
        { label: 'Completed', value: 'completed' }
      ]
    },
    genres: {
      label: 'Genres',
      type: 'Checkbox',
      value: [],
      options: [
        { label: 'Action', value: 'action' },
        { label: 'Adventure', value: 'adventure' },
        { label: 'Comedy', value: 'comedy' },
        { label: 'Drama', value: 'drama' },
        { label: 'Eastern', value: 'eastern' },
        { label: 'Fantasy', value: 'fantasy' },
        { label: 'Game', value: 'game' },
        { label: 'Harem', value: 'harem' },
        { label: 'Historical', value: 'historical' },
        { label: 'Horror', value: 'horror' },
        { label: 'Mystery', value: 'mystery' },
        { label: 'Reincarnation', value: 'reincarnation' },
        { label: 'Romance', value: 'romance' },
        { label: 'Sci-Fi', value: 'sci-fi' },
        { label: 'Slice of Life', value: 'slice-of-life' },
        { label: 'System', value: 'system' },
        { label: 'Xianxia', value: 'xianxia' },
        { label: 'Adult', value: 'adult' },
        { label: 'Smut', value: 'smut' }
      ]
    }
  },

  popularNovels: async function (page, opts) {
    var p = Number(page) || 1;
    var latest = opts && opts.showLatestNovels;
    var flt = (opts && opts.filters) || {};
    var sort = String((flt.sort && flt.sort.value) || 'views');
    var status = String((flt.status && flt.status.value) || 'all');
    var genres = Array.isArray(flt.genres && flt.genres.value) ? flt.genres.value : [];

    if (!latest && (genres.length > 0 || status !== 'all' || sort !== 'views')) {
      var qs = [];
      if (sort) qs.push('sort=' + encodeURIComponent(sort));
      if (status && status !== 'all') qs.push('status=' + encodeURIComponent(status));
      if (genres.length > 0) qs.push('genres=' + genres.map(encodeURIComponent).join(','));
      if (p > 1) qs.push('page=' + p);
      var ppFiltered = await fetchNextProps(BASE + '/search?' + qs.join('&'));
      return mapNovels(ppFiltered.ssrItems || ppFiltered.items);
    }

    var url = BASE + (latest ? '/latest' : '/popular') + (p > 1 ? '?page=' + p : '');
    var pp = await fetchNextProps(url);
    return mapNovels(pp.items);
  },

  searchNovels: async function (query, page) {
    var q = String(query || '').trim();
    if (!q) return [];
    var p = Number(page) || 1;
    var url = BASE + '/search?q=' + encodeURIComponent(q) + (p > 1 ? '&page=' + p : '');
    var pp = await fetchNextProps(url);
    return mapNovels(pp.ssrItems || pp.items);
  },

  parseNovel: async function (novelPath) {
    var path = normalizePath(novelPath);
    var pp = await fetchNextProps(BASE + '/' + path);
    var m = pp.initialManga || {};
    var authors = Array.isArray(m.authors)
      ? m.authors.map(function (a) { return (a && a.name) || ''; }).filter(Boolean).join(', ')
      : '';
    var genres = Array.isArray(m.genres)
      ? m.genres.map(function (g) { return (g && g.name) || ''; }).filter(Boolean).join(',')
      : '';
    var rawStatus = String(m.status || '').toLowerCase();
    var status = rawStatus === 'completed'
      ? NovelStatus.Completed
      : rawStatus === 'ongoing'
      ? NovelStatus.Ongoing
      : NovelStatus.Unknown;

    var summaryHtml = String(m.summary || '');
    var summary = summaryHtml ? cheerio.load(summaryHtml).text().trim() : '';

    var rawChs = Array.isArray(m.chapters) ? m.chapters.slice() : [];
    rawChs.reverse();
    var chapters = [];
    for (var i = 0; i < rawChs.length; i++) {
      var c = rawChs[i];
      if (!c) continue;
      var cPath = normalizePath(c.url || (path + '/' + c.slug));
      var cName = String(c.name || c.slug || 'Chapter ' + (i + 1));
      var nm = cName.match(/chapter[\s-]*(\d+(?:\.\d+)?)/i) || cPath.match(/chapter[\s-]*(\d+(?:\.\d+)?)/i);
      chapters.push({
        name: cName,
        path: cPath,
        releaseTime: c.updatedAt || c.date || '',
        chapterNumber: nm ? parseFloat(nm[1]) : i + 1
      });
    }

    return {
      path: path,
      name: String(m.name || path),
      cover: String(m.cover || ''),
      author: authors,
      genres: genres,
      status: status,
      summary: summary,
      totalPages: 1,
      chapters: chapters
    };
  },

  parseChapter: async function (chapterPath) {
    var path = normalizePath(chapterPath);
    var pp = await fetchNextProps(BASE + '/' + path);
    var ch = pp.initialChapter || {};
    return String(ch.content || ch.body || '');
  }
};

exports.default = plugin;
