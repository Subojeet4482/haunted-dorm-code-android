import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/services.dart' show rootBundle;

class AssetHelper {
  static String mimeFor(String path) {
    final lower = path.toLowerCase();
    if (lower.endsWith('.html')) return 'text/html; charset=utf-8';
    if (lower.endsWith('.js')) return 'application/javascript; charset=utf-8';
    if (lower.endsWith('.css')) return 'text/css; charset=utf-8';
    if (lower.endsWith('.json') || lower.endsWith('.scene')) {
      return 'application/json; charset=utf-8';
    }
    if (lower.endsWith('.webmanifest')) {
      return 'application/manifest+json; charset=utf-8';
    }
    if (lower.endsWith('.png')) return 'image/png';
    if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
    if (lower.endsWith('.webp')) return 'image/webp';
    if (lower.endsWith('.svg')) return 'image/svg+xml';
    if (lower.endsWith('.mp3')) return 'audio/mpeg';
    if (lower.endsWith('.wav')) return 'audio/wav';
    if (lower.endsWith('.ogg')) return 'audio/ogg';
    if (lower.endsWith('.sk') || lower.endsWith('.atlas') || lower.endsWith('.fnt')) {
      return 'application/octet-stream';
    }
    return 'application/octet-stream';
  }

  static Future<void> serveAsset(HttpRequest req) async {
    var relPath = Uri.decodeComponent(req.uri.path);
    if (relPath == '/' || relPath.isEmpty) {
      relPath = '/h5games/game/haunted-dorm/index.html';
    } else if (relPath.endsWith('/')) {
      relPath = '${relPath}index.html';
    }
    if (relPath.contains('..')) {
      req.response.statusCode = HttpStatus.forbidden;
      await req.response.close();
      return;
    }
    final assetKey = 'assets/game$relPath';
    try {
      final data = await rootBundle.load(assetKey);
      final bytes = data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
      req.response.statusCode = HttpStatus.ok;
      req.response.headers.set('Content-Type', mimeFor(assetKey));
      req.response.headers.set('Cache-Control', 'no-cache');
      req.response.headers.set('Access-Control-Allow-Origin', '*');
      req.response.add(bytes);
      await req.response.close();
    } catch (_) {
      req.response.statusCode = HttpStatus.notFound;
      req.response.write('Not Found: $relPath');
      await req.response.close();
    }
  }
}

class LocalAssetServer {
  HttpServer? _server;
  int get port => _server?.port ?? 0;

  Future<int> start() async {
    if (_server != null) return _server!.port;
    _server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    _server!.listen((HttpRequest req) {
      AssetHelper.serveAsset(req);
    });
    return _server!.port;
  }

  Future<void> stop() async {
    await _server?.close(force: true);
    _server = null;
  }
}

class LanHostRelay {
  HttpServer? _server;
  final Map<String, WebSocket> _peers = {};
  int _nextId = 1;
  void Function(Map<String, dynamic> event)? onEvent;

  Future<int> start(int port) async {
    await stop();
    try {
      _server = await HttpServer.bind(InternetAddress.anyIPv4, port, shared: true);
    } catch (_) {
      _server = await HttpServer.bind(InternetAddress.anyIPv4, 0);
    }
    _server!.listen((HttpRequest req) async {
      if (req.uri.path == '/ws' && WebSocketTransformer.isUpgradeRequest(req)) {
        try {
          final ws = await WebSocketTransformer.upgrade(req);
          final peerId = 'lan_${_nextId++}';
          _peers[peerId] = ws;
          onEvent?.call({'type': 'lan_peer_joined', 'peerId': peerId});
          ws.listen(
            (dynamic data) {
              if (data is String) {
                onEvent?.call({'type': 'lan_msg', 'peerId': peerId, 'data': data});
              }
            },
            onDone: () {
              _peers.remove(peerId);
              onEvent?.call({'type': 'lan_peer_left', 'peerId': peerId});
            },
            onError: (_) {
              _peers.remove(peerId);
              onEvent?.call({'type': 'lan_peer_left', 'peerId': peerId});
            },
            cancelOnError: true,
          );
        } catch (_) {}
      } else {
        await AssetHelper.serveAsset(req);
      }
    });
    return _server!.port;
  }

  void sendTo(String peerId, String data) {
    final ws = _peers[peerId];
    if (ws != null && ws.readyState == WebSocket.open) {
      try {
        ws.add(data);
      } catch (_) {}
    }
  }

  void broadcast(String data) {
    for (final ws in _peers.values.toList()) {
      if (ws.readyState == WebSocket.open) {
        try {
          ws.add(data);
        } catch (_) {}
      }
    }
  }

  Future<void> stop() async {
    for (final ws in _peers.values.toList()) {
      try {
        await ws.close();
      } catch (_) {}
    }
    _peers.clear();
    await _server?.close(force: true);
    _server = null;
  }

  static Future<String> detectLocalIp() async {
    try {
      final ifaces = await NetworkInterface.list(
        type: InternetAddressType.IPv4,
        includeLoopback: false,
      );
      String? fallback;
      for (final iface in ifaces) {
        for (final addr in iface.addresses) {
          final ip = addr.address;
          if (ip.startsWith('192.168.43.') || ip.startsWith('192.168.49.')) {
            return ip;
          }
          if (ip.startsWith('192.168.') || ip.startsWith('10.') || ip.startsWith('172.')) {
            fallback ??= ip;
          }
        }
      }
      return fallback ?? '';
    } catch (_) {
      return '';
    }
  }
}
