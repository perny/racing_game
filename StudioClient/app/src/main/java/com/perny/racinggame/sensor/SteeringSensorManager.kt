package com.perny.racinggame.sensor

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

class SteeringSensorManager(context: Context, private val rotation: () -> Int) : SensorEventListener {
    private val manager = context.getSystemService(SensorManager::class.java)
    private val sensor = manager.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
        ?: manager.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR)
    private val calculator = SteeringCalculator()
    private val matrix = FloatArray(9)
    private var started = false
    private val mutableState = MutableStateFlow(SteeringState())
    val state = mutableState.asStateFlow()
    val available get() = sensor != null

    fun start() {
        if (!started && sensor != null)
            started = manager.registerListener(this, sensor, SensorManager.SENSOR_DELAY_GAME)
    }
    fun stop() { manager.unregisterListener(this); started = false }
    fun recenter() { calculator.recenter(); mutableState.value = SteeringState() }
    override fun onSensorChanged(event: SensorEvent) {
        SensorManager.getRotationMatrixFromVector(matrix, event.values)
        mutableState.value = calculator.update(matrix, rotation(), event.timestamp)
    }
    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
