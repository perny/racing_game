package com.perny.racinggame.ui

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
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
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.perny.racinggame.network.PedalState
import com.perny.racinggame.network.RaceTelemetry
import com.perny.racinggame.sensor.SteeringState
import kotlin.math.abs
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
    onDisconnect: () -> Unit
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
            PedalPanel("刹车", "BRAKE", "停稳后继续按住 0.3 秒倒车", BrakeRed, pedals.brake, Modifier.weight(1f))
            PedalPanel("油门", "THROTTLE", "长按加速 · 松手滑行", ThrottleGreen, pedals.throttle, Modifier.weight(1f))
        }
        Box(Modifier.fillMaxHeight().width(1.dp).align(Alignment.Center).background(Color(0xFF34404C)))
        Column(Modifier.align(Alignment.TopCenter).windowInsetsPadding(WindowInsets.displayCutout)
            .padding(top = 8.dp).background(Color(0xF2101721), RoundedCornerShape(18.dp)).padding(horizontal = 14.dp, vertical = 6.dp),
            horizontalAlignment = Alignment.CenterHorizontally) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                Text("${telemetry.speedKmh.roundToInt()} km/h", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 21.sp)
                Text("${telemetry.rttMs?.let { "$it ms" } ?: "测速中"}  ·  第 ${telemetry.lap.coerceAtLeast(1)} 圈", color = Color(0xFFB7C6D7), fontSize = 13.sp)
                TextButton(onClick = onRecenter) { Text("回正", color = Color.White) }
                TextButton(onClick = onReset) { Text("回起点", color = Color.White) }
                TextButton(onClick = onDisconnect) { Text("断开重扫", color = Color(0xFFFFADB4)) }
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

@Composable
private fun PedalPanel(title: String, english: String, hint: String, accent: Color, pressed: Boolean, modifier: Modifier) {
    val strength by animateFloatAsState(if (pressed) .40f else .10f, label = "pedal")
    Box(modifier.fillMaxHeight().background(Brush.verticalGradient(listOf(Color(0xFF10151E), accent.copy(alpha = strength))))) {
        Canvas(Modifier.fillMaxSize()) {
            val spacing = 15.dp.toPx()
            val base = size.height * .66f
            for (i in 0..5) {
                val y = base + i * spacing
                drawLine(accent.copy(alpha = if (pressed) .25f else .09f), Offset(size.width * .16f, y), Offset(size.width * .84f, y), 3.dp.toPx())
            }
        }
        Column(Modifier.align(Alignment.Center).padding(top = 40.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Text(title, color = accent, fontSize = 44.sp, fontWeight = FontWeight.Bold)
            Text(english, color = accent.copy(alpha = .85f), fontSize = 13.sp, letterSpacing = 3.sp)
            Spacer(Modifier.height(14.dp))
            Text(if (pressed) "按住中" else hint, color = Color(0xFFDBE5EF), fontSize = 13.sp)
        }
    }
}
