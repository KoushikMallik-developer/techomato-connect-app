package com.techomato.connect

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri

fun notifyHuddle(context: Context, title: String, text: String, id: Int, conversationId: Long? = null) = notifyIn(context, "huddles", "Huddles", title, text, id, conversationId)

/** Rings with the phone's own ringtone, again and again, until opened, answered or [RING_MS] is over. */
fun notifyCall(context: Context, text: String, id: Int, conversationId: Long? = null) = notifyIn(context, CALLS, "Incoming huddles", "Incoming huddle", text, id, conversationId)

fun stopRinging(context: Context, conversationId: Long) = context.getSystemService(NotificationManager::class.java).cancel(RING_TAG, conversationId.toInt())

fun notifyMessage(context: Context, title: String, text: String, id: Int, conversationId: Long) = notifyIn(context, "messages", "Messages", title, text, id, conversationId)

fun notifyReminder(context: Context, text: String, id: Int, conversationId: Long? = null) = notifyIn(context, "reminders", "Reminders", "Reminder", text, id, conversationId)

/** Tapping opens the download page in the browser. */
fun notifyUpdate(context: Context, version: String) {
    val manager = context.getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(NotificationChannel("updates", "App updates", NotificationManager.IMPORTANCE_DEFAULT))
    val open = PendingIntent.getActivity(context, 0, Intent(Intent.ACTION_VIEW, Uri.parse(Updates.DOWNLOAD_PAGE)), PendingIntent.FLAG_IMMUTABLE)
    manager.notify("update", 0, Notification.Builder(context, "updates")
        .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("Techomato Connect $version is available")
        .setContentText("Tap to download it from connect.techomato.com").setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).build())
}

/** Tapping opens the conversation when there is one (MainActivity reads EXTRA_CONVERSATION). */
const val EXTRA_CONVERSATION = "conversationId"

const val RING_MS = 30_000L
private const val CALLS = "ringing"
private const val RING_TAG = "ring"

private fun notifyIn(context: Context, channel: String, channelName: String, title: String, text: String, id: Int, conversationId: Long? = null) {
    val manager = context.getSystemService(NotificationManager::class.java)
    if (!manager.areNotificationsEnabled()) return
    val ring = channel == CALLS
    val kind = NotificationChannel(channel, channelName, NotificationManager.IMPORTANCE_HIGH)
    if (ring) {
        // a channel's sound cannot be changed once made, so calls moved to a new one
        manager.deleteNotificationChannel("calls")
        kind.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build())
        kind.enableVibration(true)
        kind.vibrationPattern = longArrayOf(0, 800, 800, 800)
    }
    manager.createNotificationChannel(kind)
    val open = PendingIntent.getActivity(
        context, if (ring) -id else id, // a ring's id is its conversation's and may equal a message's
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP).apply { conversationId?.let { putExtra(EXTRA_CONVERSATION, it) } },
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    val note = Notification.Builder(context, channel)
        .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle(title).setContentText(text)
        .setContentIntent(open).setAutoCancel(true)
        // a message sent twice (a mention, a retry) stays quiet the second time; calls and reminders must be heard
        .setOnlyAlertOnce(channel == "messages")
    if (ring) note.setCategory(Notification.CATEGORY_CALL).setTimeoutAfter(RING_MS) // shortcut: a caller who hangs up while the app is closed leaves it ringing until then
    manager.notify(if (ring) RING_TAG else null, id, note.build().apply { if (ring) flags = flags or Notification.FLAG_INSISTENT })
}
