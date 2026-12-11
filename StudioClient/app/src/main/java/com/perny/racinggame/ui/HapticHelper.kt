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
        if (!vibrator.hasVibrator() || now - lastImpact < 100) return
        lastImpact = now
        if (kind == "lap" || kind == "lap_complete")
            vibrator.vibrate(VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK))
        else vibrator.vibrate(VibrationEffect.createOneShot((25 + intensity * 75).toLong(), (60 + intensity * 195).toInt().coerceIn(1, 255)))
    }
    fun cancel() { vibrator.cancel() }
}
