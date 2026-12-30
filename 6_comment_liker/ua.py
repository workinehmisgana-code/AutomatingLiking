"""The user agent the liker's browsers present: the REAL version of the Chromium they run.

WHY THIS EXISTS. The UA used to be a string typed into three files, "Chrome/124.0.0.0".
Chromium itself moves on with every Playwright update, and Google (Gmail, the sign-in
pages) reads the version from the UA: a browser that calls itself Chrome 124 long after
124 stopped being supported gets "This browser version is no longer supported. Please
upgrade to a supported browser." in every account profile. A frozen number goes stale on a
date nobody remembers; this reads the number from the Playwright install instead, so a
`playwright install chromium` after an update moves the UA with it.

An explicit UA is still set (rather than Playwright's own) because a HEADLESS Chromium
puts "HeadlessChrome" in its default one, which sites treat differently.
"""
from __future__ import annotations

import json
from pathlib import Path

# Used only if Playwright's browsers.json cannot be read. Better a plausible recent version
# than none; update it when it is old, but the file below is what normally decides.
FALLBACK_MAJOR = 148


def chromium_major() -> int:
    """The major version of the Chromium this Playwright install launches."""
    try:
        import playwright

        path = Path(playwright.__file__).resolve().parent / "driver" / "package" / "browsers.json"
        for b in json.loads(path.read_text(encoding="utf-8")).get("browsers", []):
            if b.get("name") == "chromium":
                return int(str(b["browserVersion"]).split(".")[0])
    except Exception:  # noqa: BLE001
        pass
    return FALLBACK_MAJOR


def chrome_ua() -> str:
    # Chrome reports its version as MAJOR.0.0.0 in the UA (user-agent reduction).
    return (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        f"(KHTML, like Gecko) Chrome/{chromium_major()}.0.0.0 Safari/537.36"
    )


UA = chrome_ua()
