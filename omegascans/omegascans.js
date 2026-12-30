// Omega Scans scraper extension for VyseTV (https://omegascans.org)
var API = 'https://api.omegascans.org';
var BASE = 'https://omegascans.org';
var UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
async function getCatalog(args) {
  try {
    var q = args || {}; var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var url = API + '/query?series_type=Comic&page=' + page + '&perPage=20&order=desc&orderBy=latest' + (search ? '&query_string=' + encodeURIComponent(search) : '');
    var res = await http(url, { headers: { 'User-Agent': UA, Referer: BASE + '/', Accept: 'application/json' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var j = JSON.parse(res.text);
    var data = j.data || [];
    return { metas: data.map(function (s) { return { id: String(s.series_slug || s.id), type: 'manga', name: String(s.title || s.series_slug), poster: s.thumbnail || '', posterShape: 'poster' }; }) };
  } catch (e) { return { metas: [] }; }
}
async function getMeta(args) {
  var slug = String((args && args.id) || '').trim();
  if (!slug) return { meta: null };
  var res = await http(API + '/series/' + encodeURIComponent(slug), { headers: { 'User-Agent': UA, Referer: BASE + '/', Accept: 'application/json' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var s = JSON.parse(res.text);
  var chRes = await http(API + '/chapter/query?page=1&perPage=500&series_id=' + encodeURIComponent(String(s.id || '')), { headers: { 'User-Agent': UA, Referer: BASE + '/', Accept: 'application/json' } });
  var chs = [];
  if (chRes.status === 200 && chRes.text) {
    var cj = JSON.parse(chRes.text);
    chs = (cj.data || []).filter(function (c) { return !c.price || c.price === 0; });
  }
  chs.reverse();
  return {
    meta: {
      id: slug,
      type: 'manga',
      name: s.title || slug,
      poster: s.thumbnail || '',
      description: String(s.description || '').replace(/<[^>]+>/g, '').trim(),
      genres: (s.tags || []).map(function (t) { return t.name || t; }).filter(Boolean),
      videos: chs.map(function (c, i) { return { id: slug + '|' + c.chapter_slug, title: c.chapter_name || ('Chapter ' + (i + 1)), season: 1, episode: i + 1 }; })
    }
  };
}
async function getPages(args) {
  var raw = String((args && args.id) || (typeof args === 'string' ? args : '')).trim();
  var parts = raw.split('|');
  if (parts.length < 2) return [];
  var res = await http(API + '/chapter/' + encodeURIComponent(parts[0]) + '/' + encodeURIComponent(parts[1]), { headers: { 'User-Agent': UA, Referer: BASE + '/', Accept: 'application/json' } });
  if (res.status !== 200 || !res.text) return [];
  var j = JSON.parse(res.text);
  var imgs = (j.chapter && j.chapter.chapter_data && j.chapter.chapter_data.images) || j.images || [];
  return imgs.map(function (u, i) { return { imageUrl: u, link: u, index: i, headers: { Referer: BASE + '/', 'User-Agent': UA } }; });
}
module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
