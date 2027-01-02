"""Makes this folder self-contained: puts Google's adb (platform-tools) in ./platform-tools
if no adb can be found. Run by 'Phone TikTok.bat' on start; does nothing when adb exists.

    py get_adb.py          install if missing
    py get_adb.py --force  download again (update)
"""
import io
import os
import sys
import urllib.request
import zipfile

import adb

HERE = os.path.dirname(os.path.abspath(__file__))
URL = "https://dl.google.com/android/repository/platform-tools-latest-windows.zip"


def install(dest=None, force=False):
    dest = dest or os.path.join(HERE, "platform-tools")
    exe = os.path.join(dest, "adb.exe")
    if os.path.exists(exe) and not force:
        return exe
    print("Downloading Google's adb (platform-tools, about 7 MB) ...")
    with urllib.request.urlopen(URL, timeout=120) as r:
        data = r.read()
    z = zipfile.ZipFile(io.BytesIO(data))
    parent = os.path.dirname(dest)
    root = os.path.realpath(parent)
    for name in z.namelist():
        # Only the zip's own platform-tools/ folder, and nothing that escapes it.
        if not name.startswith("platform-tools/") or name.endswith("/"):
            continue
        target = os.path.realpath(os.path.join(parent, name))
        if not target.startswith(os.path.join(root, "platform-tools") + os.sep):
            raise RuntimeError(f"unsafe path in the download: {name}")
        os.makedirs(os.path.dirname(target), exist_ok=True)
        with open(target, "wb") as f:
            f.write(z.read(name))
    if not os.path.exists(exe):
        raise RuntimeError("the download did not contain adb.exe")
    print("adb installed in", dest)
    return exe


def main():
    force = "--force" in sys.argv
    found = adb.which_adb()
    if found and not force:
        print("adb found:", found)
        return 0
    try:
        install(force=force)
    except Exception as e:  # network down, blocked, disk full
        print("Could not get adb automatically:", e)
        print("Install Android platform-tools yourself and either put adb on PATH or unzip it to",
              os.path.join(HERE, "platform-tools"))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
