package com.techomato.connect

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent

fun notifyHuddle(context: Context, title: String, text: String, id: Int) = notifyIn(context, "huddles", "Huddles", title, text, id)

fun notifyCall(context: Context, text: String, id: Int) = notifyIn(context, "calls", "Incoming huddles", "Incoming huddle", text, id)

fun notifyReminder(context: Context, text: String, id: Int) = notifyIn(context, "reminders", "Reminders", "Reminder", text, id)

/** shortcut: tapping opens the app, not the conversation; add the conversation id to the intent when it matters. */
private fun notifyIn(context: Context, channel: String, channelName: String, title: String, text: String, id: Int) {
    val manager = context.getSystemService(NotificationManager::class.java)
    if (!manager.areNotificationsEnabled()) return
    manager.createNotificationChannel(NotificationChannel(channel, channelName, NotificationManager.IMPORTANCE_HIGH))
    val open = PendingIntent.getActivity(
        context, 0, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )
    manager.notify(id, Notification.Builder(context, channel)
        .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle(title).setContentText(text)
        .setContentIntent(open).setAutoCancel(true).build())
}
