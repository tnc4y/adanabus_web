// The map behind the sheet: MapLibre with the same free OpenFreeMap styles as the web
// site. It draws the current scene (scene.dart): a line's shape, stops, buses, and you.

import 'dart:math' as math;
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/cupertino.dart';
import 'package:maplibre_gl/maplibre_gl.dart';

import '../models.dart';
import '../state.dart';
import '../theme.dart';
import 'scene.dart';

const adana = LatLngPoint(36.9914, 35.3308);

class TransitMap extends StatefulWidget {
  const TransitMap({super.key});

  @override
  State<TransitMap> createState() => _TransitMapState();
}

class _TransitMapState extends State<TransitMap> {
  final _scenes = SceneController.instance;
  final _location = Location.instance;
  MapLibreMapController? _map;
  bool _ready = false;
  bool? _dark;
  String? _framed;

  @override
  void initState() {
    super.initState();
    _scenes.addListener(_draw);
    _scenes.focus.addListener(_focus);
    _location.addListener(_drawMe);
  }

  @override
  void dispose() {
    _scenes.removeListener(_draw);
    _scenes.focus.removeListener(_focus);
    _location.removeListener(_drawMe);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final dark = Palette.of(context).dark;
    // A theme change loads a new style, which drops our layers until it is ready again.
    if (_dark != null && _dark != dark) _ready = false;
    _dark = dark;
    return MapLibreMap(
      key: const ValueKey('map'),
      styleString: mapStyle(dark),
      initialCameraPosition: const CameraPosition(target: LatLng(36.9914, 35.3308), zoom: 12.6),
      onMapCreated: (c) {
        _map = c;
        c.onFeatureTapped.add(_onTap);
      },
      onStyleLoadedCallback: _onStyle,
      compassEnabled: false,
      tiltGesturesEnabled: false,
      logoEnabled: false,
      attributionButtonPosition: AttributionButtonPosition.topLeft,
      attributionButtonMargins: const math.Point(8, 64),
    );
  }

  Future<void> _onStyle() async {
    final map = _map;
    if (map == null) return;
    final palette = Palette.of(context);
    final dark = palette.dark;
    try {
      await map.addImage('nose', await _noseImage(), true);
      const empty = {'type': 'FeatureCollection', 'features': <Object>[]};
      for (final id in ['shape', 'stops', 'buses', 'me']) {
        await map.addGeoJsonSource(id, empty);
      }
      final rim = dark ? '#e9edf5' : '#ffffff';
      await map.addLineLayer('shape', 'shape-casing', LineLayerProperties(
        lineColor: dark ? '#0b0d12' : '#ffffff', lineWidth: 9, lineJoin: 'round', lineCap: 'round', lineOpacity: 0.9,
      ), enableInteraction: false);
      await map.addLineLayer('shape', 'shape-line', const LineLayerProperties(
        lineColor: ['get', 'color'], lineWidth: 5, lineJoin: 'round', lineCap: 'round',
      ), enableInteraction: false);
      await map.addCircleLayer('stops', 'stops-dot', CircleLayerProperties(
        // Small dots when zoomed out, so a long line is not a string of beads.
        circleRadius: ['interpolate', ['linear'], ['zoom'], 11, ['case', ['get', 'selected'], 6, 1.8], 15, ['case', ['get', 'selected'], 8, 4.5]],
        circleColor: dark ? '#161921' : '#ffffff',
        circleStrokeColor: ['get', 'color'],
        circleStrokeWidth: ['interpolate', ['linear'], ['zoom'], 11, ['case', ['get', 'selected'], 3, 1.2], 15, ['case', ['get', 'selected'], 4, 2.5]],
      ), enableInteraction: false);
      // A wider, see-through circle so a small stop is easy to tap.
      await map.addCircleLayer('stops', 'stops-hit', const CircleLayerProperties(
        circleRadius: 16, circleColor: '#000000', circleOpacity: 0.01,
      ));
      await map.addSymbolLayer('buses', 'buses-nose', const SymbolLayerProperties(
        iconImage: 'nose',
        iconColor: ['get', 'color'],
        iconRotate: ['get', 'heading'],
        iconRotationAlignment: 'map',
        iconOffset: [0, -30],
        iconSize: 0.5,
        iconAllowOverlap: true,
        iconIgnorePlacement: true,
        iconOpacity: ['get', 'opacity'],
      ), enableInteraction: false);
      await map.addCircleLayer('buses', 'buses-disc', CircleLayerProperties(
        circleRadius: ['case', ['get', 'selected'], 16, 13],
        circleColor: ['get', 'color'],
        circleOpacity: ['get', 'opacity'],
        circleStrokeColor: rim,
        circleStrokeWidth: 2.5,
        circleStrokeOpacity: ['get', 'opacity'],
      ));
      await map.addSymbolLayer('buses', 'buses-label', const SymbolLayerProperties(
        textField: ['get', 'label'],
        textFont: ['Noto Sans Bold'],
        textSize: ['case', ['>', ['length', ['get', 'label']], 3], 8.5, 10.5],
        textColor: '#ffffff',
        textAllowOverlap: true,
        textIgnorePlacement: true,
        textOpacity: ['get', 'opacity'],
      ));
      await map.addCircleLayer('me', 'me-halo', const CircleLayerProperties(
        circleRadius: 17, circleColor: '#0a6cff', circleOpacity: 0.16,
      ), enableInteraction: false);
      await map.addCircleLayer('me', 'me-dot', CircleLayerProperties(
        circleRadius: 7, circleColor: hex(palette.accent), circleStrokeColor: '#ffffff', circleStrokeWidth: 3,
      ), enableInteraction: false);
      _ready = true;
      _framed = null;
      await _draw();
      await _drawMe();
    } catch (_) {
      // the style was replaced meanwhile; the next onStyle draws again
    }
  }

  void _onTap(math.Point<double> point, LatLng coordinates, String id, String layerId, Annotation? _) {
    final scene = _scenes.scene;
    if (layerId.startsWith('buses')) {
      scene.onBus?.call(id);
    } else if (layerId.startsWith('stops')) {
      scene.onStop?.call(id);
    }
  }

  Map<String, dynamic> _collection(List<Map<String, dynamic>> features) => {'type': 'FeatureCollection', 'features': features};

  Map<String, dynamic> _point(String id, double lat, double lng, Map<String, dynamic> props) => {
        'type': 'Feature',
        'id': id,
        'properties': props,
        'geometry': {'type': 'Point', 'coordinates': [lng, lat]},
      };

  Future<void> _draw() async {
    final map = _map;
    if (map == null || !_ready) return;
    final scene = _scenes.scene;
    final lineColor = scene.color == null ? '#0a6cff' : hex(scene.color!);
    try {
      await map.setGeoJsonSource('shape', _collection([
        if (scene.shape.length > 1)
          {
            'type': 'Feature',
            'properties': {'color': lineColor},
            'geometry': {'type': 'LineString', 'coordinates': [for (final p in scene.shape) [p.lng, p.lat]]},
          },
      ]));
      await map.setGeoJsonSource('stops', _collection([
        for (final s in scene.stops)
          _point(s.id, s.lat, s.lng, {'color': lineColor, 'selected': s.id == scene.selectedStop}),
      ]));
      await map.setGeoJsonSource('buses', _collection([
        for (final b in scene.buses)
          _point(b.id, b.lat, b.lng, {
            'color': hex(routeColor(b.route)),
            'label': b.route,
            'heading': b.heading,
            'selected': b.id == scene.selectedBus,
            'opacity': const {'leaving', 'lost', 'arrived'}.contains(b.phase) ? 0.5 : 1.0,
          }),
      ]));
      final key = scene.frameKey;
      if (key != null && key != _framed && scene.frame.isNotEmpty) {
        _framed = key;
        await _fit(scene.frame);
      }
    } catch (_) {
      // style changing: drawn again once it is ready
    }
  }

  Future<void> _drawMe() async {
    final map = _map;
    final me = _location.position;
    if (map == null || !_ready) return;
    try {
      await map.setGeoJsonSource('me', _collection([if (me != null) _point('me', me.lat, me.lng, const {})]));
    } catch (_) {}
  }

  Future<void> _fit(List<LatLngPoint> points) async {
    final map = _map;
    if (map == null) return;
    final padding = MediaQuery.paddingOf(context);
    final bottom = _scenes.bottomInset + 24;
    if (points.length == 1) {
      final p = points.first;
      await map.animateCamera(CameraUpdate.newLatLngZoom(LatLng(p.lat, p.lng), 16));
      return;
    }
    var s = points.first.lat, n = s, w = points.first.lng, e = w;
    for (final p in points) {
      s = math.min(s, p.lat);
      n = math.max(n, p.lat);
      w = math.min(w, p.lng);
      e = math.max(e, p.lng);
    }
    await map.animateCamera(CameraUpdate.newLatLngBounds(
      LatLngBounds(southwest: LatLng(s, w), northeast: LatLng(n, e)),
      left: 40,
      right: 40,
      top: padding.top + 40,
      bottom: bottom,
    ));
  }

  void _focus() {
    final f = _scenes.focus.value;
    final map = _map;
    if (f == null || map == null) return;
    map.animateCamera(CameraUpdate.newLatLngZoom(LatLng(f.point.lat, f.point.lng), f.zoom));
  }
}

/// The bus's nose: a triangle that the map tints with the line colour and turns to its heading.
Future<Uint8List> _noseImage() async {
  const size = 40.0;
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  final path = Path()
    ..moveTo(size / 2, 4)
    ..lineTo(size - 6, size - 6)
    ..lineTo(6, size - 6)
    ..close();
  canvas.drawPath(path, Paint()..color = const Color(0xFFFFFFFF));
  final image = await recorder.endRecording().toImage(size.toInt(), size.toInt());
  final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
  return bytes!.buffer.asUint8List();
}
