package com.zoomouse.mobile
import org.junit.Assert.*
import org.junit.Test
class LiveKeysTest {
    @Test fun validates_key_allowlist_and_modifier_chords() {
        for(code in listOf("KeyA","KeyZ","Digit0","Digit9","F1","F12","MetaLeft","ControlRight","AltRight")) LiveKeys.requireKey(code)
        for(code in listOf("Keya","F0","F01","F13","Keyé","cmd.exe","")) assertThrows(IllegalArgumentException::class.java){LiveKeys.requireKey(code)}
        LiveKeys.requireChord(listOf("MetaLeft","ShiftLeft","KeyS"));LiveKeys.requireChord(listOf("Enter"))
        for(keys in listOf(emptyList(),listOf("MetaLeft"),listOf("KeyA","KeyB"),listOf("ControlLeft","ControlLeft","KeyC"))) assertThrows(IllegalArgumentException::class.java){LiveKeys.requireChord(keys)}
    }
}
