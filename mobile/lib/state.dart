// App-wide state: whether the app is in front, the user's location, favourites, and a
// small poller that refreshes a screen's data like the web site's usePolling.

import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'engine/engine.dart';
import 'models.dart';

/// False while the app is in the background: nothing polls then.
final appVisible = ValueNotifier<bool>(true);

/// Loads [load] now and every [interval] (once when null), keeping the last good data.
class Poller<T> extends ChangeNotifier {
  Poller(this.load, {this.interval}) {
    _run();
    appVisible.addListener(_onVisible);
  }

  final Future<T> Function() load;
  final Duration? interval;

  T? data;
  String? error;
  int updatedAt = 0;
  bool _busy = false;
  bool _disposed = false;
  Timer? _timer;

  void _onVisible() {
    if (appVisible.value && interval != null) refresh();
  }

  Future<void> _run() async {
    if (_disposed || _busy) return;
    _timer?.cancel();
    if (!appVisible.value) return;
    _busy = true;
    try {
      data = await load();
      error = null;
      updatedAt = DateTime.now().millisecondsSinceEpoch;
    } catch (e) {
      error = e is EngineError ? e.message : 'Bağlantı hatası';
    } finally {
      _busy = false;
    }
    if (_disposed) return;
    notifyListeners();
    final every = interval;
    if (every != null) _timer = Timer(every, _run);
  }

  Future<void> refresh() => _run();

  @override
  void dispose() {
    _disposed = true;
    _timer?.cancel();
    appVisible.removeListener(_onVisible);
    super.dispose();
  }
}

enum GeoStatus { idle, asking, on, denied, off }

/// The user's position, once they agree to share it.
class Location extends ChangeNotifier {
  Location._();
  static final instance = Location._();

  GeoStatus status = GeoStatus.idle;
  LatLngPoint? position;
  StreamSubscription<Position>? _watch;

  Future<void> start() async {
    if (status == GeoStatus.on || status == GeoStatus.asking) return;
    status = GeoStatus.asking;
    notifyListeners();
    try {
      if (!await Geolocator.isLocationServiceEnabled()) {
        status = GeoStatus.off;
        notifyListeners();
        return;
      }
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
      if (permission == LocationPermission.denied || permission == LocationPermission.deniedForever) {
        status = GeoStatus.denied;
        notifyListeners();
        return;
      }
      final here = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, timeLimit: Duration(seconds: 15)),
      );
      _set(here);
      _watch = Geolocator.getPositionStream(
        locationSettings: const LocationSettings(accuracy: LocationAccuracy.high, distanceFilter: 20),
      ).listen(_set, onError: (_) {});
    } catch (_) {
      status = GeoStatus.off;
      notifyListeners();
    }
  }

  /// Starts quietly when the user already gave permission earlier.
  Future<void> resume() async {
    final permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.always || permission == LocationPermission.whileInUse) await start();
  }

  void _set(Position p) {
    status = GeoStatus.on;
    position = LatLngPoint(p.latitude, p.longitude);
    notifyListeners();
  }

  @override
  void dispose() {
    _watch?.cancel();
    super.dispose();
  }
}

class FavStop {
  const FavStop({required this.id, required this.name, required this.lat, required this.lng});
  FavStop.fromJson(Json j)
      : id = j['id'].toString(),
        name = j['name'].toString(),
        lat = (j['lat'] as num).toDouble(),
        lng = (j['lng'] as num).toDouble();
  final String id, name;
  final double lat, lng;
  Json toJson() => {'id': id, 'name': name, 'lat': lat, 'lng': lng};
}

class FavLine {
  const FavLine({required this.code, required this.dir, required this.name});
  FavLine.fromJson(Json j)
      : code = j['code'].toString(),
        dir = j['dir'].toString(),
        name = j['name'].toString();
  final String code, dir, name;
  Json toJson() => {'code': code, 'dir': dir, 'name': name};
}

/// Saved stops and lines, on this phone. Same shape as the web site's.
class Favorites extends ChangeNotifier {
  Favorites._();
  static final instance = Favorites._();
  static const _key = 'adanabus:favorites:v1';

  List<FavStop> stops = [];
  List<FavLine> lines = [];

  Future<void> load() async {
    final prefs = await SharedPreferences.getInstance();
    final raw = prefs.getString(_key);
    if (raw == null) return;
    try {
      final j = jsonDecode(raw) as Json;
      stops = [for (final s in (j['stops'] as List?) ?? const []) FavStop.fromJson(s as Json)];
      lines = [for (final l in (j['lines'] as List?) ?? const []) FavLine.fromJson(l as Json)];
      notifyListeners();
    } catch (_) {
      // a broken entry: start empty
    }
  }

  Future<void> _save() async {
    notifyListeners();
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_key, jsonEncode({'stops': [for (final s in stops) s.toJson()], 'lines': [for (final l in lines) l.toJson()]}));
  }

  bool hasStop(String id) => stops.any((s) => s.id == id);
  bool hasLine(String code) => lines.any((l) => l.code == code);

  void toggleStop(FavStop stop) {
    stops = hasStop(stop.id) ? [for (final s in stops) if (s.id != stop.id) s] : [...stops, stop];
    _save();
  }

  void toggleLine(FavLine line) {
    lines = hasLine(line.code) ? [for (final l in lines) if (l.code != line.code) l] : [...lines, line];
    _save();
  }
}
