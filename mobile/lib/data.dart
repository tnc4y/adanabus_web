// Data every screen shares: the line list and the stop catalogue, loaded once.

import 'api.dart';
import 'models.dart';
import 'state.dart';

class AppData {
  static final routes = Poller<List<RouteInfo>>(Api.routes);
  static final stops = Poller<List<Stop>>(Api.stops);

  static RouteInfo? route(String code) {
    for (final r in routes.data ?? const <RouteInfo>[]) {
      if (r.code == code) return r;
    }
    return null;
  }
}

/// Folds Turkish letters and case, so "balcali" finds "BALCALI" and "Balcalı".
String fold(String s) {
  const from = 'çğıiöşüÇĞIİÖŞÜâîû';
  const to = 'cgiiosucgiiosuaiu';
  final b = StringBuffer();
  for (final ch in s.split('')) {
    final i = from.indexOf(ch);
    b.write(i >= 0 ? to[i] : ch.toLowerCase());
  }
  return b.toString();
}
