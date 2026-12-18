package com.techomato.connect

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder

/** Keeps the app allowed to use the microphone while a huddle runs and the screen is off or another app is in front. */
class HuddleService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("huddle-running", "Huddle in progress", NotificationManager.IMPORTANCE_LOW))
        val note = Notification.Builder(this, "huddle-running")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("Huddle in progress").setOngoing(true).build()
        startForeground(7, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        Visible.inCall = true
        return START_NOT_STICKY
    }

    override fun onDestroy() { Visible.inCall = false }
}
