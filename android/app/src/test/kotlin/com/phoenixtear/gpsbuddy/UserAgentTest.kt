package com.phoenixtear.gpsbuddy

import org.junit.Assert.assertEquals
import org.junit.Test

class UserAgentTest {
    @Test
    fun namesTheAppAndVersion() {
        assertEquals(
            "GPSBuddy/1.0.12 (+https://github.com/Phoenix-tear/GPS-Buddy)",
            UserAgent.forVersion("1.0.12"),
        )
    }

    @Test
    fun removesCharactersThatCouldBreakTheHeader() {
        assertEquals(
            "GPSBuddy/1.0X-Bad1 (+https://github.com/Phoenix-tear/GPS-Buddy)",
            UserAgent.forVersion("1.0\r\nX-Bad: 1"),
        )
    }
}
