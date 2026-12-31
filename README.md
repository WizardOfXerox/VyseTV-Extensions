# VyseTV-Extensions

External scraper, manga/comic, photo gallery, and light novel extensions for **VyseTV**.

Every extension included in this repository passed a live end-to-end verification (`catalog -> meta -> chapters/episodes -> pages/streams -> HTTP 200/206 media`). Unverified, dead, Cloudflare-blocked, and unsupported-player sources are documented in [`SKIPPED.md`](SKIPPED.md).

## Extension Packs (Paste in `Settings -> Addons`)

Packs are split so VyseTV stays fast instead of loading 90+ scrapers in a single manifest:

| Pack | Count | Raw Manifest URL |
|---|---:|---|
| **Everything (SFW + All 18+ Video/Manga/Galleries/Intl)** | 84 | `https://raw.githubusercontent.com/WizardOfXerox/VyseTV-Extensions/main/all.json` |
| **Curated Core (SFW + 18+ Video/Core)** | 35 | `https://raw.githubusercontent.com/WizardOfXerox/VyseTV-Extensions/main/manifest.json` |
| **SFW Only** (Anime, Donghua, Dramas, Filipino, Shorts, Manga) | 14 | `https://raw.githubusercontent.com/WizardOfXerox/VyseTV-Extensions/main/sfw.json` |
| **18+ Video & Core** (EN/ALL Hentai Anime, Adult Video, Core Doujin) | 21 | `https://raw.githubusercontent.com/WizardOfXerox/VyseTV-Extensions/main/nsfw.json` |
| **18+ Manga, Comics & API** (EN/ALL) | 25 | `https://raw.githubusercontent.com/WizardOfXerox/VyseTV-Extensions/main/nsfw_manga.json` |
| **18+ Photo & Cosplay Galleries** | 6 | `https://raw.githubusercontent.com/WizardOfXerox/VyseTV-Extensions/main/nsfw_galleries.json` |
| **18+ International** (ES, TH, AR, ID, TR, VI) | 19 | `https://raw.githubusercontent.com/WizardOfXerox/VyseTV-Extensions/main/nsfw_intl.json` |
| **English Light Novels** (LNReader format) | 14 | `https://raw.githubusercontent.com/WizardOfXerox/VyseTV-Extensions/main/novels.json` |

Total unique live-verified extensions on disk: **98**.

> **Note:** All 18+ entries are marked `"adult": true`. Enable adult content in VyseTV's **Content visibility** settings to browse them.

## Recommended External Repos (Verified `200 OK` on `2026-12-31`)

These third-party repositories work directly in VyseTV **Settings -> Addons** without duplicating your split packs:

- **PanelQuarry (22 EN Manga & Webcomics):** `https://raw.githubusercontent.com/AAK1767/panelquarry-nuvio-providers/main/manifest.json`
- **All-in-One-Nuvio (66 Movies/TV/Anime):** `https://raw.githubusercontent.com/NuvioPlugin/All-in-One-Nuvio/main/manifest.json`
- **Streamline (25 Movies/TV/Anime):** `https://raw.githubusercontent.com/itsmeadarsh2008/Streamline/main/manifest.json`
- **Zenda-Cross Vega Providers (43 SFW):** `https://raw.githubusercontent.com/Zenda-Cross/vega-providers/main/manifest.json`
- **Zenda-Cross Vega Providers (3 NSFW):** `https://raw.githubusercontent.com/Zenda-Cross/vega-providers/main/manifest-nsfw.json`

## Pack Breakdown

### SFW (`sfw.json`, 14)
`kissasian`, `xoxocomic`, `animexin`, `dramabox`, `reelshort`, `shorttv`, `kisskh`, `donghuastream`, `mangapill`, `animegg`, `animekhor`, `mgeko`, `atsumaru`, `pinoymoviepedia`

### 18+ Video & Core (`nsfw.json`, 21)
Existing 13 (`hanime`, `hentaihaven`, `hstream`, `hentaimama`, `pornhub`, `xvideos`, `xnxx`, `rule34video`, `eporner`, `nhentai`, `threehentai`, `hentaifox`, `hentaiera`) + 7 ported from Tadami (`hentaiht`, `hahomoe`, `hentaicity`, `hentaigasm`, `xhamster`, `roughpornme`, `sickr`, `rouvideo` *(requires VyseTV with `PngHlsProxy` for `roUd` PNG-wrapped HLS)*).

### 18+ Manga & Comics (`nsfw_manga.json`, 25)
`allporncomicio`, `apcomics`, `cucumbermanga`, `hentaixdickgirl`, `hentaixyuri`, `manga18fx`, `hentaixcomic`, `hm2d`, `mangaforfreecom`, `mangamaniacs`, `manhwaclubnet`, `manga18x`, `mangacrazy`, `mangaforfree`, `manhwaden`, `mangafree`, `paritehaber`, `octopusmanga`, `asmhentai`, `hentaienvy`, `omegascans`, `e621`, `onlythebesthentai`, `manga18me`, `multporn`

### 18+ Photo & Cosplay Galleries (`nsfw_galleries.json`, 6)
`fourkhd`, `buondua`, `xiutaku`, `jjcos`, `ososedki`, `everiaclub`

### 18+ International (`nsfw_intl.json`, 19)
`minioppai` (ID anime), `bymichiscan` (ES), `apollcomics` (ES), `asialotus` (ES), `doujinza` (TH), `doujinmoon` (TH), `goddoujin` (TH), `cat300` (TH), `ecchidoujin` (TH), `ntrmanga` (TH), `arbxcomix` (AR), `empirewebtoon` (AR), `komikindo` (ID), `kanzenin` (ID), `komiktap` (ID), `lianscans` (ID), `mihentai` (ID), `laviniafansub` (TR), `truyentranhdammy` (VI)

### English Light Novels (`novels.json`, 14)
`novelbuddy`, `fictionzone`, `novelight`, `pawread`, `mtlnovel`, `ddlcom`, `mvlempyrcom`, `novelarrow`, `novelhi`, `lnheaven`, `fannovel`, `wuxiap`, `anfnet`, `readnovelfull`
