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
