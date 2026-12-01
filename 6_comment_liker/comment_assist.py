#!/usr/bin/env python3
"""Open one account's browser on a genre's links, with a comment ready to paste.

YOU write every comment. This only does the fetching: it opens the account's
saved TikTok profile, goes to each link in turn, puts a comment from the
dashboard (in the style you picked) on the clipboard and shows it, then waits
for you. Paste it, post it, and answer with the panel in the window's
bottom-left corner (Copy / Posted / Skip / Stop) or in the job's box:

    Enter   posted — next link
    s       skipped (not posted) — next link
    c       copy this link's comment again
    q       stop

SEVERAL ACCOUNTS AT ONCE: the control center starts one run per account with
--slot/--slots. They split the dashboard's list (no video goes to two
accounts), the windows are tiled, each panel has its own colour, and the
comment is copied only when you press Copy in that window, since all the
windows share one clipboard.

TEN MINUTES AFTER each comment you say you posted, the dashboard reads the
video's comment list from its own server — what a stranger sees, not what this
account sees (TikTok shows a filtered comment to its author as if it were
fine) — and the result is printed:

    STILL THERE   found in the public list
    NOT FOUND     the whole list was read and it is not in it
    CAN'T TELL    the list could not be read fully, so a miss proves nothing

When you stop, it waits for the checks still due, then prints how many of the
comments you posted are still there. Every check is also written to
comment-assist.csv.

    python comment_assist.py --profile d --genre humanizer --count 10 \
        --emoji 1 --split 1 --in-sentence 0 --quote 0 --check-minutes 10
"""
from __future__ import annotations

import argparse
import csv
import json
import queue
import sys
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlencode

from playwright.sync_api import sync_playwright

import busy
import console
import notify
from like import load_env
from login import UA, profile_dir
from sessions import IN_USE_MARKERS

console.fix()

HERE = Path(__file__).resolve().parent
LOG = HERE / "comment-assist.csv"

# The handle the account posts under, from the nav (the passport name is not the
# handle — see verify_comments.WHOAMI_JS).
WHOAMI_JS = """() => {
  const a = document.querySelector('[data-e2e="nav-profile"], [data-e2e="profile-icon"] a')
  const m = (a ? (a.getAttribute('href') || '') : '').match(/^\\/@([^/?#]+)/)
  return m ? m[1].toLowerCase() : ''
}"""


def say(msg: str = "") -> None:
    print(msg, flush=True)


# ── the dashboard ───────────────────────────────────────────────────────────
def _dash() -> tuple[str, str]:
    env = load_env()
    base = (env.get("DASHBOARD_URL") or "").rstrip("/")
    token = env.get("LINKS_EXPORT_TOKEN") or ""
    if not base or not token:
        raise SystemExit("DASHBOARD_URL and LINKS_EXPORT_TOKEN must be set in .env")
    return base, token


def _get(path: str, params: dict, timeout: int = 120) -> dict:
    base, token = _dash()
    req = urllib.request.Request(base + path + "?" + urlencode({"token": token, **params}),
                                 headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8", errors="replace") or "{}")
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode("utf-8", errors="replace") or "{}") | {"_status": e.code}
        except Exception:  # noqa: BLE001
            return {"error": f"HTTP {e.code}", "_status": e.code}


def _post(path: str, body: dict, timeout: int = 90) -> dict:
    base, token = _dash()
    req = urllib.request.Request(
        base + path + "?" + urlencode({"token": token}),
        data=json.dumps(body).encode("utf-8"),
        headers={"User-Agent": UA, "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8", errors="replace") or "{}")


def links_for(genre: str, count: int, slot: int = 0, slots: int = 1) -> list[str]:
    """TikTok links of the genre, best first, leaving out ones already carrying ours.

    With several accounts at once (`slots`), every run asks for the same list
    and keeps every `slots`-th link starting at `slot`, so no two accounts get
    the same video.
    """
    params = {"clusterBy": "date", "clusters": "", "platform": "tiktok",
              "withoutOurs": "1", "limit": str(max(count * slots * 3, 30))}
    if genre:
        params["genre"] = genre
    d = _get("/api/links/clusters", params)
    if not d.get("ok"):
        raise SystemExit(f"dashboard: {d.get('error') or d}")
    urls = [str(x.get("url")) for x in (d.get("links") or []) if x.get("url")]
    return urls[slot::slots][:count]


def comment_for(url: str, style: dict) -> tuple[str, str, bool] | None:
    """(comment, product, written in the style) for one link, or None."""
    d = _get("/api/links/comment", {"url": url, **{k: "1" if v else "0" for k, v in style.items()}})
    if not d.get("ok") or not d.get("comment"):
        say(f"   (no comment for this link: {d.get('error') or 'unknown'})")
        return None
    return str(d["comment"]), str(d.get("product") or ""), bool(d.get("styled", True))


# ── the clipboard (Windows) ─────────────────────────────────────────────────
def copy(text: str) -> bool:
    if sys.platform != "win32":
        return False
    import ctypes
    from ctypes import wintypes

    k32, u32 = ctypes.windll.kernel32, ctypes.windll.user32
    k32.GlobalAlloc.restype = wintypes.HGLOBAL
    k32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
    k32.GlobalLock.restype = wintypes.LPVOID
    k32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    k32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    u32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    u32.OpenClipboard.argtypes = [wintypes.HWND]
    data = (text + "\0").encode("utf-16-le")
    for _ in range(10):
        if u32.OpenClipboard(None):
            break
        time.sleep(0.1)
    else:
        return False
    try:
        u32.EmptyClipboard()
        h = k32.GlobalAlloc(0x0002, len(data))  # GMEM_MOVEABLE
        p = k32.GlobalLock(h)
        ctypes.memmove(p, data, len(data))
        k32.GlobalUnlock(h)
        return bool(u32.SetClipboardData(13, h))  # CF_UNICODETEXT
    finally:
        u32.CloseClipboard()


# ── the panel in the window ─────────────────────────────────────────────────
# A small box in the bottom-left corner of the TikTok page: which account this
# window is, the comment for this video, and the buttons that answer the job.
# With several accounts open it is what tells the windows apart. The buttons
# only set a flag that this script reads; the panel touches nothing on TikTok.
PANEL_JS = """(d) => {
  let box = document.getElementById('__assist_panel')
  if (!box) {
    box = document.createElement('div')
    box.id = '__assist_panel'
    box.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483647;max-width:360px;' +
      'background:#111;color:#fff;font:13px/1.4 system-ui,sans-serif;padding:10px 12px;border-radius:10px;' +
      'box-shadow:0 4px 18px rgba(0,0,0,.45);border:2px solid ' + d.color
    document.documentElement.appendChild(box)
  }
  window.__assistAnswer = window.__assistAnswer || ''
  // Built node by node (no innerHTML), so a page that enforces Trusted Types
  // still shows it.
  while (box.firstChild) box.removeChild(box.firstChild)
  const div = (text, css) => {
    const e = document.createElement('div'); e.textContent = text; e.style.cssText = css || ''; box.appendChild(e); return e
  }
  div(d.who + ' · ' + d.step, 'font-weight:700;color:' + d.color)
  if (!d.small) {
    div(d.comment, 'margin-top:6px;padding:6px 8px;background:#222;border-radius:6px;user-select:all;white-space:pre-wrap')
    if (d.note) div(d.note, 'margin-top:4px;color:#aaa')
  }
  const row = div('', '')
  const btn = (label, val, bg) => {
    const e = document.createElement('button'); e.textContent = label
    e.style.cssText = 'margin:6px 6px 0 0;padding:5px 10px;border:0;border-radius:6px;cursor:pointer;' +
      'font:inherit;color:#fff;background:' + bg
    e.onclick = (ev) => { ev.stopPropagation(); window.__assistAnswer = val }
    row.appendChild(e)
  }
  if (d.small) btn('Show', 'show', '#3b82f6')
  else { btn('Copy', 'copy', '#3b82f6'); btn('Posted ✓', 'posted', '#16a34a'); btn('Skip', 'skip', '#6b7280'); btn('Hide', 'hide', '#374151') }
  btn('Stop', 'stop', '#b91c1c')
  return true
}"""

TAKE_ANSWER_JS = """() => {
  const a = window.__assistAnswer || ''
  window.__assistAnswer = ''
  return { a, has: !!document.getElementById('__assist_panel') }
}"""

COLORS = ["#22c55e", "#3b82f6", "#f59e0b", "#ec4899", "#a855f7", "#14b8a6", "#ef4444", "#eab308"]


def tile_args(slot: int, slots: int) -> list[str]:
    """Window size and place: the whole screen for one account, a grid for several."""
    if slots <= 1:
        return notify.screen_args()
    x, y, w, h = notify.primary_screen()
    cols = 2 if slots <= 4 else 3
    rows = -(-slots // cols)
    cw, ch = w // cols, h // rows
    r, c = divmod(slot, cols)
    return [f"--window-size={cw},{ch}", f"--window-position={x + c * cw},{y + r * ch}"]


def stdin_lines() -> "queue.Queue[str | None]":
    """Lines typed in the job's box, read on a thread so the panel can be polled too."""
    q: queue.Queue[str | None] = queue.Queue()

    def pump() -> None:
        for line in sys.stdin:
            q.put(line)
        q.put(None)  # closed

    threading.Thread(target=pump, daemon=True).start()
    return q


# ── the 10-minute check ─────────────────────────────────────────────────────
class Checks:
    """Posted comments, each checked once, `minutes` after it was posted."""

    def __init__(self, minutes: float, profile: str, handle: str, genre: str, style: dict):
        self.minutes = minutes
        self.profile, self.handle, self.genre, self.style = profile, handle, genre, style
        self.lock = threading.Lock()
        self.items: list[dict] = []

    def add(self, url: str, text: str) -> None:
        item = {"url": url, "text": text, "posted": time.time(), "state": "pending"}
        with self.lock:
            self.items.append(item)
        threading.Thread(target=self._check, args=(item,), daemon=True).start()

    def _check(self, item: dict) -> None:
        time.sleep(max(0.0, item["posted"] + self.minutes * 60 - time.time()))
        state, detail = "cant_tell", ""
        try:
            r = (_post("/api/links/comment-check", {"items": [{"url": item["url"], "text": item["text"]}]})
                 .get("results") or [{}])[0]
            if r.get("found"):
                state = "there"
            elif r.get("judgeable"):
                state = "gone"
            detail = f"read {r.get('readCount', 0)} comment(s)"
        except Exception as e:  # noqa: BLE001
            detail = f"check failed: {str(e)[:80]}"
        with self.lock:
            item["state"], item["detail"] = state, detail
        word = {"there": "STILL THERE", "gone": "NOT FOUND", "cant_tell": "CAN'T TELL"}[state]
        say(f"[{self.minutes:g}-min check] {word} — {item['url']}  ({detail})")
        self._log(item)

    def _log(self, item: dict) -> None:
        new = not LOG.exists()
        try:
            with LOG.open("a", encoding="utf-8", newline="") as f:
                w = csv.writer(f)
                if new:
                    w.writerow(["posted", "checked", "profile", "handle", "genre", "style",
                                "url", "comment", "state", "detail"])
                w.writerow([time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(item["posted"])),
                            time.strftime("%Y-%m-%dT%H:%M:%S"), self.profile, self.handle, self.genre,
                            "+".join(k for k, v in self.style.items() if v) or "plain",
                            item["url"], item["text"], item["state"], item.get("detail", "")])
        except OSError:
            pass

    def pending(self) -> int:
        with self.lock:
            return sum(1 for i in self.items if i["state"] == "pending")

    def report(self) -> None:
        with self.lock:
            items = list(self.items)
        n = len(items)
        there = sum(1 for i in items if i["state"] == "there")
        gone = sum(1 for i in items if i["state"] == "gone")
        unk = sum(1 for i in items if i["state"] == "cant_tell")
        say("")
        say("══ report ══")
        if n == 0:
            say("No comments were posted, so there is nothing to check.")
            return
        pct = round(100 * there / n)
        say(f"{there} of {n} comment(s) still there after {self.minutes:g} minutes ({pct}%).")
        say(f"  not found: {gone} · couldn't tell: {unk}" +
            (" (the public list could not be read fully — not the same as removed)" if unk else ""))
        say(f"Written to {LOG.name}.")


# ── the run ─────────────────────────────────────────────────────────────────
def main() -> int:
    ap = argparse.ArgumentParser(description="Open an account on a genre's links with a comment ready to paste.")
    ap.add_argument("--profile", required=True, help="the 6_comment_liker profile (default, a, b, ...)")
    ap.add_argument("--genre", default="", help="product genre (blank = every genre)")
    ap.add_argument("--count", type=int, default=10, help="how many links")
    for flag in ("emoji", "split", "in-sentence", "quote"):
        ap.add_argument(f"--{flag}", type=int, default=0, choices=[0, 1])
    ap.add_argument("--check-minutes", type=float, default=10.0)
    ap.add_argument("--slot", type=int, default=0, help="this account's place among --slots accounts")
    ap.add_argument("--slots", type=int, default=1, help="accounts open at once (they split the links)")
    args = ap.parse_args()
    slots = max(1, args.slots)
    slot = min(max(0, args.slot), slots - 1)
    alone = slots == 1

    style = {"emoji": bool(args.emoji), "split": bool(args.split),
             "inSentence": bool(args.in_sentence), "quote": bool(args.quote)}
    say(f"style: {', '.join(k for k, v in style.items() if v) or 'plain'}")

    urls = links_for(args.genre, max(1, args.count), slot, slots)
    if not urls:
        say("The dashboard has no TikTok links for that genre without one of our comments"
            + ("" if alone else " left for this account's share") + ".")
        return 1
    say(f"{len(urls)} link(s) from the dashboard ({args.genre or 'all genres'})"
        + ("" if alone else f" — account {slot + 1} of {slots}, no link shared with the others") + ".")

    pdir = profile_dir(args.profile, "tiktok")
    if busy.is_busy(pdir):
        say(f"profile {args.profile} is already open in another browser (a liker run?) — stop that first.")
        return 1

    typed = stdin_lines()
    color = COLORS[slot % len(COLORS)]
    with sync_playwright() as pw:
        try:
            ctx = pw.chromium.launch_persistent_context(
                user_data_dir=str(pdir), headless=False, user_agent=UA, locale="en-US",
                viewport=None,
                args=["--disable-blink-features=AutomationControlled"] + tile_args(slot, slots),
            )
        except Exception as e:  # noqa: BLE001
            low = str(e).lower()
            if any(m in low for m in IN_USE_MARKERS):
                say(f"profile {args.profile} is already open elsewhere — stop that run first.")
            else:
                say(f"could not open the browser: {str(e).splitlines()[0][:150]}")
            return 1
        page = ctx.pages[0] if ctx.pages else ctx.new_page()
        handle = ""
        try:
            page.goto("https://www.tiktok.com/", wait_until="domcontentloaded", timeout=45000)
            page.wait_for_timeout(4000)
            handle = page.evaluate(WHOAMI_JS) or ""
        except Exception:  # noqa: BLE001
            pass
        say(f"account: @{handle}" if handle else "account: (could not read the handle — is it signed in?)")
        who = f"@{handle}" if handle else args.profile

        checks = Checks(args.check_minutes, args.profile, handle, args.genre, style)

        def wait_answer(panel: dict) -> str:
            """'posted', 'skip' or 'stop', from the job's box or the panel's buttons."""
            while True:
                try:
                    line = typed.get(timeout=0.4)
                except queue.Empty:
                    line = ""
                else:
                    if line is None:
                        return "stop"
                    ans = line.strip().lower()
                    if ans in ("q", "quit", "stop"):
                        return "stop"
                    if ans in ("s", "skip"):
                        return "skip"
                    if ans in ("c", "copy"):
                        say("   copied" if copy(panel["comment"]) else "   (could not copy)")
                        continue
                    return "posted"
                if page.is_closed() or not ctx.pages:
                    say("The browser was closed — stopping.")
                    return "stop"
                try:
                    got = page.evaluate(TAKE_ANSWER_JS)
                except Exception:  # noqa: BLE001 — mid-navigation; try again next round
                    continue
                a = got.get("a") or ""
                if a in ("hide", "show"):
                    panel["small"] = a == "hide"
                if a == "copy":
                    copy(panel["comment"])
                if not got.get("has") or a in ("hide", "show"):
                    # TikTok moved to another page in this tab, or the panel was folded.
                    try:
                        page.evaluate(PANEL_JS, panel)
                    except Exception:  # noqa: BLE001
                        pass
                if a in ("posted", "skip", "stop"):
                    return a

        try:
            for i, url in enumerate(urls, 1):
                got = comment_for(url, style)
                if not got:
                    continue
                text, product, styled = got
                # ONE CLIPBOARD for every window: with several accounts open,
                # copying on its own would overwrite another window's comment,
                # so then it is copied only when you press Copy in that window.
                copied = alone and copy(text)
                say("")
                say(f"── {i}/{len(urls)} ── {url}")
                say(f"   COMMENT{' (copied — Ctrl+V)' if copied else ''} [{product}]: {text}")
                if not styled:
                    say("   (the model was unreachable: a stored comment re-dressed in your style — "
                        "the name-inside-the-sentence switch could not be applied)")
                try:
                    page.goto(url, wait_until="domcontentloaded", timeout=45000)
                except Exception as e:  # noqa: BLE001
                    if page.is_closed() or not ctx.pages:
                        say("The browser was closed — stopping.")
                        break
                    say(f"   (the page did not load: {str(e).splitlines()[0][:100]} — reload it yourself)")
                panel = {"who": who, "step": f"{i}/{len(urls)} · {product}", "comment": text,
                         "color": color, "small": False,
                         "note": "Copied — Ctrl+V into the comment box" if copied
                                 else "Press Copy, then Ctrl+V into the comment box"}
                try:
                    page.evaluate(PANEL_JS, panel)
                except Exception:  # noqa: BLE001
                    pass
                say("   Post it, then press Posted / Skip in the window "
                    "(or type here: Enter = posted · s = skip · c = copy · q = stop)")
                ans = wait_answer(panel)
                if ans == "stop":
                    break
                if ans == "skip":
                    say("   skipped")
                    continue
                checks.add(url, text)
                say(f"   noted — checked in {args.check_minutes:g} minutes")
        except KeyboardInterrupt:
            say("\nstopped.")
        finally:
            try:
                ctx.close()
            except Exception:  # noqa: BLE001
                pass

    left = checks.pending()
    if left:
        say(f"\nBrowser closed. Waiting for {left} check(s) still due (up to {args.check_minutes:g} min)…")
    while checks.pending():
        time.sleep(2)
    checks.report()
    return 0


if __name__ == "__main__":
    sys.exit(main())
