package com.perny.racinggame

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.perny.racinggame.network.PedalState
import com.perny.racinggame.network.RaceTelemetry
import com.perny.racinggame.network.ViewAction
import com.perny.racinggame.sensor.SteeringState
import com.perny.racinggame.ui.ControllerScreen
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.Timeout
import org.junit.runner.RunWith

/** Exercises real Compose pointer routing on the connected Android device. */
@RunWith(AndroidJUnit4::class)
class ControllerTouchInstrumentedTest {
    // Include activity launch in the timeout so a blocked test host reports its stack.
    @get:Rule(order = 0) val deadline: Timeout = Timeout.seconds(30)
    @get:Rule(order = 1) val compose = createComposeRule()

    @Test fun independentPointersSlideCancelAndTopButton() {
        val pedals = mutableStateOf(PedalState())
        val actions = mutableListOf<ViewAction>()
        var recentered = 0
        compose.setContent {
            MaterialTheme {
                ControllerScreen(SteeringState(), RaceTelemetry(), pedals.value, true,
                    onPedals = { throttle, brake -> pedals.value = PedalState(throttle, brake) },
                    onRecenter = { recentered++ }, onReset = {}, onDisconnect = {}, onViewAction = { actions.add(it) })
            }
        }
        val bounds = compose.onRoot().fetchSemanticsNode().boundsInRoot
        val left = Offset(bounds.width * .25f, bounds.height * .65f)
        val right = Offset(bounds.width * .75f, bounds.height * .65f)
        compose.onRoot().performTouchInput { down(0, left) }
        compose.runOnIdle { assertEquals(PedalState(false, true), pedals.value) }
        compose.onRoot().performTouchInput { down(1, right) }
        compose.runOnIdle { assertEquals(PedalState(true, true), pedals.value) }
        compose.onRoot().performTouchInput { up(0) }
        compose.runOnIdle { assertEquals(PedalState(true, false), pedals.value) }
        compose.onRoot().performTouchInput { moveTo(1, left) }
        compose.runOnIdle { assertEquals(PedalState(false, true), pedals.value) }
        compose.onRoot().performTouchInput { cancel() }
        compose.runOnIdle { assertEquals(PedalState(), pedals.value) }
        compose.onNodeWithText("回正").performTouchInput { click() }
        compose.onNodeWithText("视角").performTouchInput { click() }
        compose.onNodeWithText("HUD").performTouchInput { click() }
        compose.onNodeWithText("后视").performTouchInput { down(center); cancel() }
        compose.runOnIdle {
            assertEquals(listOf(ViewAction.CycleCamera, ViewAction.CycleHud, ViewAction.RearOn, ViewAction.RearOff), actions)
            assertEquals(1, recentered)
            assertEquals(PedalState(), pedals.value)
        }
    }

    @Test fun duelLongPressAndCountdownPreload() {
        val pedals = mutableStateOf(PedalState())
        val actions = mutableListOf<ViewAction>()
        val telemetry = mutableStateOf(RaceTelemetry(lap = 2, laps = 3, rank = 1, phase = "countdown", countdown = 3, status = "准备"))
        var resets = 0
        var quits = 0
        compose.setContent {
            MaterialTheme {
                ControllerScreen(SteeringState(), telemetry.value, pedals.value, true,
                    onPedals = { throttle, brake -> pedals.value = PedalState(throttle, brake) },
                    onRecenter = {}, onReset = { resets++ }, onDisconnect = { quits++ }, player = 2,
                    onViewAction = { actions.add(it) })
            }
        }
        compose.onNodeWithText("第 1 名").assertIsDisplayed()
        compose.onNodeWithText("2/3 圈").assertIsDisplayed()
        compose.onNodeWithText("3").assertIsDisplayed()
        compose.onNodeWithText("油门").performTouchInput { down(center) }
        compose.runOnIdle {
            assertTrue(pedals.value.throttle)
            telemetry.value = telemetry.value.copy(phase = "racing", speedKmh = 123f)
        }
        compose.onNodeWithText("123").assertIsDisplayed()
        val rear = compose.onNodeWithText("后视").fetchSemanticsNode().boundsInRoot.center
        compose.onRoot().performTouchInput { down(1, rear) }
        compose.runOnIdle {
            assertEquals(listOf(ViewAction.RearOn), actions)
            assertEquals(PedalState(true, false), pedals.value)
        }
        compose.onRoot().performTouchInput { up(1) }
        compose.runOnIdle {
            assertEquals(listOf(ViewAction.RearOn, ViewAction.RearOff), actions)
            assertEquals(PedalState(true, false), pedals.value)
        }
        compose.onNodeWithText("油门").performTouchInput { up() }
        val bounds = compose.onRoot().fetchSemanticsNode().boundsInRoot
        assertTrue("Controller needs a landscape test host: $bounds", bounds.width > bounds.height)
        for (label in listOf("复位", "退出")) {
            val before = if (label == "复位") 0 else 1
            compose.onNodeWithText(label).assertIsDisplayed()
            compose.onNodeWithText(label).performTouchInput { click() }
            compose.runOnIdle { assertEquals("Short tap on $label", before, resets + quits) }
            compose.onNodeWithText(label).performTouchInput { down(center) }
            // Wait for the actual hold callback, independent of frame scheduling on the device.
            compose.waitUntil(timeoutMillis = 2500) {
                compose.runOnUiThread { resets + quits == before + 1 }
            }
            compose.onNodeWithText(label).performTouchInput { up() }
        }
        compose.runOnIdle {
            assertEquals(1, resets)
            assertEquals(1, quits)
            assertEquals(PedalState(), pedals.value)
        }
    }
}
