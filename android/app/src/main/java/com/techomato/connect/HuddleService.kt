package com.techomato.connect

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.IBinder
import androidx.core.app.ServiceCompat

/** Keeps the app allowed to use the microphone and camera while a huddle runs and the screen is off or another app is in front. */
class HuddleService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("huddle-running", "Huddle in progress", NotificationManager.IMPORTANCE_LOW))
        val note = Notification.Builder(this, "huddle-running")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now).setContentTitle("Huddle in progress").setOngoing(true).build()
        fun may(permission: String) = checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
        var types = 0
        if (may(Manifest.permission.RECORD_AUDIO)) types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
        if (intent?.getBooleanExtra("camera", false) == true && may(Manifest.permission.CAMERA)) types = types or ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA
        ServiceCompat.startForeground(this, 7, note, types) // the plain call does not exist before Android 10
        Visible.inCall = true
        return START_NOT_STICKY
    }

    override fun onDestroy() { Visible.inCall = false }
}
