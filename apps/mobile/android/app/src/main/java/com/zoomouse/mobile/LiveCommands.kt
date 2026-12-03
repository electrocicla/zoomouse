package com.zoomouse.mobile

import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import kotlin.concurrent.withLock

internal sealed interface LiveCommand {
    data class Move(val dx: Double, val dy: Double) : LiveCommand
    data class Scroll(val dx: Double, val dy: Double) : LiveCommand
    data class Click(val button: String) : LiveCommand
    data class Viewport(val width: Int, val height: Int, val zoom: Int, val enabled: Boolean) : LiveCommand
    data object Ping : LiveCommand
    data class Key(val code:String,val pressed:Boolean):LiveCommand
    data class Text(val text:String):LiveCommand
    data class Hotkey(val keys:List<String>):LiveCommand
    data class Button(val button:String,val pressed:Boolean):LiveCommand
    data class DoubleClick(val button:String):LiveCommand
    data class Follow(val enabled:Boolean):LiveCommand
    data class PanView(val dx:Double,val dy:Double):LiveCommand
    data object ReleaseAll:LiveCommand
}

/** Adjacent motion coalesces without crossing click/viewport boundaries. */
internal class LiveCommands {
    private val lock = ReentrantLock()
    private val changed = lock.newCondition()
    private val queue = ArrayDeque<LiveCommand>()
    fun offer(command: LiveCommand): Boolean = lock.withLock {
        val last = queue.lastOrNull()
        if (command is LiveCommand.Move && last is LiveCommand.Move && kotlin.math.abs(command.dx + last.dx) <= 8192 && kotlin.math.abs(command.dy + last.dy) <= 8192) {
            queue.removeLast(); queue.addLast(LiveCommand.Move(command.dx + last.dx, command.dy + last.dy)); changed.signal(); return true
        }
        if (queue.size >= 64) return false
        queue.addLast(command); changed.signal(); true
    }
    fun poll(timeoutMs: Long): LiveCommand = lock.withLock {
        var remaining = TimeUnit.MILLISECONDS.toNanos(timeoutMs)
        while (queue.isEmpty() && remaining > 0) remaining = changed.awaitNanos(remaining)
        queue.removeFirstOrNull() ?: LiveCommand.Ping
    }
    fun clear() = lock.withLock { queue.clear(); changed.signalAll() }
    fun releaseAll() = lock.withLock {queue.clear();queue.addLast(LiveCommand.ReleaseAll);changed.signalAll()}
    fun pause(viewport: LiveCommand.Viewport?) = lock.withLock {
        queue.clear(); queue.addLast(LiveCommand.ReleaseAll)
        viewport?.let { queue.addLast(it.copy(enabled = false)) }
        changed.signalAll()
    }
}
