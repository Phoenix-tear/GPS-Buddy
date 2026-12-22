package com.phoenixtear.gpsbuddy

import android.content.Context
import androidx.test.core.app.ApplicationProvider
import com.phoenixtear.gpsbuddy.maps.Downloader
import com.phoenixtear.gpsbuddy.maps.Tile
import com.phoenixtear.gpsbuddy.maps.TileCheck
import com.phoenixtear.gpsbuddy.maps.TileDb
import com.phoenixtear.gpsbuddy.maps.TileNet
import com.phoenixtear.gpsbuddy.maps.TileStore
import com.phoenixtear.gpsbuddy.record.RecorderDb
import com.sun.net.httpserver.HttpServer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.net.InetSocketAddress
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/** Downloads against a small web server on this machine. The real map servers are never used in tests. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class MapsTest {
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val jpeg = ByteArray(2000).also { it[0] = 0xFF.toByte(); it[1] = 0xD8.toByte(); it[1998] = 0xFF.toByte(); it[1999] = 0xD9.toByte() }
    private val requests = ConcurrentHashMap<String, AtomicInteger>()
    private val open = AtomicInteger()
    private val mostOpen = AtomicInteger()
    private val agents = ConcurrentHashMap.newKeySet<String>()
    private var answer: (String, Int) -> Pair<Int, ByteArray> = { _, _ -> 200 to jpeg }
    private var delay = 0L
    private lateinit var server: HttpServer
    private lateinit var folder: File
    private lateinit var db: TileDb
    private lateinit var store: TileStore

    @Before
    fun setUp() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.executor = Executors.newCachedThreadPool()
        server.createContext("/") { x ->
            val now = open.incrementAndGet()
            mostOpen.accumulateAndGet(now, ::maxOf)
            agents += x.requestHeaders.getFirst("User-Agent")
            val path = x.requestURI.path
            val n = requests.computeIfAbsent(path) { AtomicInteger() }.incrementAndGet()
            if (delay > 0) Thread.sleep(delay)
            val (code, body) = if (path == "/planet") 200 to """{"tiles":["${base()}/v/{z}/{x}/{y}"]}""".toByteArray() else answer(path, n)
            open.decrementAndGet()
            x.sendResponseHeaders(code, if (body.isEmpty()) -1 else body.size.toLong())
            x.responseBody.use { it.write(body) }
        }
        server.start()
        context.deleteDatabase(RecorderDb.NAME)
        folder = File(context.cacheDir, "tiles-test").apply { deleteRecursively() }
        db = TileDb(RecorderDb(context))
        store = store(TileStore.CACHE_LIMIT)
    }

    private fun base() = "http://127.0.0.1:${server.address.port}"
    private fun store(limit: Long) = TileStore(
        folder, db, TileNet("GPSBuddy/test", mapOf("satellite" to "${base()}/s/{z}/{y}/{x}", "terrain" to "${base()}/t/{z}/{x}/{y}"), "${base()}/planet", 1),
        { if (it == "world-tiles/satellite/3/1/1.jpg") byteArrayOf(9) else null }, limit,
    )

    @After
    fun tearDown() = server.stop(0)

    private fun downloader(problem: () -> String? = { null }) = Downloader(store, { problem() }, 5)
    private fun group(source: String, z: Int, from: Int, count: Int) = JSONObject().put("source", source).put("z", z).put("xy", JSONArray(List(count) { listOf(from + it, 7) }.flatten()))
    private fun region(vararg parts: List<JSONObject>) = db.createRegion(
        JSONObject().put("name", "Test").put("mode", "plane").put("detail", "normal").put("line", JSONArray()).put("stops", JSONArray()).put("bytesEstimated", 5).put("parts", JSONArray(parts.map { JSONArray(it) })),
    )
    private fun status(id: String) = db.region(id).getString("status")

    @Test
    fun downloadsAllTilesGentlyAndChecksThem() {
        delay = 3
        val id = region(listOf(group("satellite", 10, 0, 100)))
        downloader().run(id)
        val r = db.region(id)
        assertEquals("ready", r.getString("status"))
        assertEquals(100, r.getInt("tilesDone"))
        assertEquals(200_000, r.getInt("bytes"))
        assertFalse(r.isNull("verifiedAt"))
        assertTrue("${mostOpen.get()} at once", mostOpen.get() in 2..4)
        assertEquals(setOf("GPSBuddy/test"), agents.toSet())
        assertTrue("satellite address is z, y, x", requests.containsKey("/s/10/7/42"))
        assertArrayEquals(jpeg, store.get(Tile("satellite", 10, 42, 7), false))
    }

    @Test
    fun retriesAndNeverKeepsABrokenTile() {
        answer = { path, n -> if (path == "/s/10/7/3") (if (n == 1) 503 to ByteArray(0) else if (n == 2) 200 to "<html>login</html>".toByteArray() else 200 to jpeg) else 200 to jpeg }
        val id = region(listOf(group("satellite", 10, 0, 10)))
        downloader().run(id)
        assertEquals("ready", status(id))
        assertEquals(3, requests.getValue("/s/10/7/3").get())
        assertEquals(1, requests.getValue("/s/10/7/4").get())
        assertTrue(folder.walk().none { it.name.endsWith(".part") })
    }

    @Test
    fun failsWithAReasonAndContinuesLater() {
        answer = { path, _ -> if (path.endsWith("/5")) 500 to ByteArray(0) else 200 to jpeg }
        val id = region(listOf(group("satellite", 10, 0, 10)))
        downloader().run(id)
        assertEquals("failed", status(id))
        assertTrue(db.region(id).getString("message").contains("HTTP 500"))
        assertEquals(9, db.region(id).getInt("tilesDone"))
        answer = { _, _ -> 200 to jpeg }
        downloader().run(id)
        assertEquals("ready", status(id))
        assertEquals(1, requests.getValue("/s/10/7/4").get())
    }

    @Test
    fun pausesAndContinuesWithoutLoadingAnythingTwice() {
        delay = 10
        val id = region(listOf(group("satellite", 10, 0, 120)))
        val d = downloader()
        val t = thread { d.run(id) }
        while (requests.size < 20) Thread.sleep(2)
        d.pause(id)
        t.join()
        assertEquals("paused", status(id))
        val before = folder.walk().count { it.isFile }
        assertTrue("$before", before in 10..119)
        delay = 0
        d.run(id)
        assertEquals("ready", status(id))
        assertTrue(requests.values.all { it.get() == 1 })
    }

    @Test
    fun aServerThatDoesNotKnowAnythingNeverMakesAReadyMap() {
        answer = { _, _ -> 404 to ByteArray(0) }
        for (n in listOf(3, 100)) {
            val id = region(listOf(group("satellite", 10, 0, n), group("vector", 10, 0, n)))
            downloader().run(id)
            assertEquals("failed", status(id))
            assertEquals(0, db.region(id).getInt("tilesDone"))
            assertEquals(2 * n, db.region(id).getInt("tilesTotal"))
            store.deleteRegion(id)
        }
    }

    @Test
    fun aSingleTileThatDoesNotExistIsNoProblem() {
        answer = { path, _ -> if (path == "/s/10/7/3") 404 to ByteArray(0) else 200 to jpeg }
        val id = region(listOf(group("satellite", 10, 0, 50)))
        downloader().run(id)
        assertEquals("ready", status(id))
        assertEquals(49, db.region(id).getInt("tilesTotal"))
    }

    @Test
    fun aMapPausedBeforeItsTurnDoesNotStart() {
        val id = region(listOf(group("satellite", 10, 0, 5)), listOf(group("satellite", 11, 0, 5)))
        val d = downloader()
        assertTrue(d.want(id))
        d.pause(id)
        d.runWanted(id)
        assertEquals(0, requests.size)
        // Continued and tapped twice: one job, and only one part.
        assertTrue(d.want(id))
        assertFalse(d.want(id))
        d.runWanted(id)
        d.runWanted(id)
        assertEquals("part_done", status(id))
        assertEquals(5, requests.size)
    }

    @Test
    fun continuesRightAfterAPause() {
        delay = 10
        val id = region(listOf(group("satellite", 10, 0, 120)))
        val d = downloader()
        val first = thread { d.run(id) }
        while (requests.size < 20) Thread.sleep(2)
        d.pause(id)
        val second = if (d.want(id)) thread { d.runWanted(id) } else null
        first.join()
        second?.join()
        assertEquals("ready", status(id))
    }

    @Test
    fun aMapThatLostASharedTileIsNotReadyAnyMore() {
        val a = region(listOf(group("satellite", 10, 0, 10)))
        val b = region(listOf(group("satellite", 10, 5, 10)))
        downloader().run(a)
        downloader().run(b)
        store.file(Tile("satellite", 10, 7, 7)).writeBytes(jpeg.copyOf(900))
        assertEquals(1, store.verify(a))
        assertEquals("failed", status(b))
        downloader().run(b)
        assertEquals("ready", status(b))
    }

    @Test
    fun stopsAskingAConnectionThatDoesNotWork() {
        answer = { _, _ -> 500 to ByteArray(0) }
        for (x in 0 until 30) assertNull(store.get(Tile("satellite", 10, x, 7), true))
        assertEquals(4, requests.size)
        answer = { _, _ -> 200 to jpeg }
        assertNull(store.get(Tile("satellite", 10, 40, 7), true))
        store.online()
        assertNotNull(store.get(Tile("satellite", 10, 40, 7), true))
    }

    @Test
    fun waitsForWifi() {
        var asked = 0
        val seen = mutableListOf<String>()
        val id = region(listOf(group("satellite", 10, 0, 5)))
        val d = downloader { if (asked++ < 3) "Waiting for Wi-Fi." else null }
        d.addListener { seen += it.getString("status") + it.getString("message") }
        d.run(id)
        assertEquals("waitingWaiting for Wi-Fi.", seen.first())
        assertEquals("ready", status(id))
    }

    @Test
    fun eachPartIsStartedByTheUser() {
        val id = region(listOf(group("satellite", 10, 0, 5)), listOf(group("satellite", 11, 0, 5)))
        downloader().run(id)
        assertEquals("part_done", status(id))
        assertEquals(5, requests.size)
        downloader().run(id)
        assertEquals("ready", status(id))
        assertEquals(10, requests.size)
    }

    @Test
    fun respectsTheLimitsOfOpenFreeMap() {
        assertTrue(runCatching { region(listOf(group("vector", 10, 0, 3001))) }.exceptionOrNull() is IllegalArgumentException)
        // Tiles of 2 MB: the 50 MB are reached long before 3,000 tiles.
        val layer = ByteArray(2_000_000)
        val tile = byteArrayOf(0x1A, 0x80.toByte(), 0x89.toByte(), 0x7A) + layer
        assertTrue(TileCheck.valid("vector", tile))
        answer = { _, _ -> 200 to tile }
        val id = region(listOf(group("vector", 10, 0, 40)))
        val d = downloader()
        d.run(id)
        assertEquals("part_done", status(id))
        assertEquals(2, db.region(id).getInt("parts"))
        val first = db.region(id).getLong("bytes")
        assertTrue("$first", first in 40_000_000..50_000_000)
        d.run(id)
        assertEquals("ready", status(id))
        assertEquals(40, db.region(id).getInt("tilesDone"))
    }

    @Test
    fun findsDamagedFiles() {
        val id = region(listOf(group("satellite", 10, 0, 10)))
        downloader().run(id)
        store.file(Tile("satellite", 10, 2, 7)).writeBytes(jpeg.copyOf(900))
        store.file(Tile("satellite", 10, 3, 7)).delete()
        assertEquals(2, store.verify(id))
        assertEquals("failed", status(id))
        downloader().run(id)
        assertEquals("ready", status(id))
        assertEquals(0, store.verify(id))
    }

    @Test
    fun deletingOneMapKeepsTilesOfAnother() {
        val a = region(listOf(group("satellite", 10, 0, 10)))
        val b = region(listOf(group("satellite", 10, 5, 10)))
        downloader().run(a)
        downloader().run(b)
        assertEquals(15, requests.size)
        store.deleteRegion(a)
        assertNull(store.get(Tile("satellite", 10, 4, 7), false))
        assertNotNull(store.get(Tile("satellite", 10, 5, 7), false))
        assertEquals(0, store.verify(b))
        store.deleteRegion(b)
        assertEquals(0, folder.walk().count { it.isFile })
    }

    @Test
    fun theCacheHasALimitAndNeverTouchesSavedMaps() {
        store = store(20_000)
        val id = region(listOf(group("satellite", 10, 0, 10)))
        downloader().run(id)
        for (x in 100 until 150) assertNotNull(store.get(Tile("satellite", 10, x, 7), true))
        assertEquals(100_000L, db.cacheBytes())
        store.trim(20_000)
        assertTrue("${db.cacheBytes()}", db.cacheBytes() <= 20_000)
        assertEquals(0, store.verify(id))
        store.clearCache()
        assertEquals(0L, db.cacheBytes())
        assertEquals(20_000L, db.regionBytes())
    }

    @Test
    fun usesTheBundledWorldAndNotTheInternetWhenOff() {
        assertArrayEquals(byteArrayOf(9), store.get(Tile("satellite", 3, 1, 1), false))
        assertNull(store.get(Tile("satellite", 9, 1, 1), false))
        assertEquals(0, requests.size)
    }

    @Test
    fun recognisesCompleteTiles() {
        assertTrue(TileCheck.valid("satellite", jpeg))
        assertFalse(TileCheck.valid("satellite", jpeg.copyOf(1500)))
        val blank = byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A) + ByteArray(60) + byteArrayOf(0x49, 0x45, 0x4E, 0x44, 1, 2, 3, 4)
        assertTrue(TileCheck.valid("satellite", blank))
        assertFalse(TileCheck.valid("satellite", blank.copyOf(70)))
        assertTrue(TileCheck.valid("vector", ByteArray(0)))
        assertTrue(TileCheck.valid("vector", byteArrayOf(0x1A, 2, 1, 1, 0x1A, 0)))
        assertFalse(TileCheck.valid("vector", byteArrayOf(0x1A, 5, 1)))
        assertFalse(TileCheck.valid("vector", "<html>".toByteArray()))
        assertFalse(TileCheck.valid("terrain", "nothing here".toByteArray()))
    }
}
