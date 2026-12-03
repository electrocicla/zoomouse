package com.zoomouse.mobile
internal object LiveKeys {
    val modifiers=setOf("ShiftLeft","ShiftRight","ControlLeft","ControlRight","AltLeft","AltRight","MetaLeft","MetaRight")
    private val fixed=modifiers+setOf("Enter","Escape","Backspace","Delete","Tab","Space","Home","End","PageUp","PageDown","Insert","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","CapsLock")
    fun requireKey(code:String) { require(code in fixed || code.matches(Regex("Key[A-Z]|Digit[0-9]|F([1-9]|1[0-2])"))) { "Tecla no admitida" } }
    fun requireChord(keys:List<String>) {
        require(keys.size in 1..5 && keys.distinct().size==keys.size) {"Atajo inválido"}
        keys.forEach(::requireKey)
        require(keys.last() !in modifiers && keys.dropLast(1).all {it in modifiers}) {"El atajo debe terminar con una tecla normal"}
    }
}
