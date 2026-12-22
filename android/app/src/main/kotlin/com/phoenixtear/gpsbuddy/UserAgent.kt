package com.phoenixtear.gpsbuddy

/** Map servers ask apps to identify themselves. This must never contain anything about the user. */
object UserAgent {
    private const val PROJECT_URL = "https://github.com/Phoenix-tear/GPS-Buddy"

    fun forVersion(version: String): String {
        val clean = version.filter { it.isLetterOrDigit() || it in ".-" }.ifEmpty { "dev" }
        return "GPSBuddy/$clean (+$PROJECT_URL)"
    }
}
