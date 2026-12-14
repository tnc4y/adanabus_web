// One stop: what is coming, what has not left yet, and the lines that stop here
// (web: StopView).

import 'package:flutter/cupertino.dart';

import '../api.dart';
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

class StopScreen extends StatefulWidget {
  const StopScreen({super.key, required this.id, this.name});
  final String id;
  final String? name;

  @override
  State<StopScreen> createState() => _StopScreenState();
}

class _StopScreenState extends State<StopScreen> with SceneOwner {
  late final Poller<StopArrivals> _poll = Poller(() => Api.stop(widget.id), interval: const Duration(seconds: 15))
    ..addListener(updateScene);

  @override
  void dispose() {
    _poll.dispose();
    super.dispose();
  }

  @override
  Scene buildScene() {
    final d = _poll.data;
    if (d == null) return const Scene();
    final here = LatLngPoint(d.lat, d.lng);
    final coming = d.arrivals.where((a) => a.lat != 0).toList();
    return Scene(
      stops: [ScenePin(id: d.id, name: d.name, lat: d.lat, lng: d.lng)],
      selectedStop: d.id,
      buses: [
        for (final a in coming)
          SceneBus(id: a.vehicleId, route: a.route, lat: a.lat, lng: a.lng, heading: a.heading ?? 0, phase: a.phase ?? 'service'),
      ],
      frame: [here, for (final a in coming.take(3)) LatLngPoint(a.lat, a.lng)],
      frameKey: 'stop:${d.id}',
      onBus: (id) {
        for (final a in coming) {
          if (a.vehicleId == id && a.dir.isNotEmpty) return openLine(context, a.route, dir: a.dir, vehicle: id, stop: d.id);
        }
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final fav = Favorites.instance;
    return ListenableBuilder(
      listenable: Listenable.merge([_poll, fav]),
      builder: (context, _) {
        final d = _poll.data;
        final name = prettyName(d?.name ?? widget.name ?? 'Durak');
        return Column(children: [
          SheetHeader(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(12, 2, 12, 8),
              child: Row(children: [
                const BackButton(),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 19, weight: FontWeight.w700)),
                    Text('Durak ${widget.id}', style: textStyle(context, size: 12.5, color: p.muted)),
                  ]),
                ),
                if (d != null)
                  FavButton(
                    on: fav.hasStop(d.id),
                    onTap: () => fav.toggleStop(FavStop(id: d.id, name: d.name, lat: d.lat, lng: d.lng)),
                  ),
              ]),
            ),
          ),
          Expanded(
            child: d == null
                ? (_poll.error != null ? Align(alignment: Alignment.topCenter, child: ErrorNote(_poll.error!, onRetry: _poll.refresh)) : const Skeleton())
                : ListView(
                    padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 20),
                    children: [
                      SectionTitle('Yaklaşan otobüsler', trailing: 'Güncellendi ${ago(_poll.updatedAt)}'),
                      if (d.arrivals.isEmpty)
                        const EmptyNote(icon: CupertinoIcons.bus, title: 'Şu an yaklaşan otobüs yok', text: 'Yola çıkan otobüsler burada görünecek.'),
                      for (final a in d.arrivals)
                        ArrivalRow(a, onTap: a.dir.isEmpty ? null : () => openLine(context, a.route, dir: a.dir, vehicle: a.vehicleId, stop: d.id)),
                      if (d.arrivals.isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.fromLTRB(20, 4, 20, 0),
                          child: Text('Dakikalar Kentkart\'ın canlı tahminidir; otobüse dokununca hattı ve aracın hızını görürsün.',
                              style: textStyle(context, size: 12, color: p.muted)),
                        ),
                      if (d.planned.isNotEmpty) ...[
                        const SectionTitle('Henüz yola çıkmamış'),
                        for (final pa in d.planned) _PlannedRow(pa, onTap: () => openLine(context, pa.route, dir: pa.dir, stop: d.id)),
                      ],
                      if (d.routes.isNotEmpty) ...[
                        const SectionTitle('Bu duraktan geçen hatlar'),
                        Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 16),
                          child: Wrap(spacing: 8, runSpacing: 8, children: [
                            for (final r in d.routes)
                              Pressable(
                                onTap: () => openLine(context, r.code, dir: r.dir.isEmpty ? null : r.dir, stop: d.id),
                                child: Container(
                                  padding: const EdgeInsets.fromLTRB(3, 3, 10, 3),
                                  decoration: BoxDecoration(color: p.hairline, borderRadius: BorderRadius.circular(10)),
                                  child: Row(mainAxisSize: MainAxisSize.min, children: [
                                    LineBadge(r.code, small: true),
                                    const SizedBox(width: 7),
                                    ConstrainedBox(
                                      constraints: const BoxConstraints(maxWidth: 150),
                                      child: Text(prettyName(r.name),
                                          maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 13, weight: FontWeight.w500)),
                                    ),
                                  ]),
                                ),
                              ),
                          ]),
                        ),
                      ],
                    ],
                  ),
          ),
        ]);
      },
    );
  }
}

class _PlannedRow extends StatelessWidget {
  const _PlannedRow(this.pa, {this.onTap});
  final PlannedArrival pa;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final source = switch (pa.source) {
      'terminal' => 'İlk durakta bekliyor',
      'incoming' => 'Diğer yönden dönüyor',
      _ => 'Tarifeye göre',
    };
    return Pressable(
      highlight: true,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        child: Row(children: [
          Opacity(opacity: 0.75, child: LineBadge(pa.route)),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(prettyName(pa.headSign), maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 15, weight: FontWeight.w600)),
              Text('$source · ${clock(pa.departAt)} kalkış${pa.plate != null ? ' · ${pa.plate}' : ''}',
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 12, color: p.muted, tabular: true)),
            ]),
          ),
          const SizedBox(width: 8),
          Text('~${formatMinutes(pa.minutes)}', style: textStyle(context, size: 15, weight: FontWeight.w600, color: p.muted, tabular: true)),
        ]),
      ),
    );
  }
}
