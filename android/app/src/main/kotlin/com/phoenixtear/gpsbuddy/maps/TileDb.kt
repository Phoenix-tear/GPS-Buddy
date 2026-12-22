package com.phoenixtear.gpsbuddy.maps

import android.content.ContentValues
import android.database.Cursor
import com.phoenixtear.gpsbuddy.record.RecorderDb
import com.phoenixtear.gpsbuddy.record.long
import com.phoenixtear.gpsbuddy.record.text
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

data class Tile(val source: String, val z: Int, val x: Int, val y: Int) {
    val path get() = "$source/$z/$x/$y"
}

/** Saved maps in the database. A tile stays as long as one saved map needs it, or as part of the limited cache. */
class TileDb(private val db: RecorderDb) {
    private val w get() = db.writableDatabase
    private val r get() = db.readableDatabase

    fun createRegion(o: JSONObject): String {
        val id = UUID.randomUUID().toString()
        val parts = o.getJSONArray("parts")
        require(parts.length() > 0) { "The map area is empty." }
        w.beginTransaction()
        try {
            w.insertOrThrow("offline_region", null, ContentValues().apply {
                put("id", id)
                put("name", o.getString("name"))
                put("mode", o.getString("mode"))
                put("detail", o.getString("detail"))
                put("geometry", o.getJSONArray("line").toString())
                put("stops", o.getJSONArray("stops").toString())
                put("status", "new")
                put("tiles_total", 0)
                put("bytes_estimated", o.optLong("bytesEstimated"))
                put("parts", parts.length())
                put("created_at", System.currentTimeMillis())
            })
            w.compileStatement("INSERT OR IGNORE INTO region_tile (region_id, part, source, z, x, y) VALUES (?,?,?,?,?,?)").use { s ->
                for (p in 0 until parts.length()) {
                    val groups = parts.getJSONArray(p)
                    var vector = 0
                    for (g in 0 until groups.length()) {
                        val group = groups.getJSONObject(g)
                        val source = group.getString("source")
                        require(source in SOURCES) { "Unknown map source." }
                        val z = group.getLong("z")
                        val xy = group.getJSONArray("xy")
                        if (source == "vector") vector += xy.length() / 2
                        require(vector <= VECTOR_TILES) { "A download may not have more than 3,000 OpenFreeMap tiles." }
                        s.bindString(1, id)
                        s.bindLong(2, p.toLong())
                        s.bindString(3, source)
                        s.bindLong(4, z)
                        for (i in 0 until xy.length() step 2) {
                            s.bindLong(5, xy.getLong(i))
                            s.bindLong(6, xy.getLong(i + 1))
                            s.executeInsert()
                        }
                    }
                }
            }
            w.setTransactionSuccessful()
        } finally {
            w.endTransaction()
        }
        refresh(id)
        return id
    }

    /** The next tiles of this part that are not on the phone yet, low zoom first. */
    fun missing(region: String, part: Int, limit: Int): List<Tile> = r.rawQuery(
        "SELECT t.source, t.z, t.x, t.y FROM region_tile t WHERE t.region_id = ? AND t.part = ? AND $NOT_SAVED ORDER BY t.z, t.source, t.x, t.y LIMIT $limit", arrayOf(region, part.toString()),
    ).use(::tiles)

    fun firstOpenPart(region: String): Int? = r.rawQuery("SELECT MIN(t.part) FROM region_tile t WHERE t.region_id = ? AND $NOT_SAVED", arrayOf(region)).use { c ->
        if (c.moveToFirst() && !c.isNull(0)) c.getInt(0) else null
    }

    /** Size of the vector tiles that this part already has, so a pause does not start the 50 MB again. */
    fun vectorBytes(region: String, part: Int): Long = r.rawQuery(
        """SELECT COALESCE(SUM(o.bytes), 0) FROM region_tile t JOIN offline_tile o ON o.source = t.source AND o.z = t.z AND o.x = t.x AND o.y = t.y
           WHERE t.region_id = ? AND t.part = ? AND t.source = 'vector'""", arrayOf(region, part.toString()),
    ).use { c -> c.moveToFirst(); c.getLong(0) }

    fun allTiles(region: String): List<Tile> = r.rawQuery("SELECT source, z, x, y FROM region_tile WHERE region_id = ?", arrayOf(region)).use(::tiles)

    private fun tiles(c: Cursor) = buildList { while (c.moveToNext()) add(Tile(c.getString(0), c.getInt(1), c.getInt(2), c.getInt(3))) }

    /** OpenFreeMap allows 50 MB for each download. What does not fit becomes a further part, which the user starts. */
    fun moveVectorRestToNewPart(region: String, part: Int) {
        w.beginTransaction()
        try {
            w.execSQL("UPDATE region_tile SET part = part + 1 WHERE region_id = ? AND part > ?", arrayOf<Any>(region, part))
            w.execSQL(
                "UPDATE region_tile SET part = ? WHERE region_id = ? AND part = ? AND source = 'vector' AND NOT EXISTS (SELECT 1 FROM offline_tile o WHERE o.source = region_tile.source AND o.z = region_tile.z AND o.x = region_tile.x AND o.y = region_tile.y)",
                arrayOf<Any>(part + 1, region, part),
            )
            w.execSQL("UPDATE offline_region SET parts = parts + 1 WHERE id = ?", arrayOf(region))
            w.setTransactionSuccessful()
        } finally {
            w.endTransaction()
        }
    }

    /** For the rare tile that the server does not have. The map shows the lower zoom there. */
    fun dropFromRegions(t: Tile) = each(listOf(t), "DELETE FROM region_tile WHERE source = ? AND z = ? AND x = ? AND y = ?")

    fun set(region: String, vararg values: Pair<String, Any?>) {
        val v = ContentValues()
        for ((k, x) in values) when (x) {
            null -> v.putNull(k)
            is String -> v.put(k, x)
            is Int -> v.put(k, x)
            is Long -> v.put(k, x)
            is Boolean -> v.put(k, if (x) 1 else 0)
            else -> throw IllegalArgumentException(k)
        }
        w.update("offline_region", v, "id = ?", arrayOf(region))
    }

    /** Counts what is really there. */
    fun refresh(region: String) {
        w.execSQL(
            """UPDATE offline_region SET (tiles_total, tiles_done, bytes) = (SELECT COUNT(*), COUNT(o.source), COALESCE(SUM(o.bytes), 0) FROM region_tile t
               LEFT JOIN offline_tile o ON o.source = t.source AND o.z = t.z AND o.x = t.x AND o.y = t.y WHERE t.region_id = ?) WHERE id = ?""",
            arrayOf(region, region),
        )
    }

    fun regions(): JSONArray = query("1 = 1", emptyArray())
    fun region(id: String): JSONObject = query("id = ?", arrayOf(id)).optJSONObject(0) ?: throw IllegalArgumentException("Saved map not found.")

    private fun query(where: String, args: Array<String>): JSONArray {
        val out = JSONArray()
        r.rawQuery("SELECT * FROM offline_region WHERE $where ORDER BY created_at DESC", args).use { c ->
            while (c.moveToNext()) out.put(JSONObject().apply {
                for (k in listOf("id", "name", "mode", "detail", "status", "message")) put(k, c.text(k))
                put("line", JSONArray(c.text("geometry")))
                put("stops", JSONArray(c.text("stops")))
                put("tilesTotal", c.long("tiles_total"))
                put("tilesDone", c.long("tiles_done"))
                put("bytes", c.long("bytes"))
                put("bytesEstimated", c.long("bytes_estimated"))
                put("parts", c.long("parts"))
                put("partsDone", c.long("parts_done"))
                put("wifiOnly", c.long("wifi_only") == 1L)
                put("verifiedAt", c.long("verified_at") ?: JSONObject.NULL)
                put("createdAt", c.long("created_at"))
            })
        }
        return out
    }

    /** Removes the saved map and returns the tiles that nothing else needs. */
    fun deleteRegion(region: String): List<Tile> {
        val gone = r.rawQuery(
            """SELECT t.source, t.z, t.x, t.y FROM region_tile t WHERE t.region_id = ? AND NOT EXISTS
               (SELECT 1 FROM region_tile u WHERE u.source = t.source AND u.z = t.z AND u.x = t.x AND u.y = t.y AND u.region_id <> t.region_id)""", arrayOf(region),
        ).use(::tiles)
        w.delete("offline_region", "id = ?", arrayOf(region))
        forget(gone)
        return gone
    }

    fun saved(t: Tile, bytes: Int) {
        w.execSQL("INSERT OR REPLACE INTO offline_tile (source, z, x, y, bytes, last_used) VALUES (?,?,?,?,?,?)", arrayOf<Any>(t.source, t.z, t.x, t.y, bytes, System.currentTimeMillis()))
    }

    fun used(tiles: Collection<Tile>) = each(tiles, "UPDATE offline_tile SET last_used = ${System.currentTimeMillis()} WHERE source = ? AND z = ? AND x = ? AND y = ?")
    fun forget(tiles: Collection<Tile>) = each(tiles, "DELETE FROM offline_tile WHERE source = ? AND z = ? AND x = ? AND y = ?")

    private fun each(tiles: Collection<Tile>, sql: String) {
        if (tiles.isEmpty()) return
        w.beginTransaction()
        try {
            w.compileStatement(sql).use { s ->
                for (t in tiles) {
                    s.bindString(1, t.source)
                    s.bindLong(2, t.z.toLong())
                    s.bindLong(3, t.x.toLong())
                    s.bindLong(4, t.y.toLong())
                    s.executeUpdateDelete()
                }
            }
            w.setTransactionSuccessful()
        } finally {
            w.endTransaction()
        }
    }

    fun cacheBytes(): Long = number("SELECT COALESCE(SUM(t.bytes), 0) FROM offline_tile t WHERE $NOT_NEEDED")
    fun regionBytes(): Long = number("SELECT COALESCE(SUM(t.bytes), 0) FROM offline_tile t WHERE NOT ($NOT_NEEDED)")
    private fun number(sql: String): Long = r.rawQuery(sql, null).use { c -> c.moveToFirst(); c.getLong(0) }

    /** The least recently used cache tiles that have to go, so the cache gets below the limit. */
    fun oldest(bytesToFree: Long): List<Tile> {
        var freed = 0L
        return r.rawQuery("SELECT t.source, t.z, t.x, t.y, t.bytes FROM offline_tile t WHERE $NOT_NEEDED ORDER BY t.last_used", null).use { c ->
            buildList {
                while (freed < bytesToFree && c.moveToNext()) {
                    add(Tile(c.getString(0), c.getInt(1), c.getInt(2), c.getInt(3)))
                    freed += c.getLong(4)
                }
            }
        }
    }

    fun has(t: Tile): Boolean = r.rawQuery("SELECT 1 FROM offline_tile WHERE source = ? AND z = ? AND x = ? AND y = ?", arrayOf(t.source, "${t.z}", "${t.x}", "${t.y}")).use { it.moveToFirst() }

    /** Average size of the tiles on this phone, for better estimates. */
    fun measured(): JSONObject {
        val out = JSONObject()
        r.rawQuery("SELECT source, z, AVG(bytes) FROM offline_tile GROUP BY source, z HAVING COUNT(*) >= 20", null).use { c -> while (c.moveToNext()) out.put("${c.getString(0)}/${c.getInt(1)}", c.getDouble(2)) }
        return out
    }

    companion object {
        val SOURCES = setOf("satellite", "terrain", "vector")
        const val VECTOR_TILES = 3000
        const val VECTOR_BYTES = 50_000_000L
        private const val NOT_SAVED = "NOT EXISTS (SELECT 1 FROM offline_tile o WHERE o.source = t.source AND o.z = t.z AND o.x = t.x AND o.y = t.y)"
        private const val NOT_NEEDED = "NOT EXISTS (SELECT 1 FROM region_tile n WHERE n.source = t.source AND n.z = t.z AND n.x = t.x AND n.y = t.y)"
    }
}
