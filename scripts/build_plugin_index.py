#!/usr/bin/env python3
"""Build VyseTV-Extensions/plugins/index.json from public scraper/Vega/plugin manifests.

Stdlib-only. Reads plugins/seeds.json (and preserves existing plugins/index.json
metadata on transient failures), validates every manifest URL directly against its
public host, optionally discovers new GitHub repos when --discover is passed with
GITHUB_TOKEN, and writes plugins/index.json in VyseTV's PluginIndexData format.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
SEEDS_PATH = ROOT / "plugins" / "seeds.json"
OUT_PATH = ROOT / "plugins" / "index.json"
UA = "VyseTV-Extensions-IndexBot/1.0 (+https://github.com/WizardOfXerox/VyseTV-Extensions)"

VEGA_SKIP = {"torrentio", "youtube", "durbinLive", "liveTgTv"}
ADULT_RE = re.compile(
    r"(18\+|\+18|nsfw|hentai|hanime|pornhub|porntrex|eporner|xvideos|xhamster|"
    r"spankbang|missav|javhd|javgg|nhentai|redtube|youporn|stripchat|chaturbate|"
    r"rule34|\badult\b|\bxxx\b|\bporn\b|\bxnxx\b|\bjav\b|\br18\b|\berotic\b)",
    re.I,
)


def canon(url: str) -> str:
    return url.strip().lower().replace("refs/heads/", "").rstrip("/")


def http_get_json(url: str, timeout: int = 12, headers: dict[str, str] | None = None) -> tuple[int, Any]:
    hdrs = {"User-Agent": UA, "Accept": "application/json"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, headers=hdrs)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            body = r.read().decode("utf-8", "replace")
            return r.status, json.loads(body)
    except urllib.error.HTTPError as e:
        return e.code, None
    except Exception:
        return 0, None


def infer_author_name(url: str) -> tuple[str, str]:
    u = urllib.parse.urlparse(url)
    parts = [p for p in u.path.split("/") if p]
    if u.netloc.lower() == "raw.githubusercontent.com" and len(parts) >= 2:
        return parts[0], parts[1]
    if u.netloc.lower() == "gitlab.com" and len(parts) >= 2:
        return parts[0], parts[1]
    return u.netloc, (parts[0] if parts else "Plugins")


def norm_langs(values: list[Any]) -> list[str]:
    out = set()
    for v in values:
        s = str(v or "").strip().lower()
        if not s:
            continue
        for tok in re.split(r"[,;/·\s]+", s):
            if 2 <= len(tok) <= 4 and tok.isalpha():
                out.add(tok)
    return sorted(out)


def norm_types(values: list[Any]) -> list[str]:
    out = set()
    for v in values:
        s = str(v or "").strip().lower()
        if s in ("movie", "movies"):
            out.add("movie")
        elif s in ("tv", "series", "show", "tvseries", "kdrama"):
            out.add("tv")
        elif s in ("anime", "animemovie", "animeova", "ova"):
            out.add("anime")
        elif s in ("shorts", "short"):
            out.add("shorts")
        elif s in ("manga", "comic"):
            out.add("manga")
        elif s in ("novel", "lightnovel", "light_novel", "webnovel"):
            out.add("novel")
    return sorted(out) or ["movie", "tv"]


def parse_manifest(data: Any, seed: dict[str, Any]) -> dict[str, Any] | None:
    url = str(seed["url"]).strip()
    def_author, def_name = infer_author_name(url)
    name = str(seed.get("name") or "").strip()
    author = str(seed.get("author") or def_author).strip()
    desc = str(seed.get("description") or "").strip()
    icon = str(seed.get("icon") or "").strip()
    featured = bool(seed.get("featured", False))
    adult = bool(seed.get("adult", False))
    fork = bool(seed.get("fork", False))
    stars = int(seed.get("stars") or 0)
    updated = str(seed.get("updated") or "").strip()

    kind = ""
    names: list[str] = []
    langs: list[Any] = []
    types: list[Any] = []
    count = 0

    if isinstance(data, list) and data and all(isinstance(p, dict) and isinstance(p.get("value"), str) for p in data):
        kind = "vega"
        enabled = [
            p for p in data
            if not p.get("disabled") and str(p.get("value", "")).strip() not in VEGA_SKIP
        ]
        if not enabled:
            return None
        count = len(enabled)
        names = [str(p.get("display_name") or p["value"]).strip() for p in enabled[:40]]
        types = [p.get("type") for p in enabled if p.get("type")]
        if not icon:
            for p in enabled:
                ic = str(p.get("icon") or "").strip()
                if ic.startswith("https://"):
                    icon = ic
                    break
        if any(p.get("adult") or p.get("nsfw") for p in enabled):
            adult = True
    elif isinstance(data, dict):
        if isinstance(data.get("scrapers"), list):
            kind = "scrapers"
            raw_list = data["scrapers"]
        elif isinstance(data.get("plugins"), list):
            raw_list = data["plugins"]
            is_scraper_list = bool(raw_list) and all(
                isinstance(p, dict) and not isinstance(p.get("url"), str) and isinstance(p.get("filename"), str)
                for p in raw_list
            )
            kind = "scrapers" if is_scraper_list else "plugins"
        else:
            return None

        if not name and isinstance(data.get("name"), str) and data["name"].strip():
            name = data["name"].strip()
        if not desc and isinstance(data.get("description"), str) and data["description"].strip():
            desc = data["description"].strip()
        if not icon and isinstance(data.get("icon"), str) and data["icon"].startswith("https://"):
            icon = data["icon"]

        enabled = [p for p in raw_list if isinstance(p, dict) and p.get("enabled") is not False]
        if not enabled:
            return None
        count = len(enabled)
        for p in enabled:
            pname = str(p.get("name") or p.get("id") or "").strip()
            if pname and len(names) < 40:
                names.append(pname)
            cl = p.get("contentLanguage")
            if isinstance(cl, list):
                langs.extend(cl)
            elif isinstance(p.get("lang"), str):
                langs.append(p["lang"])
            st = p.get("supportedTypes") or p.get("types")
            if isinstance(st, list):
                types.extend(st)
            elif isinstance(st, str):
                types.append(st)
            if p.get("adult") or p.get("nsfw"):
                adult = True
            if not icon:
                for ik in ("iconUrl", "icon"):
                    iv = str(p.get(ik) or "").strip()
                    if iv.startswith("https://"):
                        icon = iv
                        break
    else:
        return None

    if not name:
        name = def_name
    if not adult and ADULT_RE.search(f"{name} {desc}"):
        adult = True

    entry: dict[str, Any] = {
        "url": url,
        "kind": kind,
        "name": name,
        "author": author,
        "description": desc,
        "plugins": count,
        "names": names,
        "languages": norm_langs(langs),
        "types": norm_types(types),
        "stars": stars,
        "featured": featured,
        "adult": adult,
        "fork": fork,
    }
    if updated:
        entry["updated"] = updated
    if icon.startswith("https://"):
        entry["icon"] = icon
    return entry


def discover_github_urls(token: str) -> list[dict[str, Any]]:
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"}
    queries = [
        '"scrapers" "supportedTypes" filename:manifest.json',
        '"display_name" "value" "type" filename:manifest.json',
    ]
    found: dict[str, dict[str, Any]] = {}
    for q in queries:
        api_url = (
            "https://api.github.com/search/code?per_page=50&q="
            + urllib.parse.quote(q)
        )
        status, payload = http_get_json(api_url, timeout=15, headers=headers)
        if status != 200 or not isinstance(payload, dict):
            print(f"[discover] query status={status}: {q}", file=sys.stderr)
            continue
        for item in payload.get("items") or []:
            repo = item.get("repository") or {}
            full_name = repo.get("full_name")
            path = item.get("path")
            if not full_name or not path:
                continue
            default_branch = repo.get("default_branch") or "main"
            raw_url = f"https://raw.githubusercontent.com/{full_name}/refs/heads/{default_branch}/{path}"
            key = canon(raw_url)
            if key not in found:
                found[key] = {
                    "url": raw_url,
                    "author": full_name.split("/")[0],
                    "name": repo.get("name") or full_name.split("/")[1],
                    "description": str(repo.get("description") or "").strip(),
                    "fork": bool(repo.get("fork", False)),
                }
    print(f"[discover] found {len(found)} candidate URLs")
    return list(found.values())


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--discover", action="store_true", help="Query GitHub Code Search for new manifests")
    ap.add_argument("--workers", type=int, default=24)
    ap.add_argument("--timeout", type=int, default=12)
    args = ap.parse_args()

    seeds_raw = json.loads(SEEDS_PATH.read_text(encoding="utf-8")).get("seeds", [])
    by_url: dict[str, dict[str, Any]] = {}
    for s in seeds_raw:
        u = str(s.get("url", "")).strip()
        if u.startswith("https://"):
            by_url[canon(u)] = dict(s)

    prev_by_url: dict[str, dict[str, Any]] = {}
    if OUT_PATH.exists():
        try:
            prev = json.loads(OUT_PATH.read_text(encoding="utf-8"))
            for r in prev.get("repos", []):
                if isinstance(r, dict) and isinstance(r.get("url"), str):
                    prev_by_url[canon(r["url"])] = r
                    by_url.setdefault(canon(r["url"]), r)
        except Exception:
            pass

    if args.discover:
        token = os.environ.get("GITHUB_TOKEN", "").strip()
        if token:
            for cand in discover_github_urls(token):
                by_url.setdefault(canon(cand["url"]), cand)
        else:
            print("[discover] skipped: GITHUB_TOKEN not set", file=sys.stderr)

    print(f"Checking {len(by_url)} manifest URLs with {args.workers} workers...")
    results: list[dict[str, Any]] = []
    dead = 0
    transient = 0

    def check(item: tuple[str, dict[str, Any]]) -> tuple[str, dict[str, Any] | None]:
        key, seed = item
        status, data = http_get_json(seed["url"], timeout=args.timeout)
        if status == 200 and data is not None:
            parsed = parse_manifest(data, seed)
            if parsed is not None:
                return "ok", parsed
            return "dead", None
        if status in (404, 410):
            return "dead", None
        # Keep previously verified entry on transient timeout / 429 / 5xx
        if key in prev_by_url:
            return "kept", prev_by_url[key]
        return "transient", None

    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as ex:
        for state, entry in ex.map(check, by_url.items()):
            if entry is not None:
                results.append(entry)
                if state == "kept":
                    transient += 1
            elif state == "dead":
                dead += 1
            else:
                transient += 1

    if not results:
        print("ERROR: 0 valid repositories returned; aborting write.", file=sys.stderr)
        return 1

    results.sort(
        key=lambda r: (
            0 if r.get("featured") else 1,
            -int(r.get("plugins") or 0),
            -int(r.get("stars") or 0),
            r.get("name", "").lower(),
        )
    )

    now = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    out = {"v": 1, "updated": now, "repos": results}
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    total_plugins = sum(int(r.get("plugins") or 0) for r in results)
    print(f"Wrote {len(results)} repos ({total_plugins} plugins) -> {OUT_PATH} [dead={dead}, transient={transient}]")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
