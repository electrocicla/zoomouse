package com.zoomouse.mobile

import org.junit.Assert.*
import org.junit.Test

class LiveMouseDirectionTest {
    @Test fun missing_or_invalid_saved_preferences_default_to_inverted() {
        for (value in listOf(null, "", "normal", "INVERTED")) {
            assertEquals(LiveMouseDirection.INVERTED, LiveMouseDirection.saved(value))
        }
    }
    @Test fun valid_choices_round_trip_and_invalid_bridge_values_are_rejected() {
        for (direction in LiveMouseDirection.entries) {
            assertEquals(direction, LiveMouseDirection.saved(direction.value))
            assertEquals(direction, LiveMouseDirection.parse(direction.value))
        }
        assertThrows(IllegalArgumentException::class.java) { LiveMouseDirection.parse("normal") }
    }
}
