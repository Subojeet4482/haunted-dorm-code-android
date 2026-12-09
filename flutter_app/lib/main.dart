import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';
import 'local_server.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await SystemChrome.setPreferredOrientations([
    DeviceOrientation.portraitUp,
  ]);
  await SystemChrome.setEnabledSystemUIMode(SystemUiMode.immersiveSticky);
  runApp(const HauntedDormApp());
}

class HauntedDormApp extends StatelessWidget {
  const HauntedDormApp({super.key});

  @override
  Widget build(BuildContext context) {
    return const MaterialApp(
      title: 'Haunted Dorm',
      debugShowCheckedModeBanner: false,
      home: GameScreen(),
    );
  }
}

class GameScreen extends StatefulWidget {
  const GameScreen({super.key});

  @override
  State<GameScreen> createState() => _GameScreenState();
}

class _GameScreenState extends State<GameScreen> {
  static const MethodChannel _method = MethodChannel('com.haunteddorm/native');
  static const EventChannel _btEvents = EventChannel('com.haunteddorm/bt_events');

  final LocalAssetServer _assetServer = LocalAssetServer();
  final LanHostRelay _lanHost = LanHostRelay();

  WebViewController? _controller;
  StreamSubscription? _btSub;
  bool _ready = false;

  static const String _bridgeInitJs = r'''
(function() {
  if (window.HauntedBridge) return;
  function post(cmd, payload) {
    try {
      if (window.HDNative && window.HDNative.postMessage) {
        window.HDNative.postMessage(JSON.stringify({ cmd: cmd, payload: payload || {} }));
      }
    } catch (e) {}
  }
  window.HauntedBridge = {
    isNative: true,
    exportSave: function(fileName, content) { post('exportSave', { fileName: fileName, content: content }); },
    importSave: function() { post('importSave', {}); },
    startLanHost: function(port) { post('startLanHost', { port: port || 3000 }); },
    stopLanHost: function() { post('stopLanHost', {}); },
    lanSendTo: function(peerId, data) { post('lanSendTo', { peerId: peerId, data: data }); },
    lanBroadcast: function(data) { post('lanBroadcast', { data: data }); },
    btStartHost: function() { post('btStartHost', {}); },
    btStopHost: function() { post('btStopHost', {}); },
    btListDevices: function() { post('btListDevices', {}); },
    btConnect: function(address) { post('btConnect', { address: address }); },
    btDisconnect: function() { post('btDisconnect', {}); },
    btSend: function(peerId, data) { post('btSend', { peerId: peerId, data: data }); },
    btBroadcast: function(data) { post('btBroadcast', { data: data }); }
  };
})();
''';

  @override
  void initState() {
    super.initState();
    _lanHost.onEvent = _dispatchToWeb;
    _btSub = _btEvents.receiveBroadcastStream().listen((dynamic event) {
      if (event is Map) {
        _dispatchToWeb(Map<String, dynamic>.from(event));
      } else if (event is String) {
        try {
          final parsed = jsonDecode(event);
          if (parsed is Map) _dispatchToWeb(Map<String, dynamic>.from(parsed));
        } catch (_) {}
      }
    }, onError: (_) {});
    _boot();
  }

  Future<void> _boot() async {
    final port = await _assetServer.start();
    final url = 'http://127.0.0.1:$port/h5games/game/haunted-dorm/index.html';

    late final PlatformWebViewControllerCreationParams params;
    params = const PlatformWebViewControllerCreationParams();

    final controller = WebViewController.fromPlatformCreationParams(params);
    await controller.setJavaScriptMode(JavaScriptMode.unrestricted);
    await controller.setBackgroundColor(const Color(0xFF12080A));
    await controller.addJavaScriptChannel(
      'HDNative',
      onMessageReceived: (JavaScriptMessage msg) {
        _handleJsCommand(msg.message);
      },
    );
    await controller.setNavigationDelegate(
      NavigationDelegate(
        onPageStarted: (_) {
          controller.runJavaScript(_bridgeInitJs);
        },
        onPageFinished: (_) {
          controller.runJavaScript(_bridgeInitJs);
        },
      ),
    );

    if (controller.platform is AndroidWebViewController) {
      final androidCtrl = controller.platform as AndroidWebViewController;
      await androidCtrl.setMediaPlaybackRequiresUserGesture(false);
    }

    await controller.loadRequest(Uri.parse(url));
    if (!mounted) return;
    setState(() {
      _controller = controller;
      _ready = true;
    });
  }

  void _dispatchToWeb(Map<String, dynamic> event) {
    final ctrl = _controller;
    if (ctrl == null) return;
    final jsonStr = jsonEncode(event);
    ctrl.runJavaScript('window.__HD_NATIVE_EVENT && window.__HD_NATIVE_EVENT($jsonStr);');
  }

  Future<void> _handleJsCommand(String raw) async {
    Map<String, dynamic> msg;
    try {
      msg = Map<String, dynamic>.from(jsonDecode(raw) as Map);
    } catch (_) {
      return;
    }
    final cmd = msg['cmd'] as String? ?? '';
    final payload = Map<String, dynamic>.from((msg['payload'] as Map?) ?? {});

    switch (cmd) {
      case 'exportSave':
        try {
          final res = await _method.invokeMethod('exportSave', {
            'fileName': payload['fileName'] ?? 'haunted-dorm-save.json',
            'content': payload['content'] ?? '{}',
          });
          if (res is Map) _dispatchToWeb(Map<String, dynamic>.from(res));
        } catch (e) {
          _dispatchToWeb({'type': 'save_exported', 'ok': false, 'error': e.toString()});
        }
        break;
      case 'importSave':
        try {
          final res = await _method.invokeMethod('importSave');
          if (res is Map) _dispatchToWeb(Map<String, dynamic>.from(res));
        } catch (e) {
          _dispatchToWeb({'type': 'save_imported', 'ok': false, 'error': e.toString()});
        }
        break;
      case 'startLanHost':
        final reqPort = (payload['port'] as num?)?.toInt() ?? 3000;
        final boundPort = await _lanHost.start(reqPort);
        String ip = '';
        try {
          ip = (await _method.invokeMethod<String>('getLocalIp')) ?? '';
        } catch (_) {}
        if (ip.isEmpty) ip = await LanHostRelay.detectLocalIp();
        _dispatchToWeb({'type': 'lan_host_started', 'ip': ip, 'port': boundPort});
        break;
      case 'stopLanHost':
        await _lanHost.stop();
        break;
      case 'lanSendTo':
        _lanHost.sendTo('${payload['peerId'] ?? ''}', '${payload['data'] ?? ''}');
        break;
      case 'lanBroadcast':
        _lanHost.broadcast('${payload['data'] ?? ''}');
        break;
      case 'btStartHost':
        await _method.invokeMethod('btStartHost');
        break;
      case 'btStopHost':
        await _method.invokeMethod('btStopHost');
        break;
      case 'btListDevices':
        await _method.invokeMethod('btListDevices');
        break;
      case 'btConnect':
        await _method.invokeMethod('btConnect', {'address': payload['address'] ?? ''});
        break;
      case 'btDisconnect':
        await _method.invokeMethod('btDisconnect');
        break;
      case 'btSend':
        await _method.invokeMethod('btSend', {
          'peerId': payload['peerId'] ?? 'host',
          'data': payload['data'] ?? '',
        });
        break;
      case 'btBroadcast':
        await _method.invokeMethod('btBroadcast', {'data': payload['data'] ?? ''});
        break;
    }
  }

  @override
  void dispose() {
    _btSub?.cancel();
    _lanHost.stop();
    _assetServer.stop();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: const Color(0xFF12080A),
      body: SafeArea(
        top: false,
        bottom: false,
        child: _ready && _controller != null
            ? WebViewWidget(controller: _controller!)
            : const Center(
                child: CircularProgressIndicator(color: Color(0xFFC92A32)),
              ),
      ),
    );
  }
}
