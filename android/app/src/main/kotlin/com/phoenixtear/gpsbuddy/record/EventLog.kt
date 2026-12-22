package com.phoenixtear.gpsbuddy.record

import android.content.Context
import android.util.Log
import java.io.File
import java.time.Instant

/** Short history of what the recorder did, for Settings > Problem report. Never write positions here. */
class EventLog(context: Context) {
    private val file = File(context.filesDir, "recorder-log.txt")

    @Synchronized
    fun add(text: String) {
        Log.i("GpsBuddy", text)
        runCatching {
            if (file.length() > MAX_BYTES) file.writeText(file.readLines().takeLast(KEEP_LINES).joinToString("\n", postfix = "\n"))
            file.appendText("${Instant.now().toString().take(19)}Z $text\n")
        }
    }

    /** Only the kind of error and the place in the code, because messages of other libraries could contain anything. */
    fun error(where: String, e: Throwable) {
        Log.e("GpsBuddy", where, e)
        val at = e.stackTrace.firstOrNull { it.className.contains("gpsbuddy") }?.let { " at ${it.fileName}:${it.lineNumber}" } ?: ""
        add("ERROR $where: ${e.javaClass.simpleName}$at")
    }

    @Synchronized
    fun last(lines: Int): List<String> = runCatching { file.readLines().takeLast(lines) }.getOrDefault(emptyList())

    private companion object {
        const val MAX_BYTES = 60_000L
        const val KEEP_LINES = 250
    }
}
