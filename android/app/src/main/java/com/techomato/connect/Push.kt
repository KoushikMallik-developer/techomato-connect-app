package com.techomato.connect

import android.app.NotificationManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlin.concurrent.thread

/** True while the app is on screen: its own live connection shows everything then, so a push stays quiet. */
object Visible {
    @Volatile var on = false
    @Volatile var inCall = false // a second caller must not ring into a running huddle
}

/** One notification built from a push; [id] matches what the app's own connection uses, so one event never shows twice. */
data class Note(val type: String, val title: String, val text: String, val id: Int, val conversationId: Long)

/**
 * The server pushes ids only (message text never passes through Google); [fetch] asks it for the title and text.
 * No network still notifies, without the words. Null when there is nothing to show: signed out, or the message is gone.
 */
internal fun noteFor(data: Map<String, String>, fetch: (Map<String, String>) -> Pair<String, String>): Note? {
    val type = data["type"] ?: return null
    val conversationId = data["conversationId"]?.toLongOrNull() ?: return null
    val id = (data["messageId"] ?: data["conversationId"])?.toIntOrNull() ?: return null
    val (title, text) = runCatching { fetch(data) }.getOrElse {
        if (it is ApiError && (it.code == 401 || it.code == 404)) return null
        "Techomato Connect" to if (type == "ring") "Someone is calling you" else "You have a new notification"
    }
    return Note(type, title, text, id, conversationId)
}

object Push {
    /** Gives the server this phone's Firebase token. A build without google-services.json has no push and does nothing. */
    fun register(context: Context, done: () -> Unit = {}) {
        // the "Connected" notification's category, left over from the background service of older versions
        context.getSystemService(NotificationManager::class.java).deleteNotificationChannel("connection")
        if (FirebaseApp.getApps(context).isEmpty()) return done()
        val app = context.applicationContext
        FirebaseMessaging.getInstance().token.addOnCompleteListener {
            if (it.isSuccessful) send(app, it.result, done) else done()
        }
    }

    /** Best effort: a failure is made up at the next sign-in or app start. */
    fun send(context: Context, token: String, done: () -> Unit = {}) {
        thread {
            Vault.get(context.getSharedPreferences("connect", 0))?.let { runCatching { Api(SERVER, it).registerDevice(token) } }
            done()
        }
    }
}

/** An update installed: register without waiting for the person to open the app. Runs once and ends; nothing stays in the background. */
class UpdatedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val pending = goAsync()
        Push.register(context) { pending.finish() }
    }
}

/** Android starts this only when a push arrives (or the token changes) and stops it right after. */
class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) = Push.send(this, token)

    override fun onMessageReceived(message: RemoteMessage) {
        val prefs = getSharedPreferences("connect", 0)
        if (Visible.on || !prefs.getBoolean("notifications", true)) return
        val session = Vault.get(prefs) ?: return
        if (Visible.inCall && message.data["type"] == "ring") return
        val note = noteFor(message.data, Api(SERVER, session)::note) ?: return
        when (note.type) {
            "ring" -> notifyCall(this, note.text, note.id, note.conversationId)
            "huddle" -> notifyHuddle(this, note.title, note.text, note.id, note.conversationId)
            "reminder" -> notifyReminder(this, note.text, note.id, note.conversationId)
            else -> notifyMessage(this, note.title, note.text, note.id, note.conversationId)
        }
    }
}
