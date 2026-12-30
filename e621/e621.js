// e621 scraper extension for VyseTV (https://e621.net)
var BASE = 'https://e621.net';
var UA = 'VyseTV-Extensions/1.0 (by wizard)';

function pickUrl(p, kind) {
  if (!p || !p.files) return '';
  if (kind === 'preview') return (p.files.preview && p.files.preview.url) || (p.files.sample && p.files.sample.url) || (p.files.original && p.files.original.url) || '';
  return (p.files.sample && p.files.sample.url) || (p.files.original && p.files.original.url) || '';
}

async function getCatalog(args) {
  try {
    var q = args || {}; var extra = q.extra || {};
    var search = String(q.search || extra.search || '').trim();
    var page = Number(q.page || 0) || 1;
    var tags = (search ? search + ' ' : '') + 'order:score -animated';
    var res = await http(BASE + '/posts.json?limit=24&page=' + page + '&tags=' + encodeURIComponent(tags), { headers: { 'User-Agent': UA, Accept: 'application/json' } });
    if (res.status !== 200 || !res.text) return { metas: [] };
    var posts = JSON.parse(res.text);
    if (!Array.isArray(posts)) posts = posts.posts || [];
    var metas = posts.filter(function (p) { return pickUrl(p, 'full'); }).map(function (p) {
      var artist = (p.tags && p.tags.artist && p.tags.artist[0]) || ('Post #' + p.id);
      return { id: String(p.id), type: 'manga', name: artist + ' (#' + p.id + ')', poster: pickUrl(p, 'preview'), posterShape: 'poster' };
    });
    return { metas: metas };
  } catch (e) { return { metas: [] }; }
}

async function getMeta(args) {
  var id = String((args && args.id) || '').trim();
  if (!id) return { meta: null };
  var res = await http(BASE + '/posts/' + encodeURIComponent(id) + '.json', { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (res.status !== 200 || !res.text) return { meta: null };
  var j = JSON.parse(res.text);
  var p = j.post || j;
  return { meta: { id: id, type: 'manga', name: 'e621 #' + id, poster: pickUrl(p, 'preview'), description: p.description || '', videos: [{ id: id, title: 'Image #' + id, season: 1, episode: 1 }] } };
}

async function getPages(args) {
  var id = String((args && args.id) || (typeof args === 'string' ? args : '')).trim();
  var res = await http(BASE + '/posts/' + encodeURIComponent(id) + '.json', { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (res.status !== 200 || !res.text) return [];
  var j = JSON.parse(res.text);
  var p = j.post || j;
  var url = pickUrl(p, 'full');
  if (!url) return [];
  return [{ imageUrl: url, link: url, index: 0, headers: { 'User-Agent': UA } }];
}

module.exports = { getCatalog: getCatalog, getMeta: getMeta, getPages: getPages };
