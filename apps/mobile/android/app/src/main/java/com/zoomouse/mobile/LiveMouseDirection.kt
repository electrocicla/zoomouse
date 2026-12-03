package com.zoomouse.mobile

internal enum class LiveMouseDirection(val value: String) {
    INVERTED("inverted"), DIRECT("direct");
    companion object {
        fun saved(value: String?): LiveMouseDirection = entries.firstOrNull { it.value == value } ?: INVERTED
        fun parse(value: String): LiveMouseDirection = entries.firstOrNull { it.value == value }
            ?: throw IllegalArgumentException("Dirección del mouse inválida")
    }
}
