package com.perny.racinggame.network

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit
import kotlin.math.max

enum class ConnectionState { Disconnected, Connecting, WaitingForHost, Connected, Error }
data class RaceConnection(val state: ConnectionState = ConnectionState.Disconnected, val message: String = "扫描电脑网页二维码", val room: String = "")
data class RaceTelemetry(val speedKmh: Float = 0f, val lap: Int = 0, val rttMs: Long? = null)
data class PedalState(val throttle: Boolean = false, val brake: Boolean = false)

/** Serialized state mutations prevent old socket callbacks and pedal edges reviving a closed session. */
class RaceWebSocketClient(private val client: OkHttpClient = OkHttpClient.Builder()
    .connectTimeout(5, TimeUnit.SECONDS).readTimeout(0, TimeUnit.MILLISECONDS)
    .pingInterval(2, TimeUnit.SECONDS).build()) {
    private val lock = Any()
    private val scheduler = Executors.newSingleThreadScheduledExecutor { runnable ->
        Thread(runnable, "race-control").apply { isDaemon = true }
    }
    private var frameTask: ScheduledFuture<*>? = null
    private var socket: WebSocket? = null
    private var generation = 0
    private var sequence = 0L
    private var steer = 0f
    private var lastPingNs = 0L
    private var lastPongNs = 0L
    private var pingClientTs = 0L
    private var pingSentNs = 0L
    private var closed = false
    private val mutableConnection = MutableStateFlow(RaceConnection())
    val connection = mutableConnection.asStateFlow()
    private val mutableTelemetry = MutableStateFlow(RaceTelemetry())
    val telemetry = mutableTelemetry.asStateFlow()
    private val mutablePedals = MutableStateFlow(PedalState())
    val pedals = mutablePedals.asStateFlow()
    var onHaptic: ((String, Float) -> Unit)? = null

    fun connect(address: String) = synchronized(lock) {
        if (closed) return@synchronized
        disconnectLocked("重新连接")
        val url = try { normalizeAddress(address) } catch (_: IllegalArgumentException) {
            mutableConnection.value = RaceConnection(ConnectionState.Error, "地址无效，请输入 IP:端口 或完整 ws:// 地址")
            return@synchronized
        }
        val session = ++generation
        mutableConnection.value = RaceConnection(ConnectionState.Connecting, "正在连接电脑…")
        mutableTelemetry.value = RaceTelemetry()
        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) = synchronized(lock) {
                if (generation != session) { webSocket.close(1000, "Stale session"); return@synchronized }
                socket = webSocket
                mutableConnection.value = RaceConnection(ConnectionState.Connecting, "已连接服务，正在配对…")
                lastPongNs = System.nanoTime()
                lastPingNs = 0L
                // Starts on transport open so pairing cannot hang indefinitely.
                frameTask = scheduler.scheduleAtFixedRate({ tick(session) }, 0, 20, TimeUnit.MILLISECONDS)
            }
            override fun onMessage(webSocket: WebSocket, text: String) = synchronized(lock) {
                if (generation != session) return@synchronized
                val msg = try { JSONObject(text) } catch (_: Exception) { return@synchronized }
                when (msg.optString("type")) {
                    "paired" -> {
                        val room = msg.optString("room")
                        if (msg.optBoolean("hostConnected", false)) paired(room)
                        else mutableConnection.value = RaceConnection(ConnectionState.WaitingForHost, "等待电脑打开赛车网页…", room)
                    }
                    "host_connected" -> paired(msg.optString("room", mutableConnection.value.room))
                    "host_disconnected" -> disconnectLocked("电脑网页已断开，请重新扫码")
                    "pong" -> {
                        if (msg.optLong("clientTs", -1) == pingClientTs) {
                            val now = System.nanoTime()
                            lastPongNs = now
                            mutableTelemetry.value = mutableTelemetry.value.copy(rttMs = max(0L, (now - pingSentNs) / 1_000_000))
                        }
                    }
                    "telemetry" -> {
                        val speed = msg.optDouble("speedKmh", 0.0).toFloat()
                        if (speed.isFinite()) mutableTelemetry.value = mutableTelemetry.value.copy(speedKmh = speed, lap = msg.optInt("lap", 0).coerceAtLeast(0))
                    }
                    "haptic" -> if (mutableConnection.value.state == ConnectionState.Connected) {
                        val intensity = msg.optDouble("intensity", .6).toFloat()
                        onHaptic?.invoke(msg.optString("kind"), if (intensity.isFinite()) intensity.coerceIn(0f, 1f) else .6f)
                    }
                }
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = synchronized(lock) {
                if (generation == session) {
                    disconnectLocked("连接失败，请确认同一 Wi-Fi、电脑地址与服务端口")
                    mutableConnection.value = mutableConnection.value.copy(state = ConnectionState.Error)
                }
            }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = synchronized(lock) {
                if (generation == session) disconnectLocked(if (code == 4001) "另一台手机已接管，请重新扫码" else "连接已断开，请重新扫码")
            }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }
        }
        socket = client.newWebSocket(Request.Builder().url(url).build(), listener)
    }

    private fun paired(room: String) {
        mutablePedals.value = PedalState()
        steer = 0f
        mutableConnection.value = RaceConnection(ConnectionState.Connected, "已连接", room)
    }
    fun setSteer(value: Float) = synchronized(lock) {
        steer = if (value.isFinite()) value.coerceIn(-1f, 1f) else 0f
    }
    fun setPedals(throttle: Boolean, brake: Boolean) = synchronized(lock) {
        val next = if (mutableConnection.value.state == ConnectionState.Connected) PedalState(throttle, brake) else PedalState()
        if (next != mutablePedals.value) {
            mutablePedals.value = next
            sendControlLocked() // Send both press and release without waiting for the 20ms tick.
        }
    }
    fun resetCar() = synchronized(lock) {
        if (mutableConnection.value.state == ConnectionState.Connected)
            socket?.send(JSONObject().put("type", "action").put("action", "reset_car").toString())
    }
    private fun tick(session: Int) = synchronized(lock) {
        if (session != generation) return@synchronized
        val now = System.nanoTime()
        if (now - lastPongNs > 4_000_000_000L) {
            disconnectLocked("连接超时，请重新扫码")
            return@synchronized
        }
        sendControlLocked()
        if (now - lastPingNs >= 1_000_000_000L) {
            lastPingNs = now
            pingClientTs = System.currentTimeMillis()
            pingSentNs = now
            socket?.send(JSONObject().put("type", "ping").put("clientTs", pingClientTs).toString())
        }
    }
    private fun sendControlLocked() {
        if (mutableConnection.value.state != ConnectionState.Connected) return
        val pedals = mutablePedals.value
        socket?.send(JSONObject().put("type", "control").put("steer", steer)
            .put("throttle", if (pedals.throttle) 1 else 0).put("brake", if (pedals.brake) 1 else 0)
            .put("seq", ++sequence).put("ts", System.currentTimeMillis()).toString())
    }
    fun disconnect(message: String = "已断开，可重新扫码") = synchronized(lock) { disconnectLocked(message) }
    private fun disconnectLocked(message: String) {
        mutablePedals.value = PedalState()
        steer = 0f
        sendControlLocked()
        generation++
        frameTask?.cancel(false)
        frameTask = null
        socket?.close(1000, "Controller disconnected")
        socket = null
        mutableConnection.value = RaceConnection(ConnectionState.Disconnected, message)
        mutableTelemetry.value = RaceTelemetry()
    }
    fun close() = synchronized(lock) {
        disconnectLocked("已断开")
        closed = true
        onHaptic = null
        scheduler.shutdownNow()
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }
    companion object {
        fun normalizeAddress(raw: String): String {
            val trimmed = raw.trim()
            require(trimmed.isNotEmpty())
            val input = if ("://" in trimmed) trimmed else "ws://$trimmed"
            require(input.startsWith("ws://", true) || input.startsWith("wss://", true))
            val secure = input.startsWith("wss://", true)
            val http = (if (secure) "https://" else "http://") + input.substringAfter("://")
            val url = http.toHttpUrl()
            require(url.username.isEmpty() && url.password.isEmpty() && url.fragment == null)
            val builder = url.newBuilder().encodedPath(if (url.encodedPath == "/") "/ws" else url.encodedPath)
                .setQueryParameter("role", "controller")
            if (url.queryParameter("room").isNullOrBlank()) builder.setQueryParameter("room", "latest")
            val normalized = builder.build().toString()
            return (if (secure) "wss://" else "ws://") + normalized.substringAfter("://")
        }
    }
}
