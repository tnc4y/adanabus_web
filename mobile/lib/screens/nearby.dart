// Stops around you, with what is coming to the nearest ones (web: NearbyView).

import 'package:flutter/cupertino.dart';

import '../api.dart';
import '../format.dart';
import '../home.dart';
import '../map/scene.dart';
import '../map/transit_map.dart';
import '../models.dart';
import '../state.dart';
import '../theme.dart';
import '../widgets/glass.dart';
import '../widgets/ui.dart';
import 'arrivals_preview.dart';
import 'scene_owner.dart';

class NearbyTab extends StatefulWidget {
  const NearbyTab({super.key});

  @override
  State<NearbyTab> createState() => _NearbyTabState();
}

class _NearbyTabState extends State<NearbyTab> with SceneOwner {
  final _loc = Location.instance;
  Poller<List<NearbyStop>>? _poll;
  String _key = '';

  LatLngPoint get _here => _loc.position ?? adana;

  @override
  void initState() {
    super.initState();
    _loc.addListener(_moved);
    _moved();
  }

  @override
  void dispose() {
    _loc.removeListener(_moved);
    _poll?.dispose();
    super.dispose();
  }

  /// Asks again only after moving about 100 m.
  void _moved() {
    final here = _here;
    final key = '${here.lat.toStringAsFixed(3)},${here.lng.toStringAsFixed(3)}';
    if (key == _key) {
      if (mounted) setState(() {});
      return;
    }
    _key = key;
    _poll?.dispose();
    _poll = Poller(() => Api.nearby(here.lat, here.lng), interval: const Duration(minutes: 2))..addListener(updateScene);
    if (mounted) setState(() {});
  }

  List<NearbyStop> get _stops => (_poll?.data ?? const <NearbyStop>[]).take(12).toList();

  @override
  Scene buildScene() {
    final stops = _stops;
    final me = _loc.position;
    return Scene(
      stops: [for (final s in stops) ScenePin(id: s.id, name: s.name, lat: s.lat, lng: s.lng)],
      frame: [?me, for (final s in stops.take(5)) s.point],
      frameKey: me == null || stops.isEmpty ? null : 'nearby:$_key',
      onStop: (id) => openStop(context, id),
    );
  }

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final status = _loc.status;
    final poll = _poll!;
    return ListenableBuilder(
      listenable: poll,
      builder: (context, _) {
        final stops = _stops;
        return ListView(
          padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 20),
          children: [
            if (status != GeoStatus.on)
              Note(
                switch (status) {
                  GeoStatus.denied => 'Konum izni kapalı. Ayarlardan izin verirsen yakınındaki durakları gösteririz.',
                  GeoStatus.off => 'Konum servisi kapalı. Açarsan yakınındaki durakları gösteririz.',
                  GeoStatus.asking => 'Konumun alınıyor…',
                  _ => 'Şimdilik şehir merkezi gösteriliyor. Konumunu paylaşırsan en yakın duraklar gelir.',
                },
                icon: CupertinoIcons.location,
                action: status == GeoStatus.idle ? 'Konumum' : null,
                onAction: _loc.start,
              ),
            SectionTitle(_loc.position != null ? 'Yakınındaki duraklar' : 'Merkezdeki duraklar',
                trailing: stops.isEmpty ? null : '${stops.length} durak'),
            if (poll.data == null && poll.error != null) ErrorNote(poll.error!, onRetry: poll.refresh),
            if (poll.data == null && poll.error == null) const Skeleton(),
            if (poll.data != null && stops.isEmpty)
              const EmptyNote(icon: CupertinoIcons.location, title: 'Yakında durak yok', text: '900 metre içinde durak bulunamadı. Hat ya da durak arayabilirsin.'),
            for (var i = 0; i < stops.length; i++)
              Pressable(
                highlight: true,
                onTap: () => openStop(context, stops[i].id, name: stops[i].name),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Container(
                      width: 36,
                      height: 36,
                      decoration: BoxDecoration(color: p.hairline, borderRadius: BorderRadius.circular(11)),
                      child: Icon(CupertinoIcons.location_solid, size: 18, color: p.muted),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(prettyName(stops[i].name), style: textStyle(context, size: 15, weight: FontWeight.w600)),
                        Text(
                          '${formatDistance(stops[i].distance)} · ${walkMinutes(stops[i].distance)} dk yürüme'
                          '${stops[i].routes.isNotEmpty ? ' · ${stops[i].routes.length} hat' : ''}',
                          style: textStyle(context, size: 12.5, color: p.muted, tabular: true),
                        ),
                        const SizedBox(height: 8),
                        if (i < 4)
                          ArrivalsPreview(stopId: stops[i].id)
                        else if (stops[i].routes.isNotEmpty)
                          Text('Hatlar: ${stops[i].routes.join(', ')}',
                              maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 12, color: p.muted)),
                      ]),
                    ),
                  ]),
                ),
              ),
          ],
        );
      },
    );
  }
}
