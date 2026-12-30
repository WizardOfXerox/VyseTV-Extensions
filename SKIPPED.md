# Skipped / Unverified Sources

Every extension shipped in `manifest.json`, `sfw.json`, `nsfw.json`, `nsfw_manga.json`, `nsfw_galleries.json`, `nsfw_intl.json`, and `novels.json` passed a live end-to-end check (`catalog -> meta -> chapters/episodes -> stream/pages -> HTTP 200/206 media`). Sources below were skipped during the `2026-12-31` Tadami port rather than shipped broken.

## 1. Cloudflare / `403 Forbidden` (Plain JS Runtime Cannot Solve CF Challenges)

### 18+ Anime / Video (EN/ALL/ZH)
- `jable.tv`, `missav.live`, `supjav.com`, `hanime1.me`, `oppai.stream`, `myreadingmanga.info`, `iwara.tv`, `animenosub.to`, `blzone.net`, `newgrounds.com`, `superstream`.
- *Note*: `Zenda-Cross/vega-providers` (`manifest-nsfw.json`) includes Vega ports of `MissAV` and `xHamster`.

### 18+ Manga / Comics (EN/ALL)
- `allporncomic.com`, `allporncomics.co`, `akuma.moe`, `asiatoon.net`, `comicsvalley.com`, `danbooru.donmai.us`, `ero18x.com`, `gedecomix.com`, `hentaihand.com`, `hentairead.com`, `hentairead.io`, `toonhey.com`, `hotcomics.me`, `kaizenscan.com`, `luscious.net`, `manga18.club`, `manhuazonghe.com`, `manhwa-raw.com`, `manhwa68.com`, `myhentaicomics.com`, `myhentaigallery.com`, `novelcrow.com`, `simply-hentai.com`, `theblank.net`, `v2ph.com`, `xyzcomics.com`, `xasiat.com`, `xchina.co`, `yabai.si`, `nhentai.com`.

### EN Novels
- `AllNovel`, `FreeWebNovel`, `NovelFull`, `BoxNovel`, `Foxaholic`, `Ranovel` (`403` / CF challenge), `WuxiaWorldSite` (`404`), `WTR-LAB` (`@libs/aes` not supported in JS runtime), `Wuxiaworld` (`fetchProto` not supported), `StorySeedling` (`FormData` missing in runtime test).

## 2. Dead / Timeout / TLS Errors
- **18+ Manga:** `comics.8muses.com`, `hdoujin.org`, `hentainexus.com`, `hentaikisu.com`, `manga18free.com`, `pawmanga.com`, `whalemanga.com`, `yaoihot.com`, `yaoihub.org`, `www.everiaclub.com`, `ahottie.top`, `hentai3z.cc` (redirects to `18porncomic.com`), `rosesquadscans.aishiteru.org` (redirects to `wp-login.php`).
- **SFW Anime:** `anizone.to` (`ENOTFOUND`), `123animehub.cc` (`ENOTFOUND`), `animesalt.cc` (TLS issuer error).
- **18+ Anime (Non-EN):** `docchi.pl`, `anreyalp.vip` (timeouts).

## 3. Unsupported Player / Custom Layout / Media 403/404 in Automated Test
- **18+ Video:** `underhentai.net` (embeds `mega.nz` / non-packed `embedorigin.cc`), `forcedcinema.net` (no Flowplayer MP4 returned; JSON-LD only had JPEG thumbnail), `rou.video` (`__NEXT_DATA__` absent in current HTML), `jav.guru` / `javgg.me` (third-party encrypted hoster iframes), `hentaitorrents.com` / `ptorrents.com` (magnet/torrent only).
- **18+ Manga (API/Custom):** `kemono.cr` / `coomer.st` (CDN nodes returned `404`/connect timeout in probe), `hentairox.com` / `hentaizap.com` / `nhentai.xxx` (custom CDN/template mismatch), `manhwa18.cc` / `manhwa18.com` / `manhwa18.net` / `manhwato.com` (Inertia/custom chapter layout), `gingertoon`, `hentaisco`, `manhwacomics`, `mangadrama`, `hentai4free`, `milftoon`, `seraphic-deviltry`, `petrotechsociety`, `mahouirexnohentaikarte`, `orchisasia`.
- **18+ Galleries:** `mitaku`, `cosplaytele`, `photos18`, `kiutaku` (`403` on image), `elitebabes`, `hentaicosplay`, `femjoyhunter`, `metarthunter`, `ftvhunter`, `joymiihub`, `xarthunter`, `junmeitu`, `baobua`, `pornpics`, `playmatehunter`, `misskon`, `3600000.xyz`.
- **18+ Intl Manga:** `arabmanhwa`, `arabtoons`, `kumopoi`, `komikindoco`, `kumapoi`, `goonscans`, `manhatic`, `sektedoujin`, `mangasusu`, `pornhwa18`, `rawdex`, `komikdewasa`, `moondaisyscans`, `dojingnet`, `opiatoon`, `sasangeyou`.
- **EN Novels:** `wuxiamtl` (duplicate of `fannovel`, both point to `fanmtl.com`), `LibRead` (no chapters parsed), `LightNovelPlus` / `NovelBin` / `Dragonholic` / `SonicMTL` / `Wuxiafox` (empty list), `lnmtl` (no chapters), `ao3` (timeout).
- **SFW Anime:** `lmanime.com` (uses `mp4upload`/Dailymotion embeds), `luciferdonghua.in` (episode list rendered differently), `subsplease.org` (magnet/torrent only).
