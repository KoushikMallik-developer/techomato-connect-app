package com.techomato.connect

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import okhttp3.WebSocket
import java.time.Instant
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** [on]: the app is on screen, so its own live connection shows everything and the service stays quiet.
 *  [appConnected]: this process's app holds a live connection (on screen or not), so the service drops its own and a phone holds one connection, not two. */
object Visible {
    @Volatile var on = false
    @Volatile var appConnected = false
    @Volatile var changed: (() -> Unit)? = null // the running service, told when the app's connection comes or goes
    fun app(connected: Boolean) { if (appConnected != connected) { appConnected = connected; changed?.invoke() } }
}

enum class NoteKind { Message, Huddle, Ring, Reminder }

data class Note(val kind: NoteKind, val title: String, val text: String, val id: Int, val conversationId: Long)

fun User?.pausedNow() = this?.pausedUntil.orEmpty().let { it.isNotEmpty() && runCatching { Instant.parse(it).isAfter(Instant.now()) }.getOrDefault(false) }

/** A message body as notification text: @mentions by name, not as the <@id> markers stored in the body. */
private fun plain(body: String, people: Map<Long, String>) = body
    .replace(Regex("<@(\\d+)>")) { "@" + (it.groupValues[1].toLongOrNull()?.let(people::get) ?: "someone") }
    .replace(Regex("<!(here|channel)>")) { "@" + it.groupValues[1] }
    .replace(Regex("<!group:\\d+>"), "@group")

/**
 * Whether a live event is worth a notification, by the person's own settings: nothing while paused, in a muted or silent
 * conversation, or for what they wrote themselves. A channel only speaks for @mentions and followed threads unless it is set to "all"
 * (a DM is "all" by default). Ids match the ones the app's own live connection uses, so the two never show one event twice.
 */
fun liveNote(e: Live, conversations: List<Conversation>, people: Map<Long, String>, me: Long, paused: Boolean): Note? {
    if (paused) return null
    fun message(m: Message, kind: NoteKind): Note? {
        if (m.userId == me || m.deleted) return null
        val c = conversations.firstOrNull { it.id == m.conversationId }?.takeIf { !it.muted && it.notify != "nothing" } ?: return null
        val sender = people[m.userId] ?: "Someone"
        val channel = c.kind == "channel"
        val body = plain(m.body, people).ifEmpty { "(a file)" }
        return Note(kind, if (channel) "# ${c.name}" else sender, snippet(if (!channel || kind == NoteKind.Huddle) body else "$sender: $body", 140), m.id.toInt(), m.conversationId)
    }
    return when (e) {
        is Live.Created -> {
            val m = e.message
            when {
                m.kind == "huddle_started" -> message(m, NoteKind.Huddle)
                m.kind != "message" || (m.parentId != null && !m.alsoInChannel) -> null // thread replies arrive as ThreadReply, for followers only
                conversations.firstOrNull { it.id == m.conversationId }?.notify == "all" -> message(m, NoteKind.Message)
                else -> null // a "mentions" channel: the Mention event says whether it is for me
            }
        }
        is Live.Mention -> message(e.message, NoteKind.Message)
        is Live.ThreadReply -> message(e.message, NoteKind.Message)
        is Live.HuddleRing -> Note(NoteKind.Ring, "Incoming huddle", "${people[e.fromUserId] ?: "Someone"} is calling you", e.conversationId.toInt(), e.conversationId)
        is Live.ReminderWent -> Note(NoteKind.Reminder, "Reminder", snippet(e.message.body, 140), e.message.id.toInt(), e.message.conversationId)
        else -> null
    }
}

/** Who shows a message notification: nobody while the app is on screen, the app while it holds the connection, the service when the app is gone. */
enum class Notifier { None, App, Service }
internal fun notifier(appConnected: Boolean, onScreen: Boolean) = when { onScreen -> Notifier.None; appConnected -> Notifier.App; else -> Notifier.Service }

/** A connection opens only when none is open, no retry is waiting, and the app in this process has none of its own. */
internal fun shouldConnect(open: Boolean, retryWaiting: Boolean, appConnected: Boolean) = !open && !retryWaiting && !appConnected

object Background {
    /** Runs the connection while someone is signed in and notifications are on; stops it otherwise. */
    fun sync(context: Context) {
        val prefs = context.getSharedPreferences("connect", 0)
        if (Vault.get(prefs) != null && prefs.getBoolean("notifications", true)) {
            // refused (not allowed to start from the background right now): the next launch or boot starts it
            runCatching { ContextCompat.startForegroundService(context, Intent(context, ConnectionService::class.java)) }
        } else stop(context)
    }

    fun stop(context: Context) { context.stopService(Intent(context, ConnectionService::class.java)) }
}

/** After a reboot or an update the connection starts again by itself. */
class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = Background.sync(context)
}

/**
 * Holds the app's own live connection to the API open while the app is closed, so messages and huddle calls still notify
 * (there is no push service in between). Android needs it to show a quiet "Connected" notification.
 */
class ConnectionService : Service() {
    private val worker = Executors.newSingleThreadScheduledExecutor() // all state below is touched only here
    private val prefs by lazy { getSharedPreferences("connect", 0) }
    private var socket: WebSocket? = null
    private var conversations = listOf<Conversation>()
    private var people = mapOf<Long, String>()
    private var me: User? = null
    private var wait = 3L
    private var stopped = false
    private var pending: java.util.concurrent.ScheduledFuture<*>? = null // the retry waiting to run, so a second start doesn't open a second loop

    override fun onBind(intent: Intent?) = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        ServiceCompat.startForeground(this, ONGOING, ongoing(), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        Visible.changed = { worker.execute { sync() } }
        worker.execute { sync() }
        return START_STICKY
    }

    /** Connected only while the app has no connection of its own (it was closed, or its process was stopped). */
    private fun sync() {
        if (Visible.appConnected) { socket?.cancel(); socket = null; pending?.cancel(false); return }
        if (shouldConnect(socket != null, pending?.isDone == false, false)) connect()
    }

    override fun onDestroy() {
        Visible.changed = null
        stopped = true
        socket?.cancel()
        worker.shutdownNow()
    }

    private fun connect() {
        if (stopped || Visible.appConnected) return
        val token = Vault.get(prefs) ?: return stopSelf()
        val session = Api(SERVER, token)
        runCatching { reload(session) }.onFailure {
            if (shouldForget(it)) { Vault.clear(prefs); return stopSelf() }
            return retry()
        }
        var mine: WebSocket? = null
        mine = session.listen(
            onEvent = { e -> worker.execute { handle(session, e) } },
            onClosed = { code -> worker.execute { if (socket === mine) closed(code) } }, // a socket dropped on purpose reports late; ignore it
            onOpen = { wait = 3 },
        )
        socket = mine
    }

    private fun reload(session: Api) {
        me = session.me()
        conversations = session.conversations()
        people = session.users().associate { it.id to it.displayName }
    }

    private fun closed(code: Int) {
        socket = null
        if (code == SIGNED_OUT) { Vault.clear(prefs); return stopSelf() }
        retry()
    }

    private fun retry() {
        if (stopped) return
        pending = worker.schedule({ connect() }, wait, TimeUnit.SECONDS)
        wait = minOf(wait * 2, 60)
    }

    private fun handle(session: Api, e: Live) {
        if (stopped) return
        if (e is Live.Refresh) { runCatching { reload(session) }; return }
        val id = me?.id ?: return
        var note = liveNote(e, conversations, people, id, me.pausedNow())
        // a conversation or a person this service has not seen yet (a new DM): look again once
        val m = when (e) { is Live.Created -> e.message; is Live.Mention -> e.message; is Live.ThreadReply -> e.message; else -> null }
        if (note == null && m != null && (conversations.none { it.id == m.conversationId } || m.userId !in people)) {
            runCatching { reload(session) }
            note = liveNote(e, conversations, people, id, me.pausedNow())
        }
        if (note == null || notifier(Visible.appConnected, Visible.on) != Notifier.Service || !prefs.getBoolean("notifications", true)) return
        when (note.kind) {
            NoteKind.Message -> notifyMessage(this, note.title, note.text, note.id, note.conversationId)
            NoteKind.Huddle -> notifyHuddle(this, note.title, note.text, note.id, note.conversationId)
            NoteKind.Ring -> notifyCall(this, note.text, note.id, note.conversationId)
            NoteKind.Reminder -> notifyReminder(this, note.text, note.id, note.conversationId)
        }
    }

    private fun ongoing(): Notification {
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel("connection", "Connection", NotificationManager.IMPORTANCE_MIN).apply { description = "Keeps messages and huddle calls coming while the app is closed" })
        val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE)
        return Notification.Builder(this, "connection").setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Techomato Connect").setContentText("Connected: messages and huddle calls will notify you")
            .setContentIntent(open).setOngoing(true).build()
    }

    private companion object { const val ONGOING = 7001 }
}
