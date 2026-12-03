package com.zoomouse.mobile

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.IBinder
import android.os.PowerManager
import android.os.Handler
import android.os.Looper
import android.graphics.drawable.Icon
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

/** Keeps an explicitly requested LAN connection alive independently of the Activity. */
class LiveConnectionService : Service() {
    private var awake: PowerManager.WakeLock? = null
    private var registration: Registration? = null
    private val keeper = Handler(Looper.getMainLooper())
    private val renew = object : Runnable {
        override fun run() {
            if (registration == null || owner.get() !== registration) { stopSelf(); return }
            awake?.acquire(120_000L)
            keeper.postDelayed(this,60_000L)
        }
    }
    override fun onCreate() {
        super.onCreate()
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Conexión con Windows", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(this, 1, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val stop = PendingIntent.getService(this, 2, Intent(this, LiveConnectionService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val notification = Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_connection).setContentTitle("Zoomouse · conexión con Windows")
            .setContentText("La conexión continúa al minimizar o bloquear. Toca para volver.")
            .setContentIntent(open).setOngoing(true).setCategory(Notification.CATEGORY_SERVICE)
            .addAction(Notification.Action.Builder(Icon.createWithResource(this, android.R.drawable.ic_menu_close_clear_cancel), "Desconectar", stop).build()).build()
        startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
        awake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Zoomouse:LanConnection").apply {
            setReferenceCounted(false); acquire(120_000L)
        }
    }
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val current = owner.get()
        if (intent?.action == STOP) { current?.disconnect?.invoke(); stopSelf(); return START_NOT_STICKY }
        if (current == null || current.id != intent?.getLongExtra("session",0)) { stopSelf(startId); return START_NOT_STICKY }
        registration = current
        keeper.removeCallbacks(renew); keeper.postDelayed(renew,60_000L)
        return START_NOT_STICKY
    }
    override fun onTaskRemoved(rootIntent: Intent?) { registration?.disconnect?.invoke(); stopSelf() }
    override fun onDestroy() {
        keeper.removeCallbacks(renew)
        awake?.let { if (it.isHeld) it.release() }; awake = null
        registration?.let { if (owner.compareAndSet(it,null)) it.disconnect() }
        super.onDestroy()
    }
    override fun onBind(intent: Intent?): IBinder? = null
    companion object {
        private const val CHANNEL = "zoomouse-lan"
        private const val ID = 53337
        private const val STOP = "com.zoomouse.mobile.STOP_LAN"
        private data class Registration(val id: Long, val disconnect: () -> Unit)
        private val sequence = AtomicLong(0)
        private val owner = AtomicReference<Registration?>(null)
        fun start(context: Context, disconnect: () -> Unit): Long {
            val registration = Registration(sequence.incrementAndGet(),disconnect)
            owner.set(registration)
            try { context.startForegroundService(Intent(context, LiveConnectionService::class.java).putExtra("session",registration.id)) }
            catch (failure: Exception) { owner.compareAndSet(registration,null); throw failure }
            return registration.id
        }
        fun stop(context: Context, id: Long) {
            val current = owner.get() ?: return
            if (current.id == id && owner.compareAndSet(current,null)) context.stopService(Intent(context, LiveConnectionService::class.java))
        }
    }
}
