"""Upload a queued video to TikTok through the phone's own Create flow:
push file -> Create -> gallery -> newest video -> Next -> Next -> caption -> Post."""
import os
import random
import shutil
import time

import adb
import human as H
from tiktok import Session, Stop

REMOTE_DIR = "/sdcard/Movies/TikTokQueue"


def pick_next(st):
    q = st.queue_list()
    return q[0] if q else None


def build_caption(item, p):
    base = item.get("caption") or (random.choice(p["captions"]) if p["captions"] else "")
    tags = []
    if p["hashtags"]:
        n = min(len(p["hashtags"]), random.randint(*p["hashtags_per_post"]))
        tags = random.sample(p["hashtags"], n)
    if "#" not in base:
        base = (base + " " + " ".join(tags)).strip()
    return base[:2000]


def _tap_text(s, text, region=None, exact=True, wait=(1.5, 2.5)):
    n = s.find(text=text, region=region, exact=exact)
    if not n:
        return False
    H.tap_in(s.dev, n)
    s.pause(*wait)
    return True


def _wait_for(s, pred, timeout, every=1.5):
    end = time.time() + timeout
    while time.time() < end:
        nodes = s.dev.ui()
        hit = pred(nodes)
        if hit:
            return hit
        s.sleep(every)
    return None


def post_next(dev, cfg, st, log=None, stop=lambda: False):
    """Returns (status, message). status: posted | dry_run | empty | failed."""
    p = cfg["posting"]
    log = log or st.log
    item = pick_next(st)
    if not item:
        return "empty", "queue is empty"
    name = item["name"]
    local = os.path.join(st.queue, name)
    remote = f"{REMOTE_DIR}/{name}"
    caption = build_caption(item, p)
    if any(ord(c) > 127 for c in caption):
        log("note: the caption has non-English characters; the phone can only type plain ASCII, so they're dropped")
    pct, charging = dev.battery()
    if pct is not None and pct < p["min_battery"] and not charging:
        return fail(f"battery {pct}% is under the {p['min_battery']}% minimum (and not charging)")

    s = Session(dev, cfg, log=log, rec=st.record, stop=stop)

    n_step = [0]

    def step(msg):
        log(msg)
        d = os.environ.get("POSTER_DEBUG")  # set to a folder to keep a screenshot at every step
        if d:
            n_step[0] += 1
            dev.screenshot(os.path.join(d, f"{n_step[0]:02d}.png"))

    def fail(msg):
        try:  # keep what the phone was showing, so a failure can be diagnosed
            dev.screenshot(os.path.join(st.root, "last_failure.png"))
        except Exception:
            pass
        return "failed", msg

    try:
        log(f"posting {name} ({item['mb']} MB), caption: {caption or '(none)'}")
        dev.sh("mkdir", "-p", REMOTE_DIR)
        rc, out, err = adb.raw("push", local, remote, serial=dev.serial, timeout=600)
        if rc != 0:
            return fail(f"adb push failed: {(out + err).strip()[:200]}")
        dev.sh("touch", f"'{remote}'")
        dev.sh("am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", f"file://{remote}")
        s.sleep(3)
        # The media scanner can take a few seconds on a busy phone: ask again before giving up.
        for _ in range(4):
            newest = dev.sh("content query --uri content://media/external/video/media --projection _data "
                            "--sort 'date_added DESC' | head -1")
            if name in newest:
                break
            s.sleep(3)
        else:
            return fail("the phone's gallery didn't register the video")

        s.start()
        s.to_feed()
        step("step: opening Create")
        # --- Create -> gallery
        nav = s.find(desc="Create", region=(0, .88, 0, 1))
        if not nav:
            return fail("couldn't find the Create button")
        H.tap_in(dev, nav)
        s.pause(2.5, 4)
        picker = lambda nodes: s.find(text="Recents", nodes=nodes)
        for _ in range(3):  # Create reopens in whichever mode was used last
            nodes = dev.ui()
            if picker(nodes):
                break
            if s.find(text="Add sound", nodes=nodes):  # camera: the gallery shortcut is the unlabelled thumbnail bottom-left
                dev.tap(dev.w * 0.104, dev.h * 0.905)
            elif s.find(text="New video", nodes=nodes):  # editing studio: switch to the camera tab
                cam = s.find(text="CAMERA", region=(0, .88, 0, 1), nodes=nodes, exact=True)
                H.tap_in(dev, cam) if cam else dev.tap(dev.w * 0.27, dev.h * 0.906)
            else:
                s.pause(1.5, 2.5)
                continue
            s.pause(2.5, 4)
        if not _wait_for(s, picker, 15):
            return fail("the gallery picker didn't open")
        step("step: gallery open, choosing the newest video")
        # --- newest video
        _tap_text(s, "Videos", region=(0, .05, 0, .2))
        # The grid is 3 columns starting under the tab row; the first cell can be a "Camera" shortcut.
        cell = dev.w / 3
        first = 1 if s.find(text="Camera", region=(0, .1, .5, .4), exact=True) else 0
        top = s.find(text="Videos", region=(0, .05, 0, .2), exact=True)
        y0 = top["bounds"][3] if top else dev.h * 0.13
        dev.tap(cell * (first + 0.5), y0 + cell / 2)
        s.pause(3, 4.5)
        step("step: preview, tapping Next")
        # preview page: the red Next pill (unlabelled in the accessibility tree)
        nxt = s.find(text="Next", region=(.4, .85, 0, 1))
        if nxt:
            H.tap_in(dev, nxt)
        else:
            dev.tap(dev.w * 0.73, dev.h * 0.912)
        s.pause(4, 6)
        step("step: editor, tapping Next")
        # editor page
        nxt = _wait_for(s, lambda nodes: s.find(text="Next", region=(.4, .85, 0, 1), nodes=nodes), 20)
        if not nxt:
            return fail("never reached the video editor")
        H.tap_in(dev, nxt)
        s.pause(3, 5)
        step("step: post page, writing the caption")
        # post page
        box = _wait_for(s, lambda nodes: s.find(text="Add description", nodes=nodes)
                        or s.find(text="Describe your post", nodes=nodes), 25)
        if not box:
            return fail("never reached the post page")
        if caption:
            H.tap_in(dev, box)
            s.pause(1, 2)
            H.type_text(dev, caption + " ", stop=stop)  # a trailing space closes TikTok's hashtag suggestion list
            s.pause(1, 2)
            if dev.keyboard_shown():
                dev.back()
                s.pause(0.8, 1.5)
        step("step: caption done, looking for Post")
        post_btn = None
        for _ in range(3):
            post_btn = s.find(text="Post", region=(.4, .85, 0, 1), exact=True)
            if post_btn:
                break
            dev.back()  # suggestions or keyboard still covering the page
            s.pause(1, 1.8)
        if not post_btn:
            return fail("couldn't find the Post button")
        if p["dry_run"]:
            log("DRY RUN: reached the final Post screen, not publishing (switch off 'dry run' to publish)")
            return "dry_run", "reached the Post screen and stopped"
        s.dwell([3, 14])  # a last look over it before pressing Post
        H.tap_in(dev, post_btn)
        log("tapped Post, waiting for the upload to hand off")
        s.pause(5, 8)
        done = _wait_for(s, lambda nodes: not s.find(text="Add description", nodes=nodes)
                         and s.find(desc="Home", region=(0, .88, 0, 1), nodes=nodes), 90, every=3)
        if not done:
            return fail("TikTok never left the post page (it may still be uploading, check the phone)")
        os.makedirs(st.posted, exist_ok=True)
        shutil.move(local, os.path.join(st.posted, f"{time.strftime('%Y%m%d-%H%M')}-{name}"))
        side = os.path.splitext(local)[0] + ".txt"
        if os.path.exists(side):
            shutil.move(side, os.path.join(st.posted, os.path.basename(side)))
        st.record("posts")
        try:  # having posted, a person goes and looks at it
            if H.chance(0.75):
                s.pause(4, 12)
                s.to_feed()
                prof = s.find(desc="Profile", region=(0, .88, 0, 1))
                if prof:
                    log("looking at the new post on the profile")
                    H.tap_in(dev, prof)
                    s.pause(2.5, 4)
                    s.dwell([8, 25])
        except Stop:
            raise
        except Exception:
            pass
        return "posted", f"posted {name}"
    except Stop:
        return fail("stopped")
    except Exception as e:
        # Anything else (the phone dropped off Wi-Fi, an adb call hung): a failed post with
        # a reason and a screenshot, not an exception the caller has to guess about.
        return fail(f"{type(e).__name__}: {e}")
    finally:
        try:
            dev.sh("rm", "-f", f"'{remote}'")
            dev.sh("am", "broadcast", "-a", "android.intent.action.MEDIA_SCANNER_SCAN_FILE", "-d", f"file://{remote}")
            s.pkg = s.pkg or None
            if s.pkg:
                s.to_feed(tries=16)
        except Exception:
            pass
