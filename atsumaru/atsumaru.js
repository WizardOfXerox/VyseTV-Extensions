// Atsumaru manga extension for VyseTV (https://atsu.moe)
// Based on phantomrider294/Atsumaru-VyseTV, upgraded with:
// - Browsable Trending / Most Viewed / Latest Added catalogs (43k+ titles) + pagination + genres
// - Working /api/manga/page?id= endpoint (replaces broken /api/manga/info?id= 400 error)
// - Robust string/object poster & banner parsing via https://cdn.atsu.moe
// - Full chapter list + ordered page reader with required Referer header

var BASE = 'https://atsu.moe';
var CDN = 'https://cdn.atsu.moe';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
var PAGE_SIZE = 24;

function imageUrl(value) {
  if (!value) return '';
  if (typeof value === 'object') {
    value = value.image || value.url || value.src || '';
  }
  if (!value || typeof value !== 'string') return '';
  var s = value.trim();
  if (!s) return '';
  if (s.indexOf('//') === 0) return 'https:' + s;
  if (/^https?:\/\//i.test(s)) return s;
  if (s.charAt(0) === '/') return CDN + s;
  return CDN + '/static/' + s.replace(/^\/+/, '');
}

function requestJson(url, referer) {
  return http(url, {
    headers: {
      Accept: 'application/json',
      'User-Agent': UA,
      Referer: referer || BASE + '/'
    },
    timeout: 15000
  }).then(function (res) {
    if (!res || res.status !== 200 || !res.text) {
      throw new Error('Atsumaru request failed: HTTP ' + (res ? res.status : 'no response'));
    }
    return JSON.parse(res.text);
  });
}

function mapTags(raw) {
  if (!Array.isArray(raw)) return [];
  var out = [];
  for (var i = 0; i < raw.length; i++) {
    var t = raw[i];
    var name = typeof t === 'string' ? t : t && (t.name || t.label || t.title);
    if (name && out.indexOf(name) < 0) out.push(String(name));
  }
  return out;
}

function mapHit(m) {
  return {
    id: String(m.id),
    type: 'manga',
    name: String(m.englishTitle || m.title || m.id),
    poster: imageUrl(m.posterMedium || m.poster || m.posterSmall),
    posterShape: 'poster',
    description: typeof m.synopsis === 'string' ? m.synopsis : ''
  };
}

async function queryDocuments(params) {
  var q = String(params.search || '').trim();
  var sort = params.sort || 'trending:desc';
  var page = Number(params.page || 1);
  if (page < 1) page = 1;
  var parts = [
    'q=' + encodeURIComponent(q || '*'),
    'query_by=' + encodeURIComponent('title,englishTitle,otherNames'),
    'per_page=' + PAGE_SIZE,
    'page=' + page,
    'sort_by=' + encodeURIComponent(sort)
  ];
  var filters = [];
  if (params.genre) {
    filters.push('tags:=' + JSON.stringify(String(params.genre)));
  }
  if (!params.includeAdult) {
    filters.push('isAdult:=false');
  }
  if (filters.length) {
    parts.push('filter_by=' + encodeURIComponent(filters.join(' && ')));
  }
  var data = await requestJson(BASE + '/collections/manga/documents/search?' + parts.join('&'));
  if (!data || !Array.isArray(data.hits)) return { metas: [] };
  var seen = {};
  var metas = [];
  for (var i = 0; i < data.hits.length; i++) {
    var m = data.hits[i] && data.hits[i].document;
    if (!m || !m.id || seen[String(m.id)]) continue;
    seen[String(m.id)] = true;
    metas.push(mapHit(m));
  }
  return { metas: metas };
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'atsumaru_trending');
  var skip = Number(q.skip || extra.skip || 0);
  var page = Number(q.page || 0) || (skip > 0 ? Math.floor(skip / PAGE_SIZE) + 1 : 1);
  if (page < 1) page = 1;

  var sort = 'trending:desc';
  if (search) {
    sort = '_text_match:desc,views:desc';
  } else if (catalogId === 'atsumaru_popular') {
    sort = 'views:desc';
  } else if (catalogId === 'atsumaru_latest') {
    sort = 'dateAdded:desc';
  }

  try {
    return await queryDocuments({ search: search, genre: genre, sort: sort, page: page });
  } catch (e) {
    // Fallback without filter_by if Typesense rejects a tag filter name
    if (genre || !search) {
      return await queryDocuments({ search: search, sort: 'trending:desc', page: page, includeAdult: true });
    }
    console.log('[Atsumaru] catalog error:', String(e && e.message ? e.message : e));
    return { metas: [] };
  }
}

async function getMeta(args) {
  var id = String((args && (args.id || args.mangaId)) || '').trim();
  if (!id) return { meta: null };
  var referer = BASE + '/manga/' + encodeURIComponent(id);

  var manga = {};
  try {
    var pageData = await requestJson(BASE + '/api/manga/page?id=' + encodeURIComponent(id), referer);
    manga = (pageData && (pageData.mangaPage || pageData.manga || pageData.data)) || pageData || {};
  } catch (_) {}

  var chaptersData = await requestJson(BASE + '/api/manga/allChapters?mangaId=' + encodeURIComponent(id), referer);
  var raw = Array.isArray(chaptersData && chaptersData.chapters)
    ? chaptersData.chapters
    : Array.isArray(manga.chapters)
    ? manga.chapters
    : [];

  var seen = {};
  var videos = [];
  for (var i = 0; i < raw.length; i++) {
    var ch = raw[i];
    if (!ch || !ch.id || seen[String(ch.id)]) continue;
    seen[String(ch.id)] = true;
    var num = Number(ch.number);
    if (!isFinite(num)) num = i + 1;
    videos.push({
      id: id + '|' + String(ch.id),
      title: ch.title || 'Chapter ' + num,
      episode: num,
      season: 1
    });
  }
  videos.sort(function (a, b) {
    return a.episode - b.episode;
  });

  var genres = mapTags(manga.genres);
  if (!genres.length) genres = mapTags(manga.tags);

  return {
    meta: {
      id: id,
      type: 'manga',
      name: String(manga.englishTitle || manga.title || manga.name || id),
      poster: imageUrl(manga.posterMedium || manga.poster || manga.cover),
      background: imageUrl(manga.banner || manga.poster || manga.posterMedium || manga.cover),
      description: String(manga.synopsis || manga.description || ''),
      genres: genres,
      videos: videos
    }
  };
}

async function getStreams(idOrQuery) {
  try {
    var own =
      typeof idOrQuery === 'object' && idOrQuery !== null
        ? String(idOrQuery.ownId || idOrQuery.id || '').trim()
        : String(idOrQuery || '').trim();
    var parts = own.split('|');
    var mangaId = parts.length === 2 ? parts[0] : '';
    var chapterId = parts.length === 2 ? parts[1] : own;
    if (!mangaId && idOrQuery && typeof idOrQuery === 'object') {
      mangaId = String(idOrQuery.mangaId || '');
    }
    if (!mangaId || !chapterId) return [];

    var referer = BASE + '/read/' + encodeURIComponent(mangaId) + '/' + encodeURIComponent(chapterId);
    var data = await requestJson(
      BASE + '/api/read/chapter?mangaId=' + encodeURIComponent(mangaId) + '&chapterId=' + encodeURIComponent(chapterId),
      referer
    );
    var pages = data && data.readChapter && Array.isArray(data.readChapter.pages) ? data.readChapter.pages : [];
    pages.sort(function (a, b) {
      return Number(a.number || 0) - Number(b.number || 0);
    });
    var seen = {};
    var out = [];
    for (var i = 0; i < pages.length; i++) {
      var url = imageUrl(pages[i] && pages[i].image);
      if (!url || seen[url]) continue;
      seen[url] = true;
      out.push({ url: url, headers: { Referer: referer, 'User-Agent': UA } });
    }
    return out;
  } catch (e) {
    console.log('[Atsumaru] reader error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
