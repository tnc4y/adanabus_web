// The engine's endpoints, typed. Same paths as the web site (src/lib/api.ts).

import 'engine/engine.dart';
import 'models.dart';

final _engine = Engine.instance;

class Api {
  static Future<List<RouteInfo>> routes() async =>
      [for (final j in await _engine.request('/api/routes') as List) RouteInfo.fromJson(j as Json)];

  static Future<List<Stop>> stops() async =>
      [for (final j in await _engine.request('/api/stops') as List) Stop.fromJson(j as Json)];

  static Future<List<NearbyStop>> nearby(double lat, double lng, {int radius = 900}) async => [
        for (final j in await _engine.request(
          '/api/nearby?lat=${lat.toStringAsFixed(5)}&lng=${lng.toStringAsFixed(5)}&radius=$radius',
        ) as List)
          NearbyStop.fromJson(j as Json),
      ];

  static Future<StopArrivals> stop(String id) async =>
      StopArrivals.fromJson(await _engine.request('/api/stop?id=${Uri.encodeQueryComponent(id)}') as Json);

  static Future<LineDetail> line(String route, String dir) async => LineDetail.fromJson(
        await _engine.request('/api/line?route=${Uri.encodeQueryComponent(route)}&dir=${Uri.encodeQueryComponent(dir)}')
            as Json,
      );

  static Future<List<CityVehicle>> vehicles() async {
    final body = await _engine.request('/api/vehicles') as Json;
    return [for (final j in body['vehicles'] as List) CityVehicle.fromJson(j as Json)];
  }
}
