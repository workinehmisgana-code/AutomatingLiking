package com.repostearn.bubble

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.graphics.PixelFormat
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.view.Gravity
import android.view.KeyEvent
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.Button
import android.widget.HorizontalScrollView
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import kotlin.concurrent.thread

/**
 * Foreground service that shows the floating bubble on top of every app. It
 * loads the signed-in user's links + assigned comments from the dashboard, and
 * each Next records the click (respecting the hourly limit) then opens the link.
 */
class BubbleService : Service() {

    private enum class PanelKind { PLATFORM, DETAILS, TESTER_COMMENTS }

    // A per-platform chip that shows the available count or a live reset timer.
    private class PlatformStat(val tv: TextView, val name: String, val available: Int, val resetAt: Long)

    private lateinit var wm: WindowManager
    private var view: View? = null
    private var panel: View? = null
    private var panelKind: PanelKind? = null
    private var panelFullWidth = false
    private lateinit var params: WindowManager.LayoutParams
    private var counterView: TextView? = null
    private var urlView: TextView? = null
    private var checkResultView: TextView? = null
    private var platformButton: Button? = null
    private var nextButton: Button? = null
    private var unrelatedButton: Button? = null

    // Guards a double tap while an action (open/advance) is IN FLIGHT: the second
    // tap would record a second click and skip a link the user never saw. It
    // lasts one request, not one pause — there is no cooldown any more.
    private var busy = false
    // A fetch of the link list is in flight: a second Next tap waits for it.
    @Volatile private var refreshing = false
    // Set when the server refuses links because this app build is out of date. While
    // true the bubble tells the user to update instead of opening links.
    private var needsUpdate = false
    private var updateInfo: Pair<String, String>? = null // versionName, url
    private val ui = Handler(Looper.getMainLooper())
    private val platformStats = mutableListOf<PlatformStat>()

    // ── Comment removal mode ────────────────────────────────────────────────
    // The admin listed links this worker must delete their comment from. While
    // any are left the server serves no links (it sends `removalMode` and the
    // list instead), the bubble turns red, Next opens the next listed link, and
    // the left button becomes "✓ Removed", which asks the server to read the
    // video and cross it off. When the server says none are left, the bubble
    // reloads normal links and goes back to its usual look.
    private data class Removal(val id: Long, val url: String, val matchText: String?)
    @Volatile private var removalMode = false
    private val removals = mutableListOf<Removal>()
    private var removalIndex = 0
    /** The listed link the worker last opened — what "✓ Removed" checks. */
    private var removalOpen: Removal? = null
    private var statusTicker: Runnable? = null
    private var messageBanner: View? = null

    // We don't preview the pending link; a link only opens/navigates when the user
    // taps Next (or Unrelated). This is what the bubble shows while idle.
    // The tester says so on its face: it is installed beside the Comment Helper
    // and looks the same, and which one is in front has to be obvious.
    private val nextHint =
        if (BuildConfig.TESTER) "🧪 TESTER — tap Next ▶ for a link with none of ours"
        else "Tap Next ▶ to open a link"

    // ── Comment Tester: only links with none of our comments ────────────────
    // url -> true when the video carries one of our product comments. Filled in
    // the background for the next few links, so Next usually opens at once.
    private val oursOn = java.util.concurrent.ConcurrentHashMap<String, Boolean>()
    @Volatile private var prefetching = false
    private val PREFETCH_AHEAD = 3

    /** Ask the dashboard, reading the video's comments now. Unknown = usable. */
    private fun hasOurs(token: String, url: String): Boolean {
        oursOn[url]?.let { return it }
        val (code, body) = Net.postJsonBody(
            Config.HAS_OURS_URL, token, JSONObject().apply { put("url", url) }, this
        )
        val ours = code in 200..299 && try {
            JSONObject(body).optBoolean("ours", false)
        } catch (e: Exception) { false }
        // Only a real answer is remembered; a failed read is asked again.
        if (code in 200..299) oursOn[url] = ours
        return ours
    }

    /** Check the next few links in the background. */
    private fun prefetchClean() {
        if (!BuildConfig.TESTER || prefetching) return
        val token = AuthStore.token(this) ?: return
        prefetching = true
        thread {
            try {
                val list = LinkStore.items(this)
                var i = LinkStore.index(this)
                var looked = 0
                while (i < list.size && looked < PREFETCH_AHEAD) {
                    val url = list[i].url
                    if (oursOn[url] == null) hasOurs(token, url)
                    if (oursOn[url] != true) looked++
                    i++
                }
            } finally {
                prefetching = false
            }
        }
    }
    private fun idleText(): String = when {
        removalMode -> "🧹 REMOVAL MODE — delete your comment on ${removals.size} link(s)"
        LinkStore.size(this) > 0 -> nextHint
        else -> "No links — reopen to reload"
    }

    @Suppress("DEPRECATION")
    private fun overlayType(): Int =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
        else WindowManager.LayoutParams.TYPE_PHONE

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        startForeground(1, buildNotification())
        addBubble()
        startUpdatePolling()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        // Also when Android restarts the bubble on its own (intent == null after
        // START_STICKY): that used to keep the list saved days earlier.
        refreshData()
        return START_STICKY
    }

    // ── Bubble UI ────────────────────────────────────────────────────────────
    private fun addBubble() {
        if (view != null) return
        wm = getSystemService(Context.WINDOW_SERVICE) as WindowManager
        val v = LayoutInflater.from(this).inflate(R.layout.bubble, null)
        view = v

        @Suppress("DEPRECATION")
        val type =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            else WindowManager.LayoutParams.TYPE_PHONE

        params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            type,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.TOP or Gravity.START; x = 24; y = 220 }
        wm.addView(v, params)

        counterView = v.findViewById(R.id.counter)
        urlView = v.findViewById(R.id.urlText)
        platformButton = v.findViewById(R.id.btnPlatform)
        val next = v.findViewById<Button>(R.id.btnNext)
        val unrelated = v.findViewById<Button>(R.id.btnUnrelated)
        nextButton = next
        unrelatedButton = unrelated
        val comments = v.findViewById<Button>(R.id.btnComments)
        // The comment LIST is no longer shown — the app auto-copies a random comment
        // from the admin's active-product pool on each Next. Hide the button.
        comments.visibility = View.GONE
        // …except in the Comment Tester, where 💬 opens the admin's tester-only
        // list and a tap copies the chosen comment.
        if (BuildConfig.TESTER) {
            comments.visibility = View.VISIBLE
            comments.setOnClickListener { animateTap(it); togglePanel(PanelKind.TESTER_COMMENTS) }
        }
        val details = v.findViewById<Button>(R.id.btnDetails)
        val finish = v.findViewById<Button>(R.id.btnFinish)
        val closeTop = v.findViewById<TextView>(R.id.btnCloseTop)

        refreshCounter()
        updatePlatformLabel()
        urlView?.text = if (LinkStore.size(this) > 0) nextHint else "loading…"

        // Comment Tester: the Check button asks whether this account's comment
        // shows on the video just opened.
        val check = v.findViewById<Button>(R.id.btnCheck)
        checkResultView = v.findViewById(R.id.checkResult)
        if (BuildConfig.TESTER) {
            check.visibility = View.VISIBLE
            check.setOnClickListener { animateTap(it); onCheckComment(check) }
            checkResultView?.setOnClickListener { showCheckResult(null) }
        }
        next.setOnClickListener { animateTap(it); onNext() }
        unrelated.setOnClickListener { animateTap(it); onMarkUnrelated() }
        platformButton?.setOnClickListener { togglePanel(PanelKind.PLATFORM) }
        details.setOnClickListener { togglePanel(PanelKind.DETAILS) }
        counterView?.setOnClickListener { togglePanel(PanelKind.DETAILS) }
        finish.setOnClickListener { animateTap(it); openUrl(Config.FINISH_URL) }
        closeTop.setOnClickListener { stopSelf() }
        applyMode()

        // Drag from ANYWHERE on the bubble (buttons still tap; a move becomes a drag).
        (v as? DraggableLayout)?.dragListener = object : DraggableLayout.DragListener {
            private var baseX = 0
            private var baseY = 0
            override fun onDragStart() {
                baseX = params.x; baseY = params.y
                showCloseZone()
            }
            override fun onDrag(dx: Float, dy: Float) {
                params.x = baseX + dx.toInt()
                params.y = baseY + dy.toInt()
                wm.updateViewLayout(v, params)
                panel?.let { positionPanel(); wm.updateViewLayout(it, panelParams) }
                val over = isOverCloseZone()
                closeZone?.scaleX = if (over) 1.25f else 1f
                closeZone?.scaleY = if (over) 1.25f else 1f
            }
            override fun onDragEnd() {
                val closing = isOverCloseZone()
                hideCloseZone()
                if (closing) stopSelf()
            }
        }
    }

    // ── Drag-to-bottom to close ──────────────────────────────────────────────
    private var closeZone: View? = null

    private fun showCloseZone() {
        if (closeZone != null) return
        val tv = TextView(this).apply {
            text = "✕"
            setTextColor(0xFFFFFFFF.toInt())
            textSize = 24f
            gravity = Gravity.CENTER
            setBackgroundResource(R.drawable.close_zone_bg)
        }
        closeZone = tv
        val p = WindowManager.LayoutParams(
            dp(64), dp(64), overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL; y = dp(48) }
        runCatching { wm.addView(tv, p) }
    }

    private fun hideCloseZone() {
        closeZone?.let { runCatching { wm.removeView(it) } }
        closeZone = null
    }

    // True when the bubble has been dragged into the bottom close area.
    private fun isOverCloseZone(): Boolean {
        val screenH = resources.displayMetrics.heightPixels
        val bubbleBottom = params.y + (view?.height ?: 0)
        return bubbleBottom > screenH - dp(150)
    }

    // Quick tap feedback: a small scale-down bounce so a click feels responsive.
    private fun animateTap(v: View) {
        v.animate().cancel()
        v.scaleX = 1f
        v.scaleY = 1f
        v.animate().scaleX(0.85f).scaleY(0.85f).setDuration(90).withEndAction {
            v.animate().scaleX(1f).scaleY(1f).setDuration(150).start()
        }.start()
    }

    private fun refreshCounter() {
        if (removalMode) {
            counterView?.text = "🧹 ${removals.size} left"
            return
        }
        val n = LinkStore.size(this)
        // Progress = how many links opened so far (index), so it starts at 0 on
        // open and climbs to n as the user taps Next.
        val i = LinkStore.index(this).coerceIn(0, n)
        counterView?.text = if (n == 0) "…" else "$i/$n"
    }

    /**
     * Put the two buttons in the state the current guard calls for.
     *
     * NEITHER IS EVER SHOWN AS DISABLED. There used to be a randomised 12-22
     * second cooldown after each link that greyed Next out and counted down on
     * it, on the reasoning that the pause left room to read the video and write
     * the comment. It was removed: a button that refuses to work is the app
     * arguing with the person using it, and how long a video is worth is their
     * call, not the bubble's.
     *
     * The in-flight guard stays, and it is a different thing: `busy` is set only
     * while a click is actually being recorded — one request — and a tap that
     * lands inside that window is ignored rather than recording a second click
     * and skipping a link nobody saw. Both buttons keep their normal appearance
     * throughout, because that window is a round trip, not a wait.
     */
    private fun refreshActionButtons() {
        nextButton?.isEnabled = true
        nextButton?.alpha = 1f
        unrelatedButton?.isEnabled = true
        unrelatedButton?.alpha = 1f
    }

    private fun lock() { busy = true; refreshActionButtons() }
    private fun unlock() { busy = false; refreshActionButtons() }

    // ── Next → record click, then open the link ──────────────────────────────
    private fun onNext() {
        // The button is never disabled, so this guard is the only one there is:
        // a second tap while the first click is still being recorded must not
        // open a second link.
        if (busy) return
        // Removal mode: the big button is the next step — open the link, then
        // (once it is open) "✓ Removed" to have it checked.
        if (removalMode) { if (removalOpen != null) checkRemoval() else openRemovalLink(); return }
        openNextLink()
    }

    /** Paint the bubble for the mode it is in: red for removal, the usual look otherwise. */
    private fun applyMode() {
        val v = view ?: return
        if (removalMode) {
            v.setBackgroundResource(R.drawable.bubble_removal_bg)
            if (removalOpen == null) {
                // Step 1: open the link. Nothing else to tap yet.
                nextButton?.text = "Open 🗑"
                nextButton?.setBackgroundResource(R.drawable.btn_removal_bg)
                unrelatedButton?.visibility = View.GONE
            } else {
                // Step 2: the big button is now the green "✓ Removed"; the small
                // one reopens the video if they left it.
                nextButton?.text = "✓ Removed"
                nextButton?.setBackgroundResource(R.drawable.btn_removed_bg)
                unrelatedButton?.text = "🗑 Open again"
                unrelatedButton?.setBackgroundResource(R.drawable.btn_removal_bg)
                unrelatedButton?.visibility = View.VISIBLE
            }
            platformButton?.visibility = View.GONE
            urlView?.setTextColor(0xFFFCA5A5.toInt())
        } else {
            v.setBackgroundResource(R.drawable.bubble_bg)
            nextButton?.text = "Next ▶"
            nextButton?.setBackgroundResource(R.drawable.btn_next_bg)
            unrelatedButton?.text = "🚫 Unrelated"
            unrelatedButton?.setBackgroundResource(R.drawable.btn_unrelated_bg)
            unrelatedButton?.visibility = View.VISIBLE
            platformButton?.visibility = View.VISIBLE
            urlView?.setTextColor(0xFF93C5A5.toInt())
        }
        refreshCounter()
    }

    /** What to tell the worker about one listed link. */
    private fun removalHowTo(r: Removal): String {
        val which = r.matchText?.takeIf { it.isNotBlank() }?.let { "your comment \"$it\"" } ?: "your comment"
        return "🗑 Find $which, press and hold it, tap Delete — then come back and tap the green ✓ Removed button"
    }

    /** Open the next listed link (the same one again until it is crossed off). */
    private fun openRemovalLink() {
        if (removals.isEmpty()) { refreshData(); return }
        if (removalIndex >= removals.size) removalIndex = 0
        val r = removals[removalIndex]
        removalOpen = r
        applyMode() // the big button becomes "✓ Removed"
        urlView?.text = r.url
        // Nothing to paste in this mode, and nothing from before must be pasted.
        clearClipboard()
        showCheckResult(removalHowTo(r))
        openUrl(r.url)
    }

    /** "✓ Removed": the server reads the video and crosses the link off if their comment is gone. */
    private fun checkRemoval() {
        if (busy) return
        val r = removalOpen ?: removals.getOrNull(removalIndex)
        if (r == null) { refreshData(); return }
        if (removalOpen == null) {
            showCheckResult("Open the link first (Open 🗑), delete your comment, then tap ✓ Removed")
            return
        }
        val token = AuthStore.token(this) ?: run { promptSignIn(); return }
        lock()
        showCheckResult("⏳ Checking that your comment is gone… (up to a minute)")
        thread {
            val (code, body) = Net.postJsonBody(
                Config.REMOVAL_CHECK_URL, token, JSONObject().apply { put("id", r.id) }, this
            )
            val d = try { JSONObject(body) } catch (e: Exception) { JSONObject() }
            ui.post {
                unlock()
                when {
                    code == 401 -> promptSignIn()
                    code == -1 -> showCheckResult("⚠️ No connection — try ✓ Removed again")
                    code == 404 -> { removals.remove(r); removalOpen = null; afterRemovalProgress(d.optInt("remaining", removals.size)) }
                    code !in 200..299 -> showCheckResult("⚠️ " + d.optString("error", "Could not check (HTTP $code)"))
                    d.optBoolean("done") -> {
                        removals.remove(r)
                        removalOpen = null
                        afterRemovalProgress(d.optInt("remaining", removals.size))
                    }
                    // Nothing found, but the read could not prove it is gone.
                    d.isNull("stillText") && d.optString("message").isNotBlank() ->
                        showCheckResult("⏳ " + d.optString("message"))
                    else -> {
                        val still = if (d.isNull("stillText")) "" else d.optString("stillText")
                        showCheckResult("❌ Still there" + (if (still.isNotBlank()) ": \"${still.take(80)}\"" else "") +
                            " — delete it, then tap ✓ Removed again")
                    }
                }
            }
        }
    }

    /** After a link is crossed off: the next one, or back to normal when none are left. */
    private fun afterRemovalProgress(remaining: Int) {
        if (remaining <= 0 || removals.isEmpty()) {
            removalMode = false
            removals.clear()
            removalOpen = null
            showCheckResult("✅ All your comments are removed — back to normal links. 💰 Your payment is not reduced.")
            applyMode()
            refreshData()
            return
        }
        if (removalIndex >= removals.size) removalIndex = 0
        applyMode() // back to "Open 🗑" for the next one
        urlView?.text = idleText()
        showCheckResult("✅ Removed — your payment is not reduced. ${removals.size} left — tap Open 🗑 for the next one")
    }

    /**
     * Record a click on the next queued link and open it. This is the whole Next
     * flow minus the `busy` guard, so Unrelated can reuse it after flagging —
     * see onMarkUnrelated(). Callers are responsible for the guard.
     */
    private fun openNextLink() {
        // AN OLD LIST IS FETCHED AGAIN FIRST, then the first fresh link opens. A
        // bubble left running (or restored) for days still holds what the server
        // served back then — genres since set to 0, links since blocked.
        if (refreshing) {
            Toast.makeText(this, "Loading fresh links…", Toast.LENGTH_SHORT).show()
            return
        }
        if (!needsUpdate && LinkStore.isStale(this)) {
            urlView?.text = "loading fresh links…"
            refreshData { if (!needsUpdate && LinkStore.size(this) > 0) openNextLink() }
            return
        }
        // THE TESTER SKIPS EVERY LINK THAT ALREADY HAS ONE OF OURS, checked on the
        // video itself just before opening (or by the background look-ahead), and
        // only then opens the first one that is clean.
        if (BuildConfig.TESTER && !needsUpdate) {
            val token = AuthStore.token(this) ?: run { promptSignIn(); return }
            if (busy) return
            lock()
            urlView?.text = "🔎 checking the next link for our comments…"
            thread {
                var skipped = 0
                while (true) {
                    val item = LinkStore.peek(this) ?: break
                    if (!hasOurs(token, item.url)) break
                    LinkStore.advance(this) // has ours: never opened, never clicked
                    skipped++
                }
                ui.post {
                    if (skipped > 0) {
                        Toast.makeText(this, "Skipped $skipped link(s) that already have our comments", Toast.LENGTH_SHORT).show()
                        refreshCounter()
                    }
                    unlock()
                    openNextLinkNow()
                    prefetchClean()
                }
            }
            return
        }
        openNextLinkNow()
    }

    private fun openNextLinkNow() {
        if (needsUpdate) {
            updateInfo?.let { (vn, url) -> showUpdateBanner(vn, url) }
            Toast.makeText(this, "Update the app first to get links.", Toast.LENGTH_LONG).show()
            return
        }
        val item = LinkStore.peek(this)
        if (item == null) {
            Toast.makeText(this, "No more links — reopen the app to reload", Toast.LENGTH_SHORT).show()
            return
        }
        val token = AuthStore.token(this)
        if (token == null) { promptSignIn(); return }

        // Fallback only: used if the server's reply carries no comment (offline,
        // or an older server). Normally the SERVER chooses, so that each link's
        // comments are spread fairly across products.
        val fallback = CommentStore.pick(this)

        // TIME SINCE THE LAST LINK THIS PHONE WAS SERVED, tap to tap. The
        // dashboard keeps each worker's daily average of it (link_pace_daily);
        // measured here so the network's delay is not part of it.
        val tapAt = System.currentTimeMillis()
        val lastServed = paceStore().getLong("last_served_at", 0L)
        val gapMs = if (lastServed > 0L && tapAt > lastServed) tapAt - lastServed else null

        lock()
        thread {
            val (code, respBody) = postClick(token, item, gapMs)
            if (code in 200..299) paceStore().edit().putLong("last_served_at", tapAt).apply()
            val serverComment = try {
                // isNull first: optString turns a JSON null into the text "null",
                // which workers then pasted under videos.
                val o = JSONObject(respBody)
                if (o.isNull("comment")) null
                else o.optString("comment").trim().takeUnless { it.isBlank() || it.equals("null", true) }
            } catch (e: Exception) {
                null
            }
            // The cached pool ONLY when the server could not answer. A server that
            // answered with no comment means there is none for this video's genre
            // (its products are switched off) — and the cached pool is other
            // genres' comments, which is how humanizer lines went under slides
            // videos. Nothing is copied then, and the bubble says so.
            val serverDown = code == -1 || code >= 500
            val commentText = serverComment ?: if (serverDown) fallback?.text else null
            ui.post {
                when (code) {
                    401 -> { promptSignIn(); unlock() }
                    // The admin put this worker into removal mode after the list
                    // was fetched: nothing is recorded; load the removal list.
                    409 -> { unlock(); clearClipboard(); refreshData() }
                    429 -> {
                        if (SettingsStore.platform(this).isBlank()) {
                            // "All platforms" mode → this platform's quota is done,
                            // jump to the next platform's links and show the details
                            // panel so the finished quota + reset timer are visible.
                            Toast.makeText(this, "${item.platform} hourly quota finished — moving to the next platform", Toast.LENGTH_LONG).show()
                            LinkStore.skipPlatform(this, item.platform)
                            urlView?.text = idleText()
                            refreshCounter()
                            refreshStatusThenShow() // opens Details with the finished quota timer
                        } else {
                            Toast.makeText(this, "Hourly limit reached for ${item.platform} — see the timer", Toast.LENGTH_LONG).show()
                            refreshStatusThenShow()
                        }
                        unlock()
                    }
                    else -> {
                        // 200 or a transient error → advance, then auto-copy a comment
                        // to the clipboard and open the link so the user can just paste.
                        LinkStore.advance(this)
                        urlView?.text = item.url
                        showCheckResult(null) // the old verdict was about the previous link
                        refreshCounter()
                        if (commentText.isNullOrBlank()) {
                            // Cleared, so the PREVIOUS video's comment cannot be
                            // pasted here by mistake.
                            clearClipboard()
                            showCheckResult("⚠ No comment for this video — don't comment, tap Next ▶")
                        }
                        copyCommentThen(commentText) { openUrl(item.url) }
                        // The click is recorded and the link is open: the
                        // operation is over, so the guard comes off immediately.
                        unlock()
                    }
                }
            }
        }
    }

    // Comment Tester: ask the dashboard whether a comment from this account is on
    // the video currently open. Any comment counts, not only product ones —
    // the test is whether what this account posts is visible to everyone else.
    private fun onCheckComment(button: Button) {
        val token = AuthStore.token(this) ?: run { promptSignIn(); return }
        val current = LinkStore.current(this)
        if (current == null) {
            showCheckResult("Open a link first (tap Next), comment, then Check")
            return
        }
        button.isEnabled = false
        button.text = "⏳ Checking…"
        showCheckResult("⏳ Reading the comments on this video… (up to a minute)")
        thread {
            val (code, body) = Net.postJsonBody(
                Config.CHECK_URL, token, JSONObject().apply { put("url", current.url) }, this
            )
            val d = try { JSONObject(body) } catch (e: Exception) { JSONObject() }
            val text = d.optString("text")
            val msg = when {
                code == -1 -> "⚠️ No connection, or the check timed out — try again"
                code == 401 -> "⚠️ Signed out — sign in again, then Check"
                code !in 200..299 -> "⚠️ " + d.optString("error", "").ifBlank {
                    "Could not check (HTTP $code)" + body.take(120).let { if (it.isBlank()) "" else ": $it" }
                }
                !d.optBoolean("ok") -> "⚠️ Unexpected reply from the server: " + body.take(120)
                d.optBoolean("found") ->
                    "✅ Your comment is visible" + if (text.isNotBlank() && text != "null") ": \"${text}\"" else ""
                d.optBoolean("certain") ->
                    "❌ No comment from @${d.optString("username")} on this video — it is hidden or was not posted"
                else ->
                    "❓ Not found, but the video has more comments than could be read — try again in a minute"
            }
            ui.post {
                button.isEnabled = true
                button.text = "🔍 Check"
                showCheckResult(msg)
            }
        }
    }

    // The Check verdict lives IN the bubble, not in a Toast: Android drops or
    // hides Toasts raised by an overlay service, so a result shown only that way
    // can simply never appear. It stays until tapped or the next link opens.
    private fun showCheckResult(msg: String?) {
        val view = checkResultView ?: return
        if (msg == null) { view.visibility = View.GONE; return }
        view.text = msg
        view.visibility = View.VISIBLE
    }

    // Flag the link the user is CURRENTLY on (the last one opened) as unrelated —
    // the server drops its click so it does NOT count toward the quota, and hides
    // it from this user from now on — then move straight on to the next link, so
    // one tap replaces "Unrelated, then Next".
    private fun onMarkUnrelated() {
        // Blocked only while an operation is in flight, so a double tap cannot
        // flag the same link twice or race the advance.
        if (busy) return
        // In removal mode this small button is "🗑 Open again".
        if (removalMode) { openRemovalLink(); return }
        val token = AuthStore.token(this) ?: run { promptSignIn(); return }
        val current = LinkStore.current(this)
        if (current == null) {
            Toast.makeText(this, "Open a link first (tap Next)", Toast.LENGTH_SHORT).show()
            return
        }
        // Hold the guard across the flag request so a double tap can't flag twice
        // or race the advance.
        lock()
        thread {
            Net.postJson(Config.UNRELATED_URL, token, JSONObject().apply {
                put("url", current.url); put("platform", current.platform)
            }, this)
            ui.post {
                Toast.makeText(this, "Marked unrelated — moving to the next link", Toast.LENGTH_SHORT).show()
                // Hand the guard straight to the Next flow: unlock and re-enter in
                // the same UI turn, so no tap can slip in between. openNextLink()
                // takes the lock again itself, or leaves the buttons enabled if it
                // bails out (no links left / update required).
                unlock()
                openNextLink()
            }
        }
    }

    private fun openUrl(url: String) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: Exception) {
            Toast.makeText(this, "Can't open this link", Toast.LENGTH_SHORT).show()
        }
    }

    // Expand the bubble into the full, native in-app dashboard screen.
    private fun openDashboard() {
        val token = AuthStore.token(this)
        if (token == null) {
            Toast.makeText(this, "Please sign in again", Toast.LENGTH_LONG).show()
            return
        }
        try {
            startActivity(
                Intent(this, DashboardActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        } catch (e: Exception) {
            Toast.makeText(this, "Couldn't open the dashboard", Toast.LENGTH_SHORT).show()
        }
    }

    // ── Panels (comments / platform) ─────────────────────────────────────────
    private lateinit var panelParams: WindowManager.LayoutParams

    private fun togglePanel(kind: PanelKind) {
        if (panel != null && panelKind == kind) { removePanel(); return }
        removePanel()
        panelKind = kind

        val p: View
        if (kind == PanelKind.DETAILS) {
            // Full-width "Details" panel (mirrors the dashboard strips).
            p = buildDetailsView()
            panelFullWidth = true
        } else {
            p = LayoutInflater.from(this).inflate(R.layout.comments_panel, null)
            val title = p.findViewById<TextView>(R.id.panelTitle)
            val list = p.findViewById<LinearLayout>(R.id.commentsList)
            if (kind == PanelKind.TESTER_COMMENTS) buildTesterCommentsPanel(title, list)
            else buildPlatformPanel(title, list)
            panelFullWidth = false
        }
        panel = p

        // Focusable (no NOT_FOCUSABLE) so the app has focus when tapping a row —
        // required for the clipboard copy to work on Android 10+. NOT_TOUCH_MODAL
        // lets taps outside the panel still reach the app behind it.
        panelParams = WindowManager.LayoutParams(
            if (panelFullWidth) WindowManager.LayoutParams.MATCH_PARENT else WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.TOP or Gravity.START }
        positionPanel()
        wm.addView(p, panelParams)

        // Let the hardware Back button close the panel (it has focus now).
        p.isFocusableInTouchMode = true
        p.requestFocus()
        p.setOnKeyListener { _, keyCode, e ->
            if (keyCode == KeyEvent.KEYCODE_BACK && e.action == KeyEvent.ACTION_UP) {
                removePanel(); true
            } else false
        }
    }

    private fun buildPlatformPanel(title: TextView, list: LinearLayout) {
        title.text = "Choose platform"
        val current = SettingsStore.platform(this)
        SettingsStore.PLATFORMS.forEach { (name, value) ->
            val label = if (value == current) "●  $name" else name
            list.addView(makeCommentRow(label) {
                SettingsStore.setPlatform(this, value)
                updatePlatformLabel()
                removePanel()
                Toast.makeText(this, "Loading $name…", Toast.LENGTH_SHORT).show()
                refreshData()
            })
        }
    }

    // Comment Tester: the admin's tester-only comments (Admin → 🧪 Tester
    // comments), fetched fresh each time so an edit shows up on the next open.
    // The panel window is focusable, so the clipboard write is honoured directly.
    private fun buildTesterCommentsPanel(title: TextView, list: LinearLayout) {
        title.text = "Tap a comment to copy it"
        list.addView(makeCommentRow("loading…", null))
        val token = AuthStore.token(this) ?: run { removePanel(); promptSignIn(); return }
        thread {
            val (code, body) = httpGet(Config.TESTER_COMMENTS_URL, token)
            val arr = if (code in 200..299) runCatching { JSONObject(body).optJSONArray("comments") }.getOrNull() else null
            val items = (0 until (arr?.length() ?: 0)).map { arr!!.optString(it) }.filter { it.isNotBlank() }
            ui.post {
                if (panelKind != PanelKind.TESTER_COMMENTS) return@post // closed meanwhile
                list.removeAllViews()
                when {
                    code == 401 -> list.addView(makeCommentRow("⚠️ Signed out — sign in again", null))
                    code !in 200..299 -> list.addView(makeCommentRow(
                        if (code == -1) "⚠️ No connection — close and try again" else "⚠️ Could not load the list (HTTP $code)", null))
                    items.isEmpty() -> list.addView(makeCommentRow(
                        "No tester comments yet — add them on the admin dashboard (🧪 Tester comments)", null))
                    else -> items.forEach { c ->
                        list.addView(makeCommentRow(c) {
                            val ok = runCatching {
                                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                                cm.setPrimaryClip(ClipData.newPlainText("comment", c))
                            }.isSuccess
                            removePanel()
                            showCheckResult(if (ok) "📋 Copied — paste it: \"${c.take(80)}${if (c.length > 80) "…" else ""}\""
                                            else "⚠️ Could not copy — try again")
                        })
                    }
                }
            }
        }
    }

    private fun updatePlatformLabel() {
        platformButton?.text = "${SettingsStore.platformLabel(this)} ▾"
    }

    // ── Admin messages (banner on top of the bubble, own close per message) ──
    private fun showMessages(msgs: List<Pair<Int, String>>) {
        removeMessageBanner()
        if (msgs.isEmpty()) return
        val container = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundResource(R.drawable.bubble_bg)
            setPadding(14, 10, 8, 10)
        }
        val header = TextView(this).apply {
            text = "Message from admin"
            setTextColor(0xFF34D399.toInt())
            textSize = 11f
            setPadding(2, 0, 2, 6)
        }
        container.addView(header)
        msgs.forEach { (id, body) -> container.addView(makeMessageRow(id, body, container)) }
        messageBanner = container

        val p = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.TOP or Gravity.START; x = 0; y = 24 }
        wm.addView(container, p)
    }

    private fun makeMessageRow(id: Int, body: String, container: LinearLayout): View {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        val msgText = TextView(this).apply {
            text = body
            setTextColor(0xFFE5E7EB.toInt())
            textSize = 13f
            setPadding(2, 8, 8, 8)
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val close = TextView(this).apply {
            text = "✕"
            setTextColor(0xFF9CA3AF.toInt())
            textSize = 16f
            setPadding(16, 8, 12, 8)
        }
        close.setOnClickListener {
            dismissMessage(id)
            container.removeView(row)
            // header + rows; when only the header is left, hide the banner.
            if (container.childCount <= 1) removeMessageBanner()
        }
        row.addView(msgText)
        row.addView(close)
        return row
    }

    private fun dismissMessage(id: Int) {
        val token = AuthStore.token(this) ?: return
        thread {
            try {
                val c = (URL(Config.MESSAGES_URL).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"; doOutput = true
                    setRequestProperty("Authorization", "Bearer $token")
                    setRequestProperty("Content-Type", "application/json")
                    connectTimeout = 15000; readTimeout = 20000
                }
                c.outputStream.use { it.write(JSONObject().put("id", id).toString().toByteArray()) }
                c.responseCode
            } catch (_: Exception) {
            }
        }
    }

    private fun removeMessageBanner() {
        messageBanner?.let { runCatching { wm.removeView(it) } }
        messageBanner = null
    }

    // ── Details panel (mirrors the dashboard's clicked-today / pending / platforms) ──
    private fun buildDetailsView(): View {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xF00A0A0A.toInt())
            setPadding(dp(12), dp(10), dp(12), dp(12))
        }
        populateDetails(root, null)
        val token = AuthStore.token(this) ?: run {
            populateDetails(root, "Not signed in — reopen the app to sign in.")
            return root
        }
        thread {
            val (c, b) = httpGet(Config.STATUS_URL, token)
            ui.post {
                if (panelKind != PanelKind.DETAILS || panel == null) return@post
                when {
                    c == 200 -> { StatusStore.set(this, b); checkForUpdate(b); populateDetails(root, null) }
                    c == 404 -> populateDetails(root, "Details endpoint missing (404) — redeploy the dashboard.")
                    c == 401 -> populateDetails(root, "Session expired (401) — reopen the app to sign in.")
                    else -> populateDetails(root, "Couldn't load details (HTTP $c).")
                }
            }
        }
        return root
    }

    private fun populateDetails(root: LinearLayout, error: String?) {
        statusTicker?.let { ui.removeCallbacks(it) }
        statusTicker = null
        platformStats.clear()
        root.removeAllViews()

        var email = ""
        var today: JSONObject? = null
        var pending: JSONObject? = null
        var platforms: JSONObject? = null
        // Server controls whether the "Clicked today" card shows (SHOW_CLICKED_TODAY env).
        var showClickedToday = true
        val json = StatusStore.json(this)
        if (json != null) {
            try {
                val o = JSONObject(json)
                email = o.optString("email")
                today = o.optJSONObject("today")
                pending = o.optJSONObject("pending")
                platforms = o.optJSONObject("platforms")
                showClickedToday = o.optBoolean("showClickedToday", true)
            } catch (_: Exception) {}
        }

        root.addView(detailsHeader())
        if (email.isNotBlank()) root.addView(label("Signed in as $email", 0xFF6B7280.toInt(), 10f))
        if (error != null) root.addView(label("⚠ $error", 0xFFF87171.toInt(), 12f))
        if (showClickedToday) root.addView(clickedTodayCard(today))
        root.addView(pendingCard(pending))
        root.addView(platformsCard(platforms))
        startDetailsTicker()
    }

    private fun detailsHeader(): View {
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        row.addView(label("Details", 0xFFFFFFFF.toInt(), 15f, bold = true).apply {
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        })
        row.addView(TextView(this).apply {
            text = "✕"; setTextColor(0xFF9CA3AF.toInt()); textSize = 16f
            setPadding(dp(12), dp(4), dp(6), dp(4))
            setOnClickListener { removePanel() }
        })
        return row
    }

    private fun dp(v: Int): Int = (v * resources.displayMetrics.density).toInt()

    private fun fmtBirr(d: Double): String =
        if (d == d.toLong().toDouble()) d.toLong().toString()
        else "%.2f".format(d).trimEnd('0').trimEnd('.')

    private fun label(text: String, color: Int, sizeSp: Float, bold: Boolean = false): TextView =
        TextView(this).apply {
            this.text = text; setTextColor(color); textSize = sizeSp
            if (bold) setTypeface(typeface, android.graphics.Typeface.BOLD)
        }

    private fun card(): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setBackgroundResource(R.drawable.bubble_bg)
        setPadding(dp(10), dp(9), dp(10), dp(9))
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { topMargin = dp(8) }
    }

    private fun hScroll(row: View): HorizontalScrollView = HorizontalScrollView(this).apply {
        isHorizontalScrollBarEnabled = false
        addView(row)
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        )
    }

    private fun rowH(): LinearLayout =
        LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }

    private fun clickedTodayCard(today: JSONObject?): View {
        val c = card()
        val plats = listOf(
            Triple("tiktok", "TikTok", 0xFFEC4899.toInt()),
            Triple("youtube_shorts", "YT Shorts", 0xFFF97316.toInt()),
            Triple("youtube_videos", "YT Videos", 0xFFEF4444.toInt()),
            Triple("instagram", "Instagram", 0xFFD946EF.toInt()),
            Triple("reddit", "Reddit", 0xFFD97706.toInt()),
        )
        var total = 0
        plats.forEach { (k, _, _) -> total += today?.optInt(k, 0) ?: 0 }
        val strip = rowH()
        strip.addView(label("CLICKED TODAY · $total", 0xFF9CA3AF.toInt(), 11f, bold = true).apply { setPadding(0, 0, dp(12), 0) })
        plats.forEach { (k, name, color) ->
            val row = rowH().apply { setPadding(0, 0, dp(12), 0) }
            row.addView(label("●", color, 12f).apply { setPadding(0, 0, dp(4), 0) })
            row.addView(label(name, 0xFF9CA3AF.toInt(), 12f).apply { setPadding(0, 0, dp(4), 0) })
            row.addView(label((today?.optInt(k, 0) ?: 0).toString(), 0xFFFFFFFF.toInt(), 13f, bold = true))
            strip.addView(row)
        }
        c.addView(hScroll(strip))
        return c
    }

    private fun pendingCard(pending: JSONObject?): View {
        val c = card()
        val total = pending?.optDouble("total", 0.0) ?: 0.0
        val approved = pending?.optBoolean("approved", false) ?: false
        val strip = rowH()
        val head = rowH().apply { setPadding(0, 0, dp(12), 0) }
        head.addView(label("PENDING PAY · ", 0xFF9CA3AF.toInt(), 11f, bold = true))
        head.addView(label("${fmtBirr(total)} BIRR", 0xFF34D399.toInt(), 12f, bold = true).apply { setPadding(0, 0, dp(4), 0) })
        if (total > 0.0) head.addView(
            label(if (approved) "(Approved)" else "(Unapproved)", if (approved) 0xFF34D399.toInt() else 0xFFFBBF24.toInt(), 11f, bold = true)
        )
        strip.addView(head)
        strip.addView(payChip("Comments", pending?.optJSONObject("comments")))
        strip.addView(payChip("Video", pending?.optJSONObject("video")))
        strip.addView(payChip("Repost", pending?.optJSONObject("promo")))
        strip.addView(payChip("Emails", pending?.optJSONObject("accounts")))
        // 20% of the comment pay of everybody this worker referred. The count is
        // THEIR comments, not this worker's, so the chip is only shown once
        // there is something in it - a "Referrals 0 (0)" beside the others would
        // read as this worker having made no comments.
        val ref = pending?.optJSONObject("referrals")
        if ((ref?.optInt("count", 0) ?: 0) > 0) strip.addView(payChip("Referrals", ref))
        // Addresses sent but not yet checked. Shown apart and in amber because
        // it is NOT in the total above: an address is worth nothing until
        // someone has opened the mailbox. It is already counted in the
        // (Unapproved) figure beside the total.
        val waiting = pending?.optJSONObject("accountsAwaiting")
        if ((waiting?.optInt("count", 0) ?: 0) > 0) {
            val row = rowH().apply { setPadding(0, 0, dp(12), 0) }
            row.addView(label("Emails awaiting check", 0xFFFBBF24.toInt(), 12f).apply { setPadding(0, 0, dp(4), 0) })
            row.addView(label(fmtBirr(waiting!!.optDouble("birr", 0.0)), 0xFFFBBF24.toInt(), 13f, bold = true).apply { setPadding(0, 0, dp(3), 0) })
            row.addView(label("(${waiting.optInt("count", 0)})", 0xFF6B7280.toInt(), 11f))
            strip.addView(row)
        }
        c.addView(hScroll(strip))
        return c
    }

    private fun payChip(name: String, obj: JSONObject?): View {
        val birr = obj?.optDouble("birr", 0.0) ?: 0.0
        val count = obj?.optInt("count", 0) ?: 0
        val row = rowH().apply { setPadding(0, 0, dp(12), 0) }
        row.addView(label(name, 0xFF9CA3AF.toInt(), 12f).apply { setPadding(0, 0, dp(4), 0) })
        row.addView(label(fmtBirr(birr), 0xFFE5E7EB.toInt(), 13f, bold = true).apply { setPadding(0, 0, dp(3), 0) })
        row.addView(label("($count)", 0xFF6B7280.toInt(), 11f))
        return row
    }

    private fun platformsCard(platforms: JSONObject?): View {
        val c = card()
        val fetchedAt = StatusStore.fetchedAt(this)
        val strip = rowH()
        listOf("tiktok" to "TikTok", "youtube_shorts" to "YT Shorts", "youtube_videos" to "YT Videos", "instagram" to "Instagram", "reddit" to "Reddit")
            .forEach { (key, name) ->
                val pj = platforms?.optJSONObject(key)
                val available = pj?.optInt("available", 0) ?: 0
                val resetInMs = pj?.optLong("resetInMs", 0L) ?: 0L
                val resetAt = if (resetInMs > 0 && fetchedAt > 0) fetchedAt + resetInMs else 0L
                val chip = platformChip("")
                platformStats.add(PlatformStat(chip, name, available, resetAt))
                strip.addView(chip)
            }
        listOf("X", "Blog Post").forEach { name ->
            strip.addView(platformChip("$name  soon").apply { alpha = 0.45f })
        }
        c.addView(hScroll(strip))
        return c
    }

    private fun platformChip(text: String): TextView = TextView(this).apply {
        this.text = text
        setTextColor(0xFFE5E7EB.toInt())
        textSize = 13f
        setBackgroundResource(R.drawable.btn_ghost_bg)
        setPadding(dp(12), dp(8), dp(12), dp(8))
        layoutParams = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { marginEnd = dp(6) }
    }

    private fun startDetailsTicker() {
        statusTicker?.let { ui.removeCallbacks(it) }
        val r = object : Runnable {
            override fun run() {
                val now = System.currentTimeMillis()
                platformStats.forEach { s ->
                    s.tv.text =
                        if (s.resetAt > 0 && s.resetAt - now > 0) "${s.name}  🔒 ${mmss(s.resetAt - now)}"
                        else "${s.name}  ${s.available}"
                }
                if (panelKind == PanelKind.DETAILS) ui.postDelayed(this, 1000)
            }
        }
        statusTicker = r
        ui.post(r)
    }

    private fun mmss(ms: Long): String {
        val s = (ms / 1000).coerceAtLeast(0)
        return "%d:%02d".format(s / 60, s % 60)
    }


    private fun positionPanel() {
        panelParams.x = if (panelFullWidth) 0 else params.x
        panelParams.y = params.y + (view?.height ?: dp(120)) + dp(6)
    }

    private fun removePanel() {
        statusTicker?.let { ui.removeCallbacks(it) }
        statusTicker = null
        platformStats.clear()
        panel?.let { runCatching { wm.removeView(it) } }
        panel = null
        panelKind = null
    }

    private val ROW_BG = 0x22FFFFFF          // idle row background
    private val ROW_BG_FLASH = 0x6634D399    // brief emerald flash on tap

    private fun makeCommentRow(text: String, onClick: (() -> Unit)?): TextView {
        val tv = TextView(this)
        tv.text = text
        tv.setTextColor(0xFFE5E7EB.toInt())
        tv.textSize = 13f
        tv.setPadding(12, 12, 12, 12)
        tv.setBackgroundColor(ROW_BG)
        val lp = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
        ).apply { bottomMargin = 8 }
        tv.layoutParams = lp
        if (onClick != null) tv.setOnClickListener {
            // Flash the background briefly to show it was tapped.
            tv.setBackgroundColor(ROW_BG_FLASH)
            ui.postDelayed({ runCatching { tv.setBackgroundColor(ROW_BG) } }, 300)
            onClick()
        }
        return tv
    }

    // Copy [text] — the comment already chosen for this link by the caller, see
    // onNext/openNextLink — so each Next pre-loads a comment ready to paste, THEN
    // run [after]. The caller picks it (rather than this function) so the same
    // comment's product can be reported with the click. A clipboard write is only
    // honored on Android 10+ while our window has focus, so we briefly flip the
    // bubble to focusable, write, revert, and only then continue (the link opens
    // after the comment is set).
    /** Empty the clipboard (best effort; needs the same brief focus as a write). */
    private fun clearClipboard() {
        val v = view ?: return
        params.flags = WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
        runCatching { wm.updateViewLayout(v, params) }
        runCatching {
            val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            if (android.os.Build.VERSION.SDK_INT >= 28) cm.clearPrimaryClip()
            else cm.setPrimaryClip(ClipData.newPlainText("comment", ""))
        }
        params.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
        runCatching { wm.updateViewLayout(v, params) }
    }

    private fun copyCommentThen(text: String?, after: () -> Unit) {
        val v = view
        if (text.isNullOrBlank() || v == null) { after(); return }

        // Focusable (+ NOT_TOUCH_MODAL so touches still pass through) for the write.
        params.flags = WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL
        runCatching { wm.updateViewLayout(v, params) }
        ui.postDelayed({
            runCatching {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                cm.setPrimaryClip(ClipData.newPlainText("comment", text))
            }
            // Revert to the normal non-focusable overlay.
            params.flags = WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
            runCatching { wm.updateViewLayout(v, params) }
            after()
        }, 120)
    }

    // ── Networking ───────────────────────────────────────────────────────────
    /** Fetch links, comments, status and messages. [after] runs on the UI thread
     *  once the new list is saved (not when signed out). */
    private fun refreshData(after: (() -> Unit)? = null) {
        val token = AuthStore.token(this) ?: run { ui.post { promptSignIn() }; return }
        refreshing = true
        thread {
            // Links (for the currently selected platform)
            val (lc, lb) = httpGet(Config.linksUrl(SettingsStore.platform(this)), token)
            if (lc == 401) { refreshing = false; ui.post { promptSignIn() }; return@thread }
            // Offline or a server error: the saved list stays, but the clock is
            // not reset, so the next tap tries again instead of opening it.
            val fetched = lc == 200
            // Version gate: the server sends updateRequired=true (and no links) when
            // this build is older than the published APK. Force an update first.
            needsUpdate = false
            updateInfo = null
            if (lc == 200) {
                try {
                    val o = JSONObject(lb)
                    // Comment removal mode: a list of links to clean instead of links to work.
                    val gotRemovals = mutableListOf<Removal>()
                    if (o.optBoolean("removalMode", false)) {
                        val arr = o.optJSONArray("removals")
                        if (arr != null) for (i in 0 until arr.length()) {
                            val r = arr.optJSONObject(i) ?: continue
                            val url = r.optString("url")
                            if (url.isBlank()) continue
                            val match = if (r.isNull("matchText")) null else r.optString("matchText").ifBlank { null }
                            gotRemovals.add(Removal(r.optLong("id"), url, match))
                        }
                    }
                    ui.post {
                        val was = removalMode
                        removalMode = gotRemovals.isNotEmpty()
                        removals.clear(); removals.addAll(gotRemovals)
                        if (removalIndex >= removals.size) removalIndex = 0
                        // Keep the open one only if it is still on the list.
                        if (removalOpen != null && removals.none { it.id == removalOpen!!.id }) removalOpen = null
                        if (!removalMode) removalOpen = null
                        if (was != removalMode) applyMode()
                    }
                    if (gotRemovals.isNotEmpty()) {
                        LinkStore.setFromJson(this, "[]") // no work links while cleaning up
                    } else if (o.optBoolean("updateRequired", false)) {
                        needsUpdate = true
                        val upd = o.optJSONObject("update")
                        val vn = upd?.optString("versionName").orEmpty()
                        val url = upd?.optString("url").orEmpty()
                        if (vn.isNotBlank() && url.isNotBlank()) updateInfo = vn to url
                        LinkStore.setFromJson(this, "[]") // clear any stale links
                    } else {
                        val arr = o.optJSONArray("links")
                        LinkStore.setFromJson(this, (arr ?: org.json.JSONArray()).toString())
                        // Tester: start checking the first few links straight away.
                        if (BuildConfig.TESTER) ui.post { prefetchClean() }
                    }
                } catch (_: Exception) {}
            }
            // Comments
            val (cc, cb) = httpGet(Config.COMMENTS_URL, token)
            if (cc == 200) {
                try {
                    val o = JSONObject(cb)
                    CommentStore.set(
                        this,
                        o.optString("product").ifBlank { null },
                        o.optJSONArray("comments")?.toString() ?: "[]",
                        // Index-aligned with `comments`; absent on older servers.
                        o.optJSONArray("commentProducts")?.toString() ?: "[]",
                    )
                } catch (_: Exception) {}
            }
            // Quota status
            val (stc, stb) = httpGet(Config.STATUS_URL, token)
            if (stc == 200) {
                StatusStore.set(this, stb)
                checkForUpdate(stb)
            }
            // Admin messages
            val (mc, mb) = httpGet(Config.MESSAGES_URL, token)
            val msgs = mutableListOf<Pair<Int, String>>()
            if (mc == 200) {
                try {
                    val arr = JSONObject(mb).optJSONArray("messages")
                    if (arr != null) for (i in 0 until arr.length()) {
                        val o = arr.optJSONObject(i) ?: continue
                        val body = o.optString("body")
                        if (body.isNotBlank()) msgs.add(o.optInt("id") to body)
                    }
                } catch (_: Exception) {}
            }
            refreshing = false
            ui.post {
                unlock()
                refreshCounter()
                showMessages(msgs)
                if (!fetched) {
                    Toast.makeText(this, "Couldn't load links — check the connection and tap again", Toast.LENGTH_LONG).show()
                } else if (!LinkStore.isStale(this)) {
                    // Only once the list really was replaced, or a reply that
                    // could not be read would send Next round in a loop.
                    after?.invoke()
                }
                if (needsUpdate) {
                    updateInfo?.let { (vn, url) -> showUpdateBanner(vn, url) }
                    urlView?.text = "Update required — tap Download to update"
                    Toast.makeText(this, "Please update the app to keep getting links.", Toast.LENGTH_LONG).show()
                } else if (removalMode) {
                    applyMode()
                    urlView?.text = idleText()
                    if (removalOpen == null) {
                        showCheckResult("🧹 The admin asked you to delete your comment on ${removals.size} link(s). " +
                            "Tap Open 🗑, delete it, then tap the green ✓ Removed button. Normal links come back when all are done. " +
                            "💰 Your payment will NOT be reduced for the comments you remove.")
                    }
                } else {
                    urlView?.text = idleText()
                    Toast.makeText(this, "Loaded ${LinkStore.size(this)} links", Toast.LENGTH_SHORT).show()
                }
            }
        }
    }

    // Parse the status JSON's "update" block. If a newer APK (higher versionName)
    // has been published, show a prompt banner with an "Update" button — we never
    // download automatically; the user must tap Update.
    private fun checkForUpdate(statusJson: String) {
        try {
            val upd = JSONObject(statusJson).optJSONObject("update") ?: return
            val vn = upd.optString("versionName", "")
            val url = upd.optString("url", "")
            if (vn.isNotBlank() && url.isNotBlank() && ApkUpdater.isUpdateAvailable(this, vn)) {
                ui.post { showUpdateBanner(vn, url) }
            }
        } catch (_: Exception) {}
    }

    // ── Update prompt (banner with an Update button; download is user-initiated) ──
    private var updateBanner: View? = null
    private var updateBannerVersion: String? = null

    private fun showUpdateBanner(versionName: String, url: String) {
        // Already prompting for this exact version → don't rebuild it.
        if (updateBanner != null && updateBannerVersion == versionName) return
        removeUpdateBanner()
        updateBannerVersion = versionName

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundResource(R.drawable.bubble_bg)
            setPadding(dp(14), dp(10), dp(8), dp(10))
        }
        val msg = TextView(this).apply {
            text = "Update available · v$versionName"
            setTextColor(0xFFE5E7EB.toInt())
            textSize = 13f
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        val updateBtn = Button(this).apply {
            this.text = "Download"
            setAllCaps(false)
            setTextColor(0xFFFFFFFF.toInt())
            textSize = 13f
            setTypeface(typeface, android.graphics.Typeface.BOLD)
            setBackgroundResource(R.drawable.btn_next_bg)
            minWidth = 0; minHeight = 0
            setPadding(dp(16), dp(7), dp(16), dp(7))
        }
        updateBtn.setOnClickListener {
            // Open the APK in the browser; the user installs it manually.
            ApkUpdater.openDownload(this, url)
            removeUpdateBanner()
        }
        val close = TextView(this).apply {
            text = "✕"
            setTextColor(0xFF9CA3AF.toInt())
            textSize = 16f
            setPadding(dp(12), dp(6), dp(8), dp(6))
            setOnClickListener { removeUpdateBanner() }
        }
        container.addView(msg)
        container.addView(updateBtn)
        container.addView(close)
        updateBanner = container

        val p = WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            overlayType(),
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply { gravity = Gravity.TOP or Gravity.START; x = 0; y = 0 }
        runCatching { wm.addView(container, p) }
    }

    private fun removeUpdateBanner() {
        updateBanner?.let { runCatching { wm.removeView(it) } }
        updateBanner = null
        updateBannerVersion = null
    }

    // Poll the status endpoint every 30 min while the bubble is alive so a newly
    // published APK installs itself even if the user never restarts the app.
    private var updatePoll: Runnable? = null
    private fun startUpdatePolling() {
        val r = object : Runnable {
            override fun run() {
                val token = AuthStore.token(this@BubbleService)
                if (token != null) thread {
                    val (c, b) = httpGet(Config.STATUS_URL, token)
                    if (c == 200) {
                        StatusStore.set(this@BubbleService, b)
                        checkForUpdate(b)
                    }
                }
                ui.postDelayed(this, 30 * 60 * 1000L)
            }
        }
        updatePoll = r
        ui.postDelayed(r, 30 * 60 * 1000L) // startup already checks; first poll in 30 min
    }

    private fun httpGet(urlStr: String, token: String): Pair<Int, String> {
        return try {
            val c = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                setRequestProperty("Authorization", "Bearer $token")
                AppInfo.headers(this@BubbleService).forEach { (k, v) -> setRequestProperty(k, v) }
                connectTimeout = 15000; readTimeout = 20000
            }
            val code = c.responseCode
            val body = (if (code in 200..299) c.inputStream else c.errorStream)
                ?.bufferedReader()?.use { it.readText() } ?: ""
            code to body
        } catch (e: Exception) {
            -1 to ""
        }
    }

    /** POST the click; returns the HTTP status (or -1 on network error). */
    /**
     * Record the click. Returns (httpStatus, responseBody).
     *
     * The server picks which product's comment to serve for this link — fairly,
     * balancing each link's comment mix — and returns it in the body, so we no
     * longer send a product of our own. The cached pool is only a fallback for
     * when the response carries no comment (offline, older server).
     */
    private fun paceStore() = getSharedPreferences("link_pace", Context.MODE_PRIVATE)

    private fun postClick(token: String, item: LinkStore.Item, gapMs: Long? = null): Pair<Int, String> {
        return try {
            val c = (URL(Config.CLICK_URL).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                setRequestProperty("Authorization", "Bearer $token")
                setRequestProperty("Content-Type", "application/json")
                AppInfo.headers(this@BubbleService).forEach { (k, v) -> setRequestProperty(k, v) }
                connectTimeout = 15000; readTimeout = 20000
            }
            val body = JSONObject().apply {
                put("url", item.url); put("platform", item.platform); put("search_query", item.query)
                if (gapMs != null) put("gap_ms", gapMs)
            }.toString()
            c.outputStream.use { it.write(body.toByteArray()) }
            val code = c.responseCode
            val text = try {
                val stream = if (code in 200..299) c.inputStream else c.errorStream
                stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            } catch (e: Exception) {
                ""
            }
            code to text
        } catch (e: Exception) {
            -1 to ""
        }
    }

    // Pull fresh status, then open the Details panel so the reset timer shows.
    private fun refreshStatusThenShow() {
        val token = AuthStore.token(this) ?: return
        thread {
            val (c, b) = httpGet(Config.STATUS_URL, token)
            if (c == 200) { StatusStore.set(this, b); checkForUpdate(b) }
            ui.post {
                removePanel()
                togglePanel(PanelKind.DETAILS)
            }
        }
    }

    private fun promptSignIn() {
        AuthStore.clear(this)
        Toast.makeText(this, "Please sign in again", Toast.LENGTH_LONG).show()
        runCatching {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(Config.LOGIN_URL)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private fun buildNotification(): Notification {
        val channelId = "bubble"
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val nm = getSystemService(NotificationManager::class.java)
            if (nm.getNotificationChannel(channelId) == null) {
                nm.createNotificationChannel(
                    NotificationChannel(channelId, "Next-link bubble", NotificationManager.IMPORTANCE_LOW)
                )
            }
        }
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        @Suppress("DEPRECATION")
        val b =
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) Notification.Builder(this, channelId)
            else Notification.Builder(this)
        return b.setContentTitle("Next-link bubble running")
            .setContentText("Tap the floating Next button to open links")
            .setSmallIcon(android.R.drawable.ic_menu_send)
            .setContentIntent(open)
            .setOngoing(true)
            .build()
    }

    override fun onDestroy() {
        super.onDestroy()
        updatePoll?.let { ui.removeCallbacks(it) }
        updatePoll = null
        removePanel()
        removeMessageBanner()
        removeUpdateBanner()
        hideCloseZone()
        view?.let { runCatching { wm.removeView(it) } }
        view = null
    }
}
