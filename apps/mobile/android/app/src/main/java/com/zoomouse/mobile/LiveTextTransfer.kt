package com.zoomouse.mobile

/** One lazy transfer. Only an acknowledged chunk advances the cursor; never replay uncertain input. */
internal class LiveTextTransfer(text: String, private val finished: (Result<Unit>) -> Unit) {
    private var content: String? = text
    val total = text.length
    @Volatile var sent = 0
        private set
    private var pendingEnd: Int? = null
    init {
        require(text.isNotEmpty()) { "Escribe texto para enviar" }
        var index = 0
        while (index < text.length) {
            val char = text[index]
            require(!char.isISOControl() || char == '\n' || char == '\t') { "El texto contiene controles no admitidos" }
            if (char.isHighSurrogate()) {
                require(index + 1 < text.length && text[index + 1].isLowSurrogate()) { "Texto Unicode inválido" }
                index += 2
            } else {
                require(!char.isLowSurrogate()) { "Texto Unicode inválido" }
                index += 1
            }
        }
    }
    @Synchronized fun active(): Boolean = content != null
    @Synchronized fun next(): String? {
        val text = content ?: return null
        check(pendingEnd == null) { "Hay un bloque sin confirmar" }
        var end = minOf(sent + 512L, text.length.toLong()).toInt()
        if (end < text.length && text[end - 1].isHighSurrogate()) end--
        pendingEnd = end
        return text.substring(sent, end)
    }
    @Synchronized fun acknowledge() {
        if (content == null) return
        sent = checkNotNull(pendingEnd); pendingEnd = null
        if (sent == total) { content = null; finished(Result.success(Unit)) }
    }
    @Synchronized fun cancel(reason: String) {
        if (content == null) return
        content = null; pendingEnd = null
        finished(Result.failure(IllegalStateException("$reason Confirmados: $sent de $total unidades de texto. El último bloque podría haberse escrito parcialmente.")))
    }
}

/** Pacing is per connection, including consecutive transfers, to respect native text rate policy. */
internal class LiveTextPacer {
    private var previous: Long? = null
    fun delayMillis(now: Long): Long {
        val elapsed = previous?.let { (now - it).coerceAtLeast(0) } ?: return 0
        return ((250_000_000L - elapsed).coerceAtLeast(0) + 999_999L) / 1_000_000L
    }
    fun sent(now: Long) { previous = now }
}
