package com.perny.racinggame

import android.os.Bundle
import android.view.Surface
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.*
import androidx.compose.ui.graphics.Color
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import com.perny.racinggame.network.*
import com.perny.racinggame.sensor.SteeringSensorManager
import com.perny.racinggame.ui.*
import kotlinx.coroutines.launch
import okhttp3.HttpUrl.Companion.toHttpUrl

class MainActivity : ComponentActivity() {
    private lateinit var steeringSensor: SteeringSensorManager
    private lateinit var raceClient: RaceWebSocketClient
    private lateinit var haptics: HapticHelper

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        WindowCompat.getInsetsController(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        steeringSensor = SteeringSensorManager(this) { display?.rotation ?: Surface.ROTATION_90 }
        val savedSeat = savedInstanceState?.getString("endpoint")?.let {
            DuelSeat(it.toHttpUrl(), savedInstanceState.getString("token").orEmpty(), savedInstanceState.getInt("player"))
        }
        raceClient = RaceWebSocketClient(seat = savedSeat, restoreSession = savedInstanceState?.getBoolean("resumeDuel") == true)
        haptics = HapticHelper(this)
        raceClient.onHaptic = { kind, intensity -> haptics.event(kind, intensity) }
        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.RESUMED) {
                launch { steeringSensor.state.collect { raceClient.setSteer(it.steer) } }
                launch {
                    var previous = ConnectionState.Disconnected
                    raceClient.connection.collect { connection ->
                        if (connection.state == ConnectionState.Connected && previous != ConnectionState.Connected) steeringSensor.recenter()
                        previous = connection.state
                    }
                }
            }
        }
        setContent {
            MaterialTheme(colorScheme = darkColorScheme(primary = Color(0xFF56EDA0), background = Color(0xFF090D13), surface = Color(0xFF131E2B))) {
                val connection by raceClient.connection.collectAsState()
                val steering by steeringSensor.state.collectAsState()
                val telemetry by raceClient.telemetry.collectAsState()
                val pedals by raceClient.pedals.collectAsState()
                if (connection.state == ConnectionState.Reconnecting) {
                    ReconnectingScreen(connection.player, raceClient::disconnect)
                } else if (connection.state == ConnectionState.Connected) {
                    ControllerScreen(steering, telemetry, pedals, steeringSensor.available,
                        onPedals = { throttle, brake ->
                            val previous = raceClient.pedals.value
                            if ((throttle && !previous.throttle) || (brake && !previous.brake)) haptics.pedal()
                            raceClient.setPedals(throttle, brake)
                        },
                        onRecenter = { steeringSensor.recenter(); haptics.pedal() },
                        onReset = { raceClient.resetCar(); haptics.pedal() },
                        onViewAction = {
                            raceClient.viewAction(it)
                            if (it != ViewAction.RearOff) haptics.pedal()
                        },
                        onDisconnect = raceClient::quit, player = connection.player)
                } else ScannerScreen(connection, this@MainActivity, raceClient::connect, { raceClient.disconnect() })
            }
        }
    }
    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        val (seat, active) = raceClient.savedSession()
        if (seat != null) {
            outState.putString("endpoint", seat.endpoint.toString())
            outState.putString("token", seat.token)
            outState.putInt("player", seat.player)
            outState.putBoolean("resumeDuel", active)
        }
    }
    override fun onResume() {
        super.onResume()
        steeringSensor.start()
        raceClient.resumeDriving()
    }
    override fun onPause() {
        raceClient.suspendDriving()
        steeringSensor.stop()
        haptics.cancel()
        super.onPause()
    }
    override fun onDestroy() {
        raceClient.close()
        steeringSensor.stop()
        haptics.cancel()
        window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        super.onDestroy()
    }
}
