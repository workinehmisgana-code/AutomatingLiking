"""Phone TikTok dashboard.   py dashboard.py [--port 8760] [--no-browser]

One page controls any number of phones, each fully independent: its own settings, queue,
daily schedule, job runner, log and stats. Keep this process running: the scheduled posts
and sessions happen inside it."""
import argparse
import json
import os
import re
import sys
import threading
import time
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote

import accounts
import adb
import scheduler
import store

HERE = store.HERE
workers = {}  # phone id -> Worker
_wlock = threading.RLock()


def worker_for(phone):
    with _wlock:
        w = workers.get(phone["id"])
        if w is None:
            w = workers[phone["id"]] = scheduler.Worker(phone, store.store_for(phone))
            os.makedirs(w.st.queue, exist_ok=True)
            scheduler.sync_plan(w.st, w.st.load())
            w.start_scheduler()
        return w


def load_workers():
    ids = set()
    for p in store.registry():
        worker_for(p)
        ids.add(p["id"])
    with _wlock:
        for pid in [k for k in workers if k not in ids]:
            workers.pop(pid).shutdown()


def summary(w):
    st = w.st
    plan = scheduler.load_plan(st)
    nxt = next((it for it in plan["items"] if it["status"] == "pending"), None)
    cfg = st.load()
    job = w.job
    return {
        "id": w.phone["id"], "name": w.phone["name"], "hw": w.hw, "account": w.phone.get("account", ""),
        "waiting_for_phone": bool(w.phone_busy()),
        "device": w.device_status(),
        "job": dict(job, elapsed=int(time.time() - job["started"])) if job else None,
        "last": w.last,
        "automation": cfg["automation"]["enabled"],
        "dry_run": cfg["posting"]["dry_run"],
        "next": {"kind": nxt["kind"], "at": nxt["at"]} if nxt else None,
        "queue": len(st.queue_list()),
        "today": st.stats()["today"],
    }


def detected():
    reg = {}
    for p in store.registry():
        reg.setdefault(p["hw"], []).append(p["id"])
    return [dict(p, registered=(reg.get(p["hw"]) or [None])[0], entries=reg.get(p["hw"], []))
            for p in adb.phone_list(max_age=4)]


def state(w, seq):
    st = w.st
    s = summary(w)
    s.update(now=time.strftime("%H:%M:%S"), plan=scheduler.load_plan(st), stats=st.stats(),
             queue=st.queue_list(), posted=st.posted_list(), log=st.log_since(seq))
    return s


class H(BaseHTTPRequestHandler):
    server_version = "PhoneTikTok"

    def log_message(self, *a):
        pass

    def _send(self, code, body, ctype="application/json"):
        if not isinstance(body, (bytes, bytearray)):
            body = json.dumps(body, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(code)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        except (ConnectionError, TimeoutError):
            pass  # the browser navigated away or re-rendered before the reply arrived; nothing to do

    def _json(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n) or b"{}")

    def _worker(self, pid):
        for p in store.registry():
            if p["id"] == pid:
                return worker_for(p)
        return None

    # ---------------- GET ----------------
    def do_GET(self):
        u = urlparse(self.path)
        q = parse_qs(u.query)
        try:
            if u.path == "/":
                with open(os.path.join(HERE, "ui.html"), "rb") as f:
                    return self._send(200, f.read(), "text/html; charset=utf-8")
            if u.path == "/api/phones":
                return self._send(200, {"phones": [summary(w) for w in list(workers.values())]})
            if u.path == "/api/adb":
                return self._send(200, {"detected": detected()})
            m = re.fullmatch(r"/api/p/(p\d+)/(state|settings|shot)", u.path)
            if m:
                w = self._worker(m[1])
                if not w:
                    return self._send(404, {"error": "no such phone"})
                if m[2] == "state":
                    return self._send(200, state(w, int(q.get("seq", ["0"])[0])))
                if m[2] == "settings":
                    return self._send(200, {"settings": w.st.load(), "defaults": store.DEFAULTS})
                d = adb.Device(hw=w.hw)
                tmp = os.path.join(w.st.root, ".shot.png")
                d.screenshot(tmp)
                with open(tmp, "rb") as f:
                    return self._send(200, f.read(), "image/png")
            self._send(404, {"error": "not found"})
        except Exception as e:
            self._send(500, {"error": str(e)})

    # ---------------- POST ----------------
    def do_POST(self):
        u = urlparse(self.path)
        try:
            m = re.fullmatch(r"/api/p/(p\d+)/(.+)", u.path)
            if m:
                return self._phone_post(m[1], m[2])
            body = self._json()
            if u.path == "/api/phones/add":
                hw = str(body.get("hw", "")).strip()
                if not hw:
                    return self._send(400, {"error": "pick a detected phone"})
                if not os.path.exists(store.REGISTRY):
                    store.migrate_single_phone(hw)  # adopt the pre-multi-phone data as the first phone
                account = str(body.get("account", "")).strip()
                same = [p for p in store.registry() if p["hw"] == hw]
                if same and not account:
                    p = same[0]
                    if body.get("name", "").strip():
                        store.rename_phone(p["id"], body["name"])
                else:
                    try:
                        p = store.add_phone(body.get("name", ""), hw, account)
                    except ValueError as e:
                        return self._send(400, {"error": str(e)})
                load_workers()
                return self._send(200, {"ok": True, "id": p["id"]})
            if u.path == "/api/phones/account":
                try:
                    p = store.set_account(body["id"], body.get("account", ""))
                except ValueError as e:
                    return self._send(400, {"error": str(e)})
                with _wlock:
                    w = workers.get(body["id"])
                    if w:
                        w.phone["account"] = p.get("account", "")
                return self._send(200, {"ok": True, "account": p.get("account", "")})
            if u.path == "/api/phones/accounts":
                # Which TikTok accounts are signed in on this phone: opens TikTok's Switch
                # account list. Takes the phone's lock, so it cannot collide with a job.
                hw = str(body.get("hw", "")).strip()
                lock = scheduler.hw_lock(hw)
                if not lock.acquire(blocking=False):
                    return self._send(409, {"error": "the phone is busy with a job; try again when it is idle"})
                try:
                    cfg = store.clean({})
                    found = accounts.list_accounts(adb.Device(hw=hw), cfg)
                except Exception as e:
                    return self._send(500, {"error": str(e)})
                finally:
                    lock.release()
                return self._send(200, {"ok": True, "accounts": found})
            if u.path == "/api/phones/rename":
                store.rename_phone(body["id"], body.get("name", ""))
                with _wlock:
                    w = workers.get(body["id"])
                    if w:
                        w.phone["name"] = body.get("name", "").strip() or w.phone["name"]
                        w.st.name = w.phone["name"]
                return self._send(200, {"ok": True})
            if u.path == "/api/phones/remove":
                w = workers.get(body["id"])
                if w and w.busy():
                    return self._send(409, {"error": "that phone is busy; stop its job first"})
                store.remove_phone(body["id"])
                load_workers()
                return self._send(200, {"ok": True})
            if u.path == "/api/phones/automation":
                for p in store.registry():
                    w = worker_for(p)
                    s = w.st.load()
                    s["automation"]["enabled"] = bool(body.get("enabled"))
                    w.st.save(s)
                return self._send(200, {"ok": True})
            if u.path == "/api/device":
                act, hp = body.get("action"), str(body.get("hostport", "")).strip()
                if act == "pair":
                    out = adb.pair(hp, str(body.get("code", "")).strip())
                elif act == "connect":
                    out = adb.connect(hp)
                else:
                    return self._send(400, {"error": "bad action"})
                adb.forget_phones()
                return self._send(200, {"ok": True, "output": out})
            self._send(404, {"error": "not found"})
        except Exception as e:
            self._send(500, {"error": str(e)})

    def _phone_post(self, pid, rest):
        w = self._worker(pid)
        if not w:
            return self._send(404, {"error": "no such phone"})
        st = w.st
        if rest == "queue/upload":
            name = store.safe_name(unquote(self.headers.get("X-Filename", "video.mp4")))
            if not name.lower().endswith(store.VIDEO_EXT):
                return self._send(400, {"error": "not a video file"})
            os.makedirs(st.queue, exist_ok=True)
            left, dest = int(self.headers.get("Content-Length") or 0), os.path.join(st.queue, name)
            with open(dest, "wb") as f:
                while left > 0:
                    chunk = self.rfile.read(min(1 << 20, left))
                    if not chunk:
                        break
                    f.write(chunk)
                    left -= len(chunk)
            st.log(f"queued {name}")
            return self._send(200, {"ok": True, "name": name})
        body = self._json()
        if rest == "settings":
            s = st.save(body)
            scheduler.sync_plan(st, s)
            st.log("settings saved")
            return self._send(200, {"ok": True, "settings": s})
        if rest == "automation":
            s = st.load()
            s["automation"]["enabled"] = bool(body.get("enabled"))
            st.save(s)
            st.log("automation " + ("ON: scheduled jobs will run" if body.get("enabled") else "OFF"))
            return self._send(200, {"ok": True})
        if rest == "run":
            kind = body.get("kind")
            if kind not in ("browse", "post"):
                return self._send(400, {"error": "bad kind"})
            ok, msg = w.start_job(kind, float(body.get("minutes") or 10))
            return self._send(200 if ok else 409, {"ok": ok, "message": msg})
        if rest == "stop":
            w.stop()
            st.log("stop requested")
            return self._send(200, {"ok": True})
        if rest == "plan/reroll":
            scheduler.sync_plan(st, st.load(), reroll=True)
            st.log("today's times re-rolled")
            return self._send(200, {"ok": True})
        if rest == "plan/skip":
            plan = scheduler.load_plan(st)
            for it in plan["items"]:
                if it["id"] == body.get("id") and it["status"] == "pending":
                    it["status"], it["note"] = "skipped", "skipped from the dashboard"
            scheduler.save_plan(st, plan)
            return self._send(200, {"ok": True})
        if rest == "queue/caption":
            st.queue_set_caption(body["name"], body.get("caption", ""))
            return self._send(200, {"ok": True})
        if rest == "queue/first":
            st.queue_promote(body["name"])
            return self._send(200, {"ok": True})
        if rest == "queue/delete":
            st.queue_delete(body["name"])
            return self._send(200, {"ok": True})
        self._send(404, {"error": "not found"})


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        if isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            return
        super().handle_error(request, client_address)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8760)
    ap.add_argument("--no-browser", action="store_true")
    a = ap.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    # data from before multi-phone support belongs to the one phone that was in use
    try:
        ph = adb.phone_list(max_age=0)
        if len(ph) == 1:
            store.migrate_single_phone(ph[0]["hw"])
    except Exception:
        pass
    load_workers()
    srv = Server(("127.0.0.1", a.port), H)
    url = f"http://127.0.0.1:{a.port}/"
    print(f"dashboard at {url}  ({len(workers)} phone(s))", flush=True)
    if not a.no_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
