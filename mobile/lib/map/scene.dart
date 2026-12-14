// What the map shows: each screen describes its scene (a line, stops, buses) and the map
// draws it. Same idea as the web site's useScene.

import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';

import '../models.dart';

class ScenePin {
  const ScenePin({required this.id, required this.name, required this.lat, required this.lng});
  final String id, name;
  final double lat, lng;
}

class SceneBus {
  const SceneBus({
    required this.id,
    required this.route,
    required this.lat,
    required this.lng,
    required this.heading,
    required this.phase,
  });
  final String id, route, phase;
  final double lat, lng, heading;
}

class Scene {
  const Scene({
    this.shape = const [],
    this.color,
    this.stops = const [],
    this.selectedStop,
    this.buses = const [],
    this.selectedBus,
    this.frame = const [],
    this.frameKey,
    this.onStop,
    this.onBus,
  });

  final List<LatLngPoint> shape;
  final Color? color;
  final List<ScenePin> stops;
  final String? selectedStop;
  final List<SceneBus> buses;
  final String? selectedBus;

  /// Points to bring into view, once per [frameKey].
  final List<LatLngPoint> frame;
  final String? frameKey;

  final void Function(String id)? onStop;
  final void Function(String id)? onBus;

  static const empty = Scene();
}

class SceneController extends ChangeNotifier {
  SceneController._();
  static final instance = SceneController._();

  Scene scene = Scene.empty;

  /// Height of the sheet over the map, so framing keeps things above it.
  double bottomInset = 0;

  void show(Scene next) {
    scene = next;
    notifyListeners();
  }

  /// Asks the map to centre on a point (the location button, a tapped bus).
  final focus = ValueNotifier<({LatLngPoint point, double zoom, int seq})?>(null);
  int _seq = 0;
  void focusOn(LatLngPoint point, {double zoom = 16}) => focus.value = (point: point, zoom: zoom, seq: ++_seq);
}
