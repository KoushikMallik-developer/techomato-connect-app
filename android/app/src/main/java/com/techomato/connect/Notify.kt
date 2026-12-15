package com.techomato.connect

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

fun notifyHuddle(context: Context, title: String, text: String, id: Int, conversationId: Long? = null) = notifyIn(context, "huddles", "Huddles", title, text, id, conversationId)

fun notifyCall(context: Context, text: String, id: Int, conversationId: Long? = null) = notifyIn(context, "calls", "Incoming huddles", "Incoming huddle", text, id, conversationId)

fun notifyMessage(context: Context, title: String, text: String, id: Int, conversationId: Long) = notifyIn(context, "messages", "Messages", title, text, id, conversationId)

fun notifyReminder(context: Context, text: String, id: Int, conversationId: Long? = null) = notifyIn(context, "reminders", "Reminders", "Reminder", text, id, conversationId)

/** Tapping opens the conversation when there is one (MainActivity reads EXTRA_CONVERSATION). */
const val EXTRA_CONVERSATION = "conversationId"

private fun notifyIn(context: Context, channel: String, channelName: String, title: String, text: String, id: Int, conversationId: Long? = null) {
    val manager = context.getSystemService(NotificationManager::class.java)
    if (!manager.areNotificationsEnabled()) return
    manager.createNotificationChannel(NotificationChannel(channel, channelName, NotificationManager.IMPORTANCE_HIGH))
    val open = PendingIntent.getActivity(
        context, id, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP).apply { conversationId?.let { putExtra(EXTRA_CONVERSATION, it) } },
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    manager.notify(id, Notification.Builder(context, channel)
        .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle(title).setContentText(text)
        .setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).build())
}
