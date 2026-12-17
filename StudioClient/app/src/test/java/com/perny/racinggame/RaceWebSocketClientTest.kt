package com.perny.racinggame

import com.perny.racinggame.network.*
import okhttp3.*
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class RaceWebSocketClientTest {
    @Test fun manualAddressUsesLatestAndQrPreservesRoom() {
        assertEquals("ws://192.168.1.2:3000/ws?room=latest&role=controller&v=2", RaceWebSocketClient.normalizeAddress("192.168.1.2:3000"))
        assertEquals("wss://race.test/ws?room=room-42&role=controller&v=2", RaceWebSocketClient.normalizeAddress("wss://race.test/ws?role=host&room=room-42&token=injected&v=1"))
        assertThrows(IllegalArgumentException::class.java) { RaceWebSocketClient.normalizeAddress("ftp://race.test") }
    }
    @Test fun pairingControlEdgesPingAndHostDisconnect() {
        val frames = LinkedBlockingQueue<JSONObject>()
        val server = MockWebServer()
        lateinit var remote: WebSocket
        server.enqueue(MockResponse().withWebSocketUpgrade(object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                remote = webSocket
                webSocket.send("{\"type\":\"paired\",\"hostConnected\":false,\"room\":\"a\"}")
            }
            override fun onMessage(webSocket: WebSocket, text: String) {
                frames.offer(JSONObject(text))
                val msg = JSONObject(text)
                if (msg.optString("type") == "ping") webSocket.send(JSONObject().put("type", "pong").put("clientTs", msg.getLong("clientTs")).toString())
            }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(code, reason) }
        }))
        server.start()
        val client = RaceWebSocketClient()
        try {
            client.connect(server.url("/ws").toString().replace("http://", "ws://"))
            await { client.connection.value.state == ConnectionState.WaitingForHost }
            val waitingFrames = mutableListOf<JSONObject>()
            Thread.sleep(70)
            frames.drainTo(waitingFrames)
            assertFalse(waitingFrames.any { it.optString("type") == "control" })
            remote.send("{\"type\":\"host_connected\",\"room\":\"a\"}")
            await { client.connection.value.state == ConnectionState.Connected }
            client.setPedals(throttle = true, brake = true)
            var edge: JSONObject? = null
            val receivedControls = mutableListOf<JSONObject>()
            val startedNs = System.nanoTime()
            repeat(20) {
                val item = frames.poll(100, TimeUnit.MILLISECONDS)
                if (item?.optString("type") == "control") receivedControls.add(item)
                if (item?.optInt("brake") == 1) edge = item
            }
            assertTrue("50Hz stream must produce controls regularly", receivedControls.size >= 18)
            assertTrue("20 frames should arrive within 1 second", System.nanoTime() - startedNs < 1_000_000_000)
            assertTrue(receivedControls.zipWithNext().all { (a, b) -> b.getLong("seq") > a.getLong("seq") })
            assertNotNull(edge)
            assertEquals(1, edge!!.getInt("throttle"))
            assertEquals(1, edge!!.getInt("brake"))
            client.viewAction(ViewAction.CycleCamera)
            client.viewAction(ViewAction.RearOn)
            client.viewAction(ViewAction.RearOn)
            client.viewAction(ViewAction.RearOff)
            client.viewAction(ViewAction.CycleHud)
            await { frames.any { it.optString("action") == "cycle_hud" } }
            assertEquals(listOf("cycle_camera", "rear_on", "rear_off", "cycle_hud"),
                frames.filter { it.optString("type") == "action" }.map { it.getString("action") })
            assertEquals(PedalState(true, true), client.pedals.value)
            remote.send("{\"type\":\"telemetry\",\"speedKmh\":142,\"lap\":2}")
            await { client.telemetry.value.speedKmh == 142f }
            assertEquals(2, client.telemetry.value.lap)
            await { client.telemetry.value.rttMs != null }
            frames.clear()
            client.setPedals(throttle = false, brake = false)
            await { frames.any { it.optString("type") == "control" && it.getInt("throttle") == 0 && it.getInt("brake") == 0 } }
            client.resetCar()
            await { frames.any { it.optString("action") == "reset_car" } }
            client.setPedals(throttle = true, brake = false)
            client.viewAction(ViewAction.RearOn)
            remote.send("{\"type\":\"host_disconnected\"}")
            await { client.connection.value.state == ConnectionState.Disconnected }
            await { frames.any { it.optString("action") == "rear_off" } }
            assertFalse(client.pedals.value.throttle)
            assertFalse(client.pedals.value.brake)
        } finally { client.close(); server.shutdown() }
    }
    private fun await(predicate: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(5)
        while (!predicate() && System.nanoTime() < deadline) Thread.sleep(10)
        assertTrue("condition not reached", predicate())
    }
}
