"""py cli.py <command>      (the dashboard, `py dashboard.py`, does all of this with buttons)

  pair HOST:PORT CODE   one-time pairing (Developer options > Wireless debugging > Pair device)
  connect HOST:PORT     connect (the port on the main Wireless debugging screen)
  devices               list connected phones
  inspect               print what's on the phone's screen (labels, positions) for tuning
  shot [file]           save a screenshot
  phones                list the phones the dashboard manages
  run [--minutes N]     browse TikTok like a person for N minutes (default 15)
  post                  upload the next queued video (honours the dry-run setting)

run / post / shot / inspect act on one phone: --phone p2 (default: the first one managed).
"""
import argparse
import os
import sys

import adb
import store

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HERE = os.path.dirname(os.path.abspath(__file__))


def main():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("cmd", choices=["pair", "connect", "devices", "phones", "inspect", "shot", "run", "post"])
    p.add_argument("args", nargs="*")
    p.add_argument("--minutes", type=float, default=15)
    p.add_argument("--phone", help="phone id from `phones`, e.g. p2")
    p.add_argument("--serial", help="raw adb serial (skips the phone registry)")
    a = p.parse_args()

    def pick():
        """(Device, Store) for the chosen phone."""
        if a.serial:
            st = store.Store(os.path.join(store.PHONES_DIR, "adhoc"), "adhoc")
            return adb.Device(serial=a.serial), st
        reg = store.registry()
        ph = next((x for x in reg if x["id"] == a.phone), None) if a.phone else (reg[0] if reg else None)
        if not ph:
            sys.exit("No managed phone. Open the dashboard and add one on the Phones page (or use --serial).")
        return adb.Device(hw=ph["hw"]), store.store_for(ph)

    if a.cmd == "pair":
        print(adb.pair(*a.args[:2]))
    elif a.cmd == "connect":
        print(adb.connect(a.args[0]))
    elif a.cmd == "devices":
        for s, st in adb.devices():
            print(s, st)
    elif a.cmd == "phones":
        for x in store.registry():
            print(x["id"], x["name"], x["hw"])
    elif a.cmd == "inspect":
        d = pick()[0]
        for n in d.ui():
            if n["desc"] or n["text"]:
                print(n["bounds"], repr(n["desc"]), repr(n["text"]), n["id"].split("/")[-1])
    elif a.cmd == "shot":
        d = pick()[0]
        path = a.args[0] if a.args else os.path.join(HERE, "shot.png")
        d.screenshot(path)
        print("saved", path)
    elif a.cmd == "run":
        import tiktok
        d, st = pick()
        try:
            tiktok.Session(d, st.load(), log=st.log, rec=st.record).run(a.minutes)
        except KeyboardInterrupt:
            print("stopped")
    elif a.cmd == "post":
        import poster
        d, st = pick()
        status, msg = poster.post_next(d, st.load(), st)
        print(status, "-", msg)


if __name__ == "__main__":
    sys.exit(main())
