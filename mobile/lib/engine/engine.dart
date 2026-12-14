// The app's engine: the same TypeScript engine as the web site (src/engine/core.ts in the
// repository root), run in a hidden WebView. Build it with `npm run engine` there; it lands
// in assets/engine/engine.js.
//
// The page's base URL is the published site, so the engine's data/ files (line list,
// shapes, stops, timetables) come from there, and Kentkart sees an https origin it accepts.
// Requests are the web site's /api/* paths; answers are the same JSON.

import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_inappwebview/flutter_inappwebview.dart';

const siteUrl = 'https://tnc4y.github.io/adanabus_web/';

class EngineError implements Exception {
  EngineError(this.message, [this.status = 500]);
  final String message;
  final int status;
  @override
  String toString() => message;
}

class Engine {
  Engine._();
  static final Engine instance = Engine._();

  HeadlessInAppWebView? _view;
  Completer<InAppWebViewController>? _ready;

  Future<InAppWebViewController> _start() {
    final ready = _ready;
    if (ready != null) return ready.future;
    final done = Completer<InAppWebViewController>();
    _ready = done;
    void fail(Object error) {
      if (done.isCompleted) return;
      _reset();
      done.completeError(error is EngineError ? error : EngineError('Motor başlatılamadı: $error'));
    }

    () async {
      try {
        final script = await rootBundle.loadString('assets/engine/engine.js');
        final html = '<!doctype html><html><head><meta charset="utf-8"></head><body>'
            '<script>$script</script></body></html>';
        final view = HeadlessInAppWebView(
          initialData: InAppWebViewInitialData(data: html, baseUrl: WebUri(siteUrl)),
          initialSettings: InAppWebViewSettings(isInspectable: kDebugMode, javaScriptEnabled: true),
          onLoadStop: (controller, _) async {
            if (done.isCompleted) return;
            try {
              await controller.callAsyncJavaScript(
                functionBody: 'return await window.adanabus.start(url);',
                arguments: {'url': '${siteUrl}data/'},
              );
              done.complete(controller);
            } catch (e) {
              fail(e);
            }
          },
          onReceivedError: (controller, request, error) {
            if (request.isForMainFrame == true) fail(EngineError('Motor yüklenemedi: ${error.description}'));
          },
          // The WebView process can be killed under memory pressure: start again next time.
          onWebContentProcessDidTerminate: (_) => _reset(),
        );
        _view = view;
        await view.run();
      } catch (e) {
        fail(e);
      }
    }();
    return done.future;
  }

  void _reset() {
    _view?.dispose();
    _view = null;
    _ready = null;
  }

  /// Starts the engine early, so the first screen does not wait for it.
  void warmUp() => _start().ignore();

  /// Asks the engine for an /api/* path and returns the decoded JSON body.
  Future<dynamic> request(String path) async {
    final controller = await _start();
    final result = await controller.callAsyncJavaScript(
      functionBody: 'return await window.adanabus.request(path);',
      arguments: {'path': path},
    );
    if (result == null || result.error != null || result.value is! String) {
      throw EngineError(result?.error ?? 'Motor yanıt vermedi');
    }
    final reply = jsonDecode(result.value as String) as Map<String, dynamic>;
    final status = (reply['status'] as num).toInt();
    final body = reply['body'];
    if (status >= 400) {
      final message = body is Map && body['error'] is String ? body['error'] as String : 'Hata ($status)';
      throw EngineError(message, status);
    }
    return body;
  }

  /// Pauses the engine's polling while the app is in the background.
  Future<void> setVisible(bool visible) async {
    final ready = _ready;
    if (ready == null || !ready.isCompleted) return;
    final controller = await ready.future;
    await controller.callAsyncJavaScript(
      functionBody: 'window.adanabus.visible(v);',
      arguments: {'v': visible},
    );
  }
}
