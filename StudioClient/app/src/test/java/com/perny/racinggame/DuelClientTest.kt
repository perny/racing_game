package com.perny.racinggame

import com.perny.racinggame.network.*
import okhttp3.*
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

class DuelClientTest {
    private val server = MockWebServer().apply { start() }
    private val address = server.url("/ws").toString().replace("http://", "ws://")
    private val client = RaceWebSocketClient()
    private val frames = LinkedBlockingQueue<JSONObject>()
    private val haptics = LinkedBlockingQueue<String>()

    @After fun teardown() {
        client.close()
        server.shutdown()
    }

    private fun response(closeCode: Int? = null): LinkedBlockingQueue<WebSocket> {
        val socket = LinkedBlockingQueue<WebSocket>()
        server.enqueue(MockResponse().withWebSocketUpgrade(object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                socket.offer(webSocket)
                if (closeCode != null) webSocket.close(closeCode, "test")
                else webSocket.send("""{"type":"paired","room":"duel-7","hostConnected":true,"mode":"duel","player":2,"token":"secret"}""")
            }
            override fun onMessage(webSocket: WebSocket, text: String) {
                val msg = JSONObject(text)
                if (msg.optString("type") == "ping") webSocket.send(msg.put("type", "pong").toString())
                else frames.offer(msg)
            }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1000, null) }
        }))
        return socket
    }

    private fun await(condition: () -> Boolean) {
        val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(4)
        while (!condition() && System.nanoTime() < deadline) Thread.sleep(10)
        assertTrue("condition not reached: ${client.connection.value}", condition())
    }

    private fun request() = checkNotNull(server.takeRequest(4, TimeUnit.SECONDS)?.requestUrl)

    private fun pair(): WebSocket {
        val socket = response()
        client.connect(address)
        val url = request()
        assertEquals("2", url.queryParameter("v"))
        assertEquals("latest", url.queryParameter("room"))
        assertNull(url.queryParameter("token"))
        await { client.connection.value.state == ConnectionState.Connected }
        assertEquals(2, client.connection.value.player)
        return socket.take()
    }

    @Test fun routesOnlyOwnTelemetryHapticsAndSendsImmediateInputAndQuit() {
        client.onHaptic = { kind, _ -> haptics.offer(kind) }
        val socket = pair()
        socket.send("""{"type":"telemetry","player":2,"speedKmh":86,"lap":2,"laps":3,"rank":1,"phase":"countdown","countdown":3,"status":"准备","score":"1 : 0"}""")
        socket.send("""{"type":"telemetry","player":1,"speedKmh":222}""")
        socket.send("""{"type":"haptic","player":1,"kind":"lose"}""")
        socket.send("""{"type":"haptic","player":2,"kind":"go"}""")
        await { haptics.isNotEmpty() && client.telemetry.value.rttMs != null }
        assertEquals(listOf("go"), haptics.toList())
        assertEquals(RaceTelemetry(86f, 2, client.telemetry.value.rttMs, 3, 1, "countdown", 3, "准备", "1 : 0"), client.telemetry.value)
        client.setPedals(true, false)
        client.setPedals(false, true)
        client.setPedals(false, false)
        client.resetCar()
        await { frames.any { it.optString("action") == "reset_car" } }
        val controls = frames.filter { it.has("rttMs") }
        assertTrue(controls.any { it.getInt("throttle") == 1 })
        assertTrue(controls.any { it.getInt("brake") == 1 })
        assertEquals(0, controls.last().getInt("brake"))
        socket.send("""{"type":"telemetry","player":2,"phase":"results","result":"win"}""")
        await { client.telemetry.value.result == "win" }
        client.quit()
        await { frames.any { it.optString("action") == "quit" } }
        assertNull(client.savedSession().first)
    }

    @Test fun backgroundAndNetworkLossRestoreActualRoomWithoutQuitting() {
        pair()
        client.setPedals(true, true)
        client.suspendDriving()
        assertEquals(PedalState(), client.pedals.value)
        assertEquals(ConnectionState.Reconnecting, client.connection.value.state)
        assertNull(server.takeRequest(100, TimeUnit.MILLISECONDS))
        val second = response()
        client.resumeDriving()
        request().let {
            assertEquals("secret", it.queryParameter("token"))
            assertEquals("duel-7", it.queryParameter("room"))
        }
        await { client.connection.value.state == ConnectionState.Connected }
        response(4004)
        second.take().close(1001, "Lost")
        await { client.connection.value.state == ConnectionState.Reconnecting }
        assertEquals("secret", request().queryParameter("token"))
        await { client.connection.value.message.contains("大厅") }
        assertNull(client.savedSession().first)
        assertFalse(frames.any { it.optString("action") == "quit" })
    }

    @Test fun rescanRequiresSameHostAndRoomAndStopsRetryAfterExpiry() {
        pair()
        client.disconnect()
        response(4002)
        client.connect("$address?room=other")
        assertNull(request().queryParameter("token"))
        await { client.connection.value.message.contains("已满") }
        response(4003)
        client.connect(address.replace("localhost", "127.0.0.1") + "?room=duel-7")
        assertNull(request().queryParameter("token"))
        await { client.connection.value.message.contains("更新") }
        response(4005)
        client.connect("$address?role=controller&room=duel-7")
        assertEquals("secret", request().queryParameter("token"))
        await { client.connection.value.message.contains("失效") }
        assertNull(client.savedSession().first)
    }
}
