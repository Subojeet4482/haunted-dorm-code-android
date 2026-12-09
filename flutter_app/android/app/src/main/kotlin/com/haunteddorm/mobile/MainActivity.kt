package com.haunteddorm.mobile

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothServerSocket
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.OpenableColumns
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

class MainActivity : FlutterActivity() {
    companion object {
        private const val METHOD_CHANNEL = "com.haunteddorm/native"
        private const val BT_EVENT_CHANNEL = "com.haunteddorm/bt_events"
        private const val REQ_EXPORT_SAVE = 4101
        private const val REQ_IMPORT_SAVE = 4102
        private const val REQ_BT_PERMS = 4103
        private val HD_UUID: UUID = UUID.fromString("8f68bb46-14e8-4298-b6ba-384dda680cda")
    }

    private val mainHandler = Handler(Looper.getMainLooper())
    private val ioExec = Executors.newCachedThreadPool()

    private var eventSink: EventChannel.EventSink? = null
    private var pendingResult: MethodChannel.Result? = null
    private var pendingExportContent: String? = null
    private var pendingBtAction: (() -> Unit)? = null

    private var serverSocket: BluetoothServerSocket? = null
    private val hostPeers = ConcurrentHashMap<String, BtSession>()
    private val peerCounter = AtomicInteger(1)
    private var clientSession: BtSession? = null

    inner class BtSession(val peerId: String, val socket: BluetoothSocket) {
        private val writeLock = Any()
        @Volatile var alive = true

        fun startReading(isHostSide: Boolean) {
            ioExec.execute {
                try {
                    val reader = BufferedReader(InputStreamReader(socket.inputStream, Charsets.UTF_8))
                    while (alive) {
                        val line = reader.readLine() ?: break
                        if (line.isNotEmpty()) {
                            emitBtEvent(mapOf(
                                "type" to "bt_msg",
                                "peerId" to peerId,
                                "data" to line
                            ))
                        }
                    }
                } catch (_: Exception) {
                } finally {
                    close()
                    if (isHostSide) {
                        hostPeers.remove(peerId)
                        emitBtEvent(mapOf("type" to "bt_peer_left", "peerId" to peerId))
                    } else {
                        if (clientSession === this) clientSession = null
                        emitBtEvent(mapOf("type" to "bt_client_disconnected"))
                    }
                }
            }
        }

        fun sendLine(msg: String) {
            if (!alive) return
            ioExec.execute {
                synchronized(writeLock) {
                    try {
                        val out = socket.outputStream
                        out.write((msg + "\n").toByteArray(Charsets.UTF_8))
                        out.flush()
                    } catch (_: Exception) {
                        close()
                    }
                }
            }
        }

        fun close() {
            alive = false
            try { socket.close() } catch (_: Exception) {}
        }
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        EventChannel(flutterEngine.dartExecutor.binaryMessenger, BT_EVENT_CHANNEL)
            .setStreamHandler(object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    eventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    eventSink = null
                }
            })

        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, METHOD_CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "exportSave" -> {
                        val fileName = call.argument<String>("fileName") ?: "haunted-dorm-save.json"
                        val content = call.argument<String>("content") ?: "{}"
                        pendingResult = result
                        pendingExportContent = content
                        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "application/json"
                            putExtra(Intent.EXTRA_TITLE, fileName)
                        }
                        startActivityForResult(intent, REQ_EXPORT_SAVE)
                    }
                    "importSave" -> {
                        pendingResult = result
                        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                            addCategory(Intent.CATEGORY_OPENABLE)
                            type = "*/*"
                            putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/json", "text/plain"))
                        }
                        startActivityForResult(intent, REQ_IMPORT_SAVE)
                    }
                    "getLocalIp" -> result.success(findLocalIpv4())
                    "btListDevices" -> {
                        ensureBtPermissions {
                            listPairedDevices()
                        }
                        result.success(null)
                    }
                    "btStartHost" -> {
                        ensureBtPermissions {
                            startBtHost()
                        }
                        result.success(null)
                    }
                    "btStopHost" -> {
                        stopBtHost()
                        result.success(null)
                    }
                    "btConnect" -> {
                        val addr = call.argument<String>("address") ?: ""
                        ensureBtPermissions {
                            connectBtClient(addr)
                        }
                        result.success(null)
                    }
                    "btDisconnect" -> {
                        clientSession?.close()
                        clientSession = null
                        result.success(null)
                    }
                    "btSend" -> {
                        val peerId = call.argument<String>("peerId") ?: "host"
                        val data = call.argument<String>("data") ?: ""
                        if (peerId == "host") {
                            clientSession?.sendLine(data)
                        } else {
                            hostPeers[peerId]?.sendLine(data)
                        }
                        result.success(null)
                    }
                    "btBroadcast" -> {
                        val data = call.argument<String>("data") ?: ""
                        hostPeers.values.forEach { it.sendLine(data) }
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    private fun emitBtEvent(payload: Map<String, Any?>) {
        mainHandler.post {
            eventSink?.success(payload)
        }
    }

    private fun bluetoothAdapter(): BluetoothAdapter? {
        val mgr = getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        return mgr?.adapter
    }

    private fun requiredBtPermissions(): Array<String> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(
                Manifest.permission.BLUETOOTH_CONNECT,
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_ADVERTISE
            )
        } else {
            arrayOf(
                Manifest.permission.BLUETOOTH,
                Manifest.permission.BLUETOOTH_ADMIN,
                Manifest.permission.ACCESS_FINE_LOCATION
            )
        }
    }

    private fun ensureBtPermissions(onGranted: () -> Unit) {
        val missing = requiredBtPermissions().filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) {
            onGranted()
        } else {
            pendingBtAction = onGranted
            ActivityCompat.requestPermissions(this, missing.toTypedArray(), REQ_BT_PERMS)
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_BT_PERMS) {
            val action = pendingBtAction
            pendingBtAction = null
            if (grantResults.isNotEmpty() && grantResults.all { it == PackageManager.PERMISSION_GRANTED }) {
                action?.invoke()
            } else {
                emitBtEvent(mapOf("type" to "bt_error", "message" to "Bluetooth permission denied"))
            }
        }
    }

    @SuppressLint("MissingPermission")
    private fun listPairedDevices() {
        val adapter = bluetoothAdapter()
        if (adapter == null || !adapter.isEnabled) {
            emitBtEvent(mapOf("type" to "bt_error", "message" to "Turn ON Bluetooth first"))
            return
        }
        val list = adapter.bondedDevices?.map { dev: BluetoothDevice ->
            mapOf("name" to (dev.name ?: "Android Device"), "address" to dev.address)
        } ?: emptyList()
        emitBtEvent(mapOf("type" to "bt_devices", "devices" to list))
    }

    @SuppressLint("MissingPermission")
    private fun startBtHost() {
        stopBtHost()
        val adapter = bluetoothAdapter()
        if (adapter == null || !adapter.isEnabled) {
            emitBtEvent(mapOf("type" to "bt_error", "message" to "Turn ON Bluetooth first"))
            return
        }
        ioExec.execute {
            try {
                val srv = adapter.listenUsingRfcommWithServiceRecord("HauntedDormBT", HD_UUID)
                serverSocket = srv
                emitBtEvent(mapOf("type" to "bt_host_started"))
                while (serverSocket === srv) {
                    val sock = try { srv.accept() } catch (_: Exception) { break }
                    if (sock != null) {
                        val pid = "bt_${peerCounter.getAndIncrement()}"
                        val sess = BtSession(pid, sock)
                        hostPeers[pid] = sess
                        sess.startReading(true)
                        emitBtEvent(mapOf("type" to "bt_peer_joined", "peerId" to pid))
                    }
                }
            } catch (e: Exception) {
                emitBtEvent(mapOf("type" to "bt_error", "message" to "Bluetooth Host failed: ${e.message}"))
            }
        }
    }

    private fun stopBtHost() {
        try { serverSocket?.close() } catch (_: Exception) {}
        serverSocket = null
        hostPeers.values.forEach { it.close() }
        hostPeers.clear()
    }

    @SuppressLint("MissingPermission")
    private fun connectBtClient(address: String) {
        clientSession?.close()
        clientSession = null
        val adapter = bluetoothAdapter()
        if (adapter == null || !adapter.isEnabled) {
            emitBtEvent(mapOf("type" to "bt_error", "message" to "Turn ON Bluetooth first"))
            return
        }
        ioExec.execute {
            try {
                try { adapter.cancelDiscovery() } catch (_: Exception) {}
                val device = adapter.getRemoteDevice(address)
                val sock = device.createRfcommSocketToServiceRecord(HD_UUID)
                sock.connect()
                val sess = BtSession("host", sock)
                clientSession = sess
                sess.startReading(false)
                emitBtEvent(mapOf("type" to "bt_client_connected"))
            } catch (e: Exception) {
                emitBtEvent(mapOf("type" to "bt_error", "message" to "Could not connect to Host via Bluetooth: ${e.message}"))
            }
        }
    }

    private fun findLocalIpv4(): String {
        try {
            var fallback = ""
            val ifaces = NetworkInterface.getNetworkInterfaces()
            while (ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (!addr.isLoopbackAddress && addr is Inet4Address) {
                        val ip = addr.hostAddress ?: continue
                        if (ip.startsWith("192.168.43.") || ip.startsWith("192.168.49.")) return ip
                        if (fallback.isEmpty() && (ip.startsWith("192.168.") || ip.startsWith("10.") || ip.startsWith("172."))) {
                            fallback = ip
                        }
                    }
                }
            }
            return fallback
        } catch (_: Exception) {
            return ""
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_EXPORT_SAVE) {
            val res = pendingResult
            val content = pendingExportContent
            pendingResult = null
            pendingExportContent = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null || content == null) {
                res?.success(mapOf("type" to "save_exported", "ok" to false))
                return
            }
            try {
                contentResolver.openOutputStream(uri)?.use { os ->
                    os.write(content.toByteArray(Charsets.UTF_8))
                }
                var displayName = "haunted-dorm-save.json"
                contentResolver.query(uri, null, null, null, null)?.use { c ->
                    val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    if (idx >= 0 && c.moveToFirst()) displayName = c.getString(idx) ?: displayName
                }
                res?.success(mapOf("type" to "save_exported", "ok" to true, "name" to displayName))
            } catch (e: Exception) {
                res?.success(mapOf("type" to "save_exported", "ok" to false, "error" to e.message))
            }
        } else if (requestCode == REQ_IMPORT_SAVE) {
            val res = pendingResult
            pendingResult = null
            val uri = data?.data
            if (resultCode != Activity.RESULT_OK || uri == null) {
                res?.success(mapOf("type" to "save_imported", "ok" to false))
                return
            }
            try {
                val text = contentResolver.openInputStream(uri)?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                res?.success(mapOf("type" to "save_imported", "ok" to true, "content" to text))
            } catch (e: Exception) {
                res?.success(mapOf("type" to "save_imported", "ok" to false, "error" to "Read failed: ${e.message}"))
            }
        }
    }

    override fun onDestroy() {
        stopBtHost()
        clientSession?.close()
        clientSession = null
        ioExec.shutdownNow()
        super.onDestroy()
    }
}
