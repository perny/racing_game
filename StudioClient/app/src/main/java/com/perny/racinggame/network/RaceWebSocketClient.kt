package com.perny.racinggame.network

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import org.json.JSONObject
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledFuture
import java.util.concurrent.TimeUnit

enum class ConnectionState { Disconnected, Connecting, WaitingForHost, Connected, Reconnecting, Error }
data class RaceConnection(
    val state: ConnectionState = ConnectionState.Disconnected,
    val message: String = "扫描电脑网页二维码",
    val room: String = "",
    val player: Int? = null
)
data class RaceTelemetry(
    val speedKmh: Float = 0f, val lap: Int = 0, val rttMs: Long? = null,
    val laps: Int = 0, val rank: Int = 0, val phase: String = "waiting",
    val countdown: Int = 0, val status: String = "", val score: String = "0 : 0", val result: String = ""
)
data class PedalState(val throttle: Boolean = false, val brake: Boolean = false)
enum class ViewAction(val wireName: String) {
    CycleCamera("cycle_camera"), RearOn("rear_on"), RearOff("rear_off"), CycleHud("cycle_hud")
}

// Kept out of UI state. The endpoint includes the actual room, never "latest".
class DuelSeat(val endpoint: HttpUrl, val token: String, val player: Int)

/** The lock also serializes pedal edges, lifecycle events and callbacks from old sockets. */
class RaceWebSocketClient(
    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(4, TimeUnit.SECONDS).readTimeout(4, TimeUnit.SECONDS)
        .followRedirects(false).pingInterval(2, TimeUnit.SECONDS).build(),
    private var seat: DuelSeat? = null,
    restoreSession: Boolean = false
) {
    private val lock = Any()
    private val scheduler = Executors.newSingleThreadScheduledExecutor { runnable ->
        Thread(runnable, "race-control").apply { isDaemon = true }
    }
    private var frameTask: ScheduledFuture<*>? = null
    private var retryTask: ScheduledFuture<*>? = null
    private var deadlineTask: ScheduledFuture<*>? = null
    private var socket: WebSocket? = null
    private var generation = 0
    private var sequence = 0L
    private var steer = 0f
    private var rearHeld = false
    private var openedNs = 0L
    private var lastPingNs = 0L
    private var lastPongNs = 0L
    private var pingClientTs = 0L
    private var pingSentNs = 0L
    private var closed = false
    private var background = restoreSession
    private var activeDuel = restoreSession && seat != null
    private val mutableConnection = MutableStateFlow(RaceConnection())
    val connection = mutableConnection.asStateFlow()
    private val mutableTelemetry = MutableStateFlow(RaceTelemetry())
    val telemetry = mutableTelemetry.asStateFlow()
    private val mutablePedals = MutableStateFlow(PedalState())
    val pedals = mutablePedals.asStateFlow()
    var onHaptic: ((String, Float) -> Unit)? = null

    fun savedSession() = synchronized(lock) { seat to activeDuel }

    fun connect(address: String) = synchronized(lock) {
        if (closed || background) return@synchronized
        disconnectLocked("重新连接")
        val url = try { endpoint(address) } catch (_: IllegalArgumentException) {
            mutableConnection.value = RaceConnection(ConnectionState.Error, "地址无效，请输入 IP:端口 或完整 ws:// 地址")
            return@synchronized
        }
        mutableConnection.value = RaceConnection(ConnectionState.Connecting, "正在连接电脑…")
        openLocked(url)
    }

    private fun openLocked(url: HttpUrl) {
        val session = ++generation
        val saved = seat?.takeIf {
            // QR-specific query flags can differ from the manually entered endpoint.
            val previous = it.endpoint
            previous.scheme == url.scheme && previous.host == url.host && previous.port == url.port &&
                previous.encodedPath == url.encodedPath && previous.queryParameter("room") == url.queryParameter("room")
        }
        val requestUrl = if (saved == null) url else url.newBuilder().setQueryParameter("token", saved.token).build()
        val listener = object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) = synchronized(lock) {
                if (generation != session) { webSocket.close(1000, "Stale session"); return@synchronized }
                if (!activeDuel) mutableConnection.value = RaceConnection(ConnectionState.Connecting, "已连接服务，正在配对…")
                openedNs = System.nanoTime()
                lastPongNs = openedNs
                lastPingNs = lastPongNs - 1_000_000_000L
                frameTask = scheduler.scheduleAtFixedRate({ tick(session) }, 0, 20, TimeUnit.MILLISECONDS)
            }
            override fun onMessage(webSocket: WebSocket, text: String) = synchronized(lock) {
                if (generation != session) return@synchronized
                val msg = try { JSONObject(text) } catch (_: Exception) { return@synchronized }
                val current = connection.value
                when (msg.optString("type")) {
                    "paired" -> {
                        val room = msg.optString("room")
                        if (msg.optString("mode") == "duel") {
                            val player = msg.optInt("player")
                            val token = msg.opt("token") as? String
                            if (room.isBlank() || room == "latest" || player !in 1..2 || token.isNullOrBlank() ||
                                (saved != null && (player != saved.player || room != url.queryParameter("room")))) {
                                disconnectLocked("席位无效，请重新扫码", error = true, forget = true)
                                return@synchronized
                            }
                            seat = DuelSeat(roomEndpoint(url, room), token, player)
                            activeDuel = true
                        } else if (saved != null) {
                            disconnectLocked("席位已失效，请重新扫码", error = true, forget = true)
                            return@synchronized
                        }
                        val player = if (activeDuel) seat?.player else null
                        if (msg.optBoolean("hostConnected", false)) paired(room, player)
                        else mutableConnection.value = RaceConnection(ConnectionState.WaitingForHost, "等待电脑打开赛车网页…", room, player)
                    }
                    "host_connected" -> if (current.state == ConnectionState.WaitingForHost)
                        paired(current.room, current.player)
                    "host_disconnected" -> disconnectLocked("电脑网页已断开，请重新扫码", forget = activeDuel || saved != null)
                    "pong" -> if (msg.optLong("clientTs", -1) == pingClientTs) {
                        val now = System.nanoTime()
                        lastPongNs = now
                        mutableTelemetry.value = telemetry.value.copy(rttMs = (now - pingSentNs).coerceAtLeast(0L) / 1_000_000L)
                    }
                    "telemetry", "haptic" -> {
                        if (current.state != ConnectionState.Connected ||
                            (current.player != null && msg.optInt("player") != current.player)) return@synchronized
                        if (msg.optString("type") == "haptic") {
                            val intensity = msg.optDouble("intensity", .6).toFloat()
                            onHaptic?.invoke(msg.optString("kind"), if (intensity.isFinite()) intensity.coerceIn(0f, 1f) else .6f)
                        } else {
                            val speed = msg.optDouble("speedKmh", 0.0).toFloat()
                            if (speed.isFinite()) mutableTelemetry.value = RaceTelemetry(
                                speed, msg.optInt("lap", 0).coerceAtLeast(0), telemetry.value.rttMs,
                                msg.optInt("laps", 0), msg.optInt("rank", 0), msg.optString("phase", "waiting"),
                                msg.optInt("countdown", 0), msg.optString("status"), msg.optString("score", "0 : 0"), msg.optString("result")
                            )
                        }
                    }
                }
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) = synchronized(lock) {
                if (generation == session) lostLocked("连接失败，请确认同一 Wi-Fi、电脑地址与服务端口")
            }
            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) = synchronized(lock) {
                webSocket.close(1000, null)
                if (generation != session) return@synchronized
                val message = when (code) {
                    4001 -> "另一台手机已接管，请重新扫码"
                    4002 -> "房间已满，请选择其他房间"
                    4003 -> "请更新应用后再扫码"
                    4004 -> "已返回大厅，请重新扫码"
                    4005 -> "席位已失效，请重新扫码"
                    1008 -> "房间无效，请重新扫码"
                    else -> null
                }
                if (message == null) lostLocked("连接已断开，请重新扫码")
                else disconnectLocked(message, error = code != 4004, forget = activeDuel || saved != null)
            }
        }
        socket = client.newWebSocket(Request.Builder().url(requestUrl).build(), listener)
    }

    private fun paired(room: String, player: Int?) {
        deadlineTask?.cancel(false)
        deadlineTask = null
        mutablePedals.value = PedalState()
        steer = 0f
        mutableConnection.value = RaceConnection(ConnectionState.Connected, "已连接", room, player)
    }

    private fun lostLocked(message: String) {
        if (activeDuel) retryLocked(800) else disconnectLocked(message, error = true)
    }

    private fun retryLocked(delayMs: Long) {
        val saved = seat ?: return
        stopSocketLocked()
        mutableConnection.value = RaceConnection(ConnectionState.Reconnecting, "重连中",
            saved.endpoint.queryParameter("room").orEmpty(), saved.player)
        if (background) return
        if (deadlineTask == null) {
            deadlineTask = scheduler.schedule({
                synchronized(lock) {
                    if (seat === saved && activeDuel && !background && connection.value.state != ConnectionState.Connected)
                        disconnectLocked("重连超时，请重新扫码", error = true)
                }
            }, 30, TimeUnit.SECONDS)
        }
        val session = generation
        retryTask = scheduler.schedule({
            synchronized(lock) { if (session == generation) openLocked(saved.endpoint) }
        }, delayMs, TimeUnit.MILLISECONDS)
    }

    fun suspendDriving() = synchronized(lock) {
        background = true
        deadlineTask?.cancel(false)
        deadlineTask = null
        if (activeDuel) retryLocked(0)
        else if (socket != null) disconnectLocked("已暂停驾驶，请重新扫码连接")
    }

    fun resumeDriving() = synchronized(lock) {
        if (!closed && background) {
            background = false
            if (activeDuel) retryLocked(0)
        }
    }

    fun setSteer(value: Float) = synchronized(lock) {
        steer = if (value.isFinite()) value.coerceIn(-1f, 1f) else 0f
    }
    fun setPedals(throttle: Boolean, brake: Boolean) = synchronized(lock) {
        val next = if (connection.value.state == ConnectionState.Connected) PedalState(throttle, brake) else PedalState()
        if (next != mutablePedals.value) {
            mutablePedals.value = next
            sendControlLocked()
        }
    }
    fun resetCar() = synchronized(lock) { sendActionLocked("reset_car") }

    fun viewAction(action: ViewAction) = synchronized(lock) {
        if (connection.value.state != ConnectionState.Connected) return@synchronized
        if (action == ViewAction.RearOn || action == ViewAction.RearOff) {
            val held = action == ViewAction.RearOn
            if (rearHeld == held) return@synchronized
            rearHeld = held
        }
        sendActionLocked(action.wireName)
    }

    private fun sendActionLocked(name: String) {
        if (connection.value.state == ConnectionState.Connected)
            socket?.send(JSONObject().put("type", "action").put("action", name).toString())
    }
    private fun tick(session: Int) = synchronized(lock) {
        if (session != generation) return@synchronized
        val now = System.nanoTime()
        val pairing = connection.value.state == ConnectionState.Connecting || connection.value.state == ConnectionState.Reconnecting
        if (now - lastPongNs > 4_000_000_000L || (pairing && now - openedNs > 4_000_000_000L)) {
            lostLocked("连接超时，请重新扫码")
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
        if (connection.value.state != ConnectionState.Connected) return
        val pedals = pedals.value
        val frame = JSONObject().put("type", "control").put("steer", steer)
            .put("throttle", if (pedals.throttle) 1 else 0).put("brake", if (pedals.brake) 1 else 0)
            .put("seq", ++sequence).put("ts", System.currentTimeMillis())
        telemetry.value.rttMs?.let { frame.put("rttMs", it) }
        socket?.send(frame.toString())
    }

    fun quit() = synchronized(lock) {
        if (connection.value.state == ConnectionState.Connected) {
            disconnectLocked("已退出，可重新扫码", forget = activeDuel, quit = activeDuel)
        }
    }
    fun disconnect() = synchronized(lock) { disconnectLocked("已断开，可重新扫码") }
    private fun disconnectLocked(message: String, error: Boolean = false, forget: Boolean = false, quit: Boolean = false) {
        stopSocketLocked(quit)
        deadlineTask?.cancel(false)
        deadlineTask = null
        activeDuel = false
        if (forget) seat = null
        mutableConnection.value = RaceConnection(if (error) ConnectionState.Error else ConnectionState.Disconnected, message)
    }

    private fun stopSocketLocked(quit: Boolean = false) {
        if (rearHeld) {
            rearHeld = false
            sendActionLocked(ViewAction.RearOff.wireName)
        }
        mutablePedals.value = PedalState()
        steer = 0f
        sendControlLocked()
        if (quit) socket?.send("""{"type":"action","action":"quit"}""")
        generation++
        frameTask?.cancel(false)
        retryTask?.cancel(false)
        frameTask = null
        retryTask = null
        socket?.close(1000, "Controller disconnected")
        socket = null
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
        private fun endpoint(raw: String): HttpUrl {
            val trimmed = raw.trim()
            require(trimmed.isNotEmpty())
            val input = if ("://" in trimmed) trimmed else "ws://$trimmed"
            require(input.startsWith("ws://", true) || input.startsWith("wss://", true))
            val http = (if (input.startsWith("wss://", true)) "https://" else "http://") + input.substringAfter("://")
            val url = http.toHttpUrl()
            require(url.username.isEmpty() && url.password.isEmpty() && url.fragment == null)
            return roomEndpoint(url, url.queryParameter("room")?.takeIf { it.isNotBlank() } ?: "latest")
        }
        private fun roomEndpoint(url: HttpUrl, room: String) =
            url.newBuilder().encodedPath(if (url.encodedPath == "/") "/ws" else url.encodedPath)
                .removeAllQueryParameters("token")
                .setQueryParameter("room", room)
                .setQueryParameter("role", "controller").setQueryParameter("v", "2").build()

        fun normalizeAddress(raw: String): String {
            val url = endpoint(raw)
            return (if (url.isHttps) "wss://" else "ws://") + url.toString().substringAfter("://")
        }
    }
}
