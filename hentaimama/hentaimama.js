// HentaiMama scraper extension for VyseTV (https://hentaimama.io)
// Provides catalog browsing, metadata, episode resolution, and direct MP4/HLS streams.

var cheerio = require('cheerio');

var BASE = 'https://hentaimama.io';
var UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function absUrl(u, base) {
  if (!u) return '';
  var s = String(u).trim();
  if (!s) return '';
  if (s.indexOf('http://') === 0 || s.indexOf('https://') === 0) return s;
  if (s.indexOf('//') === 0) return 'https:' + s;
  var root = base || BASE;
  return root + (s.charAt(0) === '/' ? s : '/' + s);
}

function seriesSlug(href) {
  var m = String(href || '').match(/\/tvshows\/([^/?#]+)/i);
  return m ? m[1].replace(/^\/+|\/+$/g, '') : '';
}

function episodeSlug(href) {
  var m = String(href || '').match(/\/episodes\/([^/?#]+)/i);
  return m ? m[1].replace(/^\/+|\/+$/g, '') : '';
}

function genreSlug(g) {
  return String(g || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractEpisodeNum(text, slug) {
  var m = String(text || '').match(/(?:episode|ep)[\s-]*(\d+)/i);
  if (m) return parseInt(m[1], 10);
  var tail = String(slug || '').match(/-(\d+)$/);
  return tail ? parseInt(tail[1], 10) : 1;
}

async function getCatalog(args) {
  var q = args || {};
  var extra = q.extra || {};
  var search = String(q.search || extra.search || '').trim();
  var genre = String(q.genre || extra.genre || '').trim();
  var catalogId = String(q.catalogId || q.id || 'hentaimama_latest');

  var page = q.pageToken ? parseInt(String(q.pageToken), 10) : 0;
  if (!page || isNaN(page)) {
    var skip = Number(q.skip || extra.skip || 0);
    page = skip > 0 ? Math.floor(skip / 24) + 1 : Number(q.page || 1);
  }
  if (!page || page < 1) page = 1;

  var url;
  if (search) {
    url = BASE + '/?s=' + encodeURIComponent(search) + (page > 1 ? '&paged=' + page : '');
  } else if (genre && genre.toLowerCase() === 'most viewed') {
    url = BASE + '/tvshows/?s=&orderby=views' + (page > 1 ? '&paged=' + page : '');
  } else if (genre) {
    url = BASE + '/genre/' + encodeURIComponent(genreSlug(genre)) + (page > 1 ? '/page/' + page + '/' : '/');
  } else if (catalogId === 'hentaimama_uncensored') {
    url = BASE + '/genre/uncensored' + (page > 1 ? '/page/' + page + '/' : '/');
  } else {
    url = BASE + '/tvshows' + (page > 1 ? '/page/' + page + '/' : '/');
  }

  var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { metas: [] };

  var $ = cheerio.load(res.text);
  var seen = {};
  var metas = [];

  $('article.item.tvshows, article.series-card').each(function (_, el) {
    var a = $(el).find('a[href*="/tvshows/"]').first();
    var href = a.attr('href') || '';
    var slug = seriesSlug(href);
    if (!slug || seen[slug]) return;
    seen[slug] = true;

    var img = $(el).find('img').first();
    var name = (
      $(el).find('h3 a, .data h3, .sc-title').first().text() ||
      a.attr('aria-label') ||
      img.attr('alt') ||
      slug.replace(/-/g, ' ')
    ).trim();
    var poster = absUrl(img.attr('data-src') || img.attr('src') || '');

    metas.push({
      id: slug,
      type: 'series',
      name: name,
      poster: poster,
      posterShape: 'poster'
    });
  });

  var hasNext = $('a.next, .pagination a[href*="/page/"]').length > 0;
  return {
    metas: metas,
    nextPageToken: hasNext && metas.length > 0 ? String(page + 1) : undefined
  };
}

async function getMeta(args) {
  var q = args || {};
  var raw = String(q.id || '').replace(/^\/?tvshows\//i, '').trim();
  if (!raw) return { meta: null };
  var slug = raw.split('::')[0].split(':')[0];
  var pageUrl = BASE + '/tvshows/' + slug + '/';

  var res = await http(pageUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
  if (res.status !== 200 || !res.text) return { meta: null };

  var $ = cheerio.load(res.text);
  var name = ($('h1').first().text() || slug.replace(/-/g, ' ')).trim();
  var poster = absUrl(
    $('.poster img').first().attr('data-src') ||
      $('.poster img').first().attr('src') ||
      $('meta[property="og:image"]').attr('content') ||
      ''
  );
  var background = absUrl($('meta[property="og:image"]').attr('content') || poster);
  var desc = ($('.wp-content p').first().text() || $('meta[name="description"]').attr('content') || '').trim();

  var genres = [];
  var gSeen = {};
  $('a[href*="/genre/"]').each(function (_, el) {
    var g = $(el).text().trim();
    if (g && !gSeen[g]) {
      gSeen[g] = true;
      genres.push(g);
    }
  });

  var epMap = {};
  $('a[href*="/episodes/"]').each(function (_, el) {
    var href = $(el).attr('href') || '';
    var epSlug = episodeSlug(href);
    if (!epSlug || epMap[epSlug]) return;
    var num = extractEpisodeNum($(el).text() + ' ' + epSlug, epSlug);
    var thumb = absUrl($(el).closest('li, article, .episodios li').find('img').first().attr('src') || '');
    epMap[epSlug] = {
      id: slug + '::' + epSlug,
      title: 'Episode ' + num,
      season: 1,
      episode: num,
      thumbnail: thumb || background || poster
    };
  });

  var videos = Object.keys(epMap)
    .map(function (k) {
      return epMap[k];
    })
    .sort(function (a, b) {
      return a.episode - b.episode;
    });

  if (videos.length === 0) {
    videos.push({
      id: slug + '::' + slug + '-episode-1',
      title: 'Episode 1',
      season: 1,
      episode: 1,
      thumbnail: background || poster
    });
  }

  return {
    meta: {
      id: slug,
      type: 'series',
      name: name,
      poster: poster,
      background: background || poster,
      description: desc,
      genres: genres,
      videos: videos
    }
  };
}

async function resolveEpisodeSlug(query) {
  var own = query && query.ownId ? String(query.ownId).trim() : '';
  if (own && !/^\d+$/.test(own) && !/^tt\d+$/i.test(own)) {
    if (own.indexOf('::') >= 0) return own.split('::')[1];
    if (own.indexOf('/episodes/') >= 0) return episodeSlug(own);
    return own;
  }
  var title = String((query && (query.title || query.name)) || '').trim();
  if (!title) return '';
  var cat = await getCatalog({ search: title });
  var metas = (cat && cat.metas) || [];
  var hit =
    typeof rankMatches === 'function'
      ? (rankMatches(metas, query, function (m) {
          return m.name;
        }) || [])[0] || null
      : metas[0] || null;
  if (!hit) return '';
  var epNum = Number((query && query.episode) || 1);
  var metaRes = await getMeta({ id: hit.id });
  var vids = (metaRes && metaRes.meta && metaRes.meta.videos) || [];
  for (var i = 0; i < vids.length; i++) {
    if (Number(vids[i].episode) === epNum) {
      return String(vids[i].id).split('::')[1] || '';
    }
  }
  return vids[0] ? String(vids[0].id).split('::')[1] || '' : '';
}

function unescapeUrl(u) {
  return String(u || '')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/&#038;/g, '&');
}

async function getStreams(idOrQuery, mediaType, season, episode, fullQuery) {
  var query =
    typeof idOrQuery === 'object' && idOrQuery !== null
      ? idOrQuery
      : fullQuery && typeof fullQuery === 'object'
      ? fullQuery
      : { ownId: idOrQuery, type: mediaType, season: season, episode: episode };
  try {
    var epSlug = await resolveEpisodeSlug(query);
    if (!epSlug) return [];

    var epUrl = BASE + '/episodes/' + epSlug + '/';
    var epRes = await http(epUrl, { headers: { 'User-Agent': UA, Referer: BASE + '/' } });
    if (epRes.status !== 200 || !epRes.text) return [];

    var idMatches = [];
    var seenIds = {};
    var reJsId = /get_player_contents['"][^}]*?a\s*:\s*['"](\d+)['"]/gi;
    var jm;
    while ((jm = reJsId.exec(epRes.text)) !== null) {
      if (!seenIds[jm[1]]) {
        seenIds[jm[1]] = true;
        idMatches.push(jm[1]);
      }
    }
    var reId = /data-id=["'](\d+)["']/g;
    var m;
    while ((m = reId.exec(epRes.text)) !== null) {
      if (!seenIds[m[1]]) {
        seenIds[m[1]] = true;
        idMatches.push(m[1]);
      }
    }

    var out = [];
    var seenUrls = {};
    var embedQueue = [];
    var seenEmbeds = {};
    function pushEmbed(u) {
      var clean = unescapeUrl(u);
      if (clean && !seenEmbeds[clean]) {
        seenEmbeds[clean] = true;
        embedQueue.push(clean);
      }
    }

    var directIframe = epRes.text.match(/<iframe[^>]+src=["']([^"']*dt_embed[^"']*)["']/i);
    if (directIframe && directIframe[1]) pushEmbed(directIframe[1]);

    for (var i = 0; i < idMatches.length && i < 4; i++) {
      var ajaxRes = await http(BASE + '/wp-admin/admin-ajax.php', {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Referer: epUrl,
          Origin: BASE
        },
        body: 'action=get_player_contents&a=' + encodeURIComponent(idMatches[i])
      });
      if (ajaxRes.status !== 200 || !ajaxRes.text) continue;
      try {
        var frames = JSON.parse(ajaxRes.text);
        if (Array.isArray(frames)) {
          for (var f = 0; f < frames.length; f++) {
            var $f = cheerio.load(String(frames[f] || ''));
            $f('iframe').each(function (_, el) {
              pushEmbed($f(el).attr('src') || '');
            });
          }
          continue;
        }
      } catch (_) {}
      var reSrc = /https?:\\?\/\\?\/[^"'\s<>\\]+\?dt_embed=[^"'\s<>\\]+/gi;
      var sm;
      while ((sm = reSrc.exec(ajaxRes.text)) !== null) {
        pushEmbed(sm[0]);
      }
    }

    for (var j = 0; j < embedQueue.length; j++) {
      var embUrl = absUrl(embedQueue[j]);
      var embRes = await http(embUrl, { headers: { 'User-Agent': UA, Referer: epUrl } });
      if (embRes.status !== 200 || !embRes.text) continue;

      var reFile = /"(?:file|src)"\s*:\s*"((?:https?:\\?\/\\?\/|https?:\/\/)[^"]+\.(?:mp4|m3u8)[^"]*)"/gi;
      var fm;
      while ((fm = reFile.exec(embRes.text)) !== null) {
        var mediaUrl = unescapeUrl(fm[1]);
        if (seenUrls[mediaUrl]) continue;
        seenUrls[mediaUrl] = true;
        var isHls = /\.m3u8/i.test(mediaUrl);
        out.push({
          url: mediaUrl,
          type: isHls ? 'hls' : 'mp4',
          quality: /1080/i.test(mediaUrl) ? '1080p' : '720p',
          server: 'HentaiMama Mirror ' + (out.length + 1),
          headers: { Referer: embUrl, 'User-Agent': UA }
        });
      }
    }

    return out;
  } catch (e) {
    console.log('[HentaiMama] error:', String(e && e.message ? e.message : e));
    return [];
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { getCatalog: getCatalog, getMeta: getMeta, getStreams: getStreams };
}
