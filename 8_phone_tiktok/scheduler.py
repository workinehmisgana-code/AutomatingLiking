"""One Worker per phone: its own job runner, daily plan and scheduler thread.
Phones never share a lock, a plan or a queue, so each runs independently."""
import datetime as dt
import json
import random
import threading
import time

import accounts
import adb
import poster
import tiktok

# ONE JOB PER PHONE AT A TIME. Several accounts can live on one phone (each has its own Worker,
# schedule and queue), but they share its screen, so the phone's lock is taken for the whole of
# a job. An account whose time has come while the phone is busy simply waits for the next
# tick, and misses its window only if the wait outlasts the grace period.
_hw_locks = {}
_hw_guard = threading.Lock()


def hw_lock(hw):
    with _hw_guard:
        return _hw_locks.setdefault(hw, threading.Lock())


# ---- daily plan (pure functions over one phone's store) -------------
def _parse(day, hhmm):
    h, m = map(int, hhmm.split(":"))
    return dt.datetime.combine(day, dt.time(h, m))


def _window(day, w):
    a, b = _parse(day, w["start"]), _parse(day, w["end"])
    if b <= a:
        b += dt.timedelta(days=1)  # overnight window
    return a, b


def _roll(day, w, now=None):
    a, b = _window(day, w)
    if now and a < now < b:  # started mid-window: pick from what's left
        a = now + dt.timedelta(minutes=1)
    if a >= b:
        a = b - dt.timedelta(minutes=1)
    return a + dt.timedelta(seconds=random.uniform(0, (b - a).total_seconds()))


def _sig(kind, w):
    return f"{kind}|{w['start']}|{w['end']}|{w.get('minutes', '')}"


def load_plan(st):
    try:
        with open(st.plan_path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"date": "", "items": []}


def save_plan(st, plan):
    with open(st.plan_path, "w", encoding="utf-8") as f:
        json.dump(plan, f, indent=1)


def sync_plan(st, cfg, reroll=False):
    """Make today's plan match the settings. Finished items are kept; pending ones whose window
    changed get a fresh random time; reroll=True re-rolls every pending item."""
    today = dt.date.today()
    plan = load_plan(st)
    if plan.get("date") != today.isoformat():
        plan = {"date": today.isoformat(), "items": []}
    old = {it["id"]: it for it in plan["items"]}
    items = []
    wanted = ([("post", i, w) for i, w in enumerate(cfg["posting"]["windows"])] if cfg["posting"]["enabled"] else [])
    if cfg["sessions"]["enabled"]:
        wanted += [("browse", i, w) for i, w in enumerate(cfg["sessions"]["windows"])]
    now = dt.datetime.now()
    var = cfg["variation"]
    # Decided from the DATE and this phone, not drawn fresh: a re-roll, a restart or the next
    # tick must not turn a rest day into a working one (or the reverse).
    day_off = var["enabled"] and random.Random(f"{today}|{st.root}|off").random() < var["p_day_off"]
    weekend = today.weekday() >= 5
    for kind, i, w in wanted:
        iid, sig = f"{kind}-{i}", _sig(kind, w)
        prev = old.get(iid)
        if prev and prev["sig"] == sig and (prev["status"] != "pending" or not reroll):
            items.append(prev)
            continue
        a, b = _window(today, w)
        item = {"id": iid, "kind": kind, "sig": sig, "window": [w["start"], w["end"]],
                "at": _roll(today, w, now).isoformat(timespec="seconds"),
                "end": b.isoformat(timespec="seconds"), "status": "pending", "tries": 0, "note": ""}
        if kind == "browse":
            item["minutes"] = random.randint(*w["minutes"])
            if var["enabled"] and weekend:  # longer sessions at the weekend
                item["minutes"] = int(item["minutes"] * (1 + var["weekend_extra_pct"] / 100))
        if var["enabled"]:
            skip_p = var["p_skip_post"] if kind == "post" else var["p_skip_browse"]
            if day_off:
                item["status"], item["note"] = "skipped", "day off: not every day looks the same"
            elif random.Random(f"{today}|{st.root}|{iid}").random() < skip_p:
                item["status"], item["note"] = "skipped", "rest: not every day looks the same"
        items.append(item)
    plan["items"] = sorted(items, key=lambda x: x["at"])
    save_plan(st, plan)
    return plan


# ---- one phone ------------------------------------------------------
class Worker:
    def __init__(self, phone, st):
        self.phone, self.st, self.hw = phone, st, phone["hw"]
        self.lock = threading.Lock()
        self.hw_lock = hw_lock(self.hw)
        self.stop_flag = threading.Event()
        self.job = None  # {"kind","label","started"}
        self.last = None  # {"kind","status","message","at"}
        self._quit = threading.Event()
        self._thread = None
        self._dev = {"t": 0.0, "v": None}

    # -- device status (cached, never raises) --
    def device_status(self):
        if time.time() - self._dev["t"] < 8 and self._dev["v"]:
            return self._dev["v"]
        v = {"connected": False, "hw": self.hw}
        try:
            m = [p for p in adb.phone_list() if p["hw"] == self.hw]
            if m:
                v.update(connected=True, model=m[0]["model"], via="Wi-Fi" if adb._wireless(m[0]["transports"][0]) else "USB")
                if not self.busy() and not self.phone_busy():  # no adb traffic while a job drives the phone
                    d = adb.Device(hw=self.hw)
                    pct, charging = d.battery()
                    v.update(battery=pct, charging=charging, screen=f"{d.w}x{d.h}",
                             tiktok=any(d.has_package(p) for p in tiktok.PACKAGES))
                elif self._dev["v"]:
                    v.update({k: self._dev["v"].get(k) for k in ("battery", "charging", "screen", "tiktok")})
        except Exception as e:
            v["error"] = str(e)
        self._dev.update(t=time.time(), v=v)
        return v

    # -- jobs --
    def busy(self):
        return self.job is not None

    def phone_busy(self):
        """Another account on the same phone is running a job."""
        return self.hw_lock.locked() and not self.busy()

    def start_job(self, kind, minutes=None, on_done=None):
        if not self.lock.acquire(blocking=False):
            return False, "this phone is busy with another job"
        if not self.hw_lock.acquire(blocking=False):
            self.lock.release()
            return False, "the phone is busy with another account's job"
        self.stop_flag.clear()
        self.job = {"kind": kind, "label": f"browsing ~{minutes:g} min" if kind == "browse" else "posting a video",
                    "started": time.time()}
        threading.Thread(target=self._run, args=(kind, minutes, on_done), daemon=True).start()
        return True, "started"

    def stop(self):
        self.stop_flag.set()

    def _run(self, kind, minutes, on_done):
        st = self.st
        status, msg = "failed", ""
        dev = cfg = None
        try:
            cfg = st.load()
            dev = adb.Device(hw=self.hw)
            dev.patience = 60  # a USB or Wi-Fi blink of up to a minute is waited out, not failed
            if self.phone.get("account"):  # TikTok is on whichever account was used last: switch first
                accounts.ensure_account(dev, cfg, self.phone["account"], log=st.log, stop=self.stop_flag.is_set)
            if kind == "browse":
                tiktok.Session(dev, cfg, log=st.log, rec=st.record, stop=self.stop_flag.is_set).run(minutes)
                status, msg = "done", "stopped" if self.stop_flag.is_set() else "browsing session finished"
            else:
                status, msg = poster.post_next(dev, cfg, st, stop=self.stop_flag.is_set)
        except tiktok.Stop:
            status, msg = "failed", "stopped"
        except Exception as e:
            status, msg = "failed", str(e)
            st.log(f"job failed: {e}")
            st.record("errors")
        finally:
            if dev is not None and cfg is not None:
                tiktok.leave_app(dev, cfg, log=st.log)  # still holding the phone's lock
            self.last = {"kind": kind, "status": status, "message": msg, "at": time.strftime("%H:%M:%S")}
            self.job = None
            self.hw_lock.release()
            self.lock.release()
        st.log(f"{kind} job: {status}: {msg}")
        if on_done:
            on_done(status, msg)

    # -- scheduler --
    def start_scheduler(self):
        if self._thread:
            return
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    def shutdown(self):
        self._quit.set()
        self.stop()

    def _loop(self):
        st = self.st
        st.log("scheduler started")
        plan = load_plan(st)  # a job that was mid-run when the app closed is not still running
        for it in plan["items"]:
            if it["status"] == "running":
                it["status"] = "pending"
        save_plan(st, plan)
        while not self._quit.wait(10):
            try:
                self.tick()
            except Exception as e:
                st.log(f"scheduler error: {e}")

    def tick(self):
        st = self.st
        cfg = st.load()
        plan = sync_plan(st, cfg)
        if not cfg["automation"]["enabled"] or self.busy():
            return
        now = dt.datetime.now()
        changed = False
        for it in plan["items"]:
            if it["status"] != "pending":
                continue
            if it["kind"] == "post" and not cfg["posting"]["enabled"]:
                continue
            at = dt.datetime.fromisoformat(it["at"])
            end = dt.datetime.fromisoformat(it["end"]) + dt.timedelta(minutes=cfg["posting"]["grace_minutes"])
            if now > end:
                it["status"], it["note"] = "missed", "window passed while the app wasn't running or the phone was busy"
                changed = True
                continue
            if now < at:
                continue
            ok, _ = self.start_job(it["kind"], it.get("minutes"),
                                   on_done=lambda s, m, iid=it["id"]: self._finish(iid, s, m))
            if ok:
                it["status"], it["note"] = "running", ""
                changed = True
            break
        if changed:
            save_plan(st, plan)

    def _finish(self, iid, status, msg):
        st = self.st
        cfg = st.load()
        plan = load_plan(st)
        for it in plan["items"]:
            if it["id"] != iid:
                continue
            it["tries"] += 1
            it["note"] = msg
            ok = status in ("done", "posted", "dry_run")
            retry = (status == "failed" and "stopped" not in msg and it["tries"] < cfg["posting"]["max_tries"])
            if ok:
                it["status"] = {"dry_run": "dry run"}.get(status, status)
            elif status == "empty":
                it["status"] = "skipped"
            elif retry:
                it["status"] = "pending"
                it["at"] = (dt.datetime.now() + dt.timedelta(minutes=cfg["posting"]["retry_minutes"])).isoformat(timespec="seconds")
                it["note"] = f"{msg} (retry {it['tries']}/{cfg['posting']['max_tries']})"
            else:
                it["status"] = "failed"
        save_plan(st, plan)
