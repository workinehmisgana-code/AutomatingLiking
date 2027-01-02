"""Thin adb wrapper: pairing, connecting, input, screen inspection."""
import os
import random
import re
import shutil
import subprocess
import threading
import time
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
# The copy that get_adb.py puts beside this program, so the folder works on its own.
LOCAL_ADB = os.path.join(HERE, "platform-tools", "adb.exe")
# Only a last resort: a copy inside somebody's Android Studio install.
SDK_ADB = os.path.expandvars(r"%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe")


def which_adb():
    """The adb that exists on this machine, or None."""
    env = os.environ.get("ADB")
    if env and os.path.exists(env):
        return env
    for c in (LOCAL_ADB, shutil.which("adb"), SDK_ADB):
        if c and os.path.exists(c):
            return c
    return None


def find_adb():
    return which_adb() or "adb"


def _env():
    env = dict(os.environ)
    env["ADB_MDNS_OPENSCREEN"] = "1"  # without this, Wi-Fi discovery finds nothing here
    return env


class PhoneGone(RuntimeError):
    """The phone stopped answering (unplugged, Wi-Fi dropped, wireless debugging off)."""


_GONE = re.compile(r"device (?:'[^']*' )?(?:not found|offline|unauthorized)|no devices/emulators|connection (?:reset|refused|timed out)|closed", re.I)


def _wait_back(serial, seconds):
    """Wait for `serial` to be listed as a working device again. USB cables and ports drop
    out for a few seconds at a time and come back under the same serial."""
    end = time.time() + seconds
    while time.time() < end:
        time.sleep(2)
        try:
            if any(s == serial and st == "device" for s, st in devices()):
                return True
        except Exception:
            pass
    return False


def raw(*args, serial=None, timeout=30, binary=False, patience=0):
    """Run adb. With `patience` (seconds) a phone that drops off is waited for and the command
    run once more, so a connection that blinks does not fail a whole job; without it a lost
    phone raises PhoneGone straight away."""
    cmd = [find_adb()] + (["-s", serial] if serial else []) + list(args)
    try:
        r = subprocess.run(cmd, capture_output=True, timeout=timeout, env=_env())
    except subprocess.TimeoutExpired:
        # A hung adb call used to escape as a bare TimeoutExpired, which every caller
        # then treated as an unknown crash. Say what happened instead.
        raise PhoneGone(f"adb did not answer within {timeout}s ({' '.join(map(str, args))[:60]})")
    out = r.stdout if binary else r.stdout.decode("utf-8", "replace")
    err = r.stderr.decode("utf-8", "replace")
    # With the phone gone adb prints the reason on stderr and nothing on stdout, so every
    # read came back EMPTY and the loops above carried on tapping a screen they could not
    # see. A failed call whose error says the device is gone is raised, not returned.
    if serial and r.returncode != 0 and _GONE.search(err):
        if patience and _wait_back(serial, patience):
            return raw(*args, serial=serial, timeout=timeout, binary=binary, patience=0)
        raise PhoneGone(err.strip().splitlines()[0][:160] if err.strip() else "phone not reachable")
    return r.returncode, out, err


def pair(hostport, code):
    rc, out, err = raw("pair", hostport, code)
    return (out + err).strip()


def connect(hostport):
    rc, out, err = raw("connect", hostport)
    return (out + err).strip()


def devices():
    _, out, _ = raw("devices")
    found = []
    for line in out.splitlines()[1:]:
        parts = line.split()
        if len(parts) >= 2:
            found.append((parts[0], parts[1]))
    return found


_phones_cache = {"t": 0.0, "v": []}
_phones_lock = threading.Lock()


def _wireless(t):
    return "_adb-tls" in t or ":" in t


def phone_list(max_age=6.0):
    """Every attached phone once, however many ways it is attached (USB + Wi-Fi).
    [{"hw": hardware serial, "model": str, "transports": [adb serials, wireless first]}]"""
    with _phones_lock:
        if time.time() - _phones_cache["t"] < max_age:
            return _phones_cache["v"]
        by = {}
        for t in [s for s, st in devices() if st == "device"]:
            try:
                _, out, _ = raw("shell", "getprop ro.serialno; getprop ro.product.model", serial=t, timeout=8)
            except subprocess.TimeoutExpired:
                continue
            lines = [x.strip() for x in out.splitlines() if x.strip()]
            if not lines:
                continue
            p = by.setdefault(lines[0], {"hw": lines[0], "model": lines[1] if len(lines) > 1 else "", "transports": []})
            p["transports"].append(t)
        for p in by.values():
            p["transports"].sort(key=lambda x: 0 if _wireless(x) else 1)
        _phones_cache.update(t=time.time(), v=list(by.values()))
        return _phones_cache["v"]


def forget_phones():
    _phones_cache["t"] = 0.0


def _pick_transport(transports):
    """Wireless first, but only if it answers (Wi-Fi can drop while the cable still works)."""
    for t in transports:
        try:
            if raw("shell", "echo", "ok", serial=t, timeout=5)[1].strip() == "ok":
                return t
        except subprocess.TimeoutExpired:
            continue
    return transports[0]


class Device:
    def __init__(self, hw=None, serial=None):
        if serial is None:
            phones = phone_list(max_age=0)
            if hw:
                m = [p for p in phones if p["hw"] == hw]
                if not m:
                    raise RuntimeError(f"phone {hw} is not connected")
                phone = m[0]
            elif len(phones) == 1:
                phone = phones[0]
            elif not phones:
                raise RuntimeError("No phone connected. Pair and connect it from the dashboard's Phones page.")
            else:
                raise RuntimeError("Several phones are connected; say which one")
            serial = _pick_transport(phone["transports"]) if len(phone["transports"]) > 1 else phone["transports"][0]
            hw = phone["hw"]
        self.hw = hw
        self.serial = serial
        self.patience = 0  # seconds to wait for the phone to come back after a drop (set by jobs)
        self.w, self.h = self._size()

    def sh(self, *args, timeout=30):
        _, out, _ = raw("shell", *args, serial=self.serial, timeout=timeout, patience=self.patience)
        return out

    def _size(self):
        m = re.search(r"(\d+)x(\d+)", self.sh("wm", "size"))
        if not m:
            raise RuntimeError("Could not read screen size")
        return int(m.group(1)), int(m.group(2))

    # ---- input -------------------------------------------------------
    def tap(self, x, y):
        """A finger rests on the glass for 50-120 ms; `input tap` presses for none at all.
        A swipe that ends where it began is the same thing with a press time."""
        x, y = int(x), int(y)
        self.sh("input", "swipe", str(x), str(y), str(x + random.choice((-1, 0, 0, 1))), str(y),
                str(random.randint(50, 120)))

    def double_tap(self, x, y):
        x, y = int(x), int(y)
        a, b = random.randint(40, 85), random.randint(40, 85)
        gap = random.randint(70, 140) / 1000
        self.sh(f"input swipe {x} {y} {x} {y} {a}; sleep {gap:.3f}; input swipe {x + 1} {y} {x + 1} {y} {b}")

    def swipe(self, x1, y1, x2, y2, ms):
        self.sh("input", "swipe", *[str(int(v)) for v in (x1, y1, x2, y2, ms)])

    def key(self, name):
        self.sh("input", "keyevent", name)

    def back(self):
        self.key("KEYCODE_BACK")

    def text(self, s):
        """Type ASCII text. `input text` can't do non-ASCII, so those characters are dropped."""
        safe = re.sub(r"[^A-Za-z0-9 ._@#!?,:+=/-]", "", s).replace(" ", "%s")
        for i in range(0, len(safe), 80):  # chunks keep one long caption from stalling the shell
            self.sh("input", "text", "'" + safe[i:i + 80] + "'")

    def keyboard_shown(self):
        return "mInputShown=true" in self.sh("dumpsys input_method | grep mInputShown")

    def battery(self):
        """(percent, charging) or (None, None)."""
        out = self.sh("dumpsys", "battery")
        lv = re.search(r"level:\s*(\d+)", out)
        ac = re.search(r"(AC|USB|Wireless) powered:\s*true", out)
        return (int(lv.group(1)) if lv else None, bool(ac))

    def wake(self):
        if "mWakefulness=Awake" not in self.sh("dumpsys", "power | grep mWakefulness="):
            self.key("KEYCODE_WAKEUP")
            time.sleep(0.6)
            self.swipe(self.w // 2, int(self.h * .8), self.w // 2, int(self.h * .3), 250)

    # ---- state -------------------------------------------------------
    def foreground(self):
        out = self.sh("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'")
        return out

    def has_package(self, pkg):
        return f"package:{pkg}" in self.sh("pm", "list", "packages", "--user", "0").split()

    def launch(self, pkg):
        self.sh("monkey", "-p", pkg, "-c", "android.intent.category.LAUNCHER", "1")

    def screenshot(self, path):
        _, out, _ = raw("exec-out", "screencap", "-p", serial=self.serial, binary=True, timeout=30, patience=self.patience)
        with open(path, "wb") as f:
            f.write(out)

    def ui(self):
        """Return a list of visible nodes: dict(text, desc, id, bounds, clickable)."""
        # The old file is removed first: when a dump FAILS (TikTok is busy animating) the
        # previous screen's file is still there, and it was read as if it were this one.
        root = None
        for attempt in range(2):
            self.sh("rm", "-f", "/sdcard/ui.xml")
            self.sh("uiautomator", "dump", "/sdcard/ui.xml", timeout=60)
            _, xml, _ = raw("exec-out", "cat", "/sdcard/ui.xml", serial=self.serial, timeout=20, patience=self.patience)
            try:
                root = ET.fromstring(xml[xml.index("<"):])
                break
            except Exception:
                time.sleep(1.0)
        if root is None:
            return []
        nodes = []
        for n in root.iter("node"):
            m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", n.get("bounds", ""))
            if not m:
                continue
            x1, y1, x2, y2 = map(int, m.groups())
            nodes.append({
                "text": n.get("text", ""),
                "desc": n.get("content-desc", ""),
                "id": n.get("resource-id", ""),
                "bounds": (x1, y1, x2, y2),
                "center": ((x1 + x2) // 2, (y1 + y2) // 2),
                "clickable": n.get("clickable") == "true",
            })
        return nodes
