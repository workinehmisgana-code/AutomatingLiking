"""Browse TikTok on a real phone the way a person does: watch, like, save, read comments,
check creators' profiles, search. Buttons are found by accessibility label, with
screen-relative fallbacks where TikTok leaves them unlabelled."""
import math
import random
import time

import adb
import human as H

PACKAGES = ["com.zhiliaoapp.musically", "com.ss.android.ugc.trill"]
# Buttons that only dismiss a nag. Never anything that agrees to something.
LOOP_MOVED = 10   # a frame this different from the first: the video has moved on
LOOP_SAME = 3     # ...and this close to it again: the video has looped
POPUP_DISMISS = ["Not now", "Maybe later", "Later", "No thanks", "Skip", "Got it", "Remind me later", "Close"]


class Stop(Exception):
    pass


class Session:
    def __init__(self, dev, cfg, log=print, rec=lambda kind, n=1: None, stop=lambda: False):
        self.dev, self.cfg, self.b = dev, cfg, cfg["browse"]
        self.log, self.rec, self.stopped = log, rec, stop
        self.pkg = None
        self.lengths, self.last_length = [], None
        self.n = dict(videos=0, likes=0, saves=0, follows=0, comments=0, profiles=0, searches=0, errors=0)

    # ---- helpers -----------------------------------------------------
    def count(self, kind, n=1):
        self.n[kind] = self.n.get(kind, 0) + n
        self.rec(kind, n)

    def sleep(self, secs):
        """Interruptible sleep so Stop in the dashboard takes effect within a second."""
        end = time.time() + secs
        while time.time() < end:
            if self.stopped():
                raise Stop()
            time.sleep(min(0.5, max(0.0, end - time.time())))

    def pause(self, lo, hi):
        self.sleep(lo + (hi - lo) * random.betavariate(1.6, 2.6))

    def dwell(self, rng):
        lo, hi = max(0.2, rng[0]), max(rng[0], rng[1], 0.3)
        t = max(lo, min(hi, random.lognormvariate(math.log(math.sqrt(lo * hi)), 0.45)))
        self.sleep(t)
        return t

    def rint(self, rng):
        return random.randint(int(rng[0]), int(rng[1]))

    # ---- app state ---------------------------------------------------
    def start(self):
        d = self.dev
        d.wake()
        want = self.cfg["device"].get("package", "auto")
        self.pkg = want if want != "auto" else next((p for p in PACKAGES if d.has_package(p)), None)
        if not self.pkg:
            raise RuntimeError("TikTok is not installed on this phone")
        self.ensure_foreground(force=True)

    def in_app(self):
        return self.pkg in self.dev.foreground()

    def ensure_foreground(self, force=False):
        if force or not self.in_app():
            self.log("opening TikTok")
            self.dev.launch(self.pkg)
            self.pause(3.0, 5.0)
            self.to_feed()

    def find(self, desc=None, text=None, region=None, nodes=None, exact=False):
        """First node whose desc/text contains the string (case-insensitive).
        region = (x_min, y_min, x_max, y_max) as fractions; 0 means no limit on a max."""
        nodes = nodes if nodes is not None else self.dev.ui()
        for n in nodes:
            if desc and (desc.lower() != n["desc"].lower() if exact else desc.lower() not in n["desc"].lower()):
                continue
            if text and (text.lower() != n["text"].lower() if exact else text.lower() not in n["text"].lower()):
                continue
            if not (desc or text):
                continue
            if region:
                cx, cy = n["center"]
                x0, y0, x1, y1 = region
                if cx < x0 * self.dev.w or cy < y0 * self.dev.h:
                    continue
                if x1 and cx > x1 * self.dev.w:
                    continue
                if y1 and cy > y1 * self.dev.h:
                    continue
            return n
        return None

    def on_feed(self, nodes=None):
        """The feed is up when its top tab shows (profiles keep the bottom bar, so Home alone proves nothing)."""
        nodes = nodes if nodes is not None else self.dev.ui()
        top = (0, 0, 0, .14)  # the real tab is in the top strip; the studio has a "For You" lower down
        return bool(self.find(desc="For You", region=top, nodes=nodes) or self.find(text="For You", region=top, nodes=nodes))

    def dismiss_popup(self, nodes):
        for label in POPUP_DISMISS:
            n = self.find(text=label, nodes=nodes, exact=True) or self.find(desc=label, nodes=nodes, exact=True)
            if n and n["center"][1] > self.dev.h * 0.3:
                self.log(f"dismissing '{label}' popup")
                H.tap_in(self.dev, n)
                self.pause(0.8, 1.4)
                return True
        return False

    def to_feed(self, tries=16, seconds=150):
        """Back out only while NOT on the feed; backing out of the feed quits the app.

        Bounded by TIME as well as tries: reading one screen takes 12-20 s on TikTok's
        editor and picker, so sixteen tries was five minutes of a job holding the phone.
        When the screens will not give way (or half the time has gone) the app is closed
        and opened again, which lands on the feed from anywhere."""
        last_sig, same = None, 0
        t0 = time.time()
        reset_done = False
        for _ in range(tries):
            if self.stopped():
                raise Stop()
            if not reset_done and time.time() - t0 > seconds / 2:
                reset_done = True
                self.log("screens will not close; restarting TikTok")
                self.dev.sh("am", "force-stop", self.pkg)
                self.pause(1.5, 2.5)
                self.dev.launch(self.pkg)
                self.pause(4, 6)
                last_sig, same = None, 0
                continue
            if time.time() - t0 > seconds:
                break
            if not self.in_app():
                self.dev.launch(self.pkg)
                self.pause(3, 5)
                continue
            nodes = self.dev.ui()
            if self.on_feed(nodes):
                return True
            # THE SAME SCREEN TWICE RUNNING means the last way out did nothing (the gallery
            # picker with a video selected leaves the camera's labels in the accessibility
            # tree underneath, so it looked like the camera and its X was tapped through the
            # picker). Back is the one exit every screen has.
            sig = tuple(sorted((n.get("desc") or n.get("text") or "") for n in nodes))[:80]
            same = same + 1 if sig == last_sig else 0
            last_sig = sig
            if same >= 1 or self.find(text="Selected", region=(0, 0, .3, .2), nodes=nodes) or self.find(text="AutoCut", nodes=nodes):
                self.dev.back()
                self.pause(1.0, 1.8)
                same = 0
                continue
            if self.dismiss_popup(nodes):
                continue
            # leaving an unfinished upload: TikTok may ask whether to keep it. We never keep it.
            disc = self.find(text="Discard", nodes=nodes, exact=True) or self.find(text="Don't save", nodes=nodes, exact=True)
            if disc:
                H.tap_in(self.dev, disc)
                self.pause(1.0, 2.0)
                continue
            close = self.find(desc="Close", region=(0, 0, .25, .15), nodes=nodes, exact=True)
            if close:  # studio / picker screens have a labelled X top-left
                H.tap_in(self.dev, close)
                self.pause(1.2, 2.0)
                continue
            if self.find(text="Add sound", nodes=nodes):  # camera screen: Back doesn't leave it, its X does
                self.dev.tap(self.dev.w * .09, self.dev.h * .105)
                self.pause(1.5, 2.5)
                continue
            self.dev.back()
            self.pause(0.8, 1.6)
        n = self.find(desc="Home", region=(0, .88, 0, 1))
        if n:
            H.tap_in(self.dev, n)
            self.pause(1.0, 2.0)
        return self.on_feed()

    # ---- behaviours --------------------------------------------------
    def _strip(self):
        """A small slice from the middle of the screen (the video, not the buttons), sampled
        down. Taken on the phone so only ~0.7 MB crosses the cable: ~0.5s a frame, a full
        screenshot is 4x that."""
        d = self.dev
        row = d.w * 4
        _, out, _ = adb.raw("exec-out", f"screencap | dd bs={row} skip={int(d.h * .30)} count={int(d.h * .15)} 2>/dev/null",
                            serial=d.serial, binary=True, timeout=20)
        # Average colour of a 12 x 6 grid, not the pixels themselves: the same moment
        # sampled 0.25s apart still looks alike, which exact pixels would not.
        rows = len(out) // row
        fp = []
        for gy in range(6):
            for gx in range(12):
                tot = n = 0
                for y in range(gy * rows // 6, (gy + 1) * rows // 6, 7):
                    base = y * row
                    for x in range(gx * d.w // 12, (gx + 1) * d.w // 12, 9):
                        o = base + x * 4
                        tot += out[o] + out[o + 1] + out[o + 2]
                        n += 3
                fp.append(tot / n if n else 0)
        return fp

    @staticmethod
    def _frame_diff(a, b):
        n = min(len(a), len(b))
        return sum(abs(a[i] - b[i]) for i in range(n)) / n if n else 99.0

    def measure_length(self, until):
        """TikTok loops a video when it ends, so the time from one frame until the same frame
        comes round again is the length. Polls frames until `until` seconds have passed (and
        a little beyond when the loop is not seen yet - see watch()). Returns
        (length_seconds or None, seconds_spent). Never raises on a failed grab."""
        t0 = time.time()
        first = None
        seen = 0
        left = False
        length = None
        while time.time() - t0 < until:
            if self.stopped():
                raise Stop()
            try:
                a = time.time()
                f = self._strip()
                now = (a + time.time()) / 2
            except adb.PhoneGone:
                raise
            except Exception:
                break
            seen += 1
            if seen <= 2:  # the first frames can still be the swipe settling or the previous video
                continue
            if first is None:
                first, t_first = f, now
                continue
            diff = self._frame_diff(first, f)
            if diff > LOOP_MOVED:
                left = True
            elif left and diff < LOOP_SAME and now - t_first >= 2.5:
                # Within a frame or two of the loop point: look at the next few frames
                # and take the closest, so the answer is not early by a step.
                best_d, best_t = diff, now
                for _ in range(3):
                    try:
                        a = time.time()
                        g = self._strip()
                        n2 = (a + time.time()) / 2
                    except adb.PhoneGone:
                        raise
                    except Exception:
                        break
                    dg = self._frame_diff(first, g)
                    if dg < best_d:
                        best_d, best_t = dg, n2
                    elif dg > best_d + 1:
                        break
                length = best_t - t_first
                break
        return length, time.time() - t0

    def watch(self):
        t = self.dwell(self.b["watch_seconds"])
        length = None
        if self.b.get("measure_length", True):
            # Watch up to the planned time, and keep going (to the cap) if the loop has not
            # come round yet, so a video longer than the plan still gets measured.
            cap = max(t, float(self.b.get("length_cap", 40)))
            length, spent = self.measure_length(cap)
            if length is None and spent < t:
                self.sleep(t - spent)
            t = spent if length is not None else max(t, spent)
        self.count("videos")
        self.last_length = length
        if length is not None:
            self.lengths.append(length)
            self.log(f"watched video #{self.n['videos']} for {t:.0f}s - it is {length:.1f}s long")
        elif self.b.get("measure_length", True):
            self.log(f"watched video #{self.n['videos']} for {t:.0f}s - length unknown (longer than {t:.0f}s, or too still to tell)")
        else:
            self.log(f"watched video #{self.n['videos']} for {t:.0f}s")

    def already_liked(self):
        """True when the like button says the video is liked. Tapping it then (or
        double-tapping the video, which TikTok treats the same) would UNLIKE it - and
        count that as a like - so a liked video is left alone."""
        for n in self.dev.ui():
            if n["bounds"][0] > self.dev.w * .75 and self.dev.h * .3 < n["bounds"][1] < self.dev.h * .85:
                dsc = n["desc"].lower()
                # "Like video 62K likes" = not liked yet; "Video liked" = liked.
                if dsc.startswith("video liked") or "unlike" in dsc:
                    return True
        return False

    def maybe_like(self):
        b = self.b
        if self.n["likes"] >= b["max_likes"] or not H.chance(b["p_like"]):
            return
        d = self.dev
        if self.already_liked():
            self.log("already liked, leaving it")
            return
        if H.chance(0.6):  # double-tap the video, the natural way
            d.double_tap(H.jitter(d.w * .45, d.w * .08), H.jitter(d.h * .45, d.h * .08))
        else:
            n = self.find(desc="like", region=(.75, .3, 0, .8))
            if not n:
                return
            H.tap_in(d, n)
        self.count("likes")
        self.log(f"liked ({self.n['likes']})")
        self.pause(0.8, 2.0)

    def maybe_save(self):
        b = self.b
        if self.n["saves"] >= b["max_saves"] or not H.chance(b["p_save"]):
            return
        n = self.find(desc="Favourites", region=(.75, .3, 0, .9)) or self.find(desc="Favorites", region=(.75, .3, 0, .9))
        if not n:
            return
        H.tap_in(self.dev, n)
        self.count("saves")
        self.log(f"saved to favourites ({self.n['saves']})")
        self.pause(0.8, 1.8)

    def maybe_follow(self):
        b = self.b
        if self.n["follows"] >= b["max_follows"] or not H.chance(b["p_follow"]):
            return
        n = self.find(desc="Follow ", region=(.75, .2, 0, .8))
        if not n:
            return
        H.tap_in(self.dev, n)
        self.count("follows")
        self.log(f"followed a creator ({self.n['follows']})")
        self.pause(1.0, 2.5)

    def next_video(self):
        if H.chance(self.b["p_rewatch_back"]):
            H.swipe_down(self.dev)
            self.log("swiped back a video")
            self.pause(1.5, 4)
        H.swipe_up(self.dev)
        self.pause(*self.b["swipe_pause"])

    def open_comments(self):
        n = self.find(desc="comment", region=(.75, .3, 0, .85))
        if not n:
            return False
        self.log("reading comments")
        H.tap_in(self.dev, n)
        self.count("comments")
        self.pause(1.5, 3)
        for _ in range(self.rint(self.b["comment_scrolls"])):
            H.swipe_up(self.dev, 0.5)
            self.dwell(self.b["comment_dwell"])
        self.to_feed()
        return True

    def visit_profile(self):
        """Tap the creator's avatar, look around, maybe open one of their videos."""
        n = self.find(desc="profile", region=(.75, .2, 0, .75)) or self.find(desc="creator", region=(.75, .2, 0, .75))
        if not n:
            return False
        self.log("checking creator profile")
        d, b = self.dev, self.b
        H.tap_in(d, n)
        self.count("profiles")
        self.pause(2, 4)
        self.dwell(b["profile_dwell"])
        for _ in range(self.rint(b["profile_scrolls"])):
            H.swipe_up(d, 0.6)
            self.dwell([1.5, 4])
        if H.chance(b["p_profile_video"]):
            d.tap(H.jitter(d.w * .5, d.w * .3), H.jitter(d.h * .72, d.h * .06))  # a grid thumbnail
            self.pause(2, 3.5)
            self.dwell(b["watch_seconds"])
        self.to_feed()
        return True

    def search(self):
        b, d = self.b, self.dev
        if not b["search_queries"]:
            return False
        q = random.choice(b["search_queries"])
        n = self.find(desc="search", region=(.6, 0, 0, .18))
        self.log(f"searching '{q}'")
        if n:
            H.tap_in(d, n)
        else:  # the magnifier can be unlabelled; it sits top-right
            d.tap(H.jitter(d.w * .925, d.w * .015), H.jitter(d.h * .063, d.h * .006))
        self.count("searches")
        self.pause(1.5, 2.5)
        d.text(q)
        self.pause(0.6, 1.4)
        d.key("KEYCODE_ENTER")
        self.pause(3, 5)
        tab = random.choice(b["search_tabs"]) if b["search_tabs"] else "Top"
        if tab != "Top":
            t = self.find(text=tab, region=(0, .05, 0, .2), exact=True)
            if t:
                self.log(f"search tab: {tab}")
                H.tap_in(d, t)
                self.pause(2, 4)
        self.dwell(b["search_dwell"])
        for _ in range(self.rint(b["search_scrolls"])):
            H.swipe_up(d, 0.7)
            self.dwell([1.5, 4])
        if H.chance(b["p_search_open_result"]):
            d.tap(H.jitter(d.w * .3, d.w * .1), H.jitter(d.h * .45, d.h * .08))
            self.pause(2, 4)
            if self.in_app():
                self.dwell(b["watch_seconds"])
                self.maybe_like()
        self.to_feed(tries=7)
        return True

    def switch_tab(self):
        """Peek at the Following feed, then return to For You."""
        n = self.find(text="Following", region=(0, 0, 0, .15), exact=True)
        if not n:
            return False
        self.log("looking at Following feed")
        H.tap_in(self.dev, n)
        self.pause(2, 4)
        for _ in range(random.randint(1, 3)):
            self.dwell(self.b["watch_seconds"])
            self.count("videos")
            H.swipe_up(self.dev)
            self.pause(0.8, 1.6)
        back = self.find(text="For You", region=(0, 0, 0, .15), exact=True)
        if back:
            H.tap_in(self.dev, back)
            self.pause(1.5, 3)
        return True

    # ---- loop --------------------------------------------------------
    def step(self):
        b = self.b
        self.ensure_foreground()
        self.watch()
        self.maybe_like()
        self.maybe_save()
        self.maybe_follow()
        r, acc = random.random(), 0.0
        for p, fn in ((b["p_search"], self.search), (b["p_profile"], self.visit_profile),
                      (b["p_comments"], self.open_comments), (b["p_switch_tab"], self.switch_tab)):
            acc += p
            if r < acc:
                fn()
                break
        self.next_video()

    def run(self, minutes):
        self.start()
        end = time.time() + minutes * 60
        self.log(f"browsing session: about {minutes:g} min")
        try:
            while time.time() < end and not self.stopped():
                if self.b["max_videos"] and self.n["videos"] >= self.b["max_videos"]:
                    self.log("reached max videos for this session")
                    break
                try:
                    self.step()
                    self.n["errors"] = 0
                except Stop:
                    raise
                except Exception as e:
                    self.n["errors"] += 1
                    self.rec("errors")
                    self.log(f"error: {e}")
                    if self.n["errors"] >= self.b["max_errors"]:
                        self.log("too many errors in a row, stopping")
                        break
                    self.pause(2, 4)
                    self.ensure_foreground(force=True)
                if H.chance(self.b["p_idle"]):
                    t = random.uniform(*self.b["idle_seconds"])
                    self.log(f"idle {t:.0f}s")
                    self.sleep(t)
        except Stop:
            self.log("stopped")
        self.log(f"session done: {self.n['videos']} videos, {self.n['likes']} likes, "
                 f"{self.n['saves']} saves, {self.n['profiles']} profiles, {self.n['searches']} searches")
