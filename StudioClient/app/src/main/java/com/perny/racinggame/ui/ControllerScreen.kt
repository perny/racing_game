package com.perny.racinggame.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.perny.racinggame.network.PedalState
import com.perny.racinggame.network.RaceTelemetry
import com.perny.racinggame.network.ViewAction
import com.perny.racinggame.sensor.SteeringState
import kotlin.math.roundToInt

private val BrakeRed = Color(0xFFFF5A66)
private val ThrottleGreen = Color(0xFF56EDA0)

@Composable
fun ControllerScreen(
    steering: SteeringState,
    telemetry: RaceTelemetry,
    pedals: PedalState,
    sensorAvailable: Boolean,
    onPedals: (Boolean, Boolean) -> Unit,
    onRecenter: () -> Unit,
    onReset: () -> Unit,
    onDisconnect: () -> Unit,
    onViewAction: (ViewAction) -> Unit,
    player: Int? = null
) {
    val updatePedals by rememberUpdatedState(onPedals)
    DisposableEffect(Unit) { onDispose { updatePedals(false, false) } }
    Box(Modifier.fillMaxSize().background(Color(0xFF090D13))) {
        // The touch canvas is a sibling under the top bar, so buttons keep their own input.
        Row(Modifier.fillMaxSize().pointerInput(Unit) {
            try {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent()
                        val pressed = event.changes.filter { it.pressed }
                        updatePedals(pressed.any { it.position.x >= size.width * .5f }, pressed.any { it.position.x < size.width * .5f })
                        event.changes.forEach { it.consume() }
                    }
                }
            } finally { updatePedals(false, false) }
        }) {
            PedalPanel("刹车", "BRAKE", "停稳后继续按住 0.3 秒倒车", BrakeRed, pedals.brake, Modifier.weight(1f), player != null, left = true)
            PedalPanel("油门", "THROTTLE", "长按加速 · 松手滑行", ThrottleGreen, pedals.throttle, Modifier.weight(1f), player != null, left = false)
        }
        Box(Modifier.fillMaxHeight().width(1.dp).align(Alignment.Center).background(Color(0xFF34404C)))
        if (player != null) {
            DuelHud(player, steering, telemetry, sensorAvailable, onRecenter, onReset, onDisconnect, onViewAction)
        } else {
            Column(Modifier.align(Alignment.TopCenter).windowInsetsPadding(WindowInsets.displayCutout)
                .padding(top = 8.dp).background(Color(0xF2101721), RoundedCornerShape(18.dp)).padding(horizontal = 14.dp, vertical = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Column(Modifier.width(126.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text("${telemetry.speedKmh.roundToInt()} km/h", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 19.sp)
                        Text("${telemetry.rttMs?.let { "$it ms" } ?: "测速中"}  ·  第 ${telemetry.lap.coerceAtLeast(1)} 圈", color = Muted, fontSize = 12.sp, maxLines = 1)
                    }
                    ViewControls(onViewAction)
                    TextButton(onClick = onRecenter, contentPadding = PaddingValues(0.dp)) { Text("回正", color = Color.White) }
                    TextButton(onClick = onReset, contentPadding = PaddingValues(0.dp)) { Text("回起点", color = Color.White) }
                    TextButton(onClick = onDisconnect, contentPadding = PaddingValues(0.dp)) { Text("断开重扫", color = Color(0xFFFFADB4)) }
                }
                Row(Modifier.width(280.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("左", color = Color(0xFFB7C6D7), fontSize = 11.sp)
                    Canvas(Modifier.weight(1f).height(14.dp)) {
                        drawLine(Color(0xFF374657), Offset(0f, size.height / 2), Offset(size.width, size.height / 2), 3.dp.toPx())
                        drawLine(Color.White, Offset(size.width / 2, 0f), Offset(size.width / 2, size.height), 1.dp.toPx())
                        drawCircle(if (steering.steer < 0) BrakeRed else ThrottleGreen, 5.dp.toPx(), Offset(size.width * (.5f + steering.steer * .48f), size.height / 2))
                    }
                    Text("右  ${steering.angleDeg.roundToInt()}°", color = Color(0xFFB7C6D7), fontSize = 11.sp)
                }
            }
            Text(if (sensorAvailable) "横握手机像方向盘一样左右转动 · 双指同按时刹车优先" else "此设备没有姿态传感器，无法体感转向",
                modifier = Modifier.align(Alignment.BottomCenter).padding(bottom = 16.dp), color = Color(0xFFDBE5EF), fontSize = 13.sp)
        }
    }
}

@Composable
private fun PedalPanel(title: String, english: String, hint: String, accent: Color, pressed: Boolean, modifier: Modifier, duel: Boolean, left: Boolean) {
    val strength by animateFloatAsState(if (pressed) .40f else .10f, label = "pedal")
    Box(modifier.fillMaxHeight().background(Brush.verticalGradient(listOf(Color(0xFF10151E), accent.copy(alpha = strength))))) {
        // Keep both labels clear of the central instrument even on a narrow phone.
        val alignment = if (!duel) Alignment.Center else if (left) Alignment.CenterStart else Alignment.CenterEnd
        val lane = Modifier.align(alignment).fillMaxWidth(if (duel) .69f else 1f)
        Canvas(lane.fillMaxHeight()) {
            val spacing = if (duel) size.height * .034f else 15.dp.toPx()
            val base = size.height * (if (duel) .76f else .66f)
            for (i in 0..5) {
                val y = base + i * spacing
                drawLine(accent.copy(alpha = if (pressed) .25f else .09f), Offset(size.width * .16f, y), Offset(size.width * .84f, y), 3.dp.toPx())
            }
        }
        Column(lane.padding(top = if (duel) 0.dp else 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(title, color = accent, fontSize = 44.sp, fontWeight = FontWeight.Bold)
            Text(english, color = accent.copy(alpha = .85f), fontSize = 13.sp, letterSpacing = 3.sp)
            Spacer(Modifier.height(14.dp))
            Text(if (pressed) "按住中" else hint, color = Color(0xFFDBE5EF), fontSize = 13.sp, textAlign = TextAlign.Center)
        }
    }
}

private val P1 = Color(0xFFFF625D)
private val P2 = Color(0xFF62B4FF)
private val Instrument = Color(0xF7101721)
private val Muted = Color(0xFFB7C6D7)
private fun playerColor(player: Int?) = if (player == 1) P1 else P2

@Composable
fun ReconnectingScreen(player: Int?, onCancel: () -> Unit) {
    Column(Modifier.fillMaxSize().background(Color(0xFF090D13)), verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally) {
        Text("P$player", color = playerColor(player), fontSize = 22.sp, fontWeight = FontWeight.Black)
        Text("重连中", color = Color.White, fontSize = 36.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(14.dp))
        LinearProgressIndicator(Modifier.width(180.dp), color = playerColor(player))
        Text("请保持与电脑连接同一 Wi-Fi", color = Muted, modifier = Modifier.padding(vertical = 16.dp))
        OutlinedButton(onClick = onCancel) { Text("返回扫码", color = Color.White) }
    }
}

@Composable
private fun DuelHud(
    player: Int, steering: SteeringState, telemetry: RaceTelemetry, sensorAvailable: Boolean,
    onRecenter: () -> Unit, onReset: () -> Unit, onDisconnect: () -> Unit, onViewAction: (ViewAction) -> Unit
) {
    val accent = playerColor(player)
    val t = telemetry
    val headline = when (t.phase) {
        "waiting" -> "等待中"
        "countdown" -> if (t.countdown > 0) t.countdown.toString() else "GO!"
        "paused" -> "已暂停"
        "reconnecting" -> "重连中"
        "finished" -> "已冲线"
        "results" -> when (t.result) {
            "win" -> "胜利"
            "lose" -> "落败"
            "tie" -> "平局"
            "void" -> "本局无效"
            else -> "已冲线"
        }
        else -> null
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val compact = maxHeight < 350.dp || maxWidth < 650.dp
        Row(Modifier.align(Alignment.TopCenter).windowInsetsPadding(WindowInsets.displayCutout)
            .padding(top = 6.dp).background(Instrument, RoundedCornerShape(16.dp)).padding(horizontal = 12.dp, vertical = 2.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(if (compact) 6.dp else 10.dp)) {
            Column(Modifier.width(56.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text("P$player", color = accent, fontSize = 21.sp, fontWeight = FontWeight.Black)
                Text(t.rttMs?.let { "$it ms" } ?: "测速中", color = Muted, fontSize = 12.sp, maxLines = 1)
            }
            Column(Modifier.width(56.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                Text(if (t.rank in 1..2) "第 ${t.rank} 名" else "第 – 名", color = Color.White, fontSize = 15.sp, fontWeight = FontWeight.Bold, maxLines = 1)
                Text(if (t.laps > 0) "${t.lap.coerceIn(1, t.laps)}/${t.laps} 圈" else "–/– 圈", color = Muted, fontSize = 13.sp, maxLines = 1)
            }
            ViewControls(onViewAction)
            TextButton(onClick = onRecenter) { Text("回正", color = Color.White) }
            HoldButton("复位", Color.White, onReset)
            HoldButton("退出", Color(0xFFFFADB4), onDisconnect)
        }
        Column(Modifier.align(Alignment.Center).fillMaxWidth(.31f)
            .background(Instrument, RoundedCornerShape(20.dp)).padding(horizontal = 12.dp, vertical = if (compact) 8.dp else 16.dp),
            horizontalAlignment = Alignment.CenterHorizontally) {
            val large = headline == null || t.phase == "countdown"
            val textSize = if (large) (if (compact) 50 else 64) else if (compact) 28 else 34
            Text(headline ?: t.speedKmh.roundToInt().toString(), color = if (headline == null) Color.White else accent,
                fontWeight = FontWeight.Black, fontSize = textSize.sp, lineHeight = (textSize + 3).sp, maxLines = 1)
            if (headline == null) Text("km/h", color = Muted, fontSize = 14.sp)
            Spacer(Modifier.height(8.dp))
            if (!sensorAvailable) Text("无法体感转向", color = P1, fontSize = 12.sp)
            else Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("左", color = Muted, fontSize = 11.sp)
                Canvas(Modifier.weight(1f).height(16.dp)) {
                    val end = Offset(size.width * (.5f + steering.steer * .45f), center.y)
                    drawLine(Color(0xFF374657), Offset(0f, center.y), Offset(size.width, center.y), 3.dp.toPx())
                    drawLine(accent, center, end, 3.dp.toPx())
                    drawLine(Color.White, Offset(center.x, 0f), Offset(center.x, size.height), 1.dp.toPx())
                    drawCircle(accent, 5.dp.toPx(), end)
                }
                Text("右", color = Muted, fontSize = 11.sp)
            }
        }
        Column(Modifier.align(Alignment.BottomCenter).padding(bottom = 8.dp)
            .background(Instrument, RoundedCornerShape(16.dp)).padding(horizontal = 20.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally) {
            Text(t.status.ifBlank { "等待电脑发车" }, color = Color.White, textAlign = TextAlign.Center,
                fontWeight = FontWeight.Bold, fontSize = if (compact) 15.sp else 18.sp, maxLines = 2)
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Text("P1", color = P1, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                Text(t.score, color = Color.White, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                Text("P2", color = P2, fontWeight = FontWeight.Bold, fontSize = 14.sp)
            }
        }
    }
}

@Composable
private fun ViewControls(onViewAction: (ViewAction) -> Unit) {
    val action by rememberUpdatedState(onViewAction)
    var rear by remember { mutableStateOf(false) }
    fun setRear(held: Boolean) {
        if (rear == held) return
        rear = held
        action(if (held) ViewAction.RearOn else ViewAction.RearOff)
    }
    val surface = Modifier.size(48.dp)
    val idle = Color.White.copy(alpha = .09f)
    val shape = RoundedCornerShape(10.dp)
    Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(surface.background(idle, shape).clickable(role = Role.Button) { action(ViewAction.CycleCamera) }, contentAlignment = Alignment.Center) {
            Text("视角", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        }
        Column(surface.background(if (rear) ThrottleGreen else idle, shape)
            .semantics(mergeDescendants = true) {
                role = Role.Button
                onClick(if (rear) "恢复驾驶视角" else "后视") { setRear(!rear); true }
            }
            .pointerInput(Unit) {
                awaitEachGesture {
                    awaitFirstDown().consume()
                    setRear(true)
                    try { waitForUpOrCancellation()?.consume() }
                    finally { setRear(false) }
                }
            }, horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.Center) {
            val ink = if (rear) Instrument else Color.White
            Text("后视", color = ink, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold)
            Text("按住", color = ink, fontSize = 10.sp, lineHeight = 14.sp)
        }
        Box(surface.background(idle, shape).clickable(role = Role.Button) { action(ViewAction.CycleHud) }, contentAlignment = Alignment.Center) {
            Text("HUD", color = Color.White, fontSize = 14.sp, fontWeight = FontWeight.SemiBold)
        }
    }
}

@Composable
private fun HoldButton(label: String, color: Color, onHeld: () -> Unit) {
    val action by rememberUpdatedState(onHeld)
    var pressed by remember { mutableStateOf(false) }
    val progress by animateFloatAsState(if (pressed) 1f else 0f, tween(if (pressed) 800 else 0), label = "hold")
    Column(Modifier.size(width = 56.dp, height = 50.dp)
        .semantics(mergeDescendants = true) { onLongClick(label) { action(); true } }
        .pointerInput(Unit) {
            awaitEachGesture {
                awaitFirstDown().consume()
                pressed = true
                try {
                    val released = withTimeoutOrNull(800L) {
                        waitForUpOrCancellation()?.consume()
                        true
                    }
                    if (released == null) action()
                } finally { pressed = false }
            }
        }, verticalArrangement = Arrangement.Center, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(label, color = color, fontSize = 14.sp, lineHeight = 18.sp)
        Text("长按", color = Muted, fontSize = 10.sp, lineHeight = 14.sp)
        Canvas(Modifier.width(40.dp).height(2.dp)) {
            drawRect(color.copy(alpha = .16f))
            drawLine(color, Offset(0f, center.y), Offset(size.width * progress, center.y), size.height)
        }
    }
}
