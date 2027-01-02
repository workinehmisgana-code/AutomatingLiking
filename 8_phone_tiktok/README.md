# 8_phone_tiktok — TikTok on your phone, run from a dashboard

Drives the real TikTok app on your Android phone over wireless debugging, the way a
person uses it: watches videos, likes, saves, reads comments, opens creators' profiles,
searches, and uploads two videos a day at random times you choose. It controls any number
of phones from one dashboard, each completely independent.

**Standalone.** This folder is a whole program: it reads nothing from the other projects and
they read nothing from it. It needs only Python 3 (standard library, no `pip install`) and adb.
If the PC has no adb, the first start downloads Google's platform-tools into
`platform-tools/` here (`py get_adb.py`). Copy or move the folder anywhere; `phones.json` and
`phones/` hold your phones' data and go with it.

## Start
Double-click **Phone TikTok.bat** (or `py dashboard.py`). The dashboard opens in your
browser at http://127.0.0.1:8760. **Keep that window open**: the schedule runs inside it.

## Adding a phone (repeat for each phone)
1. Phone and PC on the same Wi-Fi. Settings → Developer options → **Wireless debugging** on.
2. Dashboard → **All phones** → *Pair*: enter the IP:PORT and 6-digit code from
   "Pair device with pairing code".
3. *Connect* with the IP:PORT on the main Wireless debugging screen (a different port).
   Pairing is remembered; only repeat *Connect* after a reboot or Wi-Fi change.
   (A phone on a USB cable with USB debugging on also appears.)
4. Under **Connected phones**, name it and press *Add this phone*.
5. Developer options → "Stay awake while charging", and keep the phone plugged in.
6. For uploads, TikTok needs video access on each phone. This was granted with
   `adb shell pm grant com.zhiliaoapp.musically android.permission.READ_MEDIA_VIDEO`.

## Several phones
Every phone you add gets its own folder in `phones/<id>/` holding its settings, queue,
daily plan, stats and log, plus its own job runner and scheduler. They never share a queue,
a schedule or a lock, so one phone browsing, posting, failing or being unplugged does not
affect another. A phone is recognised by its hardware serial, so it is the same phone
whether it is on Wi-Fi or USB.
- **All phones** shows every phone's status, battery, current job, next scheduled job, queue
  size and today's counts, with Stop, an Automation switch per phone (or for all), rename and
  remove. Removing a phone only stops managing it; its folder and history stay.
- Click a phone in the sidebar to open the tabs below for *that* phone.
- `py cli.py phones`, and `--phone p2` on `run` / `post` / `shot` / `inspect`, work per phone.
- Heavy use of many phones at once is limited by your PC and Wi-Fi, not by the program.

## Dashboard (per phone)
| Tab | What you control |
|---|---|
| Overview | Start/stop, Browse now, Post next video now, live log, live phone screen, today's counts (videos, likes, saves, follows, comment views, profiles, searches, posts) |
| Schedule | Automation on/off, today's planned times, post windows, browsing-session windows |
| Browsing | Every behaviour: time per video, swipe pace, chances to like / save / follow / open comments / visit profiles / search / peek at Following, what to search, how far to scroll, caps per session |
| Posting & queue | Upload videos to the queue, per-video captions, random captions and hashtags, dry-run switch, battery and retry rules |
| Phone | Connection details, battery, TikTok app |

### Posting twice a day
*Schedule → Post windows*: the default is 09:00–12:00 and 18:00–21:00. Each window gets one
post at a random minute inside it, re-rolled every day. Add or remove windows to change
how many posts a day there are. Videos come from the queue, oldest first. If the queue is
empty the post is skipped. Posted videos move to `queue/posted/`.

### Dry run (on by default)
With **Dry run** on, a post goes all the way to TikTok's final Post screen and stops, so
you can confirm it picks the right video and caption. Turn it off in *Posting & queue*
to publish for real.

### Automation switch
Scheduled jobs only run while **Automation** is ON, the dashboard is running, and the phone
is connected. A window that passes while the app was closed is marked *missed* (it still
runs up to 30 minutes after a window closes). Failed posts retry every 5 minutes, up to 3 tries.

## Limits worth knowing
- Captions can only contain plain English letters, numbers and common punctuation: the
  phone's text input can't type Amharic or other scripts, so those characters are dropped.
- The phone must be unlocked-capable; it wakes itself but can't enter a PIN.
- TikTok changes its screens now and then. Buttons are found by label, with position
  fallbacks; if a step stops working, `py cli.py inspect` and `py cli.py shot` show what's
  on screen, and a failed post saves `last_failure.png`.
- Commenting is not implemented. Following is off by default (Browsing → Follow chance).

## Files
`dashboard.py` server + scheduler host · `ui.html` the dashboard · `scheduler.py` daily plan
and job runner · `tiktok.py` browsing behaviour · `poster.py` upload flow · `store.py`
settings, stats, queue · `adb.py` phone control · `human.py` timing and gestures ·
`cli.py` terminal commands · `get_adb.py` fetches adb into this folder · `phones.json` the list of phones · `phones/<id>/` each phone's
`settings.json`, `stats.json`, `plan.json`, `activity.log` and `queue/` (created on first use).
