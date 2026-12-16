package com.perny.racinggame.ui

import android.content.Context
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.VibratorManager

class HapticHelper(context: Context) {
    private val vibrator = context.getSystemService(VibratorManager::class.java).defaultVibrator
    private var lastImpact = 0L
    fun pedal() { if (vibrator.hasVibrator()) vibrator.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK)) }
    @Synchronized fun event(kind: String, intensity: Float) {
        val now = SystemClock.elapsedRealtime()
        if (!vibrator.hasVibrator()) return
        val effect = when (kind) {
            "lap", "lap_complete" -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK)
            "go" -> VibrationEffect.createPredefined(VibrationEffect.EFFECT_HEAVY_CLICK)
            "win" -> VibrationEffect.createWaveform(longArrayOf(0, 50, 65, 50, 65, 140), -1)
            "lose" -> VibrationEffect.createOneShot(210, 115)
            "wall_hit" -> {
                if (now - lastImpact < 100) return
                lastImpact = now
                VibrationEffect.createOneShot((25 + intensity * 75).toLong(), (60 + intensity * 195).toInt().coerceIn(1, 255))
            }
            else -> return
        }
        vibrator.vibrate(effect)
    }
    fun cancel() { vibrator.cancel() }
}
