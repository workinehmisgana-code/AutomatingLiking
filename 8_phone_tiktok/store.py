"""Settings, activity log, daily stats and the post queue. Everything on disk, no deps."""
import copy
import datetime as dt
import json
import os
import re
import shutil
import threading
from collections import deque

HERE = os.path.dirname(os.path.abspath(__file__))
PHONES_DIR = os.path.join(HERE, "phones")
REGISTRY = os.path.join(HERE, "phones.json")
VIDEO_EXT = (".mp4", ".mov", ".m4v", ".webm", ".3gp")

DEFAULTS = {
    # after_job: what to do with TikTok when a job ends. "home" = press Home (the app stays in
    # the background), "close" = force-stop it as well, "open" = leave it on screen.
    "device": {"package": "auto", "after_job": "home"},
    "automation": {"enabled": False},
    "browse": {
        "watch_seconds": [3, 22],
        "swipe_pause": [0.6, 1.4],
        "p_rewatch_back": 0.04,
        "p_like": 0.08,
        "p_save": 0.03,
        "p_follow": 0.0,
        "p_comments": 0.10,
        "comment_scrolls": [1, 3],
        "comment_dwell": [2, 7],
        "p_profile": 0.12,
        "profile_dwell": [6, 20],
        "profile_scrolls": [0, 2],
        "p_profile_video": 0.5,
        "p_search": 0.10,
        "search_queries": ["funny cats", "street food", "football highlights", "cooking recipes", "travel vlog"],
        "search_tabs": ["Top", "Videos", "Users"],
        "search_scrolls": [1, 3],
        "search_dwell": [6, 18],
        "p_search_open_result": 0.9,
        "p_switch_tab": 0.03,
        "p_idle": 0.05,
        "idle_seconds": [8, 30],
        # --- looking like a person ---
        "p_quick_skip": 0.15,   # a video that does not grab you is gone in a second or two
        "p_inbox": 0.03,        # a look at the Inbox tab
        "p_discover": 0.03,     # a look at the Discover tab
        "p_leave_app": 0.02,    # put the phone down for a minute, then come back
        "p_cut_short": 0.10,    # a session that ends early, as if something came up
        "interests": [],        # topics this account is about: likes and searches lean towards them
        "max_videos": 0,
        "max_likes": 15,
        "max_saves": 10,
        "max_follows": 3,
        "max_errors": 5,
    },
    # Day-to-day variation: no real person does the same thing every day. Decided once per day
    # (seeded by the date), so a re-roll or a restart does not change it.
    "variation": {"enabled": True, "p_day_off": 0.04, "p_skip_browse": 0.15, "p_skip_post": 0.08,
                  "weekend_extra_pct": 30},
    "sessions": {
        "enabled": False,
        "windows": [
            {"start": "08:00", "end": "11:00", "minutes": [10, 20]},
            {"start": "13:00", "end": "15:00", "minutes": [10, 20]},
            {"start": "19:00", "end": "22:00", "minutes": [15, 30]},
        ],
    },
    "posting": {
        "enabled": True,
        "dry_run": True,
        "windows": [{"start": "09:00", "end": "12:00"}, {"start": "18:00", "end": "21:00"}],
        "captions": [],
        "hashtags": [],
        "hashtags_per_post": [2, 4],
        "min_battery": 15,
        "grace_minutes": 30,
        "retry_minutes": 5,
        "max_tries": 3,
    },
}

def _merge(base, over):
    out = copy.deepcopy(base)
    for k, v in (over or {}).items():
        if k in out and isinstance(out[k], dict) and isinstance(v, dict):
            out[k] = _merge(out[k], v)
        else:
            out[k] = v
    return out


def _num(v, d):
    try:
        return float(v)
    except Exception:
        return d


def _range(v, d, lo=0.0, hi=1e6, integer=False):
    try:
        a, b = float(v[0]), float(v[1])
    except Exception:
        a, b = d
    a, b = max(lo, min(hi, a)), max(lo, min(hi, b))
    if a > b:
        a, b = b, a
    return [int(a), int(b)] if integer else [round(a, 2), round(b, 2)]


def _hhmm(v, d):
    m = re.fullmatch(r"\s*(\d{1,2}):(\d{2})\s*", str(v))
    if m and int(m[1]) < 24 and int(m[2]) < 60:
        return f"{int(m[1]):02d}:{m[2]}"
    return d


def clean(s):
    """Fill missing keys and clamp values so a bad form entry can't wedge the runner."""
    s = _merge(DEFAULTS, s)
    b, D = s["browse"], DEFAULTS["browse"]
    for k in ("watch_seconds", "swipe_pause", "comment_dwell", "profile_dwell", "search_dwell", "idle_seconds"):
        b[k] = _range(b[k], D[k], 0.2, 3600)
    for k in ("comment_scrolls", "profile_scrolls", "search_scrolls"):
        b[k] = _range(b[k], D[k], 0, 20, True)
    for k in [k for k in D if k.startswith("p_")]:
        b[k] = round(max(0.0, min(1.0, _num(b[k], D[k]))), 3)
    for k in ("max_videos", "max_likes", "max_saves", "max_follows", "max_errors"):
        b[k] = int(max(0, _num(b[k], D[k])))
    b["search_queries"] = [str(q).strip() for q in b["search_queries"] if str(q).strip()]
    b["interests"] = [str(q).strip().lower() for q in b["interests"] if str(q).strip()]
    b["search_tabs"] = [t for t in b["search_tabs"] if t in ("Top", "Videos", "Users")]
    v = s["variation"]
    v["enabled"] = bool(v["enabled"])
    for k in ("p_day_off", "p_skip_browse", "p_skip_post"):
        v[k] = round(max(0.0, min(1.0, _num(v[k], DEFAULTS["variation"][k]))), 3)
    v["weekend_extra_pct"] = int(max(0, min(200, _num(v["weekend_extra_pct"], 30))))
    s["sessions"]["enabled"] = bool(s["sessions"]["enabled"])
    s["sessions"]["windows"] = [
        {"start": _hhmm(w.get("start"), "08:00"), "end": _hhmm(w.get("end"), "09:00"),
         "minutes": _range(w.get("minutes"), [10, 20], 1, 240, True)}
        for w in s["sessions"]["windows"] if isinstance(w, dict)]
    p = s["posting"]
    p["enabled"], p["dry_run"] = bool(p["enabled"]), bool(p["dry_run"])
    p["windows"] = [{"start": _hhmm(w.get("start"), "09:00"), "end": _hhmm(w.get("end"), "10:00")}
                    for w in p["windows"] if isinstance(w, dict)]
    p["captions"] = [str(c).strip() for c in p["captions"] if str(c).strip()]
    p["hashtags"] = ["#" + str(h).strip().lstrip("#") for h in p["hashtags"] if str(h).strip().lstrip("#")]
    p["hashtags_per_post"] = _range(p["hashtags_per_post"], [2, 4], 0, 10, True)
    for k, d, lo, hi in (("min_battery", 15, 0, 100), ("grace_minutes", 30, 0, 600),
                         ("retry_minutes", 5, 1, 120), ("max_tries", 3, 1, 10)):
        p[k] = int(max(lo, min(hi, _num(p[k], d))))
    s["automation"]["enabled"] = bool(s["automation"]["enabled"])
    if s["device"].get("after_job") not in ("open", "home", "close"):
        s["device"]["after_job"] = "home"
    return s


def safe_name(name):
    base = os.path.basename(name.replace("\\", "/"))
    base = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._") or "video.mp4"
    return base


class Store:
    """Everything one phone owns: settings, activity log, daily stats, post queue, plan."""

    def __init__(self, root, name=""):
        self.root, self.name, self.account = root, name, ""
        self.settings_path = os.path.join(root, "settings.json")
        self.stats_path = os.path.join(root, "stats.json")
        self.log_path = os.path.join(root, "activity.log")
        self.plan_path = os.path.join(root, "plan.json")
        self.queue = os.path.join(root, "queue")
        self.posted = os.path.join(self.queue, "posted")
        os.makedirs(self.posted, exist_ok=True)
        self._lock = threading.RLock()
        self._ring = deque(maxlen=400)
        self._seq = 0

    # settings
    def load(self):
        with self._lock:
            try:
                with open(self.settings_path, encoding="utf-8") as f:
                    return clean(json.load(f))
            except Exception:
                return clean({})

    def save(self, s):
        s = clean(s)
        with self._lock:
            tmp = self.settings_path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(s, f, indent=2, ensure_ascii=False)
            os.replace(tmp, self.settings_path)
        return s

    # log
    def log(self, msg):
        line = f"{dt.datetime.now():%H:%M:%S}  {msg}"
        with self._lock:
            self._seq += 1
            self._ring.append((self._seq, line))
            try:
                with open(self.log_path, "a", encoding="utf-8") as f:
                    f.write(f"{dt.datetime.now():%Y-%m-%d} {line}\n")
            except OSError:
                pass
        try:
            print(f"[{self.name or os.path.basename(self.root)}] {line}", flush=True)
        except Exception:
            pass

    def log_since(self, seq=0):
        with self._lock:
            return [(i, l) for i, l in self._ring if i > seq]

    # stats
    def _read_stats(self):
        try:
            with open(self.stats_path, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}

    def record(self, kind, n=1):
        day = dt.date.today().isoformat()
        with self._lock:
            st = self._read_stats()
            d = st.setdefault(day, {})
            d[kind] = d.get(kind, 0) + n
            with open(self.stats_path, "w", encoding="utf-8") as f:
                json.dump(st, f)

    def stats(self):
        st = self._read_stats()
        today = st.get(dt.date.today().isoformat(), {})
        total = {}
        for d in st.values():
            for k, v in d.items():
                total[k] = total.get(k, 0) + v
        days = sorted(st)[-14:]
        return {"today": today, "total": total, "days": {d: st[d] for d in days}}

    # queue
    def queue_list(self):
        os.makedirs(self.queue, exist_ok=True)
        names = [n for n in os.listdir(self.queue)
                 if n.lower().endswith(VIDEO_EXT) and os.path.isfile(os.path.join(self.queue, n))]
        out = []
        for n in sorted(names, key=lambda n: (os.path.getmtime(os.path.join(self.queue, n)), n)):  # oldest first
            p = os.path.join(self.queue, n)
            cap = os.path.splitext(p)[0] + ".txt"
            caption = ""
            if os.path.exists(cap):
                with open(cap, encoding="utf-8") as f:
                    caption = f.read().strip()
            out.append({"name": n, "mb": round(os.path.getsize(p) / 1e6, 1), "caption": caption})
        return out

    def queue_set_caption(self, name, caption):
        p = os.path.splitext(os.path.join(self.queue, safe_name(name)))[0] + ".txt"
        if caption.strip():
            with open(p, "w", encoding="utf-8") as f:
                f.write(caption.strip())
        elif os.path.exists(p):
            os.remove(p)

    def queue_promote(self, name):
        """Make this video the next one to post (queue order is by file time, oldest first)."""
        items = self.queue_list()
        target = os.path.join(self.queue, safe_name(name))
        if items and os.path.exists(target):
            oldest = min(os.path.getmtime(os.path.join(self.queue, i["name"])) for i in items)
            os.utime(target, (oldest - 1, oldest - 1))

    def queue_delete(self, name):
        base = os.path.join(self.queue, safe_name(name))
        for p in (base, os.path.splitext(base)[0] + ".txt"):
            if os.path.exists(p):
                os.remove(p)

    def posted_list(self):
        os.makedirs(self.posted, exist_ok=True)
        return sorted(n for n in os.listdir(self.posted) if n.lower().endswith(VIDEO_EXT))[-20:]


# ---- the phones registry --------------------------------------------
_reg_lock = threading.RLock()
_stores = {}


def registry():
    with _reg_lock:
        try:
            with open(REGISTRY, encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return []


def _write_registry(items):
    with open(REGISTRY, "w", encoding="utf-8") as f:
        json.dump(items, f, indent=1)


def _handle(a):
    """'@Maki.Does.AI ' -> 'maki.does.ai'"""
    return re.sub(r"[^a-z0-9._]", "", str(a or "").lower())


def add_phone(name, hw, account=""):
    """Add one entry to the registry. An entry is one TikTok ACCOUNT on one phone: it has its
    own settings, queue, schedule and log. A phone can hold several entries, one per account
    (each named by its TikTok handle); the first needs no handle, any further one does."""
    account = _handle(account)
    with _reg_lock:
        items = registry()
        same = [p for p in items if p["hw"] == hw]
        if same and not account:
            raise ValueError("that phone is already added; to add another TikTok account on it, give the account's @handle")
        if account and any(_handle(p.get("account")) == account for p in same):
            raise ValueError(f"@{account} is already added on that phone")
        # Never reuse the id of a folder that is still on disk: removing a phone keeps its
        # folder, and a new phone given the same id would inherit that one's settings and queue.
        used = [int(p["id"][1:]) for p in items if p["id"][1:].isdigit()]
        try:
            used += [int(d[1:]) for d in os.listdir(PHONES_DIR) if re.fullmatch(r"p\d+", d)]
        except OSError:
            pass
        n = 1 + max(used or [0])
        p = {"id": f"p{n}", "name": (name or (f"@{account}" if account else f"Phone {n}")).strip(), "hw": hw}
        if account:
            p["account"] = account
        items.append(p)
        _write_registry(items)
        return p


def set_account(pid, account):
    """Which TikTok account an entry drives ('' = whatever is signed in on the phone)."""
    account = _handle(account)
    with _reg_lock:
        items = registry()
        me = next((p for p in items if p["id"] == pid), None)
        if me is None:
            raise ValueError("no such entry")
        if account and any(p["id"] != pid and p["hw"] == me["hw"] and _handle(p.get("account")) == account for p in items):
            raise ValueError(f"@{account} is already added on that phone")
        if account:
            me["account"] = account
        else:
            me.pop("account", None)
        _write_registry(items)
        if pid in _stores:
            _stores[pid].account = account
        return me


def rename_phone(pid, name):
    with _reg_lock:
        items = registry()
        for p in items:
            if p["id"] == pid and name.strip():
                p["name"] = name.strip()
                if pid in _stores:
                    _stores[pid].name = p["name"]
        _write_registry(items)


def remove_phone(pid):
    """Stop managing a phone. Its folder (settings, queue, history) is kept on disk."""
    with _reg_lock:
        _write_registry([p for p in registry() if p["id"] != pid])
        _stores.pop(pid, None)


def store_for(phone):
    with _reg_lock:
        st = _stores.get(phone["id"])
        if st is None:
            st = _stores[phone["id"]] = Store(os.path.join(PHONES_DIR, phone["id"]), phone["name"])
        st.account = _handle(phone.get("account"))
        return st


def migrate_single_phone(hw):
    """Before multi-phone support everything lived in this folder. Adopt it as the first phone."""
    with _reg_lock:
        if os.path.exists(REGISTRY):
            return
        old = ["settings.json", "stats.json", "activity.log", "plan.json", "queue"]
        if not hw or not any(os.path.exists(os.path.join(HERE, o)) for o in old):
            return
        p = add_phone("My phone", hw)
        dest = os.path.join(PHONES_DIR, p["id"])
        os.makedirs(dest, exist_ok=True)
        for o in old:
            src = os.path.join(HERE, o)
            if os.path.exists(src):
                shutil.move(src, os.path.join(dest, o))
