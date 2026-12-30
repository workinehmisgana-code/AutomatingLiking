"""Several TikTok accounts on one phone: read which are signed in, and switch between them.

Uses TikTok's own "Switch account" sheet (Profile tab -> tap your name). Nothing is typed and
no password is ever touched: an account has to be signed in on the phone by hand once, and this
only taps between the accounts the app already lists.

Screen labels, as TikTok shows them (read off a phone, 2026-12-30):
  bottom bar      desc "Profile"
  profile header  the display name (clickable) and "@handle" (text)
  the sheet       desc "Bottom sheet" / "Switch account"; one row per account whose desc is
                  the handle; the signed-in one has a "Checkmark" in its row; "Add account"
                  and "Close" are the other buttons.
"""
import re

import human as H
import tiktok


class AccountError(RuntimeError):
    pass


def norm(handle):
    """'@Maki.Does.AI ' -> 'maki.does.ai' (the comparison form)."""
    return re.sub(r"[^a-z0-9._]", "", str(handle or "").lower())


def _row_nodes(nodes, h):
    """The account rows of an open Switch-account sheet: [(handle, node, is_current)]."""
    sheet = next((n for n in nodes if n["desc"] == "Bottom sheet"), None)
    if not sheet:
        return []
    top, bottom = sheet["bounds"][1], sheet["bounds"][3]
    rows = sorted((n for n in nodes
                   if n["clickable"] and n["desc"] and top < n["center"][1] < bottom
                   and n["desc"] not in ("Close", "Add account", "Bottom sheet")),
                  key=lambda n: n["bounds"][1])
    out = []
    for r in rows:
        y0, y1 = r["bounds"][1], r["bounds"][3]
        current = any(n["desc"] == "Checkmark" and y0 <= n["center"][1] <= y1 for n in nodes)
        out.append((r["desc"], r, current))
    return out


class _Driver:
    def __init__(self, dev, cfg, log, stop):
        self.s = tiktok.Session(dev, cfg, log=log, stop=stop)
        self.dev, self.log = dev, log

    def open_profile(self):
        s = self.s
        s.start()  # wakes the phone, opens TikTok on the feed
        for _ in range(3):
            nodes = self.dev.ui()
            tab = s.find(desc="Profile", region=(0, .88, 0, 1), nodes=nodes)
            if tab:
                H.tap_in(self.dev, tab)
                s.pause(2.5, 3.5)
                nodes = self.dev.ui()
                if self.header(nodes):
                    return nodes
            s.to_feed()
        raise AccountError("could not open the Profile tab")

    def header(self, nodes):
        """The clickable display-name node at the top of the profile page, or None."""
        d = self.dev
        cands = [n for n in nodes
                 if n["clickable"] and n["text"] and not n["text"].startswith("@")
                 and d.h * .06 < n["center"][1] < d.h * .20 and n["bounds"][2] < d.w * .70]
        return min(cands, key=lambda n: n["bounds"][1]) if cands else None

    def current_handle(self, nodes):
        d = self.dev
        for n in nodes:
            if n["text"].startswith("@") and d.h * .06 < n["center"][1] < d.h * .22:
                return norm(n["text"])
        return ""

    def open_sheet(self, nodes):
        name = self.header(nodes)
        if not name:
            raise AccountError("could not find the account name on the profile page")
        H.tap_in(self.dev, name)
        self.s.pause(2.0, 3.0)
        for _ in range(3):
            rows = _row_nodes(self.dev.ui(), self.dev.h)
            if rows:
                return rows
            self.s.pause(1.0, 1.5)
        raise AccountError("the Switch account list did not open")

    def close_sheet(self):
        nodes = self.dev.ui()
        c = self.s.find(desc="Close", nodes=nodes, exact=True)
        if c and any(n["desc"] == "Bottom sheet" for n in nodes):
            H.tap_in(self.dev, c)
        else:
            self.dev.back()
        self.s.pause(0.8, 1.4)


def list_accounts(dev, cfg, log=print, stop=lambda: False):
    """Handles of the accounts signed in on this phone, and which one is active."""
    dr = _Driver(dev, cfg, log, stop)
    nodes = dr.open_profile()
    rows = dr.open_sheet(nodes)
    out = [{"handle": norm(h), "current": cur} for h, _, cur in rows]
    dr.close_sheet()
    dr.s.to_feed()
    return out


def ensure_account(dev, cfg, handle, log=print, stop=lambda: False):
    """Make TikTok on this phone use `handle`. Returns True if it had to switch.
    Raises AccountError when the account is not signed in on the phone or the switch failed."""
    want = norm(handle)
    if not want:
        return False
    dr = _Driver(dev, cfg, log, stop)
    nodes = dr.open_profile()
    if dr.current_handle(nodes) == want:
        log(f"account @{want} is already active")
        dr.s.to_feed()
        return False
    rows = dr.open_sheet(nodes)
    match = next((r for r in rows if norm(r[0]) == want), None)
    if not match:
        have = ", ".join("@" + norm(r[0]) for r in rows)
        dr.close_sheet()
        dr.s.to_feed()
        raise AccountError(f"@{want} is not signed in on this phone (signed in: {have}). "
                           f"Sign in to it once by hand in TikTok.")
    if match[2]:  # the sheet says it is the current one even though the header differed
        dr.close_sheet()
        dr.s.to_feed()
        return False
    log(f"switching TikTok to @{want}")
    H.tap_in(dev, match[1])
    dr.s.pause(5.0, 7.0)  # TikTok reloads the whole app for the other account
    dr.s.to_feed()
    nodes = dr.open_profile()
    now = dr.current_handle(nodes)
    dr.s.to_feed()
    if now != want:
        raise AccountError(f"asked TikTok to switch to @{want} but it shows @{now or '?'}")
    log(f"now using @{want}")
    return True
