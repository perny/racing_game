package com.perny.racinggame.sensor

import kotlin.math.*

data class SteeringState(val angleDeg: Float = 0f, val steer: Float = 0f)

/** No Android dependencies: rotation values match Surface.ROTATION_90 / ROTATION_270. */
class SteeringCalculator(private val smoothing: Float = .3f) {
    private var absoluteDeg = 0f
    private var zeroOffset = 0f
    private var state = SteeringState()
    private var hasSample = false

    fun update(matrix: FloatArray, rotation: Int): SteeringState {
        if (matrix.size < 9 || matrix.any { !it.isFinite() }) return state
        val orientation = if (rotation == 3) -1f else 1f
        val rightProjection = orientation * matrix[7]
        val upProjection = orientation * matrix[6]
        if (hypot(rightProjection, upProjection) < .15f) return state
        absoluteDeg = Math.toDegrees(atan2(rightProjection, upProjection).toDouble()).toFloat()
        hasSample = true
        val angle = wrap(absoluteDeg - zeroOffset)
        val magnitude = abs(angle)
        val target = if (magnitude <= 3.00001f) 0f else
            sign(angle) * ((magnitude - 3f) / 42f).coerceIn(0f, 1f).pow(1.2f)
        val steer = if (target == 0f) 0f else state.steer + smoothing.coerceIn(0f, 1f) * (target - state.steer)
        state = SteeringState(angle, steer.coerceIn(-1f, 1f))
        return state
    }

    fun recenter() {
        if (hasSample) zeroOffset = absoluteDeg
        state = SteeringState()
    }

    private fun wrap(value: Float) = ((value + 180f) % 360f + 360f) % 360f - 180f
}
