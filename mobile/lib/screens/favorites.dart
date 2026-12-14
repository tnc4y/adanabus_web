// Saved stops and lines (web: FavoritesView).

import 'package:flutter/cupertino.dart';

import '../format.dart';
import '../home.dart';
import '../map/scene.dart';
import '../models.dart';
import '../state.dart';
import '../theme.dart';
import '../widgets/glass.dart';
import '../widgets/ui.dart';
import 'arrivals_preview.dart';
import 'scene_owner.dart';

class FavoritesTab extends StatefulWidget {
  const FavoritesTab({super.key});

  @override
  State<FavoritesTab> createState() => _FavoritesTabState();
}

class _FavoritesTabState extends State<FavoritesTab> with SceneOwner {
  final _fav = Favorites.instance;

  @override
  void initState() {
    super.initState();
    _fav.addListener(updateScene);
  }

  @override
  void dispose() {
    _fav.removeListener(updateScene);
    super.dispose();
  }

  @override
  Scene buildScene() => Scene(
        stops: [for (final s in _fav.stops) ScenePin(id: s.id, name: s.name, lat: s.lat, lng: s.lng)],
        frame: [for (final s in _fav.stops) LatLngPoint(s.lat, s.lng)],
        frameKey: _fav.stops.isEmpty ? null : 'favorites:${_fav.stops.length}',
        onStop: (id) => openStop(context, id),
      );

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return ListenableBuilder(
      listenable: _fav,
      builder: (context, _) {
        if (_fav.stops.isEmpty && _fav.lines.isEmpty) {
          return const EmptyNote(
            icon: CupertinoIcons.star,
            title: 'Henüz favori yok',
            text: 'Bir durağı ya da hattı açıp yıldıza dokununca burada görünür.',
          );
        }
        return ListView(
          padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 20),
          children: [
            if (_fav.stops.isNotEmpty) const SectionTitle('Duraklar'),
            for (final s in _fav.stops)
              Pressable(
                highlight: true,
                onTap: () => openStop(context, s.id, name: s.name),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const Icon(CupertinoIcons.star_fill, size: 18, color: Color(0xFFF5A524)),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(prettyName(s.name), style: textStyle(context, size: 15, weight: FontWeight.w600)),
                        const SizedBox(height: 8),
                        ArrivalsPreview(stopId: s.id),
                      ]),
                    ),
                  ]),
                ),
              ),
            if (_fav.lines.isNotEmpty) const SectionTitle('Hatlar'),
            for (final l in _fav.lines)
              Pressable(
                highlight: true,
                onTap: () => openLine(context, l.code, dir: l.dir),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
                  child: Row(children: [
                    LineBadge(l.code),
                    const SizedBox(width: 12),
                    Expanded(child: Text(prettyName(l.name), style: textStyle(context, size: 15, weight: FontWeight.w600))),
                    Icon(CupertinoIcons.chevron_right, size: 15, color: p.muted.withValues(alpha: 0.6)),
                  ]),
                ),
              ),
          ],
        );
      },
    );
  }
}
