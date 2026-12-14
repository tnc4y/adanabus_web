// The engine's answers, as typed objects. Same shapes as the web site (src/lib/types.ts).

typedef Json = Map<String, dynamic>;

double _d(Object? v) => (v as num?)?.toDouble() ?? 0;
double? _dn(Object? v) => (v as num?)?.toDouble();
int? _in(Object? v) => (v as num?)?.toInt();
String _s(Object? v) => v?.toString() ?? '';
String? _sn(Object? v) => v?.toString();
List<T> _list<T>(Object? v, T Function(Json) f) => [for (final e in (v as List?) ?? const []) f(e as Json)];
List<String> _strings(Object? v) => [for (final e in (v as List?) ?? const []) e.toString()];

class LatLngPoint {
  const LatLngPoint(this.lat, this.lng);
  final double lat;
  final double lng;
}

class RouteDirection {
  RouteDirection.fromJson(Json j)
      : dir = _s(j['dir']),
        name = _s(j['name']),
        firstStopId = _s(j['firstStopId']),
        lastStopId = _s(j['lastStopId']);
  final String dir, name, firstStopId, lastStopId;
}

class RouteInfo {
  RouteInfo.fromJson(Json j)
      : code = _s(j['code']),
        name = _s(j['name']),
        directions = _list(j['directions'], RouteDirection.fromJson);
  final String code, name;
  final List<RouteDirection> directions;
}

class Stop {
  Stop.fromJson(Json j)
      : id = _s(j['id']),
        name = _s(j['name']),
        lat = _d(j['lat']),
        lng = _d(j['lng']),
        routes = _strings(j['routes']);
  final String id, name;
  final double lat, lng;
  final List<String> routes;
  LatLngPoint get point => LatLngPoint(lat, lng);
}

class NearbyStop extends Stop {
  NearbyStop.fromJson(super.j)
      : distance = _d(j['distance']),
        super.fromJson();
  final double distance;
}

class LineStop extends Stop {
  LineStop.fromJson(super.j)
      : seq = _in(j['seq']) ?? 0,
        along = _d(j['along']),
        super.fromJson();
  final int seq;
  final double along;
}

class Trip {
  Trip.fromJson(Json j)
      : departedAt = _in(j['departedAt']),
        scheduled = _sn(j['scheduled']),
        delayMin = _in(j['delayMin']);
  final int? departedAt;
  final String? scheduled;
  final int? delayMin;
}

class Vehicle {
  Vehicle.fromJson(Json j)
      : id = _s(j['id']),
        plate = _s(j['plate']),
        route = _s(j['route']),
        dir = _s(j['dir']),
        headSign = _s(j['headSign']),
        lat = _d(j['lat']),
        lng = _d(j['lng']),
        along = _dn(j['along']),
        heading = _d(j['heading']),
        speedKmh = _dn(j['speedKmh']),
        state = _s(j['state']),
        lastStopId = _s(j['lastStopId']),
        nextStopId = _sn(j['nextStopId']),
        fixAge = _d(j['fixAge']),
        accessible = j['accessible'] == true,
        ac = j['ac'] == true,
        bike = j['bike'] == true,
        phase = _sn(j['phase']) ?? 'service',
        phaseSince = _in(j['phaseSince']),
        note = _sn(j['note']),
        etas = [
          for (final e in (j['etas'] as List?) ?? const [])
            (stop: (e[0] as num).toInt(), seconds: (e[1] as num).toDouble(), sigma: (e[2] as num).toDouble())
        ],
        trip = j['trip'] == null ? null : Trip.fromJson(j['trip'] as Json),
        lostSince = _in(j['lostSince']);
  final String id, plate, route, dir, headSign, state, lastStopId, phase;
  final String? nextStopId, note;
  final double lat, lng, heading, fixAge;
  final double? along, speedKmh;
  final bool accessible, ac, bike;
  final int? phaseSince, lostSince;
  final List<({int stop, double seconds, double sigma})> etas;
  final Trip? trip;

  /// Our estimate to stop number [index], in seconds.
  double? etaTo(int index) {
    for (final e in etas) {
      if (e.stop == index) return e.seconds;
    }
    return null;
  }
}

class Departure {
  Departure.fromJson(Json j)
      : at = _in(j['at']) ?? 0,
        scheduled = _sn(j['scheduled']),
        source = _s(j['source']),
        vehicleId = _sn(j['vehicleId']),
        plate = _sn(j['plate']),
        arrivesIn = _dn(j['arrivesIn']),
        waitingSince = _in(j['waitingSince']),
        delayMin = _in(j['delayMin']);
  final int at;
  final String? scheduled, vehicleId, plate;
  final String source;
  final double? arrivesIn;
  final int? waitingSince, delayMin;
}

class SlowStretch {
  SlowStretch.fromJson(Json j)
      : from = _s(j['from']),
        to = _s(j['to']),
        kmh = _d(j['kmh']),
        level = _in(j['level']) ?? 0;
  final String from, to;
  final double kmh;
  final int level;
}

class TrafficPiece {
  TrafficPiece.fromJson(Json j)
      : from = _d(j['from']),
        to = _d(j['to']),
        level = _in(j['level']) ?? 0,
        kmh = _d(j['kmh']);
  final double from, to, kmh;
  final int level;
}

class LineTraffic {
  LineTraffic.fromJson(Json j)
      : level = _in(j['level']),
        delayMin = _in(j['delayMin']) ?? 0,
        coverage = _d(j['coverage']),
        slow = _list(j['slow'], SlowStretch.fromJson),
        pieces = _list(j['pieces'], TrafficPiece.fromJson);
  final int? level;
  final int delayMin;
  final double coverage;
  final List<SlowStretch> slow;
  final List<TrafficPiece> pieces;
}

class LineStats {
  LineStats.fromJson(Json j)
      : tripMinutes = _in(j['tripMinutes']),
        delayMinutes = _in(j['delayMinutes']),
        layoverMinutes = _in(j['layoverMinutes']),
        todayTrips = _in(j['todayTrips']) ?? 0,
        observations = _in(j['observations']) ?? 0;
  final int? tripMinutes, delayMinutes, layoverMinutes;
  final int todayTrips, observations;
}

class LineDetail {
  LineDetail.fromJson(Json j)
      : route = _s(j['route']),
        dir = _s(j['dir']),
        headSign = _s(j['headSign']),
        stops = _list(j['stops'], LineStop.fromJson),
        shape = [for (final p in (j['shape'] as List?) ?? const []) LatLngPoint(_d(p[1]), _d(p[0]))],
        length = _d(j['length']),
        vehicles = _list(j['vehicles'], Vehicle.fromJson),
        ghosts = _list(j['ghosts'], Vehicle.fromJson),
        departures = _list(j['departures'], Departure.fromJson),
        profile = [for (final p in (j['profile'] as List?) ?? const []) _d(p)],
        traffic = LineTraffic.fromJson((j['traffic'] as Json?) ?? const {}),
        stats = LineStats.fromJson((j['stats'] as Json?) ?? const {}),
        schedule = {
          for (final e in ((j['schedule'] as Json?) ?? const {}).entries) e.key: _strings(e.value),
        },
        updatedAt = _in(j['updatedAt']) ?? 0;
  final String route, dir, headSign;
  final List<LineStop> stops;
  final List<LatLngPoint> shape;
  final double length;
  final List<Vehicle> vehicles, ghosts;
  final List<Departure> departures;
  final List<double> profile;
  final LineTraffic traffic;
  final LineStats stats;
  final Map<String, List<String>> schedule;
  final int updatedAt;
}

class Arrival {
  Arrival.fromJson(Json j)
      : vehicleId = _s(j['vehicleId']),
        plate = _s(j['plate']),
        route = _s(j['route']),
        dir = _s(j['dir']),
        headSign = _s(j['headSign']),
        minutes = _in(j['minutes']),
        stopsAway = _in(j['stopsAway']),
        lat = _d(j['lat']),
        lng = _d(j['lng']),
        accessible = j['accessible'] == true,
        ac = j['ac'] == true,
        bike = j['bike'] == true,
        speedKmh = _dn(j['speedKmh']),
        heading = _dn(j['heading']),
        phase = _sn(j['phase']),
        note = _sn(j['note']),
        phaseSince = _in(j['phaseSince']);
  final String vehicleId, plate, route, dir, headSign;
  final int? minutes, stopsAway, phaseSince;
  final double lat, lng;
  final bool accessible, ac, bike;
  final double? speedKmh, heading;
  final String? phase, note;
}

class PlannedArrival {
  PlannedArrival.fromJson(Json j)
      : route = _s(j['route']),
        dir = _s(j['dir']),
        headSign = _s(j['headSign']),
        minutes = _in(j['minutes']) ?? 0,
        source = _s(j['source']),
        plate = _sn(j['plate']),
        departAt = _in(j['departAt']) ?? 0,
        scheduled = _sn(j['scheduled']);
  final String route, dir, headSign, source;
  final int minutes, departAt;
  final String? plate, scheduled;
}

class StopRoute {
  StopRoute.fromJson(Json j)
      : code = _s(j['code']),
        name = _s(j['name']),
        dir = _s(j['dir']);
  final String code, name, dir;
}

class StopArrivals {
  StopArrivals.fromJson(Json j)
      : id = _s((j['stop'] as Json)['id']),
        name = _s((j['stop'] as Json)['name']),
        lat = _d((j['stop'] as Json)['lat']),
        lng = _d((j['stop'] as Json)['lng']),
        arrivals = _list(j['arrivals'], Arrival.fromJson),
        planned = _list(j['planned'], PlannedArrival.fromJson),
        routes = _list(j['routes'], StopRoute.fromJson),
        updatedAt = _in(j['updatedAt']) ?? 0;
  final String id, name;
  final double lat, lng;
  final List<Arrival> arrivals;
  final List<PlannedArrival> planned;
  final List<StopRoute> routes;
  final int updatedAt;
}

class CityVehicle {
  CityVehicle.fromJson(Json j)
      : id = _s(j['id']),
        route = _s(j['route']),
        dir = _s(j['dir']),
        headSign = _s(j['headSign']),
        lat = _d(j['lat']),
        lng = _d(j['lng']),
        heading = _d(j['heading']),
        phase = _sn(j['phase']) ?? 'service';
  final String id, route, dir, headSign, phase;
  final double lat, lng, heading;
}
