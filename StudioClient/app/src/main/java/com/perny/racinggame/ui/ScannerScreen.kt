package com.perny.racinggame.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.camera.core.*
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.common.InputImage
import com.perny.racinggame.network.ConnectionState
import com.perny.racinggame.network.RaceConnection
import com.perny.racinggame.network.RaceWebSocketClient
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicBoolean

@androidx.annotation.OptIn(ExperimentalGetImage::class)
@Composable
fun ScannerScreen(connection: RaceConnection, lifecycleOwner: LifecycleOwner, onConnect: (String) -> Unit, onCancel: () -> Unit) {
    val context = LocalContext.current
    fun granted(name: String) = ContextCompat.checkSelfPermission(context, name) == PackageManager.PERMISSION_GRANTED
    fun networkGranted() = Build.VERSION.SDK_INT < 37 || granted(Manifest.permission.ACCESS_LOCAL_NETWORK)
    var permission by remember { mutableStateOf(granted(Manifest.permission.CAMERA)) }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        permission = granted(Manifest.permission.CAMERA)
    }
    var manual by remember { mutableStateOf(false) }
    var cameraError by remember { mutableStateOf<String?>(null) }
    var scanError by remember { mutableStateOf<String?>(null) }
    val busy = connection.state == ConnectionState.Connecting || connection.state == ConnectionState.WaitingForHost
    var networkAllowed by remember { mutableStateOf(networkGranted()) }
    val requestNetwork = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        networkAllowed = networkGranted()
    }
    // System settings and vendor permission dialogs can change access outside the result callback.
    DisposableEffect(lifecycleOwner, context) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                permission = granted(Manifest.permission.CAMERA)
                networkAllowed = networkGranted()
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    // Do not immediately reclaim the same seat if the QR is still in view after leaving.
    var armed by remember(connection) { mutableStateOf(connection == RaceConnection()) }
    val scanningEnabled by rememberUpdatedState(armed && !busy && !manual && networkAllowed)
    val connect by rememberUpdatedState(onConnect)
    val previewView = remember { PreviewView(context).apply { implementationMode = PreviewView.ImplementationMode.COMPATIBLE; scaleType = PreviewView.ScaleType.FILL_CENTER } }
    val scanLock = remember { AtomicBoolean(false) }
    LaunchedEffect(armed) { if (armed) scanLock.set(false) }
    LaunchedEffect(Unit) { if (!permission) permissionLauncher.launch(Manifest.permission.CAMERA) }
    DisposableEffect(permission, lifecycleOwner) {
        cameraError = null
        val disposed = AtomicBoolean(false)
        val executor = Executors.newSingleThreadExecutor()
        val scanner = BarcodeScanning.getClient(BarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build())
        val preview = Preview.Builder().build().also { it.setSurfaceProvider(previewView.surfaceProvider) }
        val analysis = ImageAnalysis.Builder().setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build()
        var provider: ProcessCameraProvider? = null
        if (permission) {
            analysis.setAnalyzer(executor) { proxy ->
                val image = proxy.image
                if (disposed.get() || !scanningEnabled || scanLock.get() || image == null) {
                    proxy.close()
                } else {
                    val input = InputImage.fromMediaImage(image, proxy.imageInfo.rotationDegrees)
                    scanner.process(input).addOnSuccessListener { results ->
                        if (!disposed.get() && scanningEnabled && !scanLock.get()) {
                            val raw = results.firstNotNullOfOrNull { it.rawValue }
                            if (raw != null) {
                                try {
                                    val address = RaceWebSocketClient.normalizeAddress(raw)
                                    if (scanLock.compareAndSet(false, true)) { armed = false; scanError = null; connect(address) }
                                } catch (_: IllegalArgumentException) { scanError = "请扫描赛车网页中的配对二维码" }
                            }
                        }
                    }.addOnCompleteListener { proxy.close() }
                }
            }
            val future = ProcessCameraProvider.getInstance(context)
            future.addListener({
                if (!disposed.get()) {
                    try {
                        provider = future.get()
                        provider?.bindToLifecycle(lifecycleOwner, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis)
                    } catch (_: Exception) { cameraError = "相机无法启动，可手动输入电脑地址连接" }
                }
            }, ContextCompat.getMainExecutor(context))
        }
        onDispose {
            disposed.set(true)
            analysis.clearAnalyzer()
            provider?.unbind(preview, analysis)
            scanner.close()
            executor.shutdown()
        }
    }
    Box(Modifier.fillMaxSize().background(Color(0xFF090D13))) {
        if (permission) AndroidView(factory = { previewView }, modifier = Modifier.fillMaxSize())
        Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .28f)))
        Row(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.displayCutout)) {
            Box(Modifier.weight(1f).fillMaxHeight(), contentAlignment = Alignment.Center) {
                Canvas(Modifier.fillMaxSize().padding(40.dp)) {
                    val side = minOf(size.height, size.width * .7f)
                    drawRoundRect(Color(0xFF56EDA0), Offset((size.width - side) / 2, (size.height - side) / 2), Size(side, side), CornerRadius(20f), style = Stroke(3.dp.toPx()))
                }
                if (!permission || cameraError != null) Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(36.dp)) {
                    Text(cameraError ?: "允许相机权限即可离线扫码", color = Color.White)
                    if (!permission) TextButton(onClick = { permissionLauncher.launch(Manifest.permission.CAMERA) }) { Text("允许使用相机", color = Color(0xFF56EDA0)) }
                }
            }
            Column(Modifier.widthIn(max = 310.dp).fillMaxHeight().background(Color(0xF20D141D)).verticalScroll(rememberScrollState()).padding(24.dp),
                verticalArrangement = Arrangement.Center) {
                Text("手机体感方向盘", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 25.sp)
                Spacer(Modifier.height(12.dp))
                Text("横握手机，扫描电脑上的单人或双人二维码。", color = Color(0xFFCCDAE7), fontSize = 15.sp)
                Spacer(Modifier.height(12.dp))
                Text("左手刹车 / 倒车\n右手油门 · 转动手机转向", color = Color(0xFFACBDCE), fontSize = 13.sp)
                Spacer(Modifier.height(20.dp))
                Text(scanError ?: if (armed) "扫描电脑网页二维码" else connection.message, color = if (connection.state == ConnectionState.Error && !armed) Color(0xFFFFA1AB) else Color(0xFF56EDA0), fontSize = 14.sp)
                if (busy) { Spacer(Modifier.height(12.dp)); LinearProgressIndicator(modifier = Modifier.fillMaxWidth(), color = Color(0xFF56EDA0)) }
                Spacer(Modifier.height(14.dp))
                if (networkAllowed && !busy && !armed && permission && cameraError == null)
                    Button(onClick = { armed = true }, modifier = Modifier.fillMaxWidth()) { Text("重新扫码") }
                if (!networkAllowed && Build.VERSION.SDK_INT >= 37) {
                    Text("请允许访问本地网络以连接电脑", color = Color(0xFFFFA1AB), fontSize = 14.sp)
                    OutlinedButton(onClick = { requestNetwork.launch(Manifest.permission.ACCESS_LOCAL_NETWORK) },
                        modifier = Modifier.fillMaxWidth()) { Text("允许本地网络", color = Color.White) }
                } else OutlinedButton(onClick = { manual = true }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { Text("手动输入地址", color = Color.White) }
                if (busy) TextButton(onClick = onCancel, modifier = Modifier.fillMaxWidth()) { Text("取消连接", color = Color(0xFFFFA1AB)) }
                Text("手机和电脑需连接同一 Wi-Fi", color = Color(0xFFACBDCE), fontSize = 11.sp, modifier = Modifier.padding(top = 10.dp))
            }
        }
    }
    if (manual) AddressDialog(onDismiss = { manual = false }, onConnect = { manual = false; scanError = null; armed = false; onConnect(it) })
}

@Composable
private fun AddressDialog(onDismiss: () -> Unit, onConnect: (String) -> Unit) {
    var address by remember { mutableStateOf("") }
    var error by remember { mutableStateOf<String?>(null) }
    AlertDialog(onDismissRequest = onDismiss, containerColor = Color(0xFF131E2B),
        title = { Text("连接电脑", color = Color.White) },
        text = { Column {
            Text("输入电脑 IP:端口，或粘贴完整二维码 ws:// 地址。", color = Color(0xFFCCDAE7))
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(value = address, onValueChange = { address = it; error = null }, singleLine = true,
                label = { Text("电脑地址") }, placeholder = { Text("192.168.1.2:3000") }, isError = error != null,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                supportingText = { Text(error ?: "手动地址自动匹配当前网页房间") })
        } },
        confirmButton = { TextButton(onClick = {
            try { onConnect(RaceWebSocketClient.normalizeAddress(address)) }
            catch (_: IllegalArgumentException) { error = "地址无效，请检查 IP、端口和 ws:// 协议" }
        }) { Text("连接") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("取消") } })
}
