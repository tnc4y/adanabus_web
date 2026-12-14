// Colours and type, the same as the web site's (src/index.css, src/lib/colors.ts,
// src/lib/format.ts): an iOS look on every phone, light and dark.

import 'package:flutter/cupertino.dart';

class Palette {
  const Palette({
    required this.dark,
    required this.accent,
    required this.bg,
    required this.surface,
    required this.surfaceStrong,
    required this.hairline,
    required this.text,
    required this.muted,
  });

  final bool dark;
  final Color accent;
  final Color bg;
  final Color surface;
  final Color surfaceStrong;
  final Color hairline;
  final Color text;
  final Color muted;

  static const light = Palette(
    dark: false,
    accent: Color(0xFF0A6CFF),
    bg: Color(0xFFEEF1F6),
    surface: Color(0xCCFFFFFF),
    surfaceStrong: Color(0xF0FFFFFF),
    hairline: Color(0x140F172A),
    text: Color(0xFF0F1729),
    muted: Color(0xFF5B6475),
  );

  static const night = Palette(
    dark: true,
    accent: Color(0xFF4B93FF),
    bg: Color(0xFF0B0D12),
    surface: Color(0xC214171F),
    surfaceStrong: Color(0xF2161921),
    hairline: Color(0x14FFFFFF),
    text: Color(0xFFEEF1F7),
    muted: Color(0xFF98A2B5),
  );

  static Palette of(BuildContext context) =>
      CupertinoTheme.brightnessOf(context) == Brightness.dark ? night : light;

  Color get success => dark ? const Color(0xFF34D399) : const Color(0xFF059669);
  Color get warning => dark ? const Color(0xFFFCD34D) : const Color(0xFFB45309);
  Color get danger => dark ? const Color(0xFFFCA5A5) : const Color(0xFFB91C1C);
}

/// The map style for each theme (OpenFreeMap, free and keyless), as on the web.
String mapStyle(bool dark) =>
    dark ? 'https://tiles.openfreemap.org/styles/dark' : 'https://tiles.openfreemap.org/styles/positron';

const _routePalette = [
  Color(0xFF0A6CFF), // blue
  Color(0xFFE5484D), // red
  Color(0xFF13A35B), // green
  Color(0xFFE8710A), // orange
  Color(0xFF8E4EC6), // purple
  Color(0xFF0B97A6), // teal
  Color(0xFFD6409F), // pink
  Color(0xFF3E63DD), // indigo
  Color(0xFFB5740B), // amber
  Color(0xFF0E9F8A), // jade
  Color(0xFF6E56CF), // violet
  Color(0xFFC23A5B), // crimson
];

/// A stable colour per line; the same hash as the web site, so a line looks the same there.
Color routeColor(String code) {
  var h = 0;
  for (final unit in code.codeUnits) {
    h = (h * 31 + unit) & 0xFFFFFFFF;
  }
  return _routePalette[h % _routePalette.length];
}

String hex(Color c) {
  final argb = c.toARGB32();
  return '#${(argb & 0xFFFFFF).toRadixString(16).padLeft(6, '0')}';
}

/// Background and text colour of a phase badge.
({Color bg, Color fg}) phaseTone(String phase, bool dark) {
  Color a(int rgb, double alpha) => Color(0xFF000000 | rgb).withValues(alpha: alpha);
  Color t(int lightRgb, int darkRgb) => Color(0xFF000000 | (dark ? darkRgb : lightRgb));
  return switch (phase) {
    'service' => (bg: a(0x10B981, .14), fg: t(0x047857, 0x6EE7B7)),
    'terminal' => (bg: a(0x0EA5E9, .14), fg: t(0x0369A1, 0x7DD3FC)),
    'jam' => (bg: a(0xF59E0B, .18), fg: t(0xB45309, 0xFCD34D)),
    'stuck' => (bg: a(0xEF4444, .14), fg: t(0xB91C1C, 0xFCA5A5)),
    'offRoute' => (bg: a(0xF97316, .14), fg: t(0xC2410C, 0xFDBA74)),
    'leaving' => (bg: a(0x737373, .16), fg: t(0x404040, 0xD4D4D4)),
    _ => (bg: a(0x737373, .14), fg: t(0x525252, 0xA3A3A3)),
  };
}

const trafficColors = [Color(0xFF22C55E), Color(0xFFF59E0B), Color(0xFFEF4444), Color(0xFF991B1B)];
const trafficLabels = ['Akıcı', 'Orta', 'Yoğun', 'Çok yoğun'];
