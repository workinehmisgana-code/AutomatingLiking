"""Human-ish timing and gestures. Everything is randomised so no two sessions match."""
import math
import random
import time


def pause(lo, hi):
    """Sleep a skewed-random time between lo and hi (short waits are likelier)."""
    t = lo + (hi - lo) * random.betavariate(1.6, 2.6)
    time.sleep(t)
    return t


def jitter(v, spread):
    return v + random.uniform(-spread, spread)


def chance(p):
    return random.random() < p


def dwell(lo, hi):
    """How long to look at something: log-normal, clamped to [lo, hi]."""
    mid = math.sqrt(lo * hi)
    t = random.lognormvariate(math.log(mid), 0.45)
    t = max(lo, min(hi, t))
    time.sleep(t)
    return t


def swipe_up(dev, strength=1.0):
    """Flick to the next video / scroll down a list."""
    x = jitter(dev.w * 0.5, dev.w * 0.08)
    y1 = jitter(dev.h * 0.74, dev.h * 0.04)
    y2 = y1 - dev.h * 0.42 * strength * random.uniform(0.85, 1.1)
    x2 = x + jitter(0, dev.w * 0.04)
    dev.swipe(x, y1, x2, max(10, y2), int(random.uniform(180, 380)))


def swipe_down(dev):
    """Back up one video / scroll up a list."""
    x = jitter(dev.w * 0.5, dev.w * 0.08)
    y1 = jitter(dev.h * 0.35, dev.h * 0.04)
    dev.swipe(x, y1, x + jitter(0, dev.w * 0.04), y1 + dev.h * 0.4, int(random.uniform(200, 400)))


def tap_in(dev, node):
    """Tap somewhere inside a node's box, not dead centre."""
    if not node:
        return False
    x1, y1, x2, y2 = node["bounds"]
    w, h = x2 - x1, y2 - y1
    dev.tap(x1 + w * random.uniform(0.3, 0.7), y1 + h * random.uniform(0.3, 0.7))
    return True


# ---- typing like a person ----------------------------------------------
# `input text` sends a whole string in one go, which no hand does. This types a character or
# two at a time at an uneven speed, sometimes stops to think, and now and then hits a
# neighbouring key and fixes it, as people do.
_ROWS = ["qwertyuiop", "asdfghjkl", "zxcvbnm"]
_NEIGH = {}
for _r, _row in enumerate(_ROWS):
    for _i, _c in enumerate(_row):
        _near = [_row[_j] for _j in (_i - 1, _i + 1) if 0 <= _j < len(_row)]
        for _rr in (_r - 1, _r + 1):
            if 0 <= _rr < len(_ROWS):
                _near += [_ROWS[_rr][_j] for _j in (_i - 1, _i, _i + 1) if 0 <= _j < len(_ROWS[_rr])]
        _NEIGH[_c] = _near


def type_text(dev, text, typo=0.025, stop=lambda: False):
    """Type ASCII text with human timing. A wrong key is always corrected with Backspace
    before moving on, so the text that ends up in the box is exactly `text`."""
    safe = "".join(c for c in text if c.isalnum() and ord(c) < 128 or c in " ._@#!?,:+=/-")
    i, since_think = 0, 0
    while i < len(safe):
        if stop():
            return
        burst = 1 if chance(0.7) else random.randint(2, 3)  # two fast keystrokes in a row now and then
        chunk = safe[i:i + burst]
        c = chunk[0]
        if c.lower() in _NEIGH and i > 0 and chance(typo):
            dev.text(random.choice(_NEIGH[c.lower()]))
            time.sleep(random.uniform(0.18, 0.55))   # notices it
            dev.key("KEYCODE_DEL")
            time.sleep(random.uniform(0.1, 0.35))
        dev.text(chunk)
        i += len(chunk)
        since_think += len(chunk)
        gap = random.lognormvariate(math.log(0.14), 0.5)
        if c == " " or chunk[-1] == " ":
            gap += random.uniform(0.04, 0.18)
        if since_think > random.randint(10, 24) and chance(0.35):
            gap += random.uniform(0.4, 1.3)  # stops to think
            since_think = 0
        time.sleep(min(gap, 2.0))
