package com.perny.racinggame

import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.perny.racinggame.network.PedalState
import com.perny.racinggame.network.RaceTelemetry
import com.perny.racinggame.sensor.SteeringState
import com.perny.racinggame.ui.ControllerScreen
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

/** Exercises real Compose pointer routing on the connected Android device. */
@RunWith(AndroidJUnit4::class)
class ControllerTouchInstrumentedTest {
    @get:Rule val compose = createComposeRule()

    @Test fun independentPointersSlideCancelAndTopButton() {
        val pedals = mutableStateOf(PedalState())
        var recentered = 0
        compose.setContent {
            MaterialTheme {
                ControllerScreen(SteeringState(), RaceTelemetry(), pedals.value, true,
                    onPedals = { throttle, brake -> pedals.value = PedalState(throttle, brake) },
                    onRecenter = { recentered++ }, onReset = {}, onDisconnect = {})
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
        compose.runOnIdle {
            assertEquals(1, recentered)
            assertEquals(PedalState(), pedals.value)
        }
    }
}
