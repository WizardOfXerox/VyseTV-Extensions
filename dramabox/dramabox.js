// DramaBox Short Dramas scraper extension for VyseTV (https://www.dramaboxdb.com)
// Supports New & All Short Dramas catalogs, genre filtering, search, episodes, and 720p MP4/HLS streams.

var cheerio = require('cheerio');

var BASE = 'https://www.dramaboxdb.com';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

var GENRE_IDS = {
  'werewolves': '534',
  'avenge': '271',
  'divine tycoon': '189',
  'love triangle': '253',
  'revenge': '260',
  'paranormal': '273',
  'sudden wealth': '287',
  'cinderella': '566',
  'underdog rise': '288',
  'son-in-law': '184',
  'secret identity': '185',
  'ceo': '269',
  'contract marriage': '251'
};

function isNumericId(v) {
  return /^\d+$/.test(String(v || '').trim()) || /^tt\d+$/i.test(String(v || '').trim());
}

function slugifyTitle(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'drama';
}

function encodeBookId(bookId, slug) {
  return String(bookId || '').trim() + '~' + slugifyTitle(slug);
}

function decodeBookId(rawId) {
  var core = String(rawId || '').split('::')[0].trim();
  var idx = core.indexOf('~');
  if (idx > 0) {
    return { bookId: core.slice(0, idx), slug: core.slice(idx + 1) || 'drama' };
  }
  return { bookId: core, slug: 'drama' };
}

function extractNextProps(html) {
  var $ = cheerio.load(html);
  var raw = $('#__NEXT_DATA__').html() || '';
  if (!raw) return null;
  try {
    var parsed = JSON.parse(raw);
    return (parsed && parsed.props && parsed.props.pageProps) || null;
  } catch (_) {
    return null;
  }
}

function mapBooks(list) {
  if (!Array.isArray(list)) return [];
  var seen = {};
  var metas = [];
  for (var i = 0; i < list.length; i++) {
    var b = list[i];
    if (!b || !b.bookId || !b.bookName) continue;
    var bid = String(b.bookId);
    if (seen[bid]) continue;
    seen[bid] = true;
    var slug = b.bookNameEn || b.bookNameLower || b.bookName;
    var poster = b.coverWap || b.cover || '';
    if (poster && poster.indexOf('//') === 0) poster = 'https:' + poster;
    metas.push({
      id: encodeBookId(bid, slug),
      type: 'shorts',
      name: String(b.bookName).trim(),
      poster: poster,
      posterShape: 'poster',
      description: b.introduction ? String(b.introduction).trim() : undefined
    });
  }
  return metas;
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'dramabox_latest');

  var page = q.pageToken ? parseInt(String(q.pageToken), 10) : 0;
  if (!page || isNaN(page)) {
    var skip = Number(q.skip || extra.skip || 0);
    page = skip > 0 ? Math.floor(skip / 12) + 1 : Number(q.page || 1);
  }
  if (!page || page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + '/search?searchValue=' + encodeURIComponent(search);
  } else if (genre && GENRE_IDS[genre.toLowerCase()]) {
    url = BASE + '/genres/' + GENRE_IDS[genre.toLowerCase()] + '?page=' + page;
  } else if (catalogId === 'dramabox_latest' && page === 1 && !genre) {
    url = BASE + '/';
  } else {
    url = BASE + '/genres?page=' + page;
  }

  var res = await http(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: BASE + '/' },
    timeout: 12000
  });
  if (res.status !== 200 || !res.text) return { metas: [] };

  var pp = extractNextProps(res.text);
  if (!pp) return { metas: [] };

  var rawBooks = [];
  if (search || genre || catalogId !== 'dramabox_latest' || page > 1) {
    rawBooks = Array.isArray(pp.bookList) ? pp.bookList : [];
  } else {
    if (Array.isArray(pp.bigList)) rawBooks = rawBooks.concat(pp.bigList);
    if (Array.isArray(pp.smallData)) {
      for (var i = 0; i < pp.smallData.length; i++) {
        var grp = pp.smallData[i];
        if (grp && Array.isArray(grp.items)) rawBooks = rawBooks.concat(grp.items);
      }
    }
    if (!rawBooks.length && Array.isArray(pp.bookList)) rawBooks = pp.bookList;
  }

  var metas = mapBooks(rawBooks);
  var totalPages = Number(pp.pages || 1);
  var hasNext = !search && ((catalogId === 'dramabox_latest' && page === 1) || page < totalPages);

  return {
    metas: metas,
    nextPageToken: hasNext && metas.length > 0 ? String(page + 1) : undefined
  };
}

async function fetchMovieProps(rawId) {
  var info = decodeBookId(rawId);
  if (!info.bookId || isNumericId(rawId)) return null;
  var url = BASE + '/movie/' + encodeURIComponent(info.bookId) + '/' + encodeURIComponent(info.slug);
  var res = await http(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: BASE + '/' },
    timeout: 12000
  });
  if (res.status !== 200 || !res.text) return null;
  var pp = extractNextProps(res.text);
  return pp ? { pp: pp, bookId: encodeBookId(info.bookId, info.slug) } : null;
}

async function getMeta(args) {
  var q = args || {};
  var loaded = await fetchMovieProps(q.id);
  if (!loaded || !loaded.pp || !loaded.pp.bookInfo) return { meta: null };

  var b = loaded.pp.bookInfo;
  var chapters = Array.isArray(loaded.pp.chapterList) ? loaded.pp.chapterList : [];
  var poster = b.coverWap || b.cover || '';
  if (poster && poster.indexOf('//') === 0) poster = 'https:' + poster;

  var genres = [];
  if (Array.isArray(b.typeTwoList)) {
    for (var i = 0; i < b.typeTwoList.length; i++) {
      if (b.typeTwoList[i] && b.typeTwoList[i].name) genres.push(String(b.typeTwoList[i].name));
    }
  }

  var videos = [];
  for (var k = 0; k < chapters.length; k++) {
    var c = chapters[k];
    if (!c) continue;
    if (!c.mp4 && !c.m3u8Url) continue;
    var epNum = Number(c.index != null ? c.index + 1 : k + 1);
    videos.push({
      id: loaded.bookId + '::' + epNum,
      title: 'Episode ' + epNum,
      season: 1,
      episode: epNum,
      thumbnail: c.cover || poster
    });
  }

  return {
    meta: {
      id: loaded.bookId,
      type: 'shorts',
      name: String(b.bookName || 'Short Drama').trim(),
      poster: poster,
      background: poster,
      description: String(b.introduction || '').trim(),
      genres: genres,
      videos: videos
    }
  };
}

async function getStreams(idOrQuery, mediaType, season, episode, fullQuery) {
  var query =
    typeof idOrQuery === 'object' && idOrQuery !== null
      ? idOrQuery
      : fullQuery && typeof fullQuery === 'object'
      ? fullQuery
      : { ownId: idOrQuery, type: mediaType, season: season, episode: episode };

  try {
    var rawOwn = String(query.ownId || (typeof idOrQuery === 'string' && !isNumericId(idOrQuery) ? idOrQuery : '') || '').trim();
    var targetEp = Number(query.episode || episode || 1);

    if (rawOwn.indexOf('::') >= 0) {
      var parts = rawOwn.split('::');
      rawOwn = parts[0];
      var parsedEp = parseInt(parts[1], 10);
      if (!isNaN(parsedEp) && parsedEp > 0) targetEp = parsedEp;
    }

    if (!rawOwn) {
      var title = String(query.title || query.name || '').trim();
      if (!title) return [];
      var cat = await getCatalog({ search: title });
      var metas = (cat && cat.metas) || [];
      var hit =
        typeof rankMatches === 'function'
          ? (rankMatches(metas, query, function (m) {
              return m.name;
            }) || [])[0] || null
          : metas[0] || null;
      if (!hit) return [];
      rawOwn = hit.id;
    }

    var loaded = await fetchMovieProps(rawOwn);
    if (!loaded || !loaded.pp) return [];
    var chapters = Array.isArray(loaded.pp.chapterList) ? loaded.pp.chapterList : [];
    var ch = null;
    for (var i = 0; i < chapters.length; i++) {
      var c = chapters[i];
      var num = Number(c && c.index != null ? c.index + 1 : i + 1);
      if (num === targetEp) {
        ch = c;
        break;
      }
    }
    if (!ch && chapters.length) ch = chapters[0];
    if (!ch) return [];

    var out = [];
    if (ch.mp4) {
      out.push({
        name: 'DramaBox · Direct MP4',
        title: 'Episode ' + targetEp + ' (720p MP4)',
        url: ch.mp4,
        type: 'mp4',
        quality: '720p'
      });
    }
    if (ch.m3u8Url) {
      out.push({
        name: 'DramaBox · HLS',
        title: 'Episode ' + targetEp + ' (720p HLS)',
        url: ch.m3u8Url,
        type: 'hls',
        quality: '720p'
      });
    }
    return out;
  } catch (e) {
    console.log('[DramaBox] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
