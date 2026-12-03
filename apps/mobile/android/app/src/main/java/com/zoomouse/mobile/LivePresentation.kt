package com.zoomouse.mobile

/** Activity visibility controls pixels and queued input, never transport ownership. */
internal class LivePresentation(private val commands: LiveCommands, private val render: (Boolean) -> Unit) {
    private var visible = true
    private var requested: LiveCommand.Viewport? = null
    fun pause(approved: Boolean) {
        visible = false; render(false)
        if (approved) commands.pause(requested)
    }
    fun resume(approved: Boolean) {
        if (visible) return
        visible = true
        if (approved) requested?.let { request -> check(commands.offer(request)); render(request.enabled) }
    }
    fun configure(request: LiveCommand.Viewport) {
        requested = request
        if (visible) { check(commands.offer(request)); render(request.enabled) }
        else render(false)
    }
}
