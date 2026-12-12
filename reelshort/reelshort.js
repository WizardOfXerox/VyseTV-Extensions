// ReelShort Short Dramas scraper extension for VyseTV (https://www.reelshort.com)
// Supports Trending & All Short Dramas catalogs, genre tags, search, free episodes, and HLS streams.

var cheerio = require('cheerio');

var BASE = 'https://www.reelshort.com';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

var GENRE_PATHS = {
  'romance': '/tags/romance-movies-6a3bd3b5c499c7b98607bbb6',
  'workplace & business': '/tags/workplace-and-business-movies-6a3bd3cc0a6a7b04ab05d91f',
  'female empowerment': '/tags/female-empowerment-movies-6a3bd97de75bb2b25d021d79',
  'family drama': '/tags/family-drama-movies-6a431b1f17eb9e9d2600c37a',
  'action': '/tags/action-movies-6a431bd4daee7b0096017c1c',
  'comedy': '/tags/comedy-movies-6a431c7ed6fa2449f205abfd',
  'horror & paranormal': '/tags/horror-and-paranormal-movies-6a431d546401f791940aedfb',
  'mafia': '/tags/mafia-movies-6a431e77609aef811006779a',
  'military & spy': '/tags/military-and-spy-movies-6a4320330300a4ae550c551a',
  'supernatural powers': '/tags/supernatural-powers-movies-6a4320a6183b1a73760973fb'
};

function isNumericId(v) {
  return /^\d+$/.test(String(v || '').trim()) || /^tt\d+$/i.test(String(v || '').trim());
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
    if (!b || !b.book_id || !b.book_title) continue;
    var bid = String(b.book_id).trim();
    if (seen[bid]) continue;
    seen[bid] = true;
    var poster = b.book_pic || b.default_pic || b.pic || '';
    if (poster && poster.indexOf('//') === 0) poster = 'https:' + poster;
    metas.push({
      id: bid,
      type: 'shorts',
      name: String(b.book_title).trim(),
      poster: poster,
      posterShape: 'poster',
      description: b.special_desc ? String(b.special_desc).trim() : undefined
    });
  }
  return metas;
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'reelshort_trending');

  var page = q.pageToken ? parseInt(String(q.pageToken), 10) : 0;
  if (!page || isNaN(page)) {
    var skip = Number(q.skip || extra.skip || 0);
    page = skip > 0 ? Math.floor(skip / 12) + 1 : Number(q.page || 1);
  }
  if (!page || page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + '/search?keywords=' + encodeURIComponent(search) + '&page=' + page;
  } else if (genre && GENRE_PATHS[genre.toLowerCase()]) {
    var gp = GENRE_PATHS[genre.toLowerCase()];
    url = BASE + gp + (page > 1 ? '/' + page : '');
  } else if (catalogId === 'reelshort_trending' && page === 1 && !genre) {
    url = BASE + '/';
  } else {
    url = BASE + '/tags/all-movies' + (page > 1 ? '/' + page : '');
  }

  var res = await http(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: BASE + '/' },
    timeout: 12000
  });
  if (res.status !== 200 || !res.text) return { metas: [] };

  var pp = extractNextProps(res.text);
  if (!pp) return { metas: [] };

  var books = [];
  if (search || genre || catalogId !== 'reelshort_trending' || page > 1) {
    books = Array.isArray(pp.books) ? pp.books : [];
  } else {
    var fb = pp.fallback || {};
    var wi = fb['/api/ms/hall/webInfo'];
    var shelves = (wi && Array.isArray(wi.bookShelfList) ? wi.bookShelfList : []) || [];
    for (var s = 0; s < shelves.length; s++) {
      if (shelves[s] && Array.isArray(shelves[s].books)) {
        books = books.concat(shelves[s].books);
      }
    }
  }

  var metas = mapBooks(books);
  var totalPages = Number(pp.totalPages || pp.totalPage || 1);
  var hasNext = (catalogId === 'reelshort_trending' && page === 1 && !search && !genre) || page < totalPages;

  return {
    metas: metas,
    nextPageToken: hasNext && metas.length > 0 ? String(page + 1) : undefined
  };
}

function parseBookEpisodes($, bookId) {
  var eps = [];
  var seen = {};
  var hasNumbered = false;
  $('a[href*="/episodes/"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    var cleanPath = href.split('?')[0].split('#')[0];
    if (!cleanPath || seen[cleanPath]) return;
    seen[cleanPath] = true;
    var slug = cleanPath.replace(/^\/+episodes\//i, '').replace(/\/+$/, '');
    if (!slug) return;
    var m = /episode-(\d+)-/i.exec(slug);
    if (m) hasNumbered = true;
    eps.push({
      id: bookId + '::' + slug,
      isTrailer: /^trailer-/i.test(slug),
      title: m ? 'Episode ' + parseInt(m[1], 10) : /^trailer-/i.test(slug) ? 'Trailer' : 'Episode ' + (eps.length + 1),
      season: 1,
      episode: m ? parseInt(m[1], 10) : /^trailer-/i.test(slug) ? 0 : eps.length + 1
    });
  });
  if (hasNumbered) {
    eps = eps.filter(function (e) {
      return !e.isTrailer;
    });
  }
  eps.sort(function (a, b) {
    return a.episode - b.episode;
  });
  return eps;
}

async function getMeta(args) {
  var q = args || {};
  var rawId = String(q.id || '').split('::')[0].trim();
  if (!rawId || isNumericId(rawId)) return { meta: null };

  var url = BASE + '/movie/book-' + encodeURIComponent(rawId);
  var res = await http(url, {
    method: 'GET',
    headers: { 'User-Agent': UA, Referer: BASE + '/' },
    timeout: 12000
  });
  if (res.status !== 200 || !res.text) return { meta: null };

  var $ = cheerio.load(res.text);
  var pp = extractNextProps(res.text);
  var d = (pp && pp.data) || {};
  var name = String(d.book_title || $('h1').first().text() || 'Short Drama').trim();
  var poster = d.book_pic || d.default_pic || $('meta[property="og:image"]').attr('content') || '';
  if (poster && poster.indexOf('//') === 0) poster = 'https:' + poster;
  var desc = String(d.special_desc || '').trim();

  var genres = [];
  if (Array.isArray(d.theme_list)) {
    for (var i = 0; i < d.theme_list.length; i++) {
      if (d.theme_list[i] && d.theme_list[i].tag_name) genres.push(String(d.theme_list[i].tag_name));
    }
  }

  var videos = parseBookEpisodes($, rawId).map(function (v) {
    return {
      id: v.id,
      title: v.title,
      season: v.season,
      episode: v.episode,
      thumbnail: poster
    };
  });

  if (videos.length === 0 && d.first_chapter_id) {
    videos.push({
      id: rawId + '::episode-1-' + rawId + '-' + d.first_chapter_id,
      title: 'Episode 1',
      season: 1,
      episode: 1,
      thumbnail: poster
    });
  }

  return {
    meta: {
      id: rawId,
      type: 'shorts',
      name: name,
      poster: poster,
      background: poster,
      description: desc,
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
    var epSlug = '';
    var own = String(query.ownId || (typeof idOrQuery === 'string' && !isNumericId(idOrQuery) ? idOrQuery : '') || '').trim();

    if (own.indexOf('::') >= 0) {
      epSlug = own.split('::')[1];
    } else if (own) {
      var mOwn = await getMeta({ id: own });
      var vidsOwn = (mOwn && mOwn.meta && mOwn.meta.videos) || [];
      var epNum = Number(query.episode || episode || 1);
      for (var i = 0; i < vidsOwn.length; i++) {
        if (vidsOwn[i].episode === epNum) {
          epSlug = String(vidsOwn[i].id).split('::')[1] || '';
          break;
        }
      }
      if (!epSlug && vidsOwn[0]) epSlug = String(vidsOwn[0].id).split('::')[1] || '';
    } else {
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
      var mHit = await getMeta({ id: hit.id });
      var vidsHit = (mHit && mHit.meta && mHit.meta.videos) || [];
      var targetEp = Number(query.episode || episode || 1);
      for (var k = 0; k < vidsHit.length; k++) {
        if (vidsHit[k].episode === targetEp) {
          epSlug = String(vidsHit[k].id).split('::')[1] || '';
          break;
        }
      }
      if (!epSlug && vidsHit[0]) epSlug = String(vidsHit[0].id).split('::')[1] || '';
    }

    if (!epSlug) return [];
    var epUrl = BASE + '/episodes/' + epSlug.replace(/^\/+|\/+$/g, '');
    var epRes = await http(epUrl, {
      method: 'GET',
      headers: { 'User-Agent': UA, Referer: BASE + '/' },
      timeout: 12000
    });
    if (epRes.status !== 200 || !epRes.text) return [];

    var pp = extractNextProps(epRes.text);
    var d = (pp && pp.data) || {};
    var out = [];
    if (d.video_url) {
      var qLabel = detectQuality(d.video_url);
      out.push({
        name: 'ReelShort · HLS',
        title: 'Episode ' + (d.serial_number || 1) + ' (' + qLabel + ' HLS)',
        url: d.video_url,
        type: 'hls',
        quality: qLabel,
        subtitles: extractSubtitles(d)
      });
    }
    return out;
  } catch (e) {
    console.log('[ReelShort] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

function detectQuality(url) {
  var u = String(url || '');
  var m = /[._-](\d{3,4}p)(?:[._/?-]|$)/i.exec(u);
  if (m) return m[1].toLowerCase();
  if (/-(?:fhd|1080)(?:[._/?-]|$)/i.test(u)) return '1080p';
  if (/-(?:hd|720)(?:[._/?-]|$)/i.test(u)) return '720p';
  if (/-(?:sd|480)(?:[._/?-]|$)/i.test(u)) return 'SD';
  return 'SD';
}

function extractSubtitles(d) {
  var list = (d && (d.subtitle_list || d.subtitles || d.caption_list)) || [];
  if (!Array.isArray(list)) return undefined;
  var subs = [];
  for (var i = 0; i < list.length; i++) {
    var x = list[i];
    var u = x && (x.url || x.src || x.file);
    if (!u || typeof u !== 'string' || !/^https?:\/\//i.test(u)) continue;
    subs.push({
      url: u,
      lang: String(x.lang || x.language || x.srclang || 'en'),
      label: x.label || x.name ? String(x.label || x.name) : undefined,
      format: /\.vtt(?:\?|$)/i.test(u) ? 'vtt' : /\.ass(?:\?|$)/i.test(u) ? 'ass' : 'srt'
    });
  }
  return subs.length ? subs : undefined;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
