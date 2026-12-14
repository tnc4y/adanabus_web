// One line in one direction: its buses, the next departures, traffic, and every stop with
// the soonest bus (web: LineView).

import 'dart:async';

import 'package:flutter/cupertino.dart';

import '../api.dart';
import '../data.dart';
import '../format.dart';
import '../home.dart';
import '../map/scene.dart';
import '../models.dart';
import '../sheet.dart';
import '../state.dart';
import '../theme.dart';
import '../widgets/glass.dart';
import '../widgets/ui.dart';
import 'scene_owner.dart';

class LineScreen extends StatefulWidget {
  const LineScreen({super.key, required this.code, required this.dir, this.vehicle, this.stop});
  final String code, dir;
  final String? vehicle, stop;

  @override
  State<LineScreen> createState() => _LineScreenState();
}

typedef StopEta = ({String? vehicleId, double seconds, bool planned});

/// For every stop: the soonest buses still to come. Buses already on the way first; where
/// none is coming, the next departure from the first stop plus the travel time.
Map<String, List<StopEta>> lineEtas(LineDetail line, int now) {
  final out = <String, List<StopEta>>{};
  final elapsed = ((now - line.updatedAt) / 1000).clamp(0, double.infinity);
  for (var i = 0; i < line.stops.length; i++) {
    final list = <StopEta>[];
    for (final v in line.vehicles) {
      final s = v.etaTo(i);
      if (s != null) list.add((vehicleId: v.id, seconds: (s - elapsed).clamp(0, double.infinity).toDouble(), planned: false));
    }
    if (list.length < 2) {
      for (final d in line.departures) {
        if (d.vehicleId != null && line.vehicles.any((v) => v.id == d.vehicleId && v.etas.isNotEmpty)) continue;
        final secs = (d.at - now) / 1000 + (i < line.profile.length ? line.profile[i] : 0);
        if (secs >= 0) list.add((vehicleId: d.vehicleId, seconds: secs, planned: true));
        if (list.length >= 2) break;
      }
    }
    list.sort((a, b) => a.seconds.compareTo(b.seconds));
    if (list.isNotEmpty) out[line.stops[i].id] = list.take(2).toList();
  }
  return out;
}

class _LineScreenState extends State<LineScreen> with SceneOwner {
  late String _dir = widget.dir;
  late Poller<LineDetail> _poll = _load();
  late String? _vehicle = widget.vehicle;
  Timer? _tick;

  Poller<LineDetail> _load() => Poller(() => Api.line(widget.code, _dir), interval: const Duration(seconds: 10))..addListener(updateScene);

  @override
  void initState() {
    super.initState();
    // Count the minutes down between refreshes.
    _tick = Timer.periodic(const Duration(seconds: 5), (_) => mounted ? setState(() {}) : null);
  }

  @override
  void dispose() {
    _tick?.cancel();
    _poll.dispose();
    super.dispose();
  }

  void _switchDir(String dir) {
    if (dir == _dir) return;
    _poll.dispose();
    setState(() {
      _dir = dir;
      _vehicle = null;
      _poll = _load();
    });
    updateScene();
  }

  LineDetail? get _line {
    final d = _poll.data;
    return d != null && d.route == widget.code && d.dir == _dir ? d : null;
  }

  void _select(Vehicle v) {
    setState(() => _vehicle = v.id == _vehicle ? null : v.id);
    updateScene();
    if (_vehicle != null) SceneController.instance.focusOn(LatLngPoint(v.lat, v.lng), zoom: 15.5);
  }

  @override
  Scene buildScene() {
    final line = _line;
    if (line == null) return const Scene();
    final focus = <LatLngPoint>[];
    Vehicle? selected;
    for (final v in line.vehicles) {
      if (v.id == _vehicle) selected = v;
    }
    LineStop? stop;
    for (final s in line.stops) {
      if (s.id == widget.stop) stop = s;
    }
    if (selected != null) focus.add(LatLngPoint(selected.lat, selected.lng));
    if (stop != null) focus.add(stop.point);
    return Scene(
      shape: line.shape,
      color: routeColor(widget.code),
      stops: [for (final s in line.stops) ScenePin(id: s.id, name: s.name, lat: s.lat, lng: s.lng)],
      selectedStop: widget.stop,
      buses: [
        for (final v in [...line.vehicles, ...line.ghosts])
          SceneBus(id: v.id, route: widget.code, lat: v.lat, lng: v.lng, heading: v.heading, phase: v.phase),
      ],
      selectedBus: _vehicle,
      frame: focus.isNotEmpty ? focus : line.shape,
      frameKey: 'line:${widget.code}:$_dir',
      onStop: (id) => openStop(context, id),
      onBus: (id) {
        for (final v in line.vehicles) {
          if (v.id == id) return _select(v);
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final fav = Favorites.instance;
    final info = AppData.route(widget.code);
    return ListenableBuilder(
      listenable: Listenable.merge([_poll, fav]),
      builder: (context, _) {
        final line = _line;
        final dirInfo = info?.directions.where((d) => d.dir == _dir).firstOrNull;
        final headSign = prettyName(line?.headSign.isNotEmpty == true ? line!.headSign : (dirInfo?.name ?? info?.name ?? ''));
        return Column(children: [
          SheetHeader(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 2, 12, 8),
              child: Column(children: [
                Row(children: [
                  const BackButton(),
                  const SizedBox(width: 10),
                  LineBadge(widget.code),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(headSign.isEmpty ? '${widget.code} numaralı hat' : headSign,
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 17, weight: FontWeight.w700)),
                      Text(line == null ? 'Yükleniyor…' : '${formatDistance(line.length)} · ${line.stops.length} durak',
                          style: textStyle(context, size: 12.5, color: p.muted, tabular: true)),
                    ]),
                  ),
                  FavButton(
                    on: fav.hasLine(widget.code),
                    onTap: () => fav.toggleLine(FavLine(code: widget.code, dir: _dir, name: info?.name ?? headSign)),
                  ),
                ]),
                if ((info?.directions.length ?? 0) > 1) ...[
                  const SizedBox(height: 10),
                  SizedBox(
                    width: double.infinity,
                    child: CupertinoSlidingSegmentedControl<String>(
                      groupValue: _dir,
                      backgroundColor: p.hairline,
                      thumbColor: p.dark ? const Color(0xFF3A3F4B) : const Color(0xFFFFFFFF),
                      onValueChanged: (v) => v == null ? null : _switchDir(v),
                      children: {
                        for (final d in info!.directions)
                          d.dir: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
                            child: Text('→ ${prettyName(d.name.split(' - ').last)}',
                                maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 13, weight: FontWeight.w600)),
                          ),
                      },
                    ),
                  ),
                ],
              ]),
            ),
          ),
          Expanded(
            child: line == null
                ? (_poll.error != null ? Align(alignment: Alignment.topCenter, child: ErrorNote(_poll.error!, onRetry: _poll.refresh)) : const Skeleton(rows: 6))
                : _Body(
                    line: line,
                    selected: _vehicle,
                    focusStop: widget.stop,
                    updatedAt: _poll.updatedAt,
                    onVehicle: _select,
                  ),
          ),
        ]);
      },
    );
  }
}

class _Body extends StatelessWidget {
  const _Body({required this.line, required this.selected, required this.focusStop, required this.updatedAt, required this.onVehicle});
  final LineDetail line;
  final String? selected, focusStop;
  final int updatedAt;
  final void Function(Vehicle) onVehicle;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final now = DateTime.now().millisecondsSinceEpoch;
    final etas = lineEtas(line, now);
    final stopName = {for (final s in line.stops) s.id: prettyName(s.name)};
    final onTheWay = line.vehicles.where((v) => const {'service', 'jam', 'stuck'}.contains(v.phase)).length;
    final first = line.departures.firstOrNull;
    final today = todaySchedule(line.schedule);
    final nowMin = DateTime.now().hour * 60 + DateTime.now().minute;
    int minOf(String hhmm) {
      final parts = hhmm.split(':');
      return int.parse(parts[0]) * 60 + int.parse(parts[1]);
    }

    final nextSlot = today.where((t) => minOf(t) >= nowMin).firstOrNull;
    final traffic = line.traffic;
    final color = routeColor(line.route);

    Vehicle? selectedVehicle;
    for (final v in line.vehicles) {
      if (v.id == selected) selectedVehicle = v;
    }
    final passedAlong = selectedVehicle?.along;

    // Where each bus is between stops, for the timeline.
    final busesAfter = <int, List<Vehicle>>{};
    for (final v in line.vehicles) {
      final along = v.along;
      if (along == null) continue;
      var i = 0;
      while (i + 1 < line.stops.length && line.stops[i + 1].along <= along) {
        i++;
      }
      busesAfter.putIfAbsent(i, () => []).add(v);
    }

    return ListView(
      padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 24),
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 0),
          child: Row(children: [
            _Stat(label: 'Yolda', value: '$onTheWay', detail: 'araç'),
            const SizedBox(width: 8),
            _Stat(
              label: 'Trafik',
              value: traffic.level == null ? '—' : trafficLabels[traffic.level!],
              valueColor: traffic.level == null ? null : trafficColors[traffic.level!],
              detail: traffic.level == null
                  ? (traffic.delayMin >= 1 ? 'yer yer yavaş · +${traffic.delayMin} dk' : 'ölçüm yok')
                  : (traffic.delayMin >= 1 ? '+${traffic.delayMin} dk' : 'gecikme yok'),
            ),
            const SizedBox(width: 8),
            _Stat(
              label: 'Sonraki kalkış',
              value: first != null ? clock(first.at) : (nextSlot ?? '—'),
              detail: first != null ? formatMinutes(minutesUntil(first.at)) : (nextSlot != null ? 'tarifeye göre' : 'bugün yok'),
            ),
          ]),
        ),
        SectionTitle('Canlı araçlar', trailing: 'Güncellendi ${ago(updatedAt)}'),
        if (line.vehicles.isEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
            child: Text('Şu an bu yönde yolda otobüs görünmüyor.', style: textStyle(context, size: 13.5, color: p.muted)),
          ),
        for (final v in line.vehicles)
          _VehicleRow(
            v: v,
            selected: v.id == selected,
            nextStop: v.nextStopId == null ? null : stopName[v.nextStopId],
            nextEta: () {
              final i = line.stops.indexWhere((s) => s.id == v.nextStopId);
              return i < 0 ? null : v.etaTo(i);
            }(),
            departure: line.departures.where((d) => d.vehicleId == v.id).firstOrNull,
            onTap: () => onVehicle(v),
          ),
        if (line.departures.isNotEmpty) ...[
          const SectionTitle('Sonraki kalkışlar'),
          for (final d in line.departures.take(4)) _DepartureRow(d),
        ],
        const SectionTitle('Hat üzerindeki trafik'),
        _TrafficCard(traffic: traffic),
        SectionTitle('Duraklar', trailing: selectedVehicle != null ? 'Seçili araca göre' : 'En yakın araca göre'),
        for (var i = 0; i < line.stops.length; i++) ...[
          _StopRow(
            stop: line.stops[i],
            route: line.route,
            color: color,
            first: i == 0,
            last: i == line.stops.length - 1,
            passed: passedAlong != null && line.stops[i].along < passedAlong - 20,
            highlighted: line.stops[i].id == focusStop,
            eta: selectedVehicle != null
                ? (() {
                    final s = selectedVehicle!.etaTo(i);
                    return s == null ? null : <StopEta>[(vehicleId: selectedVehicle.id, seconds: s, planned: false)];
                  })()
                : etas[line.stops[i].id],
            onTap: () => openStop(context, line.stops[i].id, name: line.stops[i].name),
          ),
          for (final v in busesAfter[i] ?? const <Vehicle>[]) _BusOnRail(v: v, color: color, selected: v.id == selected, onTap: () => onVehicle(v)),
        ],
        if (today.isNotEmpty) ...[
          SectionTitle('Bugünkü sefer saatleri', trailing: '${today.length} sefer'),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Wrap(spacing: 6, runSpacing: 6, children: [
              for (final t in today)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                  decoration: BoxDecoration(
                    color: t == nextSlot ? p.accent.withValues(alpha: 0.14) : p.hairline,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(t,
                      style: textStyle(context,
                          size: 13,
                          tabular: true,
                          weight: t == nextSlot ? FontWeight.w700 : FontWeight.w500,
                          color: t == nextSlot ? p.accent : (minOf(t) < nowMin ? p.muted.withValues(alpha: 0.6) : null))),
                ),
            ]),
          ),
        ],
      ],
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.label, required this.value, required this.detail, this.valueColor});
  final String label, value, detail;
  final Color? valueColor;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Expanded(
      child: Container(
        padding: const EdgeInsets.fromLTRB(11, 9, 11, 10),
        decoration: BoxDecoration(color: p.hairline, borderRadius: BorderRadius.circular(14)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 11.5, color: p.muted, weight: FontWeight.w600)),
          const SizedBox(height: 3),
          Text(value, maxLines: 1, style: textStyle(context, size: 18, weight: FontWeight.w700, color: valueColor, tabular: true)),
          Text(detail, maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 11.5, color: p.muted)),
        ]),
      ),
    );
  }
}

class _VehicleRow extends StatelessWidget {
  const _VehicleRow({required this.v, required this.selected, required this.nextStop, required this.nextEta, required this.departure, required this.onTap});
  final Vehicle v;
  final bool selected;
  final String? nextStop;
  final double? nextEta;
  final Departure? departure;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final String detail;
    if (v.phase == 'terminal' && departure != null) {
      detail = 'Kalkış ${clock(departure!.at)} · ${formatMinutes(minutesUntil(departure!.at))} sonra';
    } else if (v.note != null && v.phase != 'service') {
      detail = v.note!;
    } else if (nextStop != null) {
      detail = 'Sıradaki: $nextStop${nextEta != null ? ' · ${formatEta(nextEta)}' : ''}';
    } else {
      detail = stateLabel[v.state] ?? '';
    }
    return Pressable(
      onTap: onTap,
      highlight: true,
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 10, vertical: 2),
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 9),
        decoration: BoxDecoration(
          color: selected ? p.accent.withValues(alpha: 0.1) : null,
          borderRadius: BorderRadius.circular(14),
          border: selected ? Border.all(color: p.accent.withValues(alpha: 0.35)) : null,
        ),
        child: Row(children: [
          Container(
            width: 34,
            height: 34,
            decoration: BoxDecoration(color: routeColor(v.route).withValues(alpha: 0.14), shape: BoxShape.circle),
            child: Icon(CupertinoIcons.bus, size: 18, color: routeColor(v.route)),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Text(v.plate.isEmpty ? v.id : v.plate, style: textStyle(context, size: 15, weight: FontWeight.w700, tabular: true)),
                const SizedBox(width: 7),
                PhaseBadge(v.phase),
                const Spacer(),
                Text(formatSpeed(v.speedKmh), style: textStyle(context, size: 13, weight: FontWeight.w600, tabular: true)),
              ]),
              const SizedBox(height: 3),
              Row(children: [
                Expanded(
                  child: Text(detail, maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 12.5, color: p.muted)),
                ),
                Text(compass(v.heading), style: textStyle(context, size: 12, color: p.muted)),
                Amenities(accessible: v.accessible, ac: v.ac, bike: v.bike),
              ]),
            ]),
          ),
        ]),
      ),
    );
  }
}

class _DepartureRow extends StatelessWidget {
  const _DepartureRow(this.d);
  final Departure d;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final waited = d.waitingSince == null ? null : ((DateTime.now().millisecondsSinceEpoch - d.waitingSince!) / 60000).round();
    final source = switch (d.source) {
      'terminal' => 'İlk durakta bekliyor${waited != null && waited > 0 ? ' · $waited dk' : ''}',
      'incoming' => 'Diğer yönden dönüyor${d.arrivesIn != null ? ' · ${formatEta(d.arrivesIn)} sonra varır' : ''}',
      _ => 'Tarifeye göre, henüz araç yok',
    };
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 7),
      child: Row(children: [
        SizedBox(width: 54, child: Text(clock(d.at), style: textStyle(context, size: 16, weight: FontWeight.w700, tabular: true))),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(source, maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 13.5, weight: FontWeight.w500)),
            Text(
              [
                if (d.plate != null) d.plate!,
                if (d.scheduled != null) 'tarife ${d.scheduled}',
                if (d.delayMin != null && d.delayMin! > 0) '+${d.delayMin} dk',
              ].join(' · '),
              style: textStyle(context, size: 12, color: p.muted, tabular: true),
            ),
          ]),
        ),
        Text(formatMinutes(minutesUntil(d.at)), style: textStyle(context, size: 14, weight: FontWeight.w600, color: p.muted, tabular: true)),
      ]),
    );
  }
}

class _TrafficCard extends StatelessWidget {
  const _TrafficCard({required this.traffic});
  final LineTraffic traffic;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final level = traffic.level;
    return Container(
      margin: const EdgeInsets.symmetric(horizontal: 16),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: p.hairline, borderRadius: BorderRadius.circular(16)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (level == null && traffic.slow.isEmpty)
          Text('Son 15 dakikada bu hattın geçtiği yollarda ölçüm yapan otobüs olmadı.', style: textStyle(context, size: 13, color: p.muted))
        else ...[
          Row(children: [
            Container(width: 10, height: 10, decoration: BoxDecoration(color: trafficColors[level ?? 0], shape: BoxShape.circle)),
            const SizedBox(width: 8),
            Text(level == null ? 'Yer yer yavaş' : trafficLabels[level], style: textStyle(context, size: 15, weight: FontWeight.w700)),
            const Spacer(),
            if (traffic.delayMin >= 1)
              Text('+${traffic.delayMin} dk gecikme', style: textStyle(context, size: 13, weight: FontWeight.w600, color: p.warning)),
          ]),
          const SizedBox(height: 4),
          Text('Hattın %${(traffic.coverage * 100).round()} kadarında canlı ölçüm var.', style: textStyle(context, size: 12, color: p.muted)),
          for (final s in traffic.slow.take(3))
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Row(children: [
                Container(width: 6, height: 6, decoration: BoxDecoration(color: trafficColors[s.level], shape: BoxShape.circle)),
                const SizedBox(width: 8),
                Expanded(
                  child: Text('${prettyName(s.from)} → ${prettyName(s.to)}',
                      maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 12.5)),
                ),
                Text('${s.kmh.round()} km/sa', style: textStyle(context, size: 12.5, color: p.muted, tabular: true)),
              ]),
            ),
        ],
        const SizedBox(height: 8),
        Text('Trafik, bu yoldan geçen tüm hatların otobüslerinin son 15 dakikada ölçülen hızından hesaplanır.',
            style: textStyle(context, size: 11.5, color: p.muted)),
      ]),
    );
  }
}

class _StopRow extends StatelessWidget {
  const _StopRow({
    required this.stop,
    required this.route,
    required this.color,
    required this.first,
    required this.last,
    required this.passed,
    required this.highlighted,
    required this.eta,
    required this.onTap,
  });
  final LineStop stop;
  final String route;
  final Color color;
  final bool first, last, passed, highlighted;
  final List<StopEta>? eta;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final transfers = stop.routes.where((r) => r != route).toList();
    final soonest = eta?.firstOrNull;
    return Pressable(
      highlight: true,
      radius: 0,
      onTap: onTap,
      child: Opacity(
        opacity: passed ? 0.45 : 1,
        child: Container(
          color: highlighted ? p.accent.withValues(alpha: 0.08) : null,
          padding: const EdgeInsets.only(right: 16),
          child: IntrinsicHeight(
            child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              SizedBox(width: 44, child: CustomPaint(painter: _Rail(color: color, first: first, last: last, big: first || last))),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 9),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.center, children: [
                    Text(prettyName(stop.name),
                        style: textStyle(context, size: 14.5, weight: first || last || highlighted ? FontWeight.w700 : FontWeight.w500)),
                    if (transfers.isNotEmpty)
                      Text('Aktarma: ${transfers.take(6).join(', ')}',
                          maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 11.5, color: p.muted)),
                  ]),
                ),
              ),
              if (soonest != null)
                Center(
                  child: Text(
                    '${soonest.planned ? '~' : ''}${formatEta(soonest.seconds)}',
                    style: textStyle(context,
                        size: 13.5,
                        weight: FontWeight.w600,
                        tabular: true,
                        color: soonest.planned ? p.muted : (soonest.seconds < 60 ? p.success : null)),
                  ),
                ),
            ]),
          ),
        ),
      ),
    );
  }
}

class _BusOnRail extends StatelessWidget {
  const _BusOnRail({required this.v, required this.color, required this.selected, required this.onTap});
  final Vehicle v;
  final Color color;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Pressable(
      onTap: onTap,
      child: SizedBox(
        height: 30,
        child: Row(children: [
          SizedBox(
            width: 44,
            child: Stack(alignment: Alignment.center, children: [
              Positioned.fill(child: CustomPaint(painter: _Rail(color: color, first: false, last: false, dot: false))),
              Container(
                width: 24,
                height: 24,
                decoration: BoxDecoration(
                  color: color,
                  shape: BoxShape.circle,
                  border: Border.all(color: const Color(0xFFFFFFFF), width: 2),
                  boxShadow: const [BoxShadow(color: Color(0x40000000), blurRadius: 6, offset: Offset(0, 2))],
                ),
                child: const Icon(CupertinoIcons.bus, size: 13, color: Color(0xFFFFFFFF)),
              ),
            ]),
          ),
          Text('${v.plate}${v.speedKmh != null ? ' · ${v.speedKmh!.round()} km/sa' : ''}',
              style: textStyle(context, size: 12, weight: selected ? FontWeight.w700 : FontWeight.w500, color: selected ? p.accent : p.muted, tabular: true)),
        ]),
      ),
    );
  }
}

class _Rail extends CustomPainter {
  _Rail({required this.color, required this.first, required this.last, this.big = false, this.dot = true});
  final Color color;
  final bool first, last, big, dot;

  @override
  void paint(Canvas canvas, Size size) {
    final x = size.width / 2;
    final y = size.height / 2;
    final line = Paint()
      ..color = color
      ..strokeWidth = 4;
    canvas.drawLine(Offset(x, first ? y : 0), Offset(x, last ? y : size.height), line);
    if (!dot) return;
    final r = big ? 7.0 : 5.0;
    canvas.drawCircle(Offset(x, y), r, Paint()..color = const Color(0xFFFFFFFF));
    canvas.drawCircle(
      Offset(x, y),
      r,
      Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = big ? 3.5 : 2.5,
    );
  }

  @override
  bool shouldRepaint(_Rail old) => old.color != color || old.first != first || old.last != last;
}
