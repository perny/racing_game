package com.perny.racinggame

import com.perny.racinggame.sensor.SteeringCalculator
import org.junit.Assert.*
import org.junit.Test
import kotlin.math.*

class SteeringMathTest {
    // Construct sky projection at a physical clockwise roll and holding elevation.
    private fun matrix(deg: Double, elevation: Double = 75.0, rotation: Int = 1): FloatArray {
        val angle = Math.toRadians(deg)
        val projection = sin(Math.toRadians(elevation))
        val orientation = if (rotation == 1) 1 else -1
        return FloatArray(9).also {
            it[6] = (orientation * projection * cos(angle)).toFloat()
            it[7] = (orientation * projection * sin(angle)).toFloat()
            it[8] = cos(Math.toRadians(elevation)).toFloat()
        }
    }
    @Test fun bothLandscapeDirectionsPreserveLeftAndRightSigns() {
        for (rotation in listOf(1, 3)) {
            assertTrue(SteeringCalculator(1f).update(matrix(-25.0, rotation = rotation), rotation).steer < 0)
            assertTrue(SteeringCalculator(1f).update(matrix(25.0, rotation = rotation), rotation).steer > 0)
        }
    }
    @Test fun elevationsThirtyAndSeventyFiveHaveSameRoll() {
        val a = SteeringCalculator(1f).update(matrix(28.0, 30.0), 1)
        val b = SteeringCalculator(1f).update(matrix(28.0, 75.0), 1)
        assertEquals(28f, a.angleDeg, .001f)
        assertEquals(a.steer, b.steer, .001f)
    }
    @Test fun oneDegreeDeadZoneThenLinearSteering() {
        for (angle in listOf(-1.0, 0.0, 1.0))
            assertEquals(0f, SteeringCalculator(1f).update(matrix(angle), 1).steer, .0001f)
        val calc = SteeringCalculator(1f)
        assertEquals(1f / 34f, calc.update(matrix(2.0), 1).steer, .0001f)
        assertEquals(9f / 34f, calc.update(matrix(10.0), 1).steer, .0001f)
        assertEquals(-.5f, calc.update(matrix(-18.0), 1).steer, .0001f)
    }
    @Test fun defaultSmoothingRespondsQuicklyAndCentersImmediately() {
        val calc = SteeringCalculator()
        assertEquals(.6f, calc.update(matrix(35.0), 1).steer, .0001f)
        assertEquals(.84f, calc.update(matrix(35.0), 1).steer, .0001f)
        assertEquals(0f, calc.update(matrix(0.5), 1).steer, .0001f)
    }
    @Test fun differentSensorRatesGiveTheSameResponseAfterEqualTime() {
        for (interval in listOf(5_000_000L, 10_000_000L, 20_000_000L, 40_000_000L)) {
            val calc = SteeringCalculator()
            val initial = calc.update(matrix(35.0), 1, 0L)
            assertEquals(.6f, initial.steer, .0001f)
            for (t in interval until 40_000_000L step interval) calc.update(matrix(35.0), 1, t)
            assertEquals(.936f, calc.update(matrix(35.0), 1, 40_000_000L).steer, .0001f)
            calc.recenter()
            assertEquals(-.6f, calc.update(matrix(0.0), 1, 900_000_000L).steer, .0001f)
        }
    }
    @Test fun fullLockSaturatesAtThirtyFiveDegrees() {
        for (angle in listOf(35.0, 80.0)) {
            assertEquals(1f, SteeringCalculator(1f).update(matrix(angle), 1).steer, .001f)
            assertEquals(-1f, SteeringCalculator(1f).update(matrix(-angle), 1).steer, .001f)
        }
    }
    @Test fun recenterRecordsCurrentRoll() {
        val calc = SteeringCalculator(1f)
        calc.update(matrix(20.0), 1)
        calc.recenter()
        assertEquals(0f, calc.update(matrix(20.0), 1).steer, .001f)
        assertEquals(10f, calc.update(matrix(30.0), 1).angleDeg, .001f)
    }
    @Test fun nearlyFlatPhoneHoldsLastState() {
        val calc = SteeringCalculator(1f)
        val previous = calc.update(matrix(20.0), 1)
        assertEquals(previous, calc.update(matrix(-90.0, 2.0), 1))
    }
    @Test fun wrapAroundUsesShortestAngle() {
        val calc = SteeringCalculator(1f)
        calc.update(matrix(179.0), 1)
        calc.recenter()
        assertEquals(2f, calc.update(matrix(-179.0), 1).angleDeg, .001f)
    }
}
