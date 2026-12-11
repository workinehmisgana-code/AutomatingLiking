"""Low-bandwidth browsing that KEEPS the browser's HTTP cache.

Playwright's route() — what these scrapers used to block pictures and video
with — switches Chromium's HTTP cache OFF for the whole browser while any route
is installed. So every page re-downloaded the site's whole JavaScript bundle,
which on TikTok is ~6 MB a page and the bulk of what a run downloads. Measured
in the account liker (6_comment_liker): 6.8 MB a video page with route(), 0.4 MB
with the same blocking done this way.

This does the same blocking through Chrome DevTools' Fetch domain instead: only
requests matching PATTERNS are paused, `decide` says block or let through, and
nothing else is touched — scripts load once and come from the cache after.

Captchas are never blocked (KEEP), the same rule as before.
"""
from __future__ import annotations

import re
from typing import Callable
from urllib.parse import urlsplit

KEEP = re.compile(r"captcha|verif|recaptcha|hcaptcha|arkose|funcaptcha|challenge|secsdk", re.I)
BLOCK_TYPES = {"image", "media", "font"}
# Ad and analytics hosts (third parties only — the sites' own telemetry stays,
# since refusing a platform's own scripts can look like a bot), and YouTube's
# video stream host, which a search page only uses for hover previews.
BLOCK_HOSTS = (
    "googlevideo.com", "doubleclick.net", "google-analytics.com", "googletagmanager.com",
    "googlesyndication.com", "googleadservices.com", "adservice.google.com",
    "amazon-adsystem.com", "adsrvr.org", "criteo.com", "scorecardresearch.com",
    "quantserve.com", "hotjar.com", "branch.io", "bat.bing.com", "ads-twitter.com",
)
BLOCK_HOST = re.compile(r"(^|\.)(" + "|".join(re.escape(h) for h in BLOCK_HOSTS) + r")$", re.I)
# Video/picture data fetched by script (fetch/xhr), which carries no
# "media"/"image" label: TikTok streams its videos this way.
MEDIA_URL = re.compile(
    r"\.(mp4|webm|m4s|m4a|m3u8|mp3|aac|jpe?g|png|gif|webp|avif|heic)(\?|$)|"
    r"mime_type=video|/video/tos/|videoplayback|[?&]mime=video|bytevc1", re.I)
VIDEO_URL = re.compile(
    r"\.(mp4|webm|m4s|m4a|m3u8|mp3|aac)(\?|$)|"
    r"mime_type=video|/video/tos/|videoplayback|[?&]mime=video|bytevc1", re.I)

# What gets paused for a decision. A superset: `decide` makes the real call, so a
# pattern that catches too much only costs a pause, never a wrong block.
_MEDIA_BITS = ["*.mp4*", "*.webm*", "*.m4s*", "*.m4a*", "*.m3u8*", "*.mp3*", "*.aac*",
               "*.jpg*", "*.jpeg*", "*.png*", "*.gif*", "*.webp*", "*.avif*", "*.heic*",
               "*mime_type=video*", "*/video/tos/*", "*videoplayback*", "*mime=video*", "*bytevc1*"]
PATTERNS = (
    [{"urlPattern": "*", "resourceType": t} for t in ("Image", "Media", "Font")]
    + [{"urlPattern": f"*{h}*"} for h in BLOCK_HOSTS]
    + [{"urlPattern": b, "resourceType": t} for t in ("Fetch", "XHR", "Other") for b in _MEDIA_BITS]
)


def decide_full(url: str, kind: str) -> str | None:
    """Why to block this request (a label for the stats), or None to let it through.
    Pictures, video, fonts and ad trackers."""
    if KEEP.search(url):
        return None
    host = urlsplit(url).hostname or ""
    if kind in BLOCK_TYPES:
        return kind
    if BLOCK_HOST.search(host):
        return "media" if "googlevideo" in host else "ads/trackers"
    if kind in ("fetch", "xhr", "other") and MEDIA_URL.search(url):
        return "media"
    return None


def decide_keep_images(url: str, kind: str) -> str | None:
    """Like decide_full, but pictures load: video, fonts and ad trackers only.
    For pages that need their thumbnails (Instagram's profile grid loads its
    next batch as thumbnails come into view)."""
    if KEEP.search(url):
        return None
    host = urlsplit(url).hostname or ""
    if kind in ("media", "font"):
        return kind
    if BLOCK_HOST.search(host):
        return "media" if "googlevideo" in host else "ads/trackers"
    if kind in ("fetch", "xhr", "other", "image") and VIDEO_URL.search(url):
        return "media"
    return None


class CdpBlocker:
    """Blocks per `decide` on every tab of a browser context, cache intact.

    `decide` and `enabled` can be changed at any time. install() is False when
    CDP is not available; the caller should fall back to route() then.
    """

    def __init__(self, context, decide: Callable[[str, str], str | None] = decide_full,
                 stats: dict | None = None):
        self.context = context
        self.decide = decide
        self.stats = stats if stats is not None else {}
        self.enabled = True
        self._sessions: dict = {}

    def _paused(self, cdp, e: dict) -> None:
        rid = e.get("requestId")
        try:
            why = None
            if self.enabled:
                why = self.decide(e.get("request", {}).get("url", ""), str(e.get("resourceType", "")).lower())
            if why:
                self.stats[why] = self.stats.get(why, 0) + 1
                cdp.send("Fetch.failRequest", {"requestId": rid, "errorReason": "BlockedByClient"})
            else:
                cdp.send("Fetch.continueRequest", {"requestId": rid})
        except Exception:  # noqa: BLE001 - the page went away meanwhile
            pass

    def _attach(self, page) -> None:
        cdp = self.context.new_cdp_session(page)
        cdp.on("Fetch.requestPaused", lambda e, c=cdp: self._paused(c, e))
        cdp.send("Fetch.enable", {"patterns": PATTERNS})
        self._sessions[page] = cdp
        try:
            page.on("close", lambda *_: self._sessions.pop(page, None))
        except Exception:  # noqa: BLE001
            pass

    def install(self) -> bool:
        try:
            for pg in list(self.context.pages):
                self._attach(pg)

            def on_page(pg):
                try:
                    self._attach(pg)
                except Exception:  # noqa: BLE001 - a tab that closed at once
                    pass

            self.context.on("page", on_page)
            return True
        except Exception:  # noqa: BLE001
            return False
