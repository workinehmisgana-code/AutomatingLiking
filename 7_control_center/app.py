#!/usr/bin/env python3
"""
Control Center — one window for the whole pipeline.

WHAT THIS IS NOT: a new scraper, a new uploader, or a second copy of the heart
runner. Every job it starts is one of the programs that already exist in this
workspace, run with the flags they already document:

    Search extraction   1_tiktok_search_scraper/scraper.py
    Upload to the pool  3_dashboard/upload.py
    Instagram channels  1_tiktok_search_scraper/harvest_instagram.py
    Account liker       6_comment_liker/like.py
    Hearts              2_comment_automation/automate.py

A second implementation of any of them would drift from the first, and the thing
it would drift on is which links reach the dashboard. So this process owns the
settings, the window, and the jobs; it owns none of the work.

Everything runs in PARALLEL. A search can be scraping while a harvest scrolls
Instagram and the heart runner waits out a Zefoy cooldown — they are separate
processes with separate logs, started and stopped independently.

    python app.py                 # native window if pywebview is installed
    python app.py --browser       # force the default browser instead
    python app.py --port 8750     # pick the port
"""
from __future__ import annotations

import argparse
import json
import random
import os
import platform
import queue
import socket
import subprocess
from typing import NamedTuple
import sys
import threading
import time
import webbrowser
from collections import deque
from datetime import datetime, timezone
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs, urlencode

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
UI_FILE = HERE / "ui.html"
SETTINGS_FILE = HERE / "settings.json"

# The projects this drives. Named once: a rename shows up here as a tool that
# reports itself missing, rather than as a button that fails when pressed.
SCRAPER_DIR = ROOT / "1_tiktok_search_scraper"
HEARTS_DIR = ROOT / "2_comment_automation"
DASH_DIR = ROOT / "3_dashboard"
LIKER_DIR = ROOT / "6_comment_liker"

SCRIPTS = {
    "search": SCRAPER_DIR / "scraper.py",
    "upload": DASH_DIR / "upload.py",
    "harvest": SCRAPER_DIR / "harvest_instagram.py",
    "hearts": HEARTS_DIR / "automate.py",
    "liker": LIKER_DIR / "like.py",
    # Comment by hand: opens one account on a genre's links with a comment
    # ready to paste, and checks each posted one 10 minutes later.
    "assist": LIKER_DIR / "comment_assist.py",
}

# WHICH TOOLS DRIVE A CHROME PROFILE, AND WHICH PROFILE EACH GETS.
#
# scraper.py and scrape_channels.py open BROWSER_PROFILE_DIR as a persistent
# context, and Chromium allows exactly one instance per profile directory. Start
# two on one directory and the second dies on the spot:
#
#   BrowserType.launch_persistent_context: Opening in existing browser session.
#   This usually means that the profile is already in use by another instance.
#
# So there is a POOL, and each search or harvest takes a free profile from it,
# handed to the child as BROWSER_PROFILE_DIR. A job waits only when every
# profile that suits it is busy. The pool is:
#
#   1. the scraper's own profiles (Search -> Chrome profiles), first;
#   2. the account liker's saved logins in 6_comment_liker (login.py makes one
#      per account) — a TikTok search can use any TikTok account's profile, an
#      Instagram one any profile-ig-*, and YouTube and Reddit, which need no
#      login to search, any of them.
#
# The liker profiles are SHARED with the account liker, so liker jobs take
# their profile from the same pool: a search never opens an account the liker
# is using and the liker waits for a search to finish rather than failing. A
# browser this window did not start (a run in another terminal) is seen too:
# the running Chrome processes are asked which directories they hold.
#
# The heart runner launches its own throwaway browser or attaches to the phone,
# and an upload opens nothing at all, so those are not in the pool.
# "signin" is the window that opens one profile so its accounts can be logged in.
BROWSER_TOOLS = ("search", "harvest", "signin")
PROFILE_PREFIX = "browser_profile"
PROFILE_NAME_RE = __import__("re").compile(r"^[A-Za-z0-9_-]{1,40}$")


def profile_names(raw: object) -> list[str]:
    """The scraper's own profiles, from the setting: comma- or line-separated
    directory names inside 1_tiktok_search_scraper. Anything that is not a plain
    name is dropped rather than turned into a path somewhere else."""
    out: list[str] = []
    for part in str(raw or "").replace("\n", ",").split(","):
        n = part.strip()
        if n and PROFILE_NAME_RE.match(n) and n not in out:
            out.append(n)
    return out or [PROFILE_PREFIX]


def scraper_profiles() -> list[str]:
    return profile_names(load_settings()["search"].get("browser_profiles"))


def profile_signed_in(name: str) -> bool:
    """Whether a scraper profile has ever been opened (a fresh one has no Default/)."""
    return (SCRAPER_DIR / name / "Default").is_dir()


# login.py's directory names: profile[-name] is TikTok, profile-ig[-name]
# Instagram, profile-yt[-name] YouTube.
LIKER_SITE_PREFIX = (("profile-ig", "instagram"), ("profile-yt", "youtube"))


def liker_profile_dirs() -> list[Path]:
    """The account liker's saved logins that have been opened at least once."""
    out: list[Path] = []
    try:
        for p in sorted(LIKER_DIR.iterdir()):
            rest = p.name[len("profile"):]
            if (p.is_dir() and p.name.startswith("profile")
                    and (not rest or rest.startswith("-"))
                    and (p / "Default").is_dir()):
                out.append(p)
    except OSError:
        pass
    return out


def liker_site(d: Path) -> str:
    for pre, site in LIKER_SITE_PREFIX:
        if d.name == pre or d.name.startswith(pre + "-"):
            return site
    return "tiktok"


def liker_profile_path(name: str) -> Path:
    """like.py --profile <name> -> its TikTok directory (login.profile_dir)."""
    return LIKER_DIR / ("profile" if name in ("", "default") else f"profile-{name}")


class Slot(NamedTuple):
    label: str      # shown in the log: "browser_profile" or "liker:profile-a"
    path: Path
    liker: bool     # one of 6_comment_liker's — opened with bundled Chromium


def profile_candidates(platform: str) -> list[Slot]:
    """Every profile a browser job for `platform` may use, in order of preference."""
    own = [Slot(n, SCRAPER_DIR / n, False) for n in scraper_profiles()]
    if not load_settings()["search"].get("use_liker_profiles", True):
        return own
    lk = liker_profile_dirs()
    if platform in ("tiktok", "instagram"):
        extra = [d for d in lk if liker_site(d) == platform]
    elif platform == "youtube":
        # The YouTube logins first; any other profile may be signed in too.
        extra = [d for d in lk if liker_site(d) == "youtube"] + \
                [d for d in lk if liker_site(d) != "youtube"]
    else:
        # Reddit: no liker profile is made for it, but any may be logged in.
        extra = lk
    return own + [Slot(f"liker:{d.name}", d, True) for d in extra]


def _dkey(p: object) -> str:
    """One spelling of a directory, so two spellings compare equal."""
    try:
        return os.path.normcase(os.path.normpath(os.path.abspath(str(p))))
    except Exception:  # noqa: BLE001
        return str(p).strip().lower()


_HELD: list = [0.0, set()]
_HELD_PS = (
    "Get-CimInstance Win32_Process -Filter \"Name like '%chrome%'\" | "
    "Select-Object -ExpandProperty CommandLine | "
    "Select-String -Pattern 'user-data-dir=(\"\"[^\"\"]+\"\"|[^ ]+)' -AllMatches | "
    "ForEach-Object { $_.Matches.Groups[1].Value } | Sort-Object -Unique"
)


def dirs_held_now() -> set[str]:
    """Profile directories some running Chrome holds — including ones this
    window did not start. The same question 6_comment_liker/busy.py asks.
    Empty on failure: not being able to ask must not stop a run."""
    now = time.time()
    if now - _HELD[0] < 3:
        return _HELD[1]
    found: set[str] = set()
    if platform.system() == "Windows":
        try:
            out = subprocess.run(
                ["powershell", "-NoProfile", "-NonInteractive", "-Command", _HELD_PS],
                capture_output=True, text=True, timeout=20,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            ).stdout
            for line in out.splitlines():
                line = line.strip().strip('"')
                if line:
                    found.add(_dkey(line))
        except Exception:  # noqa: BLE001
            pass
    _HELD[0], _HELD[1] = now, found
    return found


# SIGNED IN OR NOT. Every search runs on a logged-in account: (cookie domain,
# the cookie that exists only while logged in) per site — the same pairs
# scraper.py checks (SESSION_COOKIE).
LOGIN_SITES = {
    "tiktok": ("tiktok.com", "sessionid"),
    "instagram": ("instagram.com", "sessionid"),
    "youtube": ("youtube.com", "LOGIN_INFO"),
    "reddit": ("reddit.com", "reddit_session"),
}
# scraper.py's exit code for "this profile is not logged in to the site"
# (SIGNIN_MODE=exit) — the cue to hand the search to the next profile.
SIGNED_OUT_EXIT = 5
# Profiles a run found signed out, per site, and when. Forgotten after an hour,
# so a profile logged in by hand meanwhile is tried again.
_SIGNED_OUT: dict[tuple[str, str], float] = {}
SIGNED_OUT_TTL = 3600


def cookie_session(path: Path, site: str) -> bool | None:
    """Does the profile's cookie file hold an unexpired session for `site`?

    Read from disk without opening a browser: cookie NAMES and domains are
    stored in plain text (only the values are encrypted), so "is there a
    sessionid for tiktok.com" is a plain query. None = could not tell (no
    file yet, or it could not be read) — the run itself then decides.
    """
    if site not in LOGIN_SITES:
        return True
    domain, cookie = LOGIN_SITES[site]
    import shutil
    import sqlite3
    import tempfile
    for rel in ("Default/Network/Cookies", "Default/Cookies"):
        f = path / rel
        if not f.exists():
            continue
        tmp = Path(tempfile.gettempdir()) / f"cc-cookies-{os.getpid()}-{threading.get_ident()}.db"
        try:
            shutil.copyfile(f, tmp)
            con = sqlite3.connect(str(tmp))
            try:
                # Chrome time: microseconds since 1601-01-01. 0 = session cookie.
                now = int((time.time() + 11644473600) * 1_000_000)
                row = con.execute(
                    "SELECT 1 FROM cookies WHERE name = ? AND host_key LIKE ? "
                    "AND (expires_utc = 0 OR expires_utc > ?) LIMIT 1",
                    (cookie, f"%{domain}", now),
                ).fetchone()
                return row is not None
            finally:
                con.close()
        except Exception:  # noqa: BLE001
            return None
        finally:
            try:
                tmp.unlink()
            except OSError:
                pass
    return None


def known_signed_out(sl: "Slot", site: str) -> bool:
    at = _SIGNED_OUT.get((_dkey(sl.path), site))
    return at is not None and time.time() - at < SIGNED_OUT_TTL


def mark_signed_out(sl: "Slot", site: str) -> None:
    _SIGNED_OUT[(_dkey(sl.path), site)] = time.time()


def youtube_no_login() -> bool:
    """Search -> "YouTube without a login" (see DEFAULTS)."""
    return bool(load_settings()["search"].get("youtube_no_login", False))


def logged_in_candidates(site: str) -> list["Slot"]:
    """The profiles for `site` that look logged in: not found signed out by a
    recent run, and with a session cookie on disk (or a file that could not be
    read — then the run checks for itself)."""
    return [sl for sl in profile_candidates(site)
            if not known_signed_out(sl, site) and cookie_session(sl.path, site) is not False]


class ProfilePool:
    """Which profile directories this window's jobs hold, and which job holds each."""

    def __init__(self) -> None:
        self.cond = threading.Condition()
        self.busy: dict[str, str] = {}

    def take(self, job: "Job", slots: list[Slot], outside: bool = True) -> Slot | None:
        """The first free slot, waiting until one is. None = stopped meanwhile.

        `outside` also skips a directory a browser this window did not start
        has open (checked outside the lock: it is a PowerShell call)."""
        said = False
        while True:
            held = dirs_held_now() if outside else set()
            with self.cond:
                if job.status == "stopped":
                    return None
                for sl in slots:
                    k = _dkey(sl.path)
                    if k not in self.busy and k not in held:
                        self.busy[k] = job.id
                        return sl
                if not said:
                    job.status = "queued"
                    names = ", ".join(sl.label for sl in slots[:8]) + (
                        f" and {len(slots) - 8} more" if len(slots) > 8 else "")
                    job.write(
                        f"[*] waiting for a free browser profile — all {len(slots)} that "
                        f"suit this job are in use ({names})." + (
                            "" if len(slots) > 1 else
                            " Add profiles under Search -> Chrome profiles, or let it "
                            "use the account liker's.")
                    )
                    said = True
                # A timeout as well as the notify: a job stopped while it waits,
                # or a browser outside this window closing, is noticed too.
                self.cond.wait(timeout=3)

    def give(self, sl: Slot) -> None:
        with self.cond:
            self.busy.pop(_dkey(sl.path), None)
            self.cond.notify_all()

    def snapshot(self) -> dict[str, str]:
        with self.cond:
            return dict(self.busy)


PROFILES = ProfilePool()

# How many log lines each job keeps. Enough to scroll back through a long run
# without letting a week-long one eat the machine.
LOG_LINES = 4000


# ── settings ────────────────────────────────────────────────────────────────
# Written to disk on every change, because the alternative is retyping a long
# keyword list after every restart.
# WHICH PRODUCT GENRE A SEARCH IS FOR.
#
# The keyword sets do not overlap: "turnitin bypass" finds humanizer videos and
# nothing a website builder would want to be under. So the phrases are stored per
# genre, the window searches one genre at a time, and the upload tells the
# dashboard which pool the links belong to.
#
# Kept in step with GENRES in 3_dashboard/lib/config.ts by hand — the same hand
# as upload.py's copy. The dashboard validates, so drift costs an upload filed
# under humanizer rather than a lost scrape.
#
# The three built in are below; genres ADDED in the dashboard (Admin → Genres)
# are fetched from it by refresh_genres() at startup and on every page load, and
# appended here IN PLACE — so every `in GENRES` check and every genre list in the
# window includes them with no edit to this file.
GENRES = ["humanizer", "website", "slides"]
GENRE_LABELS = {
    "humanizer": "Humanizer",
    "website": "Website builder (cocodly)",
    "slides": "Slides (pptera)",
}
BUILTIN_GENRES = tuple(GENRES)
# Each genre's product names, from the dashboard (refresh_genres). A Reddit
# search also searches for these, keeping only posts that name one exactly.
GENRE_PRODUCTS: dict[str, list[str]] = {}
# Reddit searches only the first few phrases of the genre's list.
REDDIT_KEYWORDS = 5

DEFAULTS = {
    "search": {
        # A LIST, because one search usually means all of them. Each platform is
        # a separate run of scraper.py — it takes one --platform and writes one
        # file — so the window starts one job per platform and they go at once.
        "platforms": ["tiktok"],
        # Which genre this search is for, and one phrase set per genre.
        "genre": "humanizer",
        # RUN SEVERAL GENRES AT ONCE: the genres ticked here are each searched
        # with their own phrases, side by side (one job per genre per platform),
        # and each uploads into its own pool. Empty = just `genre` above.
        "run_genres": [],
        "queries_by_genre": {
            "humanizer": "ai humanizer\nhumanize ai text\nturnitin bypass",
            "website": "ai website builder\nbuild a website with ai\nno code website",
            "slides": "ai presentation maker\nai powerpoint generator\nmake slides fast",
        },
        "min": 40,
        "max": 120,
        "content": "all",
        "output": "",
        "upload_after": True,
        # AND AFTER EVERY KEYWORD: what the search has found so far is uploaded
        # each time a keyword finishes — always in APPEND mode, whatever
        # upload_mode says, because a half-finished file in replace mode would
        # remove the links of the keywords not searched yet. The full upload in
        # upload_mode still runs at the end.
        "upload_each_keyword": True,
        # LOW BANDWIDTH: the search reads only the page's markup, so pictures,
        # videos, fonts and ad trackers are refused (scraper.py). Untick to load
        # pages in full if a platform ever misbehaves without them.
        "save_bandwidth": True,
        "upload_mode": "replace",
        # THE SCRAPER'S CHROME PROFILES, comma-separated directory names inside
        # 1_tiktok_search_scraper. Each search or harvest job takes a free one,
        # so N profiles run N at once; with one, they queue as before.
        "browser_profiles": PROFILE_PREFIX,
        # And the account liker's saved logins too (6_comment_liker), when this
        # window's own are busy — shared safely with the liker, see the pool.
        "use_liker_profiles": True,
        # YOUTUBE WITHOUT A LOGIN. Its search results are public, so with this on
        # a YouTube search runs on ANY free profile (signed-in ones first) and
        # never stops to ask for a login — several run at once instead of all
        # waiting for the one profile signed in to Google.
        "youtube_no_login": False,
        # A 24-HOUR SEARCH SESSION per genre + platform (+ YouTube tab). Started
        # again within 24 hours of the session's first run, a search picks up
        # where it stopped and runs only the phrases not finished yet. When the
        # last phrase is done, everything the session found (every run of it)
        # is merged and uploaded in upload_mode — so the dashboard's links are
        # replaced by the whole 24-hour set, not by the last run's leftovers.
        # Off: every Start is a full search, as before.
        "resume_24h": True,
    },
    # COMMENT BY HAND (comment_assist.py): you post every comment yourself; the
    # window opens the account on the genre's links and hands you each comment.
    "assist": {
        # The accounts to open, comma-separated; each gets its own window and its
        # own share of the links. `profile` is the one-account setting from
        # before, still read when `profiles` is empty.
        "profiles": "",
        "profile": "",
        "genre": "humanizer",
        "count": 10,
        "emoji": True,
        "split": True,
        "in_sentence": False,
        "quote": False,
        "check_minutes": 10,
    },
    "harvest": {
        "limit": 50,
        "accounts": "",
        # Which product genre to harvest for. Blank is every genre.
        #
        # It picks the channels AND stamps the staged posts, so a website
        # harvest visits the accounts already feeding the website pool and files
        # what it finds back into it.
        "genre": "",
        # Rank and filter by ACTIVE % (share of a channel's links not blocked).
        # 'score' keeps the dashboard's own ranking; 'active' is highest % first.
        # A range narrower than 0-100 drops channels with no active % at all.
        "rank_by": "score",
        "active_min": 0,
        "active_max": 100,
        "dry_run": False,
        "upload": True,
    },
    # THE OTHER LIKER, and it is a different thing from "hearts" above.
    #
    #   hearts  goes through Zefoy or Freer: a free service, no account of ours,
    #           and it hearts the comment from whoever that service uses.
    #   liker   signs in as OUR OWN TikTok accounts (login.py saves a profile per
    #           account) and clicks the heart itself.
    #
    # So they cost different things and fail differently: the first runs out of
    # free quota and captchas, the second spends our own accounts' standing.
    # They are separate tabs for that reason rather than one tab with a switch.
    "liker": {
        # Where the links come from. 'dashboard' asks the admin pool for a
        # cluster selection; 'file' uses a list you point at.
        "source": "dashboard",
        "links": "",
        # Rank clustering is ALSO a filter and keeps only links carrying a
        # search rank - 1.5% of the pool. See the hearts default for the whole
        # story; combined is right here for the same reason.
        "cluster_by": "combined",
        "clusters": "all",
        "platform": "tiktok",
        "genre": "",
        "category": "",
        "max_links": 500,
        # WHAT TO LIKE. Products means "comments naming one of the active
        # products", which is the normal run. Users means specific handles.
        # Liking everything is almost never wanted and is not offered here.
        "target": "products",
        "users": "",
        # WHICH SAVED LOGINS TO ACT AS, comma-separated.
        #
        # Plural, and one run each: login.py writes one profile directory per
        # TikTok account, and two accounts liking the same list is two browsers,
        # two sessions and two sets of done rows. Started together like the
        # search tab's platforms, so the slowest is the wait rather than the sum.
        #
        # Every account likes every matching comment; nothing is divided
        # between them. The only comment of ours an account passes is one tied
        # on likes with another of ours.
        "profiles": "default",
        # HOW MANY OF THOSE RUN AT ONCE. 0 = all of them together. With more
        # accounts ticked than this, the first N start and each of the others
        # takes the place of one that finishes — so a laptop that can hold
        # three browsers can still work ten accounts through in one press.
        "at_once": 0,
        # RELAY: links per account turn. 0 = every account works the whole list
        # (the old way). Above 0, the list is fetched once and handed out in
        # turns of this many links, each to an account picked at random from
        # the ticked ones; when an account's turn ends it stops and another
        # carries on from the next link. See LikerRelay.
        "links_per_account": 0,
        # ...UP TO this many: each turn draws a random size between the two
        # (inclusive), so no account works the same number of links every
        # time. 0, or anything not above links_per_account, is a fixed size.
        "links_per_account_max": 0,
        # EACH ACCOUNT ITS OWN COPY OF THE LIST (the default): every account
        # works EVERY link, in turns. When an account's turn ends it gives way
        # to another, and on its next turn it carries on in ITS copy from where
        # it stopped. Off: one shared list, each link worked by ONE account.
        "relay_own_copy": True,
        # THE WARM-UP: before the turns above, every account first likes this
        # many comments (a turn that stops at that many likes), the accounts
        # going "at_once" at a time. Only when every account has warmed up do
        # the ordinary turns of links_per_account..links_per_account_max begin.
        # 0 = no warm-up.
        "warmup_likes": 5,
        # DROPPED LIKES: an account whose likes TikTok drops this many times IN
        # A ROW (pressed, not kept) is closed. 0 = never. In a relay its
        # unfinished links go to the account that has been resting longest,
        # and it rests `rest_minutes` before it can be picked again.
        "drop_limit": 5,
        # SWITCHED OFF FOR GOOD: an account whose likes TikTok has dropped MORE
        # than this many times over all its runs is not used again until it is
        # re-enabled here. Counted by like.py (relay/drops/<profile>.json).
        # 0 = never.
        "drop_total_limit": 15,
        "rest_minutes": 60,
        # The words that make a comment ours. Blank uses the dashboard's active
        # products, which is the normal run.
        "keywords": "",
        "mode": "dom",
        "pages": 3,
        "scrolls": 6,
        "delay": "1,3",
        "limit": 0,
        "headed": False,
        "dry_run": False,
        "unlike": False,
        "keep_going": True,
        # LIKE EVERY COMMENT IN A TIED GROUP.
        #
        # Off by default, which is the liker's own default and the safer one.
        # By default it gives ONE like per like-count per video: three of our
        # comments sitting on 5 likes get one taken to 6 and the other two left
        # alone. The rule exists because the old behaviour took three comments
        # on 5 to three comments on 14 — turning a coincidence into a pattern
        # on every video, which is the shape somebody looking for a network
        # finds.
        #
        # On, every comment in the group is liked. Right when the comments are
        # genuinely different and independently earned - a run aimed at named
        # handles, say - and the tie is just an accident of where they happened
        # to be.
        "like_ties": False,
    },
    "hearts": {
        "service": "zefoy",
        "source": "dashboard",
        "csv": "",
        # COMBINED, NOT RANK.
        #
        # Rank clustering keeps only links that carry a search rank, and almost
        # nothing does: 2,648 of 177,628 in the pool, which is 1.5%. The other
        # 98.5% came from channel scrapes and are date-only, so asking for rank
        # silently throws them away. The admin Links page defaulted to rank for
        # the same reason and was showing 2% of the pool until it was changed.
        #
        # It bit hardest with a genre: every rank-bearing link happened to be
        # from one website search, so a humanizer run on rank matched exactly
        # zero and exited with "No links to work" - a correct filter, an empty
        # result, and no way to tell which.
        "cluster_by": "combined",
        "clusters": "all",
        "platform": "tiktok",
        "category": "",
        # Which product genre's links to work. Blank is every genre.
        "genre": "",
        "max_links": 2000,
        "keyword": "",
        "to_top": True,
        "margin": 3,
        "floor": 0.25,
        "rounds": 4,
        "watch": 45,
        "workers": 1,
        "delay": 30,
        "loop": False,
        "loop_delay": 60,
        "resume": True,
        "fresh": False,
        "tag": "",
        # WHERE. Either, or both — and both is the interesting one: two runs on
        # one list, so the phone's hearts and the PC's are not spent twice on the
        # same video.
        "on_pc": True,
        "on_phone": False,
        "share": True,
        "cdp": "http://127.0.0.1:9222",
        "recover": 5,
        # RECORD EVERY ZEFOY SCREEN. Each change on the page (full HTML of every
        # new screen) and the run's log go to
        # 2_comment_automation/zefoy-recordings/<run>/ — the material for a liker
        # that handles every screen Zefoy can show. See page_recorder.py.
        "record": True,
        # ZEFOY'S ADS. Off: the run calls you (toast, sound, window to the
        # front) and waits for you to watch and close each ad. On: it does it
        # itself — presses "View a short ad" on the offer, watches the reward
        # video to the end, closes vignettes once their close button shows.
        "ads_auto": False,
    },
}


def load_settings() -> dict:
    """Saved settings, with anything missing filled in from DEFAULTS.

    Merged key by key rather than replaced wholesale: a settings file written by
    an older version is missing whatever was added since, and the alternative to
    merging is a form with empty boxes nobody asked to empty.
    """
    out = {k: dict(v) for k, v in DEFAULTS.items()}
    try:
        saved = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
        for tool, vals in (saved or {}).items():
            if tool in out and isinstance(vals, dict):
                out[tool].update({k: v for k, v in vals.items() if k in out[tool]})
        # ONE LEVEL DEEPER FOR queries_by_genre. The merge above replaces a value
        # wholesale, and this one is a dict — so a file saved when there were two
        # genres would drop the third's starter phrases and show an empty box
        # nobody emptied, which is the exact thing this function exists to avoid.
        saved_search = (saved or {}).get("search") or {}
        saved_q = saved_search.get("queries_by_genre")
        if isinstance(saved_q, dict):
            merged = dict(DEFAULTS["search"]["queries_by_genre"])
            # An empty saved box does not hide an added genre's starting phrases.
            merged.update({k: v for k, v in saved_q.items() if k in GENRES and (v or not merged.get(k))})
            out["search"]["queries_by_genre"] = merged
        elif str(saved_search.get("queries", "")).strip():
            # MIGRATION, ONCE. A file written before genres has the real phrase
            # list in `queries` - sixteen of them on this machine - and no
            # per-genre sets. Without this the humanizer box would come back
            # showing the three starter phrases from DEFAULTS and the sixteen
            # would be gone from the window, which is the kind of loss nobody
            # notices until a search comes back thin.
            out["search"]["queries_by_genre"] = dict(
                DEFAULTS["search"]["queries_by_genre"],
                humanizer=saved_search["queries"],
            )
    except Exception:  # noqa: BLE001 - a corrupt file is not worth a crash
        pass
    return out


def save_settings(s: dict) -> None:
    try:
        SETTINGS_FILE.write_text(json.dumps(s, indent=2), encoding="utf-8")
    except Exception:  # noqa: BLE001
        pass


# ── jobs ────────────────────────────────────────────────────────────────────
# The states a job never comes back from. Named once, because the bug below was
# a list of the OTHER states written out by hand and missing one.
OVER = ("done", "failed", "stopped")


class LikeReport:
    """Likes per account, PER HOUR since an account-liker run started.

    Fed by the "[like-tally] done total liked failed" lines like.py prints as
    each video starts (Job.write): the growth since the last tally is booked to
    the account, in the hour it happened. Each hour stands alone — hour 3 holds
    only what was liked in hour 3. Notes record pauses (an account whose likes
    TikTok stopped keeping) in the hour they happened.
    """

    def __init__(self) -> None:
        self.started = time.time()
        self.lock = threading.Lock()
        self.hours: dict[int, dict[str, list[int]]] = {}   # hour -> account -> [liked, failed]
        self.notes: dict[int, list[str]] = {}
        self.resting: dict[str, float] = {}                # account -> paused until

    def _hour(self) -> int:
        return int((time.time() - self.started) // 3600)

    def add(self, account: str, ok: int, failed: int) -> None:
        if ok <= 0 and failed <= 0:
            return
        with self.lock:
            row = self.hours.setdefault(self._hour(), {}).setdefault(account or "?", [0, 0])
            row[0] += max(0, ok)
            row[1] += max(0, failed)

    def note(self, text: str) -> None:
        with self.lock:
            self.notes.setdefault(self._hour(), []).append(f"{time.strftime('%H:%M')} {text}")

    def totals(self) -> tuple[int, int]:
        with self.lock:
            ok = sum(v[0] for h in self.hours.values() for v in h.values())
            bad = sum(v[1] for h in self.hours.values() for v in h.values())
        return ok, bad

    def as_dict(self) -> dict:
        now = time.time()
        with self.lock:
            out = []
            for h in range(self._hour(), -1, -1):          # newest hour first
                accs = self.hours.get(h, {})
                rows = sorted(([a, v[0], v[1]] for a, v in accs.items()),
                              key=lambda r: (-r[1], r[0]))
                out.append({
                    "h": h + 1,
                    "from": self.started + h * 3600,
                    "to": min(now, self.started + (h + 1) * 3600),
                    "rows": rows,
                    "ok": sum(r[1] for r in rows),
                    "failed": sum(r[2] for r in rows),
                    "notes": list(self.notes.get(h, [])),
                })
            resting = {a: t for a, t in self.resting.items() if t > now}
        return {"started": self.started, "hours": out, "resting": resting}


class Job:
    """One running program, its output, and how it ended."""

    _seq = 0
    _lock = threading.Lock()

    def __init__(self, tool: str, title: str, cmd: list[str], cwd: Path):
        with Job._lock:
            Job._seq += 1
            self.id = f"job{Job._seq}"
        self.tool = tool
        self.title = title
        self.cmd = cmd
        self.cwd = str(cwd)
        self.lines: deque[str] = deque(maxlen=LOG_LINES)
        self.seq = 0            # lines produced, ever — the UI polls from this
        self.status = "starting"
        self.exit_code: int | None = None
        self.started = time.time()
        self.ended: float | None = None
        self.proc: subprocess.Popen | None = None
        self._lines_lock = threading.Lock()
        # The browser profile this job holds, and the one it must have when it
        # is pinned to one (the sign-in window).
        self.profile: Slot | None = None
        self.pin_profile = ""
        self.env_extra: dict[str, str] = {}
        # ACCOUNT LIKER: the batch's progress ({done, total, ok, failed}) from
        # like.py's [like-tally] lines, and the run's hourly report it feeds.
        self.progress: dict | None = None
        self.report: LikeReport | None = None
        self.report_owner = False        # the one job whose row shows the report
        self.account = ""
        self._tally = (0, 0)

    def finished(self) -> bool:
        return self.status in OVER

    # The UI asks "what is new since line N", so every line gets a number.
    def write(self, text: str) -> None:
        if text.startswith("[like-tally] "):
            # Machine line, not log: progress bar + hourly report.
            p = text.split()
            try:
                d, t, o, f = (int(x) for x in p[1:5])
            except (ValueError, IndexError):
                return
            self.progress = {"done": d, "total": t, "ok": o, "failed": f}
            po, pf = self._tally
            if self.report is not None and o >= po and f >= pf:
                self.report.add(self.account or self._cmd_arg("--profile"), o - po, f - pf)
            self._tally = (o, f)
            return
        with self._lines_lock:
            self.lines.append(text)
            self.seq += 1

    def tail(self, since: int) -> tuple[list[str], int]:
        with self._lines_lock:
            have = len(self.lines)
            first = self.seq - have          # the number of lines.popleft() ate
            start = max(0, since - first)
            if since > self.seq:             # the job restarted its numbering
                start = 0
            return list(self.lines)[start:], self.seq

    def _cmd_arg(self, flag: str) -> str:
        try:
            return str(self.cmd[self.cmd.index(flag) + 1])
        except (ValueError, IndexError):
            return ""

    def _use_slot(self, got: "Slot") -> None:
        self.profile = got
        self.env_extra["BROWSER_PROFILE_DIR"] = str(got.path.resolve())
        if got.liker:
            # Bundled Chromium, as the liker opens it: Google Chrome would
            # re-encrypt its cookies and sign the liker out of the account.
            self.env_extra["BROWSER_CHANNEL"] = ""
        else:
            self.env_extra.pop("BROWSER_CHANNEL", None)
        if self.status == "queued":
            self.status = "starting"
            self.started = time.time()

    def _run_logged_in(self, site: str) -> None:
        """A TikTok or Instagram search: run it on a profile that is LOGGED IN.

        Profiles with no session cookie on disk are skipped without opening
        them. One that has a cookie but turns out signed out when the run looks
        (an expired session) exits with SIGNED_OUT_EXIT, and the search moves
        on to the next profile — the same job, the same log. When no profile is
        logged in to the site, the search opens one and WAITS for a manual login
        in its window, then carries on by itself.
        """
        tried: set[str] = set()
        while True:
            slots = [sl for sl in logged_in_candidates(site) if _dkey(sl.path) not in tried]
            if not slots:
                break
            got = PROFILES.take(self, slots)
            if got is None:
                return  # stopped while it waited
            self._use_slot(got)
            self.env_extra["SIGNIN_MODE"] = "exit"
            self.write(f"[*] browser profile: {got.label}")
            try:
                self._run_process(retry_signed_out=True)
            finally:
                PROFILES.give(got)
            if self.status != "signed-out":
                return  # finished, failed or stopped: the run's own ending
            mark_signed_out(got, site)
            tried.add(_dkey(got.path))
            self.write(f"[*] {got.label} is not logged in to {site} — trying another profile")
            self.status = "starting"
        # NOBODY IS LOGGED IN. Open the first free profile and wait for a login.
        self.write(f"[!] no profile is logged in to {site}. Opening one — log in in the "
                   "browser window that opens; the search starts by itself once you are in.")
        got = PROFILES.take(self, profile_candidates(site))
        if got is None:
            return
        self._use_slot(got)
        self.env_extra["SIGNIN_MODE"] = "wait"
        self.write(f"[*] browser profile: {got.label} (waiting for your login)")
        try:
            self._run_process()
        finally:
            PROFILES.give(got)
        _SIGNED_OUT.pop((_dkey(got.path), site), None)

    def run(self) -> None:
        if self.tool == "search" and not self.pin_profile:
            site = self._cmd_arg("--platform")
            if site in LOGIN_SITES and not (site == "youtube" and youtube_no_login()):
                self._run_logged_in(site)
                return
        got: Slot | None = None
        if self.tool in BROWSER_TOOLS:
            if self.pin_profile:
                slots = [Slot(self.pin_profile, SCRAPER_DIR / self.pin_profile, False)]
            else:
                plat = "instagram" if self.tool == "harvest" else self._cmd_arg("--platform")
                slots = profile_candidates(plat)
                if plat == "youtube" and self.tool == "search" and youtube_no_login():
                    # No login needed: every profile will do, the signed-in
                    # ones first (fewer "are you a robot" pages there).
                    first = logged_in_candidates(plat)
                    keys = {_dkey(sl.path) for sl in first}
                    slots = first + [sl for sl in slots if _dkey(sl.path) not in keys]
                elif plat in LOGIN_SITES:
                    # Logged-in profiles first (by their cookie file); the rest
                    # only if none is, where the run asks for a login itself.
                    slots = logged_in_candidates(plat) or slots
            got = PROFILES.take(self, slots)
            if got is None:
                return  # cancelled while it waited
            self.env_extra["BROWSER_PROFILE_DIR"] = str(got.path.resolve())
            if got.liker:
                # Bundled Chromium, as the liker opens it: Google Chrome would
                # re-encrypt its cookies and sign the liker out of the account.
                self.env_extra["BROWSER_CHANNEL"] = ""
            fresh = not got.liker and not profile_signed_in(got.label) and self.tool != "signin"
            self.write(f"[*] browser profile: {got.label}" + (
                " — never opened before, so it is signed out of everything. "
                "Use Search -> Sign in to a profile to log its accounts in." if fresh else ""))
        elif (self.tool == "liker" and self.cmd and "--list-only" not in self.cmd) or self.tool == "assist":
            # THE ACCOUNT LIKER TAKES ITS PROFILE FROM THE SAME POOL, so a search
            # never opens an account it is liking with, and it waits for a
            # search to finish rather than failing. like.py checks for browsers
            # outside this window itself, so only this window's jobs count here.
            path = liker_profile_path(self._cmd_arg("--profile"))
            got = PROFILES.take(self, [Slot(f"liker:{path.name}", path, True)], outside=False)
            if got is None:
                return
        if got is not None:
            self.profile = got
            if self.status == "queued":
                self.status = "starting"
                self.started = time.time()
        try:
            self._run_process()
        finally:
            if got is not None:
                PROFILES.give(got)

    def _run_process(self, retry_signed_out: bool = False) -> None:
        env = dict(os.environ)
        # LEARNED THE HARD WAY. A TikTok comment is full of emoji and a Windows
        # console is cp1252; a child that prints one dies with UnicodeEncodeError
        # halfway through its work. Telling it to speak UTF-8 costs nothing.
        env["PYTHONIOENCODING"] = "utf-8"
        env["PYTHONUNBUFFERED"] = "1"
        env.update(self.env_extra)
        creation = 0
        if platform.system() == "Windows":
            # Its own process group, so stopping this job cannot take the window
            # with it.
            creation = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        try:
            self.proc = subprocess.Popen(
                self.cmd,
                cwd=self.cwd,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                # A PIPE, NOT DEVNULL. scraper.py stops on TikTok and waits for
                # you to log in and press Enter; with no stdin that input() got
                # EOF immediately and the run died before it searched anything.
                stdin=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
                bufsize=1,
                env=env,
                creationflags=creation,
            )
        except Exception as e:  # noqa: BLE001
            self.write(f"[!] could not start: {e}")
            self.status = "failed"
            self.ended = time.time()
            return

        self.status = "running"
        self.write(f"$ {' '.join(self.cmd)}")
        self.write(f"  in {self.cwd}")
        assert self.proc.stdout is not None
        for line in self.proc.stdout:
            self.write(line.rstrip("\n"))
        self.proc.wait()
        self.exit_code = self.proc.returncode
        if (retry_signed_out and self.exit_code == SIGNED_OUT_EXIT
                and self.status != "stopping"):
            # NOT FINISHED: the profile was signed out and the job tries the
            # next one. Never a finished state in between, or the chained
            # upload watching this job would give up on it.
            self.status = "signed-out"
            return
        self.ended = time.time()
        if self.status == "stopping":
            self.status = "stopped"
        else:
            self.status = "done" if self.exit_code == 0 else "failed"
        self.write(f"[exited with code {self.exit_code}]")

    def send(self, text: str) -> bool:
        """Answer a prompt the program is waiting on. Enter is the common one."""
        if not self.proc or self.proc.poll() is not None or not self.proc.stdin:
            return False
        try:
            self.proc.stdin.write(text + "\n")
            self.proc.stdin.flush()
        except Exception:  # noqa: BLE001 - a closed pipe is an answer too
            return False
        # Echoed into the log: otherwise the only record of the run is a pause
        # that ended for no visible reason.
        self.write(f"> {text}" if text else "> (Enter)")
        return True

    def stop(self) -> bool:
        if self.status in ("queued", "starting", "signed-out") and (
                not self.proc or self.proc.poll() is not None):
            # Not running a program right now — never started, or between two
            # profiles. The thread waiting for a profile checks this.
            self.status = "stopped"
            self.ended = time.time()
            self.write("[*] cancelled before it started")
            return True
        if not self.proc or self.proc.poll() is not None:
            return False
        self.status = "stopping"
        try:
            # KILLED, NOT ASKED. A browser-driving child ignores a polite signal
            # while Playwright is mid-call, and a "stopped" job that keeps
            # clicking is worse than no stop button at all.
            self.proc.kill()
        except Exception:  # noqa: BLE001
            return False
        return True


# WHEN EACH ACCOUNT LAST WORKED, and until when it is resting — kept across
# runs, so "an account that has not been working for a while" means a while,
# not just "not in this press".
RELAY_LEDGER = LIKER_DIR / "relay" / "accounts.json"
_ledger_lock = threading.Lock()


def relay_ledger() -> dict:
    try:
        return json.loads(RELAY_LEDGER.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001 - missing or corrupt: nobody has worked
        return {}


def relay_ledger_set(name: str, **vals: float) -> None:
    with _ledger_lock:
        d = relay_ledger()
        d.setdefault(name, {}).update(vals)
        try:
            RELAY_LEDGER.parent.mkdir(parents=True, exist_ok=True)
            RELAY_LEDGER.write_text(json.dumps(d, indent=1), encoding="utf-8")
        except Exception:  # noqa: BLE001
            pass


# ACCOUNTS SWITCHED OFF FOR DROPPED LIKES: like.py counts every like TikTok
# drops per profile in relay/drops/<profile>.json and marks the profile
# "disabled" past --drop-total-limit. Read here so a run never starts them.
LIKER_DROPS_DIR = LIKER_DIR / "relay" / "drops"


def liker_disabled() -> dict[str, dict]:
    """profile name -> {"total": n, "disabled_at": ts} for every switched-off account."""
    out: dict[str, dict] = {}
    try:
        for p in LIKER_DROPS_DIR.glob("*.json"):
            try:
                d = json.loads(p.read_text(encoding="utf-8"))
            except Exception:  # noqa: BLE001
                continue
            if isinstance(d, dict) and d.get("disabled"):
                out[str(d.get("profile") or p.stem)] = d
    except OSError:
        pass
    return out


def liker_reenable(name: str) -> bool:
    """Switch an account back on and start its drop count from zero."""
    safe = __import__("re").sub(r"[^A-Za-z0-9._-]+", "_", name or "default") or "default"
    try:
        (LIKER_DROPS_DIR / f"{safe}.json").unlink()
        return True
    except OSError:
        return False


RELAY_SUMMARY_RE = __import__("re").compile(r"^\s*(\d+) liked, (\d+) failed")


class RelayTurn(Job):
    """One relay turn: an ordinary liker run that also remembers every video it
    started ([relay-video] lines), however long its log grows, and the
    "N liked, M failed" summary like.py prints when it has worked its batch."""

    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self.reached: list[str] = []
        self.summary: tuple[int, int] | None = None

    def write(self, text: str) -> None:
        if text.startswith("[relay-video] "):
            parts = text.split(" ", 2)
            if len(parts) == 3:
                self.reached.append(parts[2].strip())
        m = RELAY_SUMMARY_RE.match(text)
        if m:
            self.summary = (int(m.group(1)), int(m.group(2)))
        super().write(text)


def turn_range(s: dict) -> tuple[int, int]:
    """(smallest, largest) links per relay turn; (0, 0) when the relay is off."""
    try:
        lo = max(0, int(s.get("links_per_account", 0) or 0))
    except (TypeError, ValueError):
        lo = 0
    try:
        hi = max(0, int(s.get("links_per_account_max", 0) or 0))
    except (TypeError, ValueError):
        hi = 0
    if lo <= 0:
        return 0, 0
    return lo, max(lo, hi)


def turn_label(lo: int, hi: int) -> str:
    return f"{lo}" if hi <= lo else f"{lo}–{hi} (random)"


class LikerRelay(Job):
    """THE ACCOUNT RELAY: one list, worked through in turns by random accounts.

    The link list is fetched ONCE (like.py --list-only), so every turn works
    the same list and none of it is fetched twice or shifts between turns. It
    is cut into turns of `per` links. Each turn goes to an account picked at
    random from the ticked ones — from those that have not had a turn this
    round, so every account gets one before any gets a second. A turn is an
    ordinary account-liker job (it shows in the list and can be stopped);
    when it ends, the next turn starts on another account from the next link.

    A turn that FAILS or is STOPPED by hand does not lose its links: each
    video a turn starts is marked in its log ([relay-video]), so the links it
    never reached — and the one it was on — go back to the front of the queue
    for the next account. That account is then left out for the rest of the
    run (a failure is usually a signed-out or blocked account; a stop is you
    saying so). Stopping THIS job stops the whole relay.
    """

    # like.py's exit code for "closed: TikTok was dropping this account's likes".
    DROPPED_EXIT = 4
    # like.py's exit code for "switched off for good: too many dropped likes overall".
    DISABLED_EXIT = 5
    # A turn that failed outright rests its account this long, and this many
    # failures in one run take it out of the run.
    FAIL_REST_S = 300
    MAX_FAILS = 3

    def __init__(self, s: dict, names: list[str], per: int, at_once: int, per_max: int = 0):
        per_max = max(per, per_max)
        super().__init__("liker", f"Account liker · relay · {turn_label(per, per_max)} links a turn "
                         f"· {len(names)} account(s)", [], LIKER_DIR)
        self.s = s
        self.names = names
        self.per = per
        # Each turn's size is drawn between per and per_max (inclusive).
        self.per_max = per_max
        self.slots = min(len(names), at_once if at_once > 0 else len(names))
        self._stop = False
        self.children: list[Job] = []
        self.report = LikeReport()
        self.report_owner = True
        self._worked = 0                 # links finished by turns that have ended
        try:
            self.warm = max(0, int(s.get("warmup_likes", 0) or 0))
        except (TypeError, ValueError):
            self.warm = 0

    def stop(self) -> bool:
        if self.finished():
            return False
        self._stop = True
        self.status = "stopping"
        for c in list(self.children):
            if not c.finished():
                c.stop()
        return True

    def run(self) -> None:
        try:
            self._relay()
        except Exception as e:  # noqa: BLE001
            self.write(f"[!] relay failed: {e}")
            self.status = "failed"
        self.ended = time.time()
        if self.status == "stopping":
            self.status = "stopped"
        elif self.status not in OVER:
            self.status = "done"
        self.write(f"[relay {self.status}]")

    def _relay(self) -> None:
        self.status = "running"
        # ── 1. the list, once ────────────────────────────────────────────
        tmp = LIKER_DIR / "relay"
        tmp.mkdir(exist_ok=True)
        list_file = tmp / f"{self.id}-list.json"
        _, cmd, cwd = build_liker_for(self.s, self.names[0], self.names)
        cmd = cmd + ["--list-only", str(list_file)]
        self.write("[*] fetching the link list once for every account")
        lister = RUNNER.start("liker", "Account liker · relay · fetching the list",
                              cmd, cwd)
        self.children.append(lister)
        while not lister.finished():
            time.sleep(1)
        if self._stop:
            return
        if lister.status != "done" or not list_file.exists():
            raise RuntimeError("could not fetch the link list — see the list job's log")
        data = json.loads(list_file.read_text(encoding="utf-8"))
        links: list[str] = list(data.get("links") or [])
        products: list[str] = list(data.get("products") or [])
        if not links:
            self.write("[*] the selection has no links")
            return
        # THE QUEUES. Own copy: every account gets its own queue of the whole
        # list, so every account likes every link, and an account's next turn
        # starts where its last one stopped (the first from the beginning).
        # Shared: one queue that every name points at, so each link is worked
        # by one account — the same code serves both.
        own = bool(self.s.get("relay_own_copy", True))
        if own:
            queues: dict[str, deque[str]] = {n: deque(links) for n in self.names}
        else:
            shared: deque[str] = deque(links)
            queues = {n: shared for n in self.names}

        def pending() -> bool:
            return any(queues[n] for n in self.names if n not in dropped)

        total_links = len(links) * (len(self.names) if own else 1)

        def update_progress() -> None:
            live = sum(int((j.progress or {}).get("done", 0)) for j, _ in running.values())
            ok_n, bad_n = self.report.totals()
            self.progress = {"done": min(total_links, self._worked + live),
                             "total": total_links, "ok": ok_n, "failed": bad_n}

        self.write(f"[*] {len(links)} link(s), {turn_label(self.per, self.per_max)} a turn, "
                   f"{self.slots} account(s) at once, accounts picked at random"
                   + (f"; EACH of the {len(self.names)} account(s) works its own copy of all "
                      f"{len(links)} link(s)" if own else "; each link worked by one account"))
        if self.warm > 0:
            self.write(f"[*] warm-up first: every account likes {self.warm} comment(s), "
                       f"{self.slots} at a time, before the ordinary turns begin")

        # ── 2. turns ─────────────────────────────────────────────────────
        unused: list[str] = []          # accounts without a turn this round
        dropped: set[str] = set()       # stopped by hand, or failed too often
        # A turn that FAILED (crashed, not signed in) rests its account briefly
        # and it rejoins; only RELAY_MAX_FAILS of those in one run drop it.
        fails: dict[str, int] = {}
        cool: dict[str, float] = {}
        running: dict[str, tuple[RelayTurn, list[str]]] = {}   # account -> (job, its links)
        turn = 0

        rest_s = max(0, int(self.s.get("rest_minutes", 60) or 0)) * 60
        replace_pending = 0             # dropped accounts still to be replaced
        waiting_said = False

        def resting(n: str) -> bool:
            return (float(relay_ledger().get(n, {}).get("rest_until", 0)) > time.time()
                    or cool.get(n, 0) > time.time())

        def idle_now() -> list[str]:
            # Only an account with links left in its queue can take a turn.
            return [n for n in self.names
                    if n not in running and n not in dropped and not resting(n) and queues[n]]

        warmed: set[str] = set()        # accounts that have done their warm-up
        warm_jobs: set[str] = set()     # ids of the warm-up turns

        def cold() -> list[str]:
            """Accounts still owed a warm-up that could do it (not dropped, not
            resting, links left) — while there are any, no ordinary turn starts."""
            if self.warm <= 0:
                return []
            return [n for n in self.names if n not in warmed and n not in dropped
                    and not resting(n) and queues[n]]

        def pick(replacement: bool = False) -> str | None:
            nonlocal unused
            idle = idle_now()
            if not idle:
                return None
            waiting_warm = cold()
            if waiting_warm:
                # WARM-UP FIRST: only an account still owed one may start, and
                # when those are all busy, nobody else starts meanwhile.
                ready = [n for n in waiting_warm if n in idle]
                if not ready:
                    return None
                name = random.choice(ready)
                if name in unused:
                    unused.remove(name)
                return name
            if replacement:
                # THE ONE THAT HAS NOT WORKED FOR LONGEST (never = longest).
                led = relay_ledger()
                name = min(idle, key=lambda n: float(led.get(n, {}).get("last", 0)))
                if name in unused:
                    unused.remove(name)
                return name
            fresh = [n for n in unused if n in idle]
            if not fresh:
                # New round: everyone idle is eligible again.
                unused = [n for n in self.names if n not in dropped and not resting(n) and queues[n]]
                fresh = [n for n in unused if n in idle] or idle
            name = random.choice(fresh)
            if name in unused:
                unused.remove(name)
            return name


        while (pending() or running) and not self._stop:
            # Collect finished turns.
            for name, (job, mine) in list(running.items()):
                if not job.finished():
                    continue
                del running[name]
                relay_ledger_set(name, last=time.time())
                if job.id in warm_jobs and job.summary is not None and job.status != "stopped" \
                        and job.exit_code not in (self.DROPPED_EXIT, self.DISABLED_EXIT):
                    # A WARM-UP that got its likes (or ran out of links): the
                    # links it never reached — and the one it was on — go back to
                    # the front of its queue for its ordinary turns.
                    seen = set(job.reached)
                    on = job.reached[-1] if job.reached else None
                    back = [u for u in mine if u not in seen or u == on]
                    for u in reversed(back):
                        queues[name].appendleft(u)
                    self._worked += len(mine) - len(back)
                    warmed.add(name)
                    left = len(cold())
                    self.write(f"[*] {name} warmed up ({job.summary[0]} liked, {job.summary[1]} failed)"
                               + (f"; {left} account(s) still to warm up" if left else
                                  f"; every account has warmed up — ordinary turns of "
                                  f"{turn_label(self.per, self.per_max)} links from here"))
                    continue
                # Links this turn got through: all of them when it worked its
                # batch, else the videos it finished before it stopped.
                if job.status == "done" or job.summary is not None:
                    self._worked += len(mine)
                else:
                    self._worked += max(0, len(job.reached) - 1)
                if job.status == "done":
                    continue
                # WORKED ITS WHOLE BATCH, SOME LIKES DID NOT LAND. like.py exits 1
                # when any single like failed, and that used to count as a failed
                # turn — the account sat out the rest of the run after one missed
                # heart, and the relay dwindled to the few accounts that never
                # missed. A turn that printed its summary finished its links: the
                # account goes straight back into the rotation.
                if (job.status != "stopped" and job.summary is not None
                        and job.exit_code not in (None, self.DROPPED_EXIT, self.DISABLED_EXIT)):
                    ok_n, bad_n = job.summary
                    self.write(f"[*] {name} worked its {len(mine)} link(s) ({ok_n} liked, "
                               f"{bad_n} failed) — back in the rotation")
                    continue
                # Failed, stopped or closed for drops: give back what it never finished.
                seen = set(job.reached)
                on = job.reached[-1] if job.reached else None
                back = [u for u in mine if u not in seen or u == on]
                # Back to the front of ITS OWN queue (own copy: it resumes there
                # on its next turn; shared: the next account takes them).
                for u in reversed(back):
                    queues[name].appendleft(u)
                if job.exit_code == self.DISABLED_EXIT and job.status != "stopped":
                    # TOO MANY DROPPED LIKES OVERALL: this account is switched off
                    # for good (until re-enabled). It leaves this run for good, and
                    # another account takes its place.
                    dropped.add(name)
                    replace_pending += 1
                    self.report.note(f"{name}: TikTok dropped too many of its likes — switched off")
                    self.write(f"[!] {name}: TikTok has dropped more than {self.s.get('drop_total_limit')} of its "
                               f"likes in all — switched OFF, not used again until re-enabled; "
                               + (f"{len(queues[name])} link(s) of its copy are not worked" if own else
                                  f"{len(back)} of its {len(mine)} link(s) go to the next account"))
                    continue
                if job.exit_code == self.DROPPED_EXIT and job.status != "stopped":
                    # TikTok is dropping its likes: rest it, and put the account
                    # that has been resting longest in its place.
                    relay_ledger_set(name, rest_until=time.time() + rest_s)
                    self.report.resting[name] = time.time() + rest_s
                    self.report.note(f"{name}: TikTok stopped keeping its likes — paused, "
                                     f"tries again at {time.strftime('%H:%M', time.localtime(time.time() + rest_s))}")
                    replace_pending += 1
                    self.write(f"[!] {name}: TikTok kept dropping its likes — closed, "
                               f"resting {rest_s // 60} min; "
                               + (f"it picks up its copy again from where it stopped after the rest "
                                  f"({len(queues[name])} link(s) left in it)" if own else
                                  f"{len(back)} of its {len(mine)} link(s) go to the account that has rested longest"))
                    continue
                if job.status == "stopped":
                    self.report.note(f"{name}: stopped by hand")
                    dropped.add(name)
                    self.write(f"[!] {name} was stopped and sits out the rest of this run; "
                               + (f"{len(queues[name])} link(s) of its copy are not worked" if own else
                                  f"{len(back)} of its {len(mine)} link(s) go to the next account"))
                    continue
                fails[name] = fails.get(name, 0) + 1
                if fails[name] >= self.MAX_FAILS:
                    dropped.add(name)
                    self.write(f"[!] {name} failed (exit {job.exit_code}) for the {fails[name]}th time "
                               f"and sits out the rest of this run; "
                               + (f"{len(queues[name])} link(s) of its copy are not worked" if own else
                                  f"{len(back)} link(s) go to the next account"))
                    continue
                cool[name] = time.time() + self.FAIL_REST_S
                self.write(f"[!] {name} failed (exit {job.exit_code}); "
                           + (f"it resumes its copy where it stopped" if own else
                              f"{len(back)} of its {len(mine)} link(s) go to the next account")
                           + f", and {name} rests "
                           f"{self.FAIL_REST_S // 60} min before its next turn "
                           f"(failure {fails[name]} of {self.MAX_FAILS} allowed)")
            if self._stop:
                break
            # Start turns while there are links, free slots and idle accounts.
            while pending() and len(running) < self.slots:
                name = pick(replacement=replace_pending > 0)
                if name is None:
                    break
                if replace_pending > 0:
                    replace_pending -= 1
                    self.write(f"[*] {name} replaces the closed account "
                               "(it has not worked for the longest)")
                warming = self.warm > 0 and name not in warmed
                # A warm-up takes the largest turn's worth of links, so it can
                # find its likes, and stops at that many likes (--limit).
                size = self.per_max if warming else random.randint(self.per, self.per_max)
                q = queues[name]
                mine = [q.popleft() for _ in range(min(size, len(q)))]
                turn += 1
                if warming:
                    self.write(f"[*] turn {turn}: {name} WARMS UP — likes {self.warm} comment(s), "
                               "then hands over")
                elif self.per_max > self.per:
                    self.write(f"[*] turn {turn}: {name} gets {len(mine)} link(s) "
                               f"(drawn from {self.per}–{self.per_max})")
                f = tmp / f"{self.id}-turn{turn}-{name}.txt"
                f.write_text("\n".join(mine) + "\n", encoding="utf-8")
                title, tcmd, tcwd = build_liker_for(
                    dict(self.s, limit=self.warm) if warming else self.s, name, self.names,
                    relay_links=f, relay_products=products)
                job = RelayTurn("liker", f"{title} · turn {turn}"
                                + (f" · warm-up ({self.warm} likes)" if warming else ""), tcmd, tcwd)
                if warming:
                    warm_jobs.add(job.id)
                job.report = self.report
                job.account = name
                job = RUNNER.launch(job)
                self.children.append(job)
                running[name] = (job, mine)
                done_n = len(links) - len(queues[name])
                self.write(f"[*] turn {turn}: {name} takes {len(mine)} link(s); "
                           + (f"its copy: {done_n}/{len(links)} handed out, {len(queues[name])} left"
                              if own else f"{len(queues[name])} left after it"))
            if not running and len(dropped) >= len(self.names) and any(queues[n] for n in self.names):
                self.write("[!] every account dropped out; links left not worked")
                self.status = "failed"
                return
            if pending() and not running and not idle_now():
                # Everyone left is resting: wait for the first to be rested.
                if not waiting_said:
                    led = relay_ledger()
                    soon = min((max(float(led.get(n, {}).get("rest_until", 0)), cool.get(n, 0))
                                for n in self.names if n not in dropped), default=0)
                    self.write(f"[*] every account is resting; carrying on at "
                               f"{time.strftime('%H:%M', time.localtime(soon))}")
                    waiting_said = True
            else:
                waiting_said = False
            update_progress()
            time.sleep(1)
        update_progress()
        if not self._stop:
            if own:
                full = [n for n in self.names if n not in dropped]
                self.write(f"[*] {len(full)} account(s) each worked all {len(links)} link(s)"
                           + (f"; {len(dropped)} dropped out before finishing their copy" if dropped else ""))
            else:
                self.write(f"[*] all {len(links)} link(s) handed out and worked")


class Runner:
    """Every job this window has started, running or finished."""

    def __init__(self) -> None:
        self.jobs: dict[str, Job] = {}
        self.order: list[str] = []
        self.lock = threading.Lock()

    def start(self, tool: str, title: str, cmd: list[str], cwd: Path) -> Job:
        return self.launch(Job(tool, title, cmd, cwd))

    def launch(self, job: Job) -> Job:
        """List an already-built job and start it (the relay's own kinds)."""
        with self.lock:
            self.jobs[job.id] = job
            self.order.append(job.id)
        threading.Thread(target=job.run, daemon=True).start()
        return job

    def start_limited(self, tool: str, built: list[tuple[str, list[str], Path]],
                      at_once: int) -> list[Job]:
        """Start these runs, at most `at_once` of them at a time.

        The first `at_once` start now. The rest are listed as QUEUED straight
        away — so the window shows the whole batch and any of them can be
        cancelled with Stop — and each one starts the moment a running one in
        this batch finishes. `at_once` of 0 (or at least the batch size) starts
        everything together, which is how it worked before there was a limit.
        """
        if at_once <= 0 or at_once >= len(built):
            return [self.start(tool, t, c, d) for t, c, d in built]
        running = [self.start(tool, t, c, d) for t, c, d in built[:at_once]]
        waiting: list[Job] = []
        for t, c, d in built[at_once:]:
            job = Job(tool, t, c, d)
            job.status = "queued"
            job.write(f"[*] waiting for a free slot — {at_once} account(s) run at once; "
                      "this one starts when one of them finishes")
            with self.lock:
                self.jobs[job.id] = job
                self.order.append(job.id)
            waiting.append(job)

        def feed() -> None:
            active = list(running)
            for job in waiting:
                # A slot is free when a job of this batch has ended, however it
                # ended — done, failed or stopped by hand.
                while sum(1 for j in active if not j.finished()) >= at_once:
                    time.sleep(1)
                if job.status == "stopped":
                    continue  # cancelled while it waited
                job.status = "starting"
                job.started = time.time()
                job.write("[*] a slot is free — starting")
                threading.Thread(target=job.run, daemon=True).start()
                active.append(job)

        threading.Thread(target=feed, daemon=True).start()
        return running + waiting

    def get(self, job_id: str) -> Job | None:
        return self.jobs.get(job_id)

    def listing(self) -> list[dict]:
        with self.lock:
            ids = list(self.order)
        out = []
        for i in ids:
            j = self.jobs[i]
            out.append({
                "id": j.id, "tool": j.tool, "title": j.title, "status": j.status,
                "exit": j.exit_code, "seq": j.seq,
                "started": j.started, "ended": j.ended,
                "cmd": " ".join(j.cmd),
                "can_type": bool(j.proc and j.proc.poll() is None and j.proc.stdin),
                "progress": j.progress,
                "report": j.report.as_dict() if (j.report is not None and j.report_owner) else None,
            })
        return out

    def running(self) -> int:
        """Jobs that have not finished — including the ones waiting their turn."""
        return sum(1 for j in self.jobs.values() if not j.finished())

    def stop_all(self) -> int:
        return sum(1 for j in self.jobs.values() if j.stop())


RUNNER = Runner()


# ── building the commands ───────────────────────────────────────────────────
# Each builder mirrors one program's documented flags. They are the only place
# that knows how to invoke anything, so a flag that changes upstream is changed
# here once.
def _py(script: Path) -> list[str]:
    return [sys.executable, "-u", str(script)]


PLATFORMS = ("tiktok", "youtube", "instagram", "reddit")


def chosen_platforms(s: dict) -> list[str]:
    """The platforms ticked, in a fixed order and with nothing invented."""
    picked = s.get("platforms")
    if isinstance(picked, str):          # a settings file from before the list
        picked = [picked]
    picked = [p for p in (picked or []) if p in PLATFORMS]
    return [p for p in PLATFORMS if p in picked]


def search_runs(s: dict) -> list[tuple[str, str]]:
    """Every (platform, content) this search should run, in order.

    YOUTUBE'S "ALL" IS ONE RUN OF THREE TABS: scraper.py --content sequence
    reads each phrase on the All tab (Shorts and videos mixed, as YouTube ranks
    them), then the Shorts tab, then the Videos tab — in ONE browser profile,
    so it takes one profile instead of two and a link found on an earlier tab is
    not saved twice.
    """
    runs: list[tuple[str, str]] = []
    for platform in chosen_platforms(s):
        if platform != "youtube":
            runs.append((platform, ""))
            continue
        want = str(s.get("content") or "all").strip().lower()
        if want in ("", "all"):
            runs.append(("youtube", "sequence"))
        else:
            runs.append(("youtube", want))
    return runs


def genre_of(s: dict) -> str:
    """The genre this search is for, falling back to the first one."""
    g = str(s.get("genre", "")).strip().lower()
    return g if g in GENRES else GENRES[0]


def search_genres(s: dict) -> list[str]:
    """The genres one Start searches: the ones ticked under "Run these genres
    together", in the dashboard's order, or just the selected genre."""
    picked = s.get("run_genres")
    if isinstance(picked, str):
        picked = [picked]
    picked = {str(g).strip().lower() for g in (picked or [])}
    chosen = [g for g in GENRES if g in picked]
    return chosen or [genre_of(s)]


def search_plan(s: dict) -> list[tuple[dict, str, str]]:
    """Every run one Start makes: (settings for that genre, platform, tab).

    Each genre is its own set of runs, with the genre fixed in its settings — so
    its phrases, its output file name and its upload pool are that genre's.
    """
    plan = []
    for g in search_genres(s):
        sg = {**s, "genre": g}
        for pl, ct in search_runs(sg):
            plan.append((sg, pl, ct))
    return plan


def queries_for(s: dict) -> list[str]:
    """The search phrases for the chosen genre, one per line.

    Falls back to the old flat `queries` so a settings file from before genres
    keeps working, and so does a window that has not been reloaded.
    """
    by_genre = s.get("queries_by_genre")
    raw = ""
    if isinstance(by_genre, dict):
        raw = str(by_genre.get(genre_of(s), "") or "")
    # The flat `queries` is NOT a second store — it is not in DEFAULTS, so it is
    # never saved and never shown. It is read here only for a caller that hands
    # one over directly, and for the pre-genre settings file that load_settings
    # migrates. If it were in DEFAULTS it would shadow this: a non-empty default
    # per-genre set would mean a caller's own phrases were ignored in silence.
    if not raw.strip():
        raw = str(s.get("queries", "") or "")
    return [q.strip() for q in raw.splitlines() if q.strip()]


def output_for(s: dict, platform: str, content: str, many: bool) -> str:
    """Where one run should write, when a name was given.

    TWO SCRAPERS MUST NOT SHARE A FILE. A name given for a search that is more
    than one run gets the run put into it — the platform, and the tab as well
    where YouTube is being read twice. One run keeps the name as typed.
    """
    name = str(s.get("output", "")).strip()
    if not name or not many:
        return name
    path = Path(name)
    # The genre is in the tag too: the same platform searched for two genres
    # would otherwise write the same file twice and the second would overwrite
    # the first, which looks like a scrape that found nothing.
    tag = f"{genre_of(s)}_{platform}" if not content else f"{genre_of(s)}_{platform}_{content}"
    return str(path.with_name(f"{path.stem}_{tag}{path.suffix or '.csv'}"))


def search_terms(s: dict, platform: str) -> tuple[list[str], list[str]]:
    """What one run searches for: (phrases, product names).

    REDDIT: the first REDDIT_KEYWORDS phrases only, then the genre's product
    names. A product-name search keeps only posts that mention the name
    exactly (scraper.py --exact-mention); one that finds none moves on.
    """
    queries = queries_for(s)
    if not queries:
        raise ValueError(
            f"Give at least one search phrase for {GENRE_LABELS.get(genre_of(s), genre_of(s))}."
        )
    products: list[str] = []
    if platform == "reddit":
        queries = queries[:REDDIT_KEYWORDS]
        refresh_genres()
        products = [p for p in GENRE_PRODUCTS.get(genre_of(s), [])
                    if p.lower() not in {q.lower() for q in queries}]
    return queries, products


def build_search_for(s: dict, platform: str, content: str = "",
                     many: bool = False, skip=(), part: int = 0
                     ) -> tuple[str, list[str], Path]:
    """One run: one platform, and for YouTube one tab.

    `skip`: phrases a 24-hour session has already finished (search_session),
    left out of this run. `part`: this run's number in that session, added to a
    typed output name so a resumed run does not overwrite the earlier file.
    """
    queries, products = search_terms(s, platform)
    total = len(queries) + len(products)
    gone = {str(p).casefold() for p in skip}
    if gone:
        queries = [q for q in queries if q.casefold() not in gone]
        products = [p for p in products if p.casefold() not in gone]
        if not queries and not products:
            raise ValueError("Every phrase of this search session is done already.")
    cmd = _py(SCRIPTS["search"]) + ["--platform", platform]
    # Start searching at once: no "log in, then press Enter" stop on TikTok or
    # Instagram. The Chrome profile keeps the logins; Instagram waits by itself
    # only if it finds itself signed out.
    cmd += ["--no-login-wait"]
    # SAVE BANDWIDTH (on unless unticked): no pictures, videos, fonts or ad
    # trackers are downloaded — the search reads only the page's markup.
    if s.get("save_bandwidth") is False:
        cmd += ["--full-load"]
    if not queries:
        # Only product names left (Reddit): --query needs something first.
        queries, products = products, products
    cmd += ["--query"] + queries + [p for p in products if p not in queries]
    if products:
        cmd += ["--exact-mention"] + products
    if int(s.get("min", 0)) > 0:
        cmd += ["--min", str(int(s["min"]))]
    if int(s.get("max", 0)) > 0:
        cmd += ["--max", str(int(s["max"]))]
    # --content is YouTube's alone, and it is always sent for YouTube: it is what
    # makes the scraper click a tab instead of reading the mixed page.
    if platform == "youtube" and content:
        cmd += ["--content", content]
    out = output_for(s, platform, content, many)
    if out and part > 1:
        p_ = Path(out)
        out = str(p_.with_name(f"{p_.stem}_part{part}{p_.suffix or '.csv'}"))
    if out:
        cmd += ["--output", out]
    what = f"{platform} {content}".strip()
    n_q = len([q for q in queries if q not in products])
    title = f"Search · {genre_of(s)} · {what} · {n_q} phrase(s)"
    if platform == "reddit":
        title += f" + {len(products)} product name(s)" if products else " (product names unknown — dashboard not reached)"
    if gone:
        title += f" · resuming, {len(queries) + len([p for p in products if p not in queries])} of {total} left"
    return title, cmd, SCRAPER_DIR


def build_search(s: dict) -> tuple[str, list[str], Path]:
    """The first run, for callers that want a single command. Starting a search
    builds one per entry in search_runs()."""
    runs = search_runs(s)
    if not runs:
        raise ValueError("Tick at least one platform.")
    platform, content = runs[0]
    return build_search_for(s, platform, content, many=len(runs) > 1)


# ── 24-hour search sessions ────────────────────────────────────────────────
#
# One per genre + platform (+ YouTube tab). It remembers which phrases are
# done and which CSV files its runs wrote, so a Start within 24 hours of its
# first run searches only what is left, and the last run uploads the MERGED
# set of every run (search_session_close).
SEARCH_SESSIONS_FILE = HERE / "search_sessions.json"
SESSION_HOURS = 24
_sessions_lock = threading.Lock()


def session_key(genre: str, platform: str, content: str = "") -> str:
    return f"{genre}|{platform}|{content or ''}"


def _read_sessions() -> dict:
    try:
        d = json.loads(SEARCH_SESSIONS_FILE.read_text(encoding="utf-8"))
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def _write_sessions(d: dict) -> None:
    try:
        SEARCH_SESSIONS_FILE.write_text(json.dumps(d, indent=2), encoding="utf-8")
    except OSError:
        pass


def _session_live(sess, now: float | None = None) -> bool:
    """Open and younger than SESSION_HOURS."""
    if not isinstance(sess, dict) or sess.get("completed_at"):
        return False
    now = time.time() if now is None else now
    return now - float(sess.get("started", 0) or 0) < SESSION_HOURS * 3600


def session_done_for(s: dict, platform: str, content: str = "") -> list[str]:
    """The phrases an open session has finished — read only (the preview)."""
    if not s.get("resume_24h", True):
        return []
    with _sessions_lock:
        sess = _read_sessions().get(session_key(genre_of(s), platform, content))
    if not _session_live(sess):
        return []
    try:
        q, pr = search_terms(s, platform)
    except ValueError:
        return []
    done = {str(p).casefold() for p in sess.get("done", [])}
    mine = [p for p in q + pr if p.casefold() in done]
    # Every phrase done: the next Start is a new session, not an empty run.
    return [] if len(mine) >= len(set(x.casefold() for x in q + pr)) else mine


def search_session_open(s: dict, platform: str, content: str = "",
                        job_running=None) -> dict:
    """The session a Start runs in: the open one, or a new one.

    Returns {"key", "skip", "part", "resumed", "started"}. `job_running(id)`
    says whether a job id is still going — a second Start of the same search
    while the first is running would search the same leftovers twice.
    """
    key = session_key(genre_of(s), platform, content)
    q, pr = search_terms(s, platform)
    phrases = list(dict.fromkeys(q + pr))
    now = time.time()
    with _sessions_lock:
        d = _read_sessions()
        sess = d.get(key)
        if not s.get("resume_24h", True):
            sess = None
        if _session_live(sess, now):
            if job_running and sess.get("job") and job_running(sess["job"]):
                raise ValueError(
                    f"This search ({key.replace('|', ' · ').strip(' ·')}) is still running — "
                    "stop it first, or wait for it.")
            done = {str(p).casefold() for p in sess.get("done", [])}
            left = [p for p in phrases if p.casefold() not in done]
            if left:
                sess["phrases"] = phrases
                sess["runs"] = int(sess.get("runs", 1) or 1) + 1
                d[key] = sess
                _write_sessions(d)
                skip = [p for p in phrases if p.casefold() in done]
                return {"key": key, "skip": skip, "part": sess["runs"],
                        "resumed": True, "started": sess["started"]}
        sess = {"genre": genre_of(s), "platform": platform, "content": content or "",
                "started": now, "phrases": phrases, "done": [], "files": [], "runs": 1}
        if s.get("resume_24h", True):
            d[key] = sess
        else:
            d.pop(key, None)
        _write_sessions(d)
        return {"key": key, "skip": [], "part": 1, "resumed": False, "started": now}


def _session_update(key: str, fn) -> dict | None:
    with _sessions_lock:
        d = _read_sessions()
        sess = d.get(key)
        if not isinstance(sess, dict):
            return None
        fn(sess)
        d[key] = sess
        _write_sessions(d)
        return dict(sess)


def session_mark_done(key: str, phrases) -> None:
    def f(sess):
        have = list(sess.get("done", []))
        low = {p.casefold() for p in have}
        for p in phrases:
            if p and p.casefold() not in low:
                have.append(p)
                low.add(p.casefold())
        sess["done"] = have
    _session_update(key, f)


def session_add_file(key: str, path: str, job_id: str = "") -> None:
    def f(sess):
        files = list(sess.get("files", []))
        if path and path not in files:
            files.append(path)
        sess["files"] = files
        if job_id:
            sess["job"] = job_id
    _session_update(key, f)


def session_left(key: str) -> tuple[list[str], dict | None]:
    with _sessions_lock:
        sess = _read_sessions().get(key)
    if not isinstance(sess, dict):
        return [], None
    done = {str(p).casefold() for p in sess.get("done", [])}
    return [p for p in sess.get("phrases", []) if p.casefold() not in done], sess


def merge_session_csvs(files: list[str], dest: Path) -> int:
    """Every run's CSV in one file, one row per URL (the first run's row wins:
    it is the earlier phrase's rank). Returns the rows written."""
    import csv as _csv
    fields: list[str] = []
    rows: list[dict] = []
    seen: set[str] = set()
    for fp in files:
        try:
            with open(fp, encoding="utf-8", errors="ignore", newline="") as f:
                rd = _csv.DictReader(f)
                for name in rd.fieldnames or []:
                    if name not in fields:
                        fields.append(name)
                for r in rd:
                    url = (r.get("url") or "").strip()
                    if not url or url in seen:
                        continue
                    seen.add(url)
                    rows.append(r)
        except OSError:
            continue
    if not fields:
        fields = ["search_query", "search_rank", "url", "like_count",
                  "posted_date", "title", "scraped_at"]
    dest.parent.mkdir(parents=True, exist_ok=True)
    with open(dest, "w", encoding="utf-8", newline="") as f:
        w = _csv.DictWriter(f, fieldnames=fields, extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)
    return len(rows)


def search_sessions_listing() -> list[dict]:
    """The open sessions, for the window."""
    now = time.time()
    with _sessions_lock:
        d = _read_sessions()
    out = []
    for key, sess in d.items():
        if not _session_live(sess, now):
            continue
        phrases = sess.get("phrases", [])
        done = {str(p).casefold() for p in sess.get("done", [])}
        n_done = len([p for p in phrases if p.casefold() in done])
        out.append({
            "key": key, "genre": sess.get("genre", ""), "platform": sess.get("platform", ""),
            "content": sess.get("content", ""), "started": sess.get("started", 0),
            "hours_left": round(max(0.0, SESSION_HOURS - (now - float(sess.get("started", 0))) / 3600), 1),
            "done": n_done, "total": len(phrases), "runs": sess.get("runs", 1),
            "files": len(sess.get("files", [])),
        })
    out.sort(key=lambda x: x["key"])
    return out


def forget_search_sessions(key: str = "") -> int:
    with _sessions_lock:
        d = _read_sessions()
        n = len(d) if not key else int(key in d)
        if key:
            d.pop(key, None)
        else:
            d = {}
        _write_sessions(d)
    return n


def build_upload(s: dict) -> tuple[str, list[str], Path]:
    cmd = _py(SCRIPTS["upload"])
    csv = str(s.get("csv", "")).strip()
    if csv:
        cmd += [csv]
    else:
        # No file named: upload.py's own default is the newest CSV, which is what
        # a search that has just finished produced.
        plat = str(s.get("platform", ""))
        if plat in ("tiktok", "youtube"):
            cmd += [f"--{plat}"]
    if s.get("upload_mode") == "append":
        cmd += ["--append"]
    # WHICH POOL. Without it every scrape lands in the humanizer pool, which is
    # upload.py's default and is right for exactly one of the three genres.
    genre = str(s.get("genre", "")).strip().lower()
    if genre in GENRES:
        cmd += ["--genre", genre]
    mode = "append to" if s.get("upload_mode") == "append" else "replace"
    label = GENRE_LABELS.get(genre, genre) if genre in GENRES else "the pool"
    return f"Upload · {mode} · {label}", cmd, DASH_DIR


def build_harvest(s: dict) -> tuple[str, list[str], Path]:
    cmd = _py(SCRIPTS["harvest"]) + ["--limit", str(int(s.get("limit", 50)))]
    # WHICH POOL. Blank is every genre - the behaviour before genres - and
    # anything unrecognised is dropped rather than passed on, because the
    # harvester rejects an unknown value and would fail the whole run.
    genre = str(s.get("genre", "")).strip().lower()
    if genre in GENRES:
        cmd += ["--genre", genre]
    accounts = str(s.get("accounts", "")).strip()
    if accounts:
        cmd += ["--accounts", accounts]
    # ACTIVE % — only meaningful for the dashboard's ranking; an accounts file
    # is used as written. Out-of-range or swapped values are made sane here so
    # the harvester never refuses the run over them.
    rank_note = ""
    if not accounts:
        def pct(v, d):
            try:
                return max(0.0, min(100.0, float(v)))
            except (TypeError, ValueError):
                return d
        lo, hi = pct(s.get("active_min", 0), 0.0), pct(s.get("active_max", 100), 100.0)
        if lo > hi:
            lo, hi = hi, lo
        if s.get("rank_by") == "active":
            cmd += ["--rank-by", "active"]
            rank_note = " · by active %"
        if lo > 0 or hi < 100:
            cmd += ["--active-min", f"{lo:g}", "--active-max", f"{hi:g}"]
            rank_note += f" · active {lo:g}-{hi:g}%"
    # No --headed: scrape_channels.py has no such flag and refuses the run over
    # it, and it never needed one — its browser is always on screen.
    if s.get("dry_run"):
        cmd += ["--dry-run"]
    if not s.get("upload", True):
        cmd += ["--no-upload"]
    where = "dry run" if s.get("dry_run") else ("staged for review" if s.get("upload", True) else "saved locally")
    # The genre is in the title for the same reason it is in the search job's:
    # two harvests can be running at once and the record list is how they are
    # told apart.
    which = GENRE_LABELS.get(genre, genre) if genre in GENRES else "all genres"
    return (
        f"Instagram channels · {which} · {int(s.get('limit', 50))}{rank_note} · {where}",
        cmd,
        SCRAPER_DIR,
    )


def hearts_places(s: dict) -> list[str]:
    """Where this press should run: 'pc', 'phone', or both in that order."""
    places = []
    if s.get("on_pc"):
        places.append("pc")
    if s.get("on_phone"):
        places.append("phone")
    return places


def hearts_tag(s: dict, place: str, many: bool, share: bool) -> str:
    """The record name for one run.

    Sharing means ONE record and one claims file — that is what makes two runs
    one piece of work. Not sharing means two, and they must not be the same file
    or each would skip the links the other finished and call the list done.
    """
    tag = str(s.get("tag", "")).strip()
    if not many:
        return tag
    if share:
        return tag or "team"
    return f"{tag}-{place}" if tag else place


def build_hearts_for(s: dict, place: str = "", many: bool = False) -> tuple[str, list[str], Path]:
    """One run, in one place."""
    place = place or (hearts_places(s) or ["pc"])[0]
    share = bool(s.get("share")) and many
    one = dict(s)
    one["tag"] = hearts_tag(s, place, many, share)
    one["share"] = share
    # The phone is the only thing --cdp means; a PC run must never carry it, or
    # both runs would drive the same phone.
    if place == "phone":
        one["cdp"] = str(s.get("cdp", "")).strip() or "http://127.0.0.1:9222"
    else:
        one["cdp"] = ""
    return _build_hearts_one(one)


def build_hearts(s: dict) -> tuple[str, list[str], Path]:
    """The first place, for callers that want a single command."""
    places = hearts_places(s)
    if not places:
        raise ValueError("Tick somewhere to run: this PC, the phone, or both.")
    return build_hearts_for(s, places[0], many=len(places) > 1)


def _build_hearts_one(s: dict) -> tuple[str, list[str], Path]:
    cmd = _py(SCRIPTS["hearts"]) + ["--service", str(s.get("service", "zefoy"))]
    if s.get("source") == "csv":
        csv = str(s.get("csv", "")).strip()
        if not csv:
            raise ValueError("Choose a CSV, or take the links from the dashboard.")
        cmd += ["--csv", csv]
    else:
        cmd += ["--from-dashboard",
                "--cluster-by", str(s.get("cluster_by", "rank")),
                "--clusters", str(s.get("clusters", "all")).strip() or "all",
                "--platform", str(s.get("platform", "tiktok"))]
        if str(s.get("category", "")).strip():
            cmd += ["--category", str(s["category"]).strip()]
        # WHICH POOL. Blank is every genre - the behaviour before genres - and
        # anything else aims the run at one product's videos, which is the only
        # way the keyword set can be one product's.
        if str(s.get("genre", "")).strip() in GENRES:
            cmd += ["--genre", str(s["genre"]).strip()]
        if int(s.get("max_links", 0)) > 0:
            cmd += ["--max-links", str(int(s["max_links"]))]
    if str(s.get("keyword", "")).strip():
        cmd += ["--keyword", str(s["keyword"]).strip()]
    if s.get("to_top"):
        cmd += ["--to-top", "--margin", str(int(s.get("margin", 3))),
                "--rounds", str(int(s.get("rounds", 4))),
                "--watch", str(s.get("watch", 45)),
                # The floor: the least a comment may carry as a share of the
                # VIDEO's likes, worked even when it already leads. Always sent,
                # because 0 is a real choice here — it means leading is enough.
                "--floor", str(s.get("floor", 0.25))]
    if int(s.get("workers", 1)) > 1:
        cmd += ["--workers", str(int(s["workers"]))]
    if s.get("service") in ("freer", "both"):
        cmd += ["--delay", str(s.get("delay", 30))]
    cmd += ["--loop", "--loop-delay", str(s.get("loop_delay", 60))] if s.get("loop") else ["--no-loop"]
    if s.get("fresh"):
        cmd += ["--fresh"]
    elif s.get("resume"):
        cmd += ["--resume"]
    if str(s.get("tag", "")).strip():
        cmd += ["--tag", str(s["tag"]).strip()]
    # Sharing is what makes two runs one piece of work: same source, same tag,
    # and a link claimed by one is skipped by the other. Without it two runs on
    # the same list simply both do all of it.
    if s.get("share"):
        cmd += ["--share"]
    if str(s.get("cdp", "")).strip():
        cmd += ["--cdp", str(s["cdp"]).strip(), "--recover", str(int(s.get("recover", 5)))]
    if s.get("record", True):
        cmd += ["--record"]
    cmd += ["--ad-mode", "auto" if s.get("ads_auto") else "manual"]
    where = "on the phone" if str(s.get("cdp", "")).strip() else "on this PC"
    return f"Hearts · {s.get('service')} · {where}", cmd, HEARTS_DIR


def liker_profiles(s: dict) -> list[str]:
    """The saved logins this press should run, in the order they were typed.

    Deduped, because a name twice is two browsers on ONE profile directory and
    Chromium refuses the second outright. Empty means the single default
    profile, which is what the script does on its own.
    """
    seen: list[str] = []
    for raw in str(s.get("profiles", "") or "").replace("\n", ",").split(","):
        name = raw.strip()
        if name and name not in seen:
            seen.append(name)
    return seen or ["default"]


def build_liker_for(s: dict, profile: str, all_profiles: list[str],
                    relay_links: Path | None = None,
                    relay_products: list[str] | None = None) -> tuple[str, list[str], Path]:
    """One run of 6_comment_liker/like.py.

    relay_links / relay_products: one RELAY TURN (see LikerRelay) — the links
    come from that file instead of the selection, and the product words the
    list was fetched with are passed on, so every turn matches the same words.

    It signs in as one of our own accounts and clicks the heart on our comments,
    so the settings that matter are WHICH LINKS, WHAT TO LIKE and AS WHOM. The
    long tail of tuning flags like.py accepts is deliberately not exposed: this
    window is for the run somebody does every day, and a form with forty boxes is
    a form nobody reads.
    """
    cmd = _py(SCRIPTS["liker"])

    # ── which links ───────────────────────────────────────────────────────
    genre = str(s.get("genre", "")).strip().lower()
    if relay_links is not None:
        cmd += ["--links", str(relay_links), "--progress-marks"]
    elif str(s.get("source", "dashboard")) == "file":
        path = str(s.get("links", "")).strip()
        if not path:
            raise ValueError("Give a links file, or switch the source back to the dashboard.")
        cmd += ["--links", path]
    else:
        cmd += ["--from-dashboard",
                "--cluster-by", str(s.get("cluster_by", "combined")),
                "--clusters", str(s.get("clusters", "all") or "all")]
        if str(s.get("platform", "")).strip():
            cmd += ["--platform", str(s["platform"]).strip()]
        # Blank is every genre; an unrecognised value is dropped rather than
        # passed on, because like.py declares choices= and would refuse the run.
        genre = str(s.get("genre", "")).strip().lower()
        if genre in GENRES:
            cmd += ["--genre", genre]
        if str(s.get("category", "")).strip():
            cmd += ["--category", str(s["category"]).strip()]
        cmd += ["--max-links", str(int(s.get("max_links", 500)))]

    # ── what to like ──────────────────────────────────────────────────────
    target = str(s.get("target", "products"))
    if target == "users":
        handles = str(s.get("users", "")).strip()
        if not handles:
            raise ValueError("Name at least one @handle, or switch back to our products.")
        cmd += ["--users", handles]
    else:
        cmd += ["--products"]

    # ── as whom, and how ──────────────────────────────────────────────────
    if profile:
        cmd += ["--profile", profile]
    # NO --peers: every account likes every matching comment. Passing the
    # roster would make like.py divide each video's comments between the
    # accounts (spread_keep), so an account would pass a comment of ours and
    # print "left to other accounts". The only comment of ours that is passed is
    # one tied on likes with another of ours (the tie rule, like_ties).
    if str(s.get("keywords", "")).strip():
        cmd += ["--keywords", str(s["keywords"]).strip()]
    elif relay_products and target != "users":
        # A turn reads a file, so it would fall back to like.py's compiled
        # product list; the words the shared list was fetched with go instead.
        cmd += ["--keywords", ",".join(relay_products)]
    cmd += ["--mode", str(s.get("mode", "dom"))]
    if int(s.get("drop_limit", 0) or 0) > 0:
        cmd += ["--drop-limit", str(int(s["drop_limit"]))]
    if int(s.get("drop_total_limit", 0) or 0) > 0:
        cmd += ["--drop-total-limit", str(int(s["drop_total_limit"]))]
    if "--progress-marks" not in cmd:
        # The [like-tally] lines behind the Jobs progress bar and hourly report.
        cmd += ["--progress-marks"]
    cmd += ["--pages", str(int(s.get("pages", 3)))]
    if str(s.get("mode", "dom")) == "dom":
        cmd += ["--scrolls", str(int(s.get("scrolls", 6)))]
    if str(s.get("delay", "")).strip():
        cmd += ["--delay", str(s["delay"]).strip()]
    if int(s.get("limit", 0) or 0) > 0:
        cmd += ["--limit", str(int(s["limit"]))]
    if s.get("headed"):
        cmd += ["--headed"]
    if s.get("keep_going", True):
        cmd += ["--keep-going"]
    if s.get("like_ties"):
        cmd += ["--like-ties"]
    if s.get("unlike"):
        cmd += ["--unlike"]
    if s.get("dry_run"):
        cmd += ["--dry-run"]

    which = GENRE_LABELS.get(genre, genre) if str(s.get("source")) != "file" and genre in GENRES \
        else ("a file" if str(s.get("source")) == "file" else "all genres")
    what = ("named handles" if target == "users"
            else (str(s.get("keywords")).strip() if str(s.get("keywords", "")).strip()
                  else "our products"))
    doing = "unliking" if s.get("unlike") else ("dry run" if s.get("dry_run") else "liking")
    # The profile is in the title because two runs of this are two accounts, and
    # the record list is the only place they are told apart.
    return (
        f"Account liker \u00b7 {profile} \u00b7 {which} \u00b7 {what} \u00b7 {doing}",
        cmd,
        LIKER_DIR,
    )


def build_liker(s: dict) -> tuple[str, list[str], Path]:
    """The FIRST profile's run, for anything that wants one command.

    The window starts one job per profile; this exists so the generic paths -
    the preview, the health check, anything iterating BUILDERS - still have a
    single answer to give.
    """
    names = liker_profiles(s)
    return build_liker_for(s, names[0], names)


def assist_profiles(s: dict) -> list[str]:
    """The accounts ticked for Comment by hand, deduped, in order."""
    seen: list[str] = []
    raw = str(s.get("profiles", "") or "") or str(s.get("profile", "") or "")
    for part in raw.replace("\n", ",").split(","):
        name = part.strip()
        if name and name not in seen:
            seen.append(name)
    if not seen:
        raise ValueError("Tick at least one account to comment with.")
    return seen


def build_assist(s: dict) -> tuple[str, list[str], Path]:
    """The first account's run, for the generic paths (health check etc.)."""
    names = assist_profiles(s)
    return build_assist_for(s, names[0], 0, len(names))


def build_assist_for(s: dict, profile: str, slot: int, slots: int) -> tuple[str, list[str], Path]:
    """Comment by hand: one account, its share of a genre's links, a comment ready to paste.

    With several accounts each run asks the dashboard for the same list and
    keeps every `slots`-th link from position `slot`, so no two accounts are
    sent to the same video.
    """
    try:
        count = max(1, min(200, int(s.get("count", 10) or 10)))
        minutes = max(1.0, float(s.get("check_minutes", 10) or 10))
    except (TypeError, ValueError):
        raise ValueError("Links and check minutes must be numbers.")
    genre = str(s.get("genre", "")).strip().lower()
    cmd = _py(SCRIPTS["assist"]) + ["--profile", profile, "--count", str(count),
                                    "--check-minutes", f"{minutes:g}"]
    if slots > 1:
        cmd += ["--slot", str(slot), "--slots", str(slots)]
    if genre in GENRES:
        cmd += ["--genre", genre]
    flags = {"emoji": "--emoji", "split": "--split", "in_sentence": "--in-sentence", "quote": "--quote"}
    for key, flag in flags.items():
        cmd += [flag, "1" if s.get(key) else "0"]
    who = account_usernames().get(profile, "")
    which = GENRE_LABELS.get(genre, genre) if genre in GENRES else "all genres"
    return (f"Comment by hand · {profile}{f' (@{who})' if who else ''} · {which} · {count} link(s)",
            cmd, LIKER_DIR)


BUILDERS = {
    "assist": build_assist,
    "search": build_search,
    "upload": build_upload,
    "harvest": build_harvest,
    "hearts": build_hearts,
    "liker": build_liker,
}


def preview(tool: str, s: dict) -> str:
    """The command(s) a press would run, before it runs.

    Shown under every form. A window that hides what it is about to execute is a
    window you cannot check, and these commands reach live accounts. A search
    over three platforms is three runs, so it shows three lines rather than one
    that stands for all of them.
    """
    try:
        if tool == "hearts":
            places = hearts_places(s)
            if not places:
                raise ValueError("Tick somewhere to run: this PC, the phone, or both.")
            many = len(places) > 1
            return "\n".join(
                " ".join(build_hearts_for(s, pl, many)[1][1:]) for pl in places
            )
        if tool == "liker":
            names = liker_profiles(s)
            per, per_max = turn_range(s)
            if per > 0:
                one = " ".join(build_liker_for(s, "<account>", names,
                                               relay_links=Path("<turn links>"))[1][1:])
                return (f"# relay: fetch the list once ({' '.join(build_liker_for(s, names[0], names)[1][1:])} "
                        f"--list-only ...), then turns of {turn_label(per, per_max)} links, each on a random one of: "
                        f"{'(each account works its own copy of the whole list) ' if s.get('relay_own_copy', True) else ''}"
                        f"{', '.join(names)}\n{one}")
            return "\n".join(
                " ".join(build_liker_for(s, n, names)[1][1:]) for n in names
            )
        if tool == "search":
            plan = search_plan(s)
            if not plan:
                raise ValueError("Tick at least one platform.")
            many = len(plan) > 1
            lines = []
            for sg, pl, ct in plan:
                skip = session_done_for(sg, pl, ct)
                line = " ".join(build_search_for(sg, pl, ct, many, skip=skip)[1][1:])
                if skip:
                    line = f"# resuming the 24-hour session: {len(skip)} phrase(s) done already\n{line}"
                lines.append(line)
            return "\n".join(lines)
        if tool == "assist":
            names = assist_profiles(s)
            return "\n".join(
                " ".join(build_assist_for(s, n, i, len(names))[1][1:]) for i, n in enumerate(names)
            )
        _, cmd, _ = BUILDERS[tool](s)
        return " ".join(cmd[1:])  # the interpreter path is noise
    except Exception as e:  # noqa: BLE001
        return f"({e})"


def liker_logins() -> list[dict]:
    """The TikTok logins login.py has saved, newest activity first.

    READ FROM DISK, not typed. login.py names a profile directory `profile` for
    "default" and `profile-<name>` for everything else, so the directories ARE
    the list; a box you type a name into is a box you can typo, and a typo here
    is a browser opening a brand-new signed-out profile and liking nothing.

    Instagram and YouTube profiles (`profile-ig-*`, `profile-yt-*`) are left out:
    this tool likes TikTok comments, and offering a login it cannot use is
    offering a run that fails.
    """
    out = []
    if not LIKER_DIR.exists():
        return out
    for p in LIKER_DIR.iterdir():
        if not p.is_dir() or not p.name.startswith("profile"):
            continue
        rest = p.name[len("profile"):].lstrip("-")
        if rest.startswith(("ig-", "yt-")):
            continue
        name = rest or "default"
        # A profile that has never been opened has no Default/ inside it, which
        # is a signed-out directory rather than an account.
        used = (p / "Default").exists()
        try:
            at = p.stat().st_mtime
        except OSError:
            at = 0.0
        out.append({"name": name, "ready": used, "at": at,
                    "username": account_usernames().get(name, "")})
    out.sort(key=lambda d: (-d["at"], d["name"]))
    return out


def account_usernames() -> dict[str, str]:
    """profile -> TikTok @username, as emails.py recorded it (6_comment_liker/emails.csv)."""
    path = LIKER_DIR / "emails.csv"
    out: dict[str, str] = {}
    try:
        import csv as _csv
        with path.open(encoding="utf-8", newline="") as f:
            for row in _csv.DictReader(f):
                name = str(row.get("profile") or "").strip()
                user = str(row.get("tiktok_username") or "").strip().lstrip("@")
                if name and user:
                    out[name] = user
    except OSError:
        pass
    return out


# ── asking the dashboard whether a selection has anything in it ──────────
#
# WHY THE WINDOW HAS TO CHECK, and not just the script.
#
# Clustering is also a FILTER, which is the part nobody guesses: "Search rank"
# keeps only links carrying a search rank, about 1.5% of the pool, because
# everything scraped from a channel is date-only. Combine it with a genre and it
# can come to nothing at all - every rank-bearing link happens to be from one
# website search, so rank + humanizer is exactly zero.
#
# Pressing Start on that opened a browser, asked the dashboard, got nothing and
# exited 2. The scripts now say which filter is to blame, but they say it in a
# job log after the fact. The selection is made HERE, so it is checked here, and
# a press that cannot do any work is refused with the reason instead of being
# started.
#
# One HTTP call per press. The press is about to open a browser and work a
# thousand videos; a round trip is not the expensive part.
# Curly quotes around a setting's value, so a name with a space in it reads
# as one thing.
LQ, RQ = "\u2018", "\u2019"


def dashboard_env() -> dict:
    """DASHBOARD_URL and LINKS_EXPORT_TOKEN, from the same files the scripts read.

    The dashboard's own .env last, so the token lives in one place and the two
    projects cannot drift apart.
    """
    out: dict[str, str] = {}
    for path in (HEARTS_DIR / ".env", LIKER_DIR / ".env", DASH_DIR / ".env"):
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            continue
        for line in text.splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            out.setdefault(k.strip(), v.strip().strip('"').strip("'"))
    return out


_genres_at = 0.0


def refresh_genres(max_age: float = 60.0) -> None:
    """Pull the dashboard's genre list (built-in + added) into GENRES.

    Added genres arrive with their label and starting search phrases; the
    phrases seed this window's per-genre phrase box the first time it sees the
    genre, and are never written over what has been typed since. A dashboard
    that cannot be reached leaves the current list alone.
    """
    global _genres_at
    if time.time() - _genres_at < max_age:
        return
    _genres_at = time.time()
    env = dashboard_env()
    base = (env.get("DASHBOARD_URL") or "").rstrip("/")
    token = env.get("LINKS_EXPORT_TOKEN") or ""
    if not base or not token:
        return
    try:
        req = urllib.request.Request(
            base + "/api/genres?" + urlencode({"token": token}),
            # The token in a header as well as the URL: a dashboard deployed
            # before it read ?token= on this route accepts only the header.
            headers={"User-Agent": "control-center/1.0", "x-links-token": token},
        )
        with urllib.request.urlopen(req, timeout=20) as r:
            data = json.loads(r.read().decode("utf-8", errors="replace") or "{}")
    except Exception:  # noqa: BLE001
        return
    remote = [g for g in (data.get("genres") or []) if isinstance(g, dict) and g.get("id")]
    if not remote:
        return
    keep = list(BUILTIN_GENRES) + [str(g["id"]) for g in remote if g["id"] not in BUILTIN_GENRES]
    GENRES[:] = keep
    for g in remote:
        gid = str(g["id"])
        GENRE_PRODUCTS[gid] = [str(p).strip() for p in (g.get("products") or []) if str(p).strip()]
        if gid in BUILTIN_GENRES:
            continue
        products = ", ".join(g.get("products") or [])
        GENRE_LABELS[gid] = f"{g.get('label') or gid}" + (f" ({products})" if products else "")
        DEFAULTS["search"]["queries_by_genre"].setdefault(gid, str(g.get("searchPhrases") or ""))


def dashboard_matches(params: dict) -> int | None:
    """How many links the dashboard holds for this selection, or None if unknown.

    None, not 0, when the dashboard cannot be reached or is not configured: a
    guard that reads "nothing matched" from its own network error would block
    every press the moment the laptop lost Wi-Fi.
    """
    env = dashboard_env()
    base = (env.get("DASHBOARD_URL") or "").rstrip("/")
    token = env.get("LINKS_EXPORT_TOKEN") or ""
    if not base or not token:
        return None
    query = {"token": token, **{k: v for k, v in params.items() if v not in ("", None)}}
    url = base + "/api/links/clusters?" + urlencode({**query, "limit": "1"})
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "control-center/1.0"})
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.loads(r.read().decode("utf-8", errors="replace") or "{}")
    except Exception:  # noqa: BLE001
        return None
    if not data.get("ok"):
        return None
    return int(data.get("matched") or 0)


def check_selection(s: dict) -> None:
    """Refuse a dashboard selection that holds no links, naming the filter.

    Raises ValueError, which /api/start already turns into the message the
    window shows. Silent when the dashboard cannot be asked.
    """
    base = {
        "clusterBy": str(s.get("cluster_by", "combined")),
        "clusters": "" if str(s.get("clusters", "")).strip().lower() in ("", "all", "0")
                    else str(s.get("clusters")),
        "platform": str(s.get("platform", "") or ""),
        "genre": str(s.get("genre", "") or ""),
        "category": str(s.get("category", "") or ""),
    }
    n = dashboard_matches(base)
    if n is None or n > 0:
        return

    # Nothing matched. Drop each filter in turn and keep EVERY one that would
    # unblock it - not the first.
    #
    # NAMING ONLY THE FIRST IS A LIE WHEN TWO ARE RESPONSIBLE. The message used
    # to read "Cluster by rank is why - 174,980 match without it", which anybody
    # reads as "there are no ranked links". There were 2,648 of them; they are
    # simply all in a different genre than the one asked for. Blaming the
    # clustering sent you to fix a box that was not wrong on its own.
    freeing: list[tuple[str, int, str]] = []
    for label, key, drop in (
        (f"Cluster by {LQ}{base['clusterBy']}{RQ}", "clusterBy", "combined"),
        (f"Genre {LQ}{GENRE_LABELS.get(base['genre'], base['genre'])}{RQ}", "genre", ""),
        (f"Platform {LQ}{base['platform']}{RQ}", "platform", ""),
        (f"Category {LQ}{base['category']}{RQ}", "category", ""),
        (f"Clusters {LQ}{s.get('clusters')}{RQ}", "clusters", ""),
    ):
        # clusterBy is always set, so it is always worth testing; the rest only
        # when they are actually narrowing something.
        if key != "clusterBy" and not str(base.get(key, "")).strip():
            continue
        without = dashboard_matches({**base, key: drop})
        if without:
            freeing.append((label, without, key))

    if not freeing:
        raise ValueError(
            "Nothing to work: no link matches this selection, and no single filter "
            "explains it - the pool may simply be empty for this platform."
        )

    if len(freeing) == 1:
        label, without, key = freeing[0]
        extra = ""
        if key == "clusterBy" and base["clusterBy"] == "rank":
            extra = (f" Rank clustering keeps only links that carry a search rank, "
                     f"and almost the whole pool came from channel scrapes and is "
                     f"date-only — use Combined.")
        raise ValueError(
            f"Nothing to work: no link matches this selection. {label} is why — "
            f"{without:,} link(s) match without it.{extra}"
        )

    # SEVERAL would unblock it, so none of them is wrong on its own and the
    # COMBINATION is the answer. Say what each one has behind it, then what to
    # change.
    parts = " ".join(f"Without {lbl}: {n:,} link(s)." for lbl, n, _ in freeing)
    hint = ""
    keys = {k for _, _, k in freeing}
    if {"clusterBy", "genre"} <= keys and base["clusterBy"] == "rank":
        # Which genre those ranked links actually are in. Three more calls, only
        # on the failure path, and it is the sentence that ends the hunt.
        has = []
        for g in GENRES:
            m = dashboard_matches({**base, "genre": g})
            if m:
                has.append(f"{GENRE_LABELS.get(g, g)} ({m:,})")
        if has:
            hint = (f" The links that carry a search rank are in: {', '.join(has)}. "
                    f"Pick one of those, or switch Cluster by to Combined to reach "
                    f"the date-only links as well.")
        else:
            hint = (" Switch Cluster by to Combined: nothing with a search rank is in "
                    "any genre right now.")
    raise ValueError(
        f"Nothing to work: this COMBINATION holds no links, though each part has "
        f"some on its own. {parts}{hint}"
    )


def tool_health() -> list[dict]:
    """Which of the programs in SCRIPTS are actually there."""
    out = []
    for name, path in SCRIPTS.items():
        out.append({"tool": name, "path": str(path), "ok": path.exists()})
    return out


# ── the phone ───────────────────────────────────────────────────────────────
# BORROWED, NOT REBUILT. automate.py already knows how to find adb, ask a
# DevTools endpoint whether it is alive, and put a dropped phone back — including
# the part nobody guesses, that Chrome opens its debugging socket once at startup
# and a Chrome which ran through a disconnect has none. A second copy of that
# here would drift from the one doing the work.
def hearts_module():
    """automate.py, imported on demand. None if it is not there."""
    try:
        if str(HEARTS_DIR) not in sys.path:
            sys.path.insert(0, str(HEARTS_DIR))
        import automate  # type: ignore

        return automate
    except Exception:  # noqa: BLE001 - a missing sibling project is not a crash
        return None


def adb_devices() -> list[str]:
    """Device lines adb can see — automate.py's parser, not a second one.

    It drops adb's own chatter: starting the daemon prints "* daemon not running"
    ABOVE the header, and listing that as a connected phone is worse than listing
    nothing.
    """
    h = hearts_module()
    return h.adb_attached() if h else []


def adb_trouble(h) -> tuple[list[str], str]:
    """The devices, and the reason there are none when the reason is not the phone.

    ADB CAN BE THE THING THAT IS BROKEN. Another program holding its port 5037
    kills every command with "could not read ok from ADB Server", and this card
    showed that as "no phone" — so the next thing anybody does is pick up the
    phone, which is the one place the fault is not. automate.py steps around a
    hijacked port by itself; this is for saying so, and for the case where the
    fallback port is taken too.
    """
    devices, rc, out = h.adb_attached_detail()
    if devices or rc == 0:
        return devices, ""
    first = next((l.strip() for l in out.splitlines()
                  if l.strip() and not l.strip().startswith("*")), out.strip())
    return devices, first[:160]


def phone_state(cdp: str) -> dict:
    """Is there a phone, and is its Chrome reachable at this address?"""
    h = hearts_module()
    if not h:
        return {"ok": False, "detail": "2_comment_automation is not there",
                "devices": [], "adb": ""}
    devices, adb_error = adb_trouble(h)
    ok, detail = h.cdp_alive(cdp) if cdp.strip() else (False, "no address given")
    # Only asked when nothing is attached: mDNS discovery takes a second or two,
    # and a phone already on the cable has nothing to discover. Skipped outright
    # when adb itself is the problem — discovery would just fail the same way.
    found = "" if devices or adb_error else h.adb_discover()
    return {"ok": ok, "detail": detail, "devices": devices, "adb": h.adb_bin(),
            "found": found, "adbError": adb_error,
            "adbPort": h.adb_port() if hasattr(h, "adb_port") else 5037}


# ── the server ──────────────────────────────────────────────────────────────
class Handler(BaseHTTPRequestHandler):
    # The default logs a line per request to stderr, which in a window with a
    # polling UI is a line every second, forever.
    def log_message(self, *a):  # noqa: D102
        pass

    def _send(self, code: int, body: bytes, ctype: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionAbortedError):
            pass

    def _json(self, obj, code: int = 200) -> None:
        self._send(code, json.dumps(obj).encode("utf-8"), "application/json; charset=utf-8")

    def do_GET(self) -> None:  # noqa: N802
        u = urlparse(self.path)
        if u.path in ("/", "/index.html"):
            try:
                self._send(200, UI_FILE.read_bytes(), "text/html; charset=utf-8")
            except OSError:
                self._send(500, b"ui.html is missing", "text/plain")
            return
        if u.path == "/api/state":
            # The dashboard's genre list, refreshed in the background so a
            # slow dashboard never holds the window's polling up.
            threading.Thread(target=refresh_genres, daemon=True).start()
            self._json({
                "genres": [{"id": g, "label": GENRE_LABELS.get(g, g)} for g in GENRES],
                "jobs": RUNNER.listing(),
                "settings": load_settings(),
                "tools": tool_health(),
                "running": RUNNER.running(),
                "search_sessions": search_sessions_listing(),
            })
            return
        if u.path == "/api/logins":
            self._json({"logins": liker_logins()})
            return

        if u.path == "/api/liker-disabled":
            self._json({"disabled": [
                {"name": n, "total": int(d.get("total", 0) or 0), "at": d.get("disabled_at", 0)}
                for n, d in sorted(liker_disabled().items())]})
            return
        if u.path == "/api/phone":
            q = parse_qs(u.query)
            self._json(phone_state((q.get("cdp") or [""])[0]))
            return
        if u.path == "/api/profiles":
            # The scraper profile pool: which are in use, and which have never
            # been opened (so are signed out of everything).
            busy = PROFILES.snapshot()
            held = dirs_held_now()
            own = [Slot(n, SCRAPER_DIR / n, False) for n in scraper_profiles()]
            lk = ([Slot(f"liker:{d.name}", d, True) for d in liker_profile_dirs()]
                  if load_settings()["search"].get("use_liker_profiles", True) else [])
            out = []
            for sl in own + lk:
                k = _dkey(sl.path)
                out.append({
                    "name": sl.label,
                    "site": liker_site(sl.path) if sl.liker else "all",
                    "busy": k in busy or k in held,
                    "job": busy.get(k, ""),
                    "opened": sl.liker or profile_signed_in(sl.label),
                })
            self._json({"profiles": out})
            return
        if u.path == "/api/log":
            q = parse_qs(u.query)
            job = RUNNER.get((q.get("id") or [""])[0])
            if not job:
                self._json({"error": "no such job"}, 404)
                return
            since = int((q.get("since") or ["0"])[0])
            lines, seq = job.tail(since)
            self._json({"lines": lines, "seq": seq, "status": job.status,
                        "exit": job.exit_code})
            return
        self._json({"error": "not found"}, 404)

    def do_POST(self) -> None:  # noqa: N802
        u = urlparse(self.path)
        length = int(self.headers.get("Content-Length") or 0)
        try:
            body = json.loads(self.rfile.read(length) or b"{}")
        except Exception:  # noqa: BLE001
            self._json({"error": "bad json"}, 400)
            return

        if u.path == "/api/liker-reenable":
            name = str(body.get("name") or "").strip()
            self._json({"ok": liker_reenable(name)})
            return

        if u.path == "/api/profile-signin":
            # Open ONE scraper profile in a window to log its accounts in. Pinned
            # to that profile, so it waits if a search is using it right now.
            name = str(body.get("name") or "").strip()
            if not PROFILE_NAME_RE.match(name):
                self._json({"error": "Give a profile name: letters, digits, - or _."}, 400)
                return
            script = SCRAPER_DIR / "open_profile.py"
            job = Job("signin", f"Sign in · Chrome profile {name}", _py(script), SCRAPER_DIR)
            job.pin_profile = name
            RUNNER.launch(job)
            self._json({"ok": True, "job": job.id})
            return

        if u.path == "/api/settings":
            s = load_settings()
            tool = str(body.get("tool") or "")
            if tool in s and isinstance(body.get("values"), dict):
                s[tool].update({k: v for k, v in body["values"].items() if k in s[tool]})
                # ASKING FOR THE PREVIEW IS NOT A CHANGE. The page wants the
                # command line as soon as it opens, and writing the form back at
                # that moment is a write nobody asked for — one that could only
                # ever replace a saved setting with whatever the form happened
                # to show.
                if not body.get("preview_only"):
                    save_settings(s)
                self._json({"ok": True, "preview": preview(tool, s[tool])})
                return
            self._json({"error": "unknown tool"}, 400)
            return

        if u.path == "/api/phone/connect":
            h = hearts_module()
            if not h:
                self._json({"error": "2_comment_automation is not there"}, 400)
                return
            cdp = str(body.get("cdp") or "").strip()
            addr = str(body.get("address") or "").strip()
            steps = []
            # A phone on Wi-Fi has to be dialled before anything can be forwarded
            # to it. One over USB is already listed and this is skipped.
            if addr:
                rc, out = h._adb("connect", addr)
                steps.append(f"adb connect {addr}: {out.splitlines()[0] if out else rc}")
            # Everything after that — reconnect, forward, and restarting a Chrome
            # whose debugging socket is gone — is cdp_relink's job.
            prev = h.CDP_URL
            h.CDP_URL = cdp or prev
            try:
                # Two rounds, not three: the second is the one that restarts
                # Chrome, so two covers every case this can fix while keeping
                # the button under about half a minute.
                got = h.cdp_relink(tries=2, every=2)
            finally:
                h.CDP_URL = prev
            state = phone_state(cdp)
            steps.append("connected" if got else "could not reach the phone's Chrome")
            self._json({"ok": got, "steps": steps, **state})
            return

        if u.path == "/api/start":
            tool = str(body.get("tool") or "")
            if tool not in BUILDERS:
                self._json({"error": f"unknown tool {tool}"}, 400)
                return
            s = load_settings()
            dirty = isinstance(body.get("values"), dict)
            if dirty:
                s[tool].update({k: v for k, v in body["values"].items() if k in s[tool]})
            # SAVED ONLY ONCE THE RUN IS GOING AHEAD.
            #
            # This used to write the form to disk right here, before any check.
            # A press refused for holding no links still saved the selection
            # that had just been refused, so a corrected setting was overwritten
            # by the stale form of whatever page happened to be open - and the
            # correction never survived long enough to be used.
            def commit() -> None:
                if dirty:
                    save_settings(s)

            script = SCRIPTS[tool]
            if not script.exists():
                self._json({"error": f"{script} is not there"}, 400)
                return
            if tool == "hearts":
                # ONE PRESS, ONE OR TWO RUNS. The PC's liker opens its own
                # throwaway browser and the phone's attaches over adb, so nothing
                # is shared between them except — on purpose — the list.
                try:
                    # Same guard, same reason - this one reads the dashboard
                    # through the same endpoint and fails the same way.
                    if str(s["hearts"].get("source", "dashboard")) == "dashboard":
                        check_selection(s["hearts"])
                    places = hearts_places(s["hearts"])
                    if not places:
                        raise ValueError("Tick somewhere to run: this PC, the "
                                         "phone, or both.")
                    many = len(places) > 1
                    built = [build_hearts_for(s["hearts"], pl, many) for pl in places]
                except ValueError as e:
                    self._json({"error": str(e)}, 400)
                    return
                commit()
                started = [RUNNER.start(tool, title, cmd, cwd).id
                           for title, cmd, cwd in built]
                self._json({"ok": True, "job": started[0], "jobs": started})
                return

            if tool == "liker":
                # ONE JOB PER PROFILE. Each is a separate TikTok account with
                # its own browser, its own session and its own done rows, so two
                # accounts on one list is two runs - started together, and each
                # liking every matching comment (only ties are passed).
                try:
                    # Checked BEFORE anything is started: a selection with no
                    # links in it opens N browsers, asks the dashboard, and
                    # exits 2 - N times. Only when the links come from the
                    # dashboard; a file is its own answer.
                    if str(s["liker"].get("source", "dashboard")) != "file":
                        check_selection(s["liker"])
                    names = liker_profiles(s["liker"])
                    # Accounts switched off for dropped likes are not started.
                    if int(s["liker"].get("drop_total_limit", 0) or 0) > 0:
                        off = liker_disabled()
                        left = [n for n in names if n not in off]
                        if not left:
                            raise ValueError(
                                "Every ticked account has been switched off because TikTok dropped "
                                "too many of its likes (" + ", ".join(names) + "). Re-enable one "
                                "under the drop settings, or tick other accounts.")
                        names = left
                    built = [build_liker_for(s["liker"], n, names) for n in names]
                except ValueError as e:
                    self._json({"error": str(e)}, 400)
                    return
                commit()
                # AT MOST `at_once` ACCOUNTS AT A TIME; the rest wait their turn
                # and take the place of whichever finishes first.
                try:
                    at_once = max(0, int(s["liker"].get("at_once", 0) or 0))
                except (TypeError, ValueError):
                    at_once = 0
                per, per_max = turn_range(s["liker"])
                if per > 0:
                    # THE RELAY: one list, random accounts, per..per_max links a turn.
                    relay = RUNNER.launch(LikerRelay(dict(s["liker"]), names, per, at_once, per_max))
                    self._json({"ok": True, "job": relay.id, "jobs": [relay.id]})
                    return
                jobs_ = RUNNER.start_limited(tool, built, at_once)
                # ONE hourly report for the whole start, shown on its first row.
                rep_ = LikeReport()
                for j in jobs_:
                    j.account = j._cmd_arg("--profile")
                    j.report = rep_
                if jobs_:
                    jobs_[0].report_owner = True
                started = [j.id for j in jobs_]
                self._json({"ok": True, "job": started[0], "jobs": started})
                return

            if tool == "search":
                # ONE JOB PER PLATFORM. scraper.py takes a single --platform and
                # writes a single file; four platforms is four runs, started
                # together so the slowest one is the wait rather than the sum.
                # AND ONE SET PER GENRE when several are ticked to run together:
                # each genre's runs use that genre's phrases and upload into
                # that genre's pool (search_plan).
                def _running(jid: str) -> bool:
                    j_ = RUNNER.get(jid)
                    return bool(j_ and not j_.finished())
                try:
                    plan = search_plan(s["search"])
                    if not plan:
                        raise ValueError("Tick at least one platform.")
                    many = len(plan) > 1
                    for sg, pl, ct in plan:
                        search_terms(sg, pl)        # a genre with no phrases fails here, before any session moves
                    sessions = [search_session_open(sg, pl, ct, _running)
                                for sg, pl, ct in plan]
                    built = [build_search_for(sg, pl, ct, many, skip=se["skip"], part=se["part"])
                             for (sg, pl, ct), se in zip(plan, sessions)]
                except ValueError as e:
                    self._json({"error": str(e)}, 400)
                    return
                commit()
                started = []
                for (sg, plat, _content), (title, cmd, cwd), se in zip(plan, built, sessions):
                    job = RUNNER.start(tool, title, cmd, cwd)
                    started.append(job.id)
                    sess = None
                    if sg.get("resume_24h", True):
                        q_i = cmd.index("--query") + 1
                        ran = []
                        while q_i < len(cmd) and not str(cmd[q_i]).startswith("--"):
                            ran.append(str(cmd[q_i]))
                            q_i += 1
                        sess = {"key": se["key"], "phrases": ran, "resumed": se["resumed"],
                                "started": se["started"]}
                        session_add_file(se["key"], "", job.id)
                        if se["resumed"]:
                            job.write(
                                f"[*] resuming the 24-hour search session started "
                                f"{datetime.fromtimestamp(se['started']).strftime('%Y-%m-%d %H:%M')}: "
                                f"{len(se['skip'])} phrase(s) done already, {len(ran)} left")
                    # Each search chains its OWN upload, of its OWN file. A
                    # second job rather than one job doing two things: two logs,
                    # two exit codes, and an upload you can stop without killing
                    # the scrape that is still running next to it.
                    if sg.get("upload_after") or sess:
                        threading.Thread(
                            target=_watch_search,
                            args=(job, dict(sg), plat, sess),
                            daemon=True,
                        ).start()
                self._json({"ok": True, "job": started[0], "jobs": started})
                return

            if tool == "assist":
                # ONE WINDOW PER ACCOUNT, all at once, each on its own share of
                # the links (build_assist_for).
                try:
                    names = assist_profiles(s["assist"])
                    built = [build_assist_for(s["assist"], n, i, len(names))
                             for i, n in enumerate(names)]
                except ValueError as e:
                    self._json({"error": str(e)}, 400)
                    return
                commit()
                started = [RUNNER.start(tool, t, c, d).id for t, c, d in built]
                self._json({"ok": True, "job": started[0], "jobs": started})
                return
            try:
                title, cmd, cwd = BUILDERS[tool](s[tool])
            except ValueError as e:
                self._json({"error": str(e)}, 400)
                return
            commit()
            job = RUNNER.start(tool, title, cmd, cwd)
            self._json({"ok": True, "job": job.id})
            return

        if u.path == "/api/input":
            job = RUNNER.get(str(body.get("id") or ""))
            if not job:
                self._json({"error": "no such job"}, 404)
                return
            self._json({"ok": job.send(str(body.get("text") or ""))})
            return

        if u.path == "/api/stop":
            job = RUNNER.get(str(body.get("id") or ""))
            if not job:
                self._json({"error": "no such job"}, 404)
                return
            self._json({"ok": job.stop()})
            return

        if u.path == "/api/search-sessions/forget":
            self._json({"ok": True, "forgot": forget_search_sessions(str(body.get("key") or ""))})
            return

        if u.path == "/api/stop-all":
            self._json({"ok": True, "stopped": RUNNER.stop_all()})
            return

        self._json({"error": "not found"}, 404)


# scraper.py ends every platform's run with this line, and the path in it is
# the only thing that says for certain which file this job wrote.
SAVED_RE = __import__("re").compile(r"Saved\s+[\d,]+\s+unique URLs to '([^']+)'")


def csv_rows(path: str) -> int:
    """How many data rows a CSV holds, or 0 if it cannot be read."""
    if not path:
        return 0
    try:
        with open(path, encoding="utf-8", errors="ignore", newline="") as f:
            return max(0, sum(1 for _ in f) - 1)   # minus the header
    except OSError:
        return 0


def written_file(job: Job) -> str:
    """The CSV a finished search job wrote, as an ABSOLUTE path.

    "THE NEWEST CSV" IS NOT GOOD ENOUGH ANY MORE. With four platforms scraping at
    once, the newest file at the moment one of them finishes belongs to whichever
    finished last — so a TikTok run could hand upload.py an Instagram file, and
    in replace mode that removes the rank links of a platform nobody was
    uploading. The scraper says where it wrote; this reads it back.

    ABSOLUTE, because the two programs do not agree on what a relative path means
    and neither is wrong. The scraper prints its own, relative to where it runs:

        Saved 1,204 unique URLs to 'results\\tiktok_….csv'

    and upload.py joins a relative path onto ITS idea of the results folder,
    which is that same folder again:

        [!] File not found: …\\1_tiktok_search_scraper\\results\\results\\tiktok_….csv

    Resolved here against the job's own working directory, which is the one
    place that knows what the scraper meant.
    """
    lines, _ = job.tail(0)
    for line in reversed(lines):
        m = SAVED_RE.search(line)
        if m:
            raw = m.group(1).strip()
            if not raw:
                continue
            path = Path(raw)
            return str(path if path.is_absolute() else (Path(job.cwd) / path).resolve())
    return ""


# scraper.py says where it writes when it starts, and says each keyword is
# done. The file is rewritten as it goes, so these two lines are all the
# per-keyword upload needs.
SAVING_RE = __import__("re").compile(r"Saving to '([^']+)' in real time")
QUERY_DONE_RE = __import__("re").compile(
    r"^(\[\*\] Query '.*': [\d,]+ URLs collected|\[!\] No posts after \d+s|\[!\] Warning: collected [\d,]+ URLs for )")


def _snapshot_csv(path: Path, at_least: int) -> tuple[Path | None, int]:
    """A copy of the scraper's CSV, safe to upload while it keeps writing.

    The scraper rewrites the whole file every few results, so the live file can
    be caught empty or half-written. Read it until it looks whole — ends on a
    line break and holds at least what the last snapshot did — drop any torn
    last line, and write the copy next to it under results/_partial/.
    """
    for _ in range(5):
        try:
            text = path.read_text(encoding="utf-8", errors="ignore")
        except OSError:
            text = ""
        if text and not text.endswith("\n"):
            text = text[: text.rfind("\n") + 1]
        rows = max(0, text.count("\n") - 1)
        if text and rows >= at_least:
            snap_dir = path.parent / "_partial"
            snap_dir.mkdir(parents=True, exist_ok=True)
            # THE SAME NAME, in its own folder: upload.py reads the search
            # phrase and the platform from the file name.
            snap = snap_dir / path.name
            snap.write_text(text, encoding="utf-8")
            return snap, rows
        time.sleep(0.5)
    return None, 0


# Every platform starts each phrase with this header (YouTube once per tab).
QUERY_HEAD_RE = __import__("re").compile(r"^Query (\d+)/(\d+): '")
QUERY_NAMED_DONE_RE = __import__("re").compile(
    r"^\[\*\] Query '(.*)': [\d,]+ URLs collected|Warning: collected [\d,]+ URLs for '(.*)' ")


def _watch_search(search_job: Job, settings: dict, platform: str = "",
                  session: dict | None = None) -> None:
    """Upload what a search has found EVERY TIME ONE OF ITS KEYWORDS FINISHES,
    then the whole file once it is done (_chain_upload).

    Per-keyword uploads are APPEND mode, always — see upload_each_keyword. They
    never overlap: a keyword that finishes while the last upload is still
    running is folded into the next one, which sends everything found so far
    (the file is cumulative, so nothing is skipped and the pool dedups by URL).
    """
    each = bool(settings.get("upload_each_keyword", True)) and bool(settings.get("upload_after"))
    # THE SESSION'S BOOKKEEPING: which phrases this run finished, by position.
    # A phrase is done once the next one's header shows, or (not on YouTube,
    # which prints a done line per tab) once its own done line does.
    ran = list((session or {}).get("phrases") or [])
    cur = 0             # 1-based index of the phrase being searched
    youtube = platform == "youtube"
    seen = 0
    path: Path | None = None
    done_q = 0          # keywords finished
    sent_q = 0          # keywords covered by an upload already started
    sent_rows = 0       # rows in the last snapshot uploaded
    current: Job | None = None
    current_rows = 0    # rows in the upload `current` is sending
    ok_rows = 0         # rows in the biggest per-keyword upload that SUCCEEDED
    while True:
        lines, seen = search_job.tail(seen)
        for ln in lines:
            m = SAVING_RE.search(ln)
            if m:
                raw = Path(m.group(1).strip())
                # A new file — a new run (another browser profile) starts over.
                path = raw if raw.is_absolute() else (Path(search_job.cwd) / raw).resolve()
                done_q = sent_q = sent_rows = 0
                if session:
                    session_add_file(session["key"], str(path))
                continue
            st = ln.strip()
            if session and ran:
                h = QUERY_HEAD_RE.match(st)
                if h:
                    i = int(h.group(1))
                    if i > cur:
                        if cur:
                            session_mark_done(session["key"], ran[:i - 1])
                        cur = i
                elif not youtube:
                    nd = QUERY_NAMED_DONE_RE.search(st)
                    if nd:
                        session_mark_done(session["key"], [nd.group(1) or nd.group(2) or ""])
                    elif st.startswith("[!] No posts after") and 0 < cur <= len(ran):
                        session_mark_done(session["key"], [ran[cur - 1]])
            if QUERY_DONE_RE.match(st):
                done_q += 1
        over = search_job.finished()
        if current is not None and current.finished() and current_rows:
            # Counted only once it has WORKED. A failed one is made up for by
            # the next keyword's upload, which sends everything found so far.
            if current.status == "done":
                ok_rows = max(ok_rows, current_rows)
            else:
                search_job.write(f"[!] the upload after a keyword failed ({current.status}); "
                                 "the next one sends everything found so far again")
            current_rows = 0
        if (each and not over and path is not None and done_q > sent_q
                and (current is None or current.finished())):
            snap, rows = _snapshot_csv(path, sent_rows)
            sent_q = done_q
            if snap is not None and rows > sent_rows:
                title, cmd, cwd = build_upload({
                    "csv": str(snap), "platform": platform, "upload_mode": "append",
                    "genre": settings.get("genre", ""),
                })
                search_job.write(f"[*] keyword {done_q} done — uploading the {rows:,} link(s) "
                                 "found so far (append)")
                current = RUNNER.start("upload", f"{title} · after keyword {done_q}", cmd, cwd)
                current_rows = rows
                sent_rows = rows
        if over:
            break
        time.sleep(2)
    # The final upload goes AFTER any per-keyword one still running, never beside it.
    while current is not None and not current.finished():
        time.sleep(1)
    if current is not None and current_rows and current.status == "done":
        ok_rows = max(ok_rows, current_rows)
    if session and search_job.status == "done":
        session_mark_done(session["key"], ran)
    # What actually reached the pool, not what was sent: "they are in the pool"
    # was said even when those uploads had failed.
    _chain_upload(search_job, settings, platform, appended=ok_rows, session=session)


def _session_note(search_job: Job, session: dict) -> None:
    left, sess = session_left(session["key"])
    if not sess:
        return
    total = len(sess.get("phrases", []))
    ends = datetime.fromtimestamp(float(sess.get("started", 0)) + SESSION_HOURS * 3600)
    search_job.write(
        f"[*] 24-hour session: {total - len(left)} of {total} phrase(s) done. Press Start "
        f"again before {ends.strftime('%Y-%m-%d %H:%M')} to search the {len(left)} left; when the "
        "last one finishes, everything this session found is merged and uploaded "
        "in the chosen upload mode.")


def _chain_upload(search_job: Job, settings: dict, platform: str = "",
                  appended: int = 0, session: dict | None = None) -> None:
    """Upload what one search found, once it has finished and only if it worked.

    A failed scrape has nothing to upload and a stopped one has half a file;
    sending either at the pool is how a replace-mode upload removes links that
    are still perfectly good.
    """
    # WAITING MEANT "starting OR running", AND A QUEUED JOB IS NEITHER.
    #
    # Browser jobs queue behind the shared Chrome profile, so a four-platform
    # search starts one run and leaves the rest `queued`. This loop fell straight
    # through for every one of those, read a status that was not "done", and
    # announced "not uploading" before the search had even begun — so TikTok (the
    # one that ran immediately) uploaded and YouTube and Instagram never did.
    #
    # Asking whether the job is OVER cannot miss a state the same way.
    while not search_job.finished():
        time.sleep(1)
    if search_job.status != "done":
        # NOT UPLOADED, BUT NOT SILENTLY LOST EITHER. The scraper writes as it
        # goes, so a run that died on its ninth keyword still left eight
        # keywords' worth of links on disk. Replace-mode on a part-written file
        # would drop the rank links the missing keywords would have carried, so
        # this does not send it — but it says what is there, because "the search
        # failed" on its own reads as "nothing was collected".
        csv = written_file(search_job)
        rows = csv_rows(csv)
        search_job.write(f"[*] not uploading: the search {search_job.status}")
        if session:
            _session_note(search_job, session)
        if appended > 0:
            search_job.write(
                f"[*] {appended:,} link(s) found before it stopped were already uploaded "
                "keyword by keyword (append mode), so they are in the pool.")
            if rows <= appended:
                return
            search_job.write(f"[*] {rows - appended:,} more were written after the last "
                             "upload that worked:")
        if rows > 0:
            search_job.write(
                f"[*] {rows:,} link(s) were written before it stopped: {csv}")
            search_job.write(
                "[*] They are not lost. Upload that file by hand if you want "
                "them — in APPEND mode, since a part-written file in replace "
                "mode would remove the links the keywords it never reached "
                "would have carried.")
        return
    if session:
        left, sess = session_left(session["key"])
        if sess is not None:
            if left:
                search_job.write(f"[*] {len(left)} phrase(s) of this session are still not searched: "
                                 + ", ".join(repr(p) for p in left[:8]))
                _session_note(search_job, session)
                return
            files = [f for f in sess.get("files", []) if f and Path(f).exists()]
            # The run that just finished, even if its "Saving to" line was missed.
            own = written_file(search_job)
            if own and own not in files and Path(own).exists():
                files.append(own)
            if len(files) > 1 or sess.get("runs", 1) > 1:
                stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
                dest = (SCRAPER_DIR / "results" / "_session" /
                        f"{platform}_{sess.get('genre', '')}_session_{stamp}.csv")
                rows = merge_session_csvs(files, dest)
                search_job.write(
                    f"[*] 24-hour session complete ({sess.get('runs', 1)} run(s), "
                    f"{len(sess.get('phrases', []))} phrase(s)): merged {len(files)} file(s) "
                    f"into {rows:,} unique link(s): {dest}")
                csv = str(dest)
            else:
                csv = own
            _session_update(session["key"],
                            lambda x: x.update(completed_at=time.time(), merged=csv))
            if not settings.get("upload_after"):
                search_job.write("[*] not uploading: automatic upload is off")
                return
            if not csv:
                search_job.write("[!] not uploading: the session wrote no file")
                return
            title, cmd, cwd = build_upload({
                "csv": csv, "platform": platform,
                "upload_mode": settings.get("upload_mode", "replace"),
                "genre": settings.get("genre", ""),
            })
            search_job.write(f"[*] uploading the whole session — {csv}")
            RUNNER.start("upload", title, cmd, cwd)
            return
    csv = written_file(search_job)
    if not csv:
        # Without a filename there is no safe upload to run: see written_file.
        search_job.write("[!] not uploading: the search did not say which file "
                         "it wrote, and guessing the newest one can upload "
                         "another platform's results")
        return
    title, cmd, cwd = build_upload({
        "csv": csv, "platform": platform,
        "upload_mode": settings.get("upload_mode", "replace"),
        # The genre the search ran under, not whatever the window says now — it
        # can be changed while the scrape is still going.
        "genre": settings.get("genre", ""),
    })
    search_job.write(f"[*] search finished — uploading {csv}")
    RUNNER.start("upload", title, cmd, cwd)


def free_port(preferred: int) -> int:
    """The port asked for, or any free one.

    A fixed port is friendlier (the window can be reopened at the same address)
    until something else already holds it, at which point refusing to start is
    the least useful thing this could do.
    """
    for port in (preferred, 0):
        try:
            s = socket.socket()
            s.bind(("127.0.0.1", port))
            got = s.getsockname()[1]
            s.close()
            return got
        except OSError:
            continue
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[1])
    ap.add_argument("--port", type=int, default=8740)
    ap.add_argument("--browser", action="store_true",
                    help="open in the default browser instead of a native window")
    args = ap.parse_args()

    missing = [t["tool"] for t in tool_health() if not t["ok"]]
    if missing:
        print(f"[!] not found: {', '.join(missing)} — those tabs will refuse to start")

    # The genres added in the dashboard, before the window first asks for them.
    refresh_genres(max_age=0)

    port = free_port(args.port)
    httpd = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{port}/"
    print(f"[*] Control Center on {url}")

    if not args.browser:
        try:
            import webview  # type: ignore

            # A real window: its own icon in the taskbar, no address bar, and it
            # closes when you close it. pywebview uses Edge WebView2 here, which
            # ships with Windows 11 — nothing to install for the user.
            window = webview.create_window(
                "Control Center", url,
                width=1380, height=900, min_size=(1040, 680),
                background_color="#0b0f14",
            )
            webview.start()
            RUNNER.stop_all()
            return 0
        except ImportError:
            print("[*] pywebview is not installed, opening the browser instead")
            print("    (pip install pywebview for a native window)")

    webbrowser.open(url)
    print("[*] Close this terminal to stop every running job.")
    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        RUNNER.stop_all()
    return 0


if __name__ == "__main__":
    sys.exit(main())
