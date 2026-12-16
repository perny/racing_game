package com.perny.racinggame.sensor

import kotlin.math.*

data class SteeringState(val angleDeg: Float = 0f, val steer: Float = 0f)

private const val DEAD_ZONE_DEG = 1f
private const val FULL_LOCK_DEG = 35f

/** No Android dependencies: rotation values match Surface.ROTATION_90 / ROTATION_270. */
class SteeringCalculator(private val smoothing: Float = .6f) {
    private var absoluteDeg = 0f
    private var zeroOffset = 0f
    private var state = SteeringState()
    private var hasSample = false
    private var lastSampleNs: Long? = null

    fun update(matrix: FloatArray, rotation: Int, sampleNs: Long? = null): SteeringState {
        if (matrix.size < 9 || matrix.any { !it.isFinite() }) return state
        val orientation = if (rotation == 3) -1f else 1f
        val rightProjection = orientation * matrix[7]
        val upProjection = orientation * matrix[6]
        if (hypot(rightProjection, upProjection) < .15f) return state
        absoluteDeg = Math.toDegrees(atan2(rightProjection, upProjection).toDouble()).toFloat()
        hasSample = true
        val angle = wrap(absoluteDeg - zeroOffset)
        val travel = (abs(angle) - DEAD_ZONE_DEG) / (FULL_LOCK_DEG - DEAD_ZONE_DEG)
        val target = sign(angle) * travel.coerceIn(0f, 1f)
        // Match a 0.6 low-pass gain at 50 Hz regardless of device sensor frequency.
        val previous = lastSampleNs
        val elapsed = if (sampleNs == null || previous == null) 20_000_000L else sampleNs - previous
        if (elapsed <= 0L) return state
        lastSampleNs = sampleNs
        val alpha = 1f - (1f - smoothing.coerceIn(0f, 1f)).pow(elapsed / 20_000_000f)
        val steer = if (target == 0f) 0f else state.steer + alpha * (target - state.steer)
        state = SteeringState(angle, steer.coerceIn(-1f, 1f))
        return state
    }

    fun recenter() {
        if (hasSample) zeroOffset = absoluteDeg
        lastSampleNs = null
        state = SteeringState()
    }

    private fun wrap(value: Float) = ((value + 180f) % 360f + 360f) % 360f - 180f
}
