// FictionZone LNReader-compatible plugin for VyseTV (https://fictionzone.net)
// Uses FictionZone's JSON API for browsing, search, details, chapter lists, and chapter content.

var fetchApi = require('@libs/fetch').fetchApi;
var NovelStatus = require('@libs/novelStatus').NovelStatus;
var FilterTypes = require('@libs/filterInputs').FilterTypes;

var BASE = 'https://fictionzone.net';

function decodeCover(raw) {
  if (!raw) return '';
  var s = String(raw).trim();
  if (/^https?:\/\//i.test(s)) return s;
  try {
    var dec = atob(s);
    if (/^https?:\/\//i.test(dec)) return dec;
  } catch (_) {}
  return '';
}

function normalizeNovelPath(slug) {
  var clean = String(slug || '').trim().replace(/^(omniportal|novel)\//i, '');
  var m = clean.match(/^([a-zA-Z0-9]+)[-\/\s]+([0-9]+)$/);
  return m ? 'omniportal/' + m[1].toLowerCase() + '/' + m[2] : 'novel/' + clean;
}

function slugFromPath(p) {
  var s = decodeURIComponent(String(p || '').trim())
    .replace(/^(https?:\/\/)?([^\/]+\.)?fictionzone\.net\/?/i, '')
    .replace(/^\/+/, '')
    .split(/[?#]/)[0]
    .replace(/\/+$/, '')
    .replace(/^(omniportal|novel)\//i, '');
  var m = s.match(/^([a-zA-Z0-9]+)[\/\-\s]+([0-9]+)$/);
  if (m) return m[1].toLowerCase() + '-' + m[2];
  return /^[0-9]{8,}$/.test(s) ? 'fq-' + s : s;
}

async function partyGet(apiPath) {
  var clean = String(apiPath || '').replace(/^(https?:\/\/)?([^\/]+\.)?fictionzone\.net/i, '');
  var res = await fetchApi(BASE + '/api/__api_party/fictionzone', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      path: clean,
      headers: [
        ['content-type', 'application/json'],
        ['x-request-time', new Date().toISOString()]
      ],
      method: 'GET'
    })
  });
  if (!res.ok) throw new Error('HTTP ' + res.status + ' for ' + clean);
  var json = await res.json();
  if (!json || !json.data) throw new Error((json && json.message) || 'Empty response for ' + clean);
  return json.data;
}

function mapNovels(list) {
  if (!Array.isArray(list)) return [];
  var out = [];
  for (var i = 0; i < list.length; i++) {
    var x = list[i];
    if (!x || !x.slug) continue;
    out.push({
      name: String(x.title || x.slug),
      cover: decodeCover(x.image),
      path: normalizeNovelPath(x.slug)
    });
  }
  return out;
}

var plugin = {
  id: 'fictionzone',
  name: 'Fiction Zone',
  site: BASE + '/',
  version: '1.1.1',
  icon: BASE + '/favicon.ico',
  filters: {
    sort: {
      label: 'Sort By',
      type: FilterTypes.Picker,
      value: 'bookmark_count',
      options: [
        { label: 'Most Bookmarked', value: 'bookmark_count' },
        { label: 'Latest', value: 'created_at' },
        { label: 'Rating', value: 'rating' },
        { label: 'Views', value: 'views_all' },
        { label: 'Chapter Count', value: 'chapter_count' }
      ]
    },
    status: {
      label: 'Status',
      type: FilterTypes.Picker,
      value: 'all',
      options: [
        { label: 'All', value: 'all' },
        { label: 'Ongoing', value: '1' },
        { label: 'Completed', value: '2' }
      ]
    },
    genres: {
      label: 'Genres',
      type: FilterTypes.CheckboxGroup,
      value: [],
      options: [
        { label: 'Fan-Fiction', value: '3' },
        { label: 'Fantasy', value: '1' },
        { label: 'Romance', value: '8' },
        { label: 'Sci-Fi', value: '6' },
        { label: 'Urban', value: '2' },
        { label: 'Virtual Reality', value: '7' }
      ]
    }
  },

  popularNovels: async function (page, opts) {
    var flt = (opts && opts.filters) || {};
    var latest = opts && opts.showLatestNovels;
    var sort = latest ? 'created_at' : String((flt.sort && flt.sort.value) || 'bookmark_count');
    var params = new URLSearchParams({
      page: String(page || 1),
      page_size: '20',
      sort_by: sort,
      sort_order: 'desc',
      include_genres: 'true'
    });
    if (flt.status && flt.status.value && flt.status.value !== 'all') {
      params.append('status', String(flt.status.value));
    }
    if (flt.genres && Array.isArray(flt.genres.value)) {
      for (var i = 0; i < flt.genres.value.length; i++) {
        params.append('genres', String(flt.genres.value[i]));
      }
    }
    var data = await partyGet('/platform/browse?' + params.toString());
    return mapNovels(data.novels);
  },

  searchNovels: async function (query, page) {
    var params = new URLSearchParams({
      search: String(query || '').trim(),
      page: String(page || 1),
      page_size: '20',
      search_in_synopsis: 'true',
      sort_by: 'bookmark_count',
      sort_order: 'desc',
      include_genres: 'true'
    });
    var data = await partyGet('/platform/browse?' + params.toString());
    return mapNovels(data.novels);
  },

  parseNovel: async function (novelPath) {
    var slug = slugFromPath(novelPath);
    var d = await partyGet('/platform/novel-details?slug=' + encodeURIComponent(slug));
    var chapters = [];
    if (d.id) {
      try {
        var cData = await partyGet('/platform/chapter-lists?novel_id=' + d.id);
        var list = Array.isArray(cData.chapters) ? cData.chapters : [];
        for (var i = 0; i < list.length; i++) {
          var ch = list[i];
          if (!ch || !ch.chapter_id) continue;
          var num = ch.chapter_number != null ? ch.chapter_number : i + 1;
          chapters.push({
            name: ch.title || 'Chapter ' + num,
            chapterNumber: num,
            releaseTime: ch.published_date || '',
            path: novelPath + '/' + ch.chapter_id + '|/platform/chapter-content?novel_id=' + d.id + '&chapter_id=' + ch.chapter_id
          });
        }
      } catch (_) {}
    }

    var genreNames = [];
    var allTags = [].concat(Array.isArray(d.genres) ? d.genres : [], Array.isArray(d.tags) ? d.tags : []);
    for (var g = 0; g < allTags.length; g++) {
      if (allTags[g] && allTags[g].name) genreNames.push(allTags[g].name);
    }
    var author = '';
    if (Array.isArray(d.contributors)) {
      for (var c = 0; c < d.contributors.length; c++) {
        if (d.contributors[c] && d.contributors[c].role === 'author') {
          author = d.contributors[c].display_name || '';
          break;
        }
      }
    }

    return {
      path: novelPath,
      name: String(d.title || slug),
      cover: decodeCover(d.image),
      genres: genreNames.join(','),
      status: d.status === 1 ? NovelStatus.Ongoing : d.status === 2 ? NovelStatus.Completed : NovelStatus.Unknown,
      author: author,
      summary: String(d.synopsis || ''),
      totalPages: 1,
      chapters: chapters
    };
  },

  parseChapter: async function (chapterPath) {
    var apiPath = String(chapterPath || '').indexOf('|') >= 0 ? String(chapterPath).split('|')[1] : chapterPath;
    var data = await partyGet(apiPath);
    var content = data && data.content ? String(data.content) : '';
    if (!content) throw new Error('Chapter content is empty');
    var paras = content
      .split(/\r?\n+/)
      .map(function (line) {
        return line.trim();
      })
      .filter(Boolean);
    return '<p>' + paras.join('</p><p>') + '</p>';
  }
};

exports.default = plugin;
