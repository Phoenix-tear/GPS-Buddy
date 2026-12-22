package com.phoenixtear.gpsbuddy.files

import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.FileProvider
import org.json.JSONObject
import java.io.File

/** Files that leave the app through Android's share window. */
object Shared {
    fun uri(context: Context, file: File): Uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)

    /** A new empty file for sharing. Older ones are removed, so they do not fill the phone. */
    fun file(context: Context, name: String): File {
        val dir = File(context.cacheDir, "share").apply { mkdirs() }
        val old = System.currentTimeMillis() - 86_400_000
        dir.listFiles()?.filter { it.lastModified() < old }?.forEach { it.delete() }
        return File(dir, safeName(name))
    }

    fun safeName(name: String): String = name.replace(Regex("[^\\p{L}\\p{N}._-]+"), "-").trimStart('.', '-').takeLast(120).ifEmpty { "file" }

    fun json(context: Context, file: File): JSONObject = JSONObject().put("uri", uri(context, file).toString()).put("name", file.name).put("bytes", file.length())

    /** A copy in Downloads/GPS Buddy. It stays when the app is removed. Returns false on Android 8 and 9. */
    fun toDownloads(context: Context, file: File, type: String): Boolean {
        if (Build.VERSION.SDK_INT < 29) return false
        val r = context.contentResolver
        val uri = r.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, file.name)
            put(MediaStore.Downloads.MIME_TYPE, type)
            put(MediaStore.Downloads.RELATIVE_PATH, "${Environment.DIRECTORY_DOWNLOADS}/${PhotoStore.ALBUM}")
            put(MediaStore.Downloads.IS_PENDING, 1)
        }) ?: return false
        return try {
            r.openOutputStream(uri)!!.use { out -> file.inputStream().use { it.copyTo(out) } }
            r.update(uri, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
            true
        } catch (_: Exception) {
            r.delete(uri, null, null)
            false
        }
    }
}
