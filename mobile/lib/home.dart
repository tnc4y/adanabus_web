// The app's one screen: the map, the sheet over it with its own page stack, and the
// location button.

import 'package:flutter/cupertino.dart';

import 'data.dart';
import 'format.dart';
import 'map/scene.dart';
import 'map/transit_map.dart';
import 'models.dart';
import 'screens/favorites.dart';
import 'screens/line.dart';
import 'screens/lines.dart';
import 'screens/nearby.dart';
import 'screens/scene_owner.dart';
import 'screens/stop.dart';
import 'sheet.dart';
import 'state.dart';
import 'theme.dart';
import 'widgets/glass.dart';
import 'widgets/ui.dart';

final sheetNavigator = GlobalKey<NavigatorState>();

class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final media = MediaQuery.of(context);
    return CupertinoPageScaffold(
      child: Stack(children: [
        const Positioned.fill(child: TransitMap()),
        Positioned.fill(
          child: MapSheet(
            child: NavigatorPopHandler(
              onPopWithResult: (_) => sheetNavigator.currentState?.maybePop(),
              child: Navigator(
                key: sheetNavigator,
                observers: [sheetRoutes],
                onGenerateRoute: (_) => SheetPageRoute(builder: (_) => const RootPage()),
              ),
            ),
          ),
        ),
        Positioned(
          right: 12 + media.padding.right,
          top: media.padding.top + 10,
          child: ListenableBuilder(
            listenable: Location.instance,
            builder: (context, _) {
              final loc = Location.instance;
              return GlassIconButton(
                icon: loc.status == GeoStatus.on ? CupertinoIcons.location_fill : CupertinoIcons.location,
                color: loc.status == GeoStatus.on ? Palette.of(context).accent : null,
                label: 'Konumum',
                onPressed: () async {
                  await loc.start();
                  final here = loc.position;
                  if (here != null) SceneController.instance.focusOn(here, zoom: 16);
                },
              );
            },
          ),
        ),
      ]),
    );
  }
}

/// The sheet's first page: brand, search, and the tabs.
class RootPage extends StatefulWidget {
  const RootPage({super.key});

  @override
  State<RootPage> createState() => _RootPageState();
}

class _RootPageState extends State<RootPage> {
  int _tab = 0;
  final _search = TextEditingController();
  final _focus = FocusNode();
  String _query = '';

  @override
  void initState() {
    super.initState();
    _focus.addListener(() {
      if (_focus.hasFocus) SheetHandle.of(context)?.expand();
    });
  }

  @override
  void dispose() {
    _search.dispose();
    _focus.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Column(children: [
      SheetHeader(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 10),
          child: Column(children: [
            Row(children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(11),
                  gradient: const LinearGradient(colors: [Color(0xFF3B8BFF), Color(0xFF0A5BE0)], begin: Alignment.topLeft, end: Alignment.bottomRight),
                ),
                child: const Icon(CupertinoIcons.bus, color: Color(0xFFFFFFFF), size: 21),
              ),
              const SizedBox(width: 11),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('AdanaBus', style: textStyle(context, size: 18, weight: FontWeight.w700)),
                  Text('Canlı otobüs takibi', style: textStyle(context, size: 12.5, color: p.muted)),
                ]),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
                decoration: BoxDecoration(color: p.success.withValues(alpha: 0.13), borderRadius: BorderRadius.circular(999)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Container(width: 7, height: 7, decoration: BoxDecoration(color: p.success, shape: BoxShape.circle)),
                  const SizedBox(width: 5),
                  Text('Canlı', style: textStyle(context, size: 12, weight: FontWeight.w600, color: p.success)),
                ]),
              ),
            ]),
            const SizedBox(height: 12),
            CupertinoSearchTextField(
              controller: _search,
              focusNode: _focus,
              placeholder: 'Hat ya da durak ara',
              style: textStyle(context, size: 16),
              backgroundColor: p.hairline,
              onChanged: (v) => setState(() => _query = v.trim()),
            ),
            if (_query.isEmpty) ...[
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: CupertinoSlidingSegmentedControl<int>(
                  groupValue: _tab,
                  backgroundColor: p.hairline,
                  thumbColor: p.dark ? const Color(0xFF3A3F4B) : const Color(0xFFFFFFFF),
                  onValueChanged: (v) => setState(() => _tab = v ?? 0),
                  children: {
                    0: _segment(context, 'Yakınımda'),
                    1: _segment(context, 'Hatlar'),
                    2: _segment(context, 'Favoriler'),
                  },
                ),
              ),
            ],
          ]),
        ),
      ),
      Expanded(
        child: _query.isNotEmpty
            ? SearchResults(query: _query)
            : switch (_tab) {
                0 => const NearbyTab(),
                1 => const LinesTab(),
                _ => const FavoritesTab(),
              },
      ),
    ]);
  }

  Widget _segment(BuildContext context, String label) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Text(label, style: textStyle(context, size: 13.5, weight: FontWeight.w600)),
      );
}

/// Lines and stops matching what was typed.
class SearchResults extends StatefulWidget {
  const SearchResults({super.key, required this.query});
  final String query;

  @override
  State<SearchResults> createState() => _SearchResultsState();
}

class _SearchResultsState extends State<SearchResults> with SceneOwner {
  @override
  Scene buildScene() => Scene.empty;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final q = fold(widget.query);
    return ListenableBuilder(
      listenable: Listenable.merge([AppData.routes, AppData.stops]),
      builder: (context, _) {
        final lines = [
          for (final r in AppData.routes.data ?? const <RouteInfo>[])
            if (fold(r.code).startsWith(q) || fold(r.name).contains(q)) r,
        ]..sort((a, b) => (fold(a.code).startsWith(q) ? 0 : 1).compareTo(fold(b.code).startsWith(q) ? 0 : 1));
        final stops = [
          for (final s in AppData.stops.data ?? const <Stop>[])
            if (fold(s.name).contains(q) || s.id == widget.query) s,
        ];
        if (AppData.routes.data == null && AppData.stops.data == null) return const Skeleton();
        if (lines.isEmpty && stops.isEmpty) {
          return const EmptyNote(icon: CupertinoIcons.search, title: 'Sonuç yok', text: 'Hat numarasını ya da durak adını yazmayı dene.');
        }
        return ListView(
          padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 20),
          keyboardDismissBehavior: ScrollViewKeyboardDismissBehavior.onDrag,
          children: [
            if (lines.isNotEmpty) SectionTitle('Hatlar', trailing: '${lines.length}'),
            for (final r in lines.take(12)) LineRow(route: r),
            if (stops.isNotEmpty) SectionTitle('Duraklar', trailing: '${stops.length}'),
            for (final s in stops.take(30))
              Pressable(
                highlight: true,
                onTap: () => openStop(context, s.id, name: s.name),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
                  child: Row(children: [
                    Icon(CupertinoIcons.location_solid, size: 18, color: p.muted),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(prettyName(s.name), style: textStyle(context, size: 15, weight: FontWeight.w600)),
                        if (s.routes.isNotEmpty)
                          Text('Hatlar: ${s.routes.take(8).join(', ')}',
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

void _open(BuildContext context, Widget page) {
  FocusManager.instance.primaryFocus?.unfocus();
  SheetHandle.of(context)?.half();
  Navigator.of(context).push(SheetPageRoute(builder: (_) => page));
}

void openLine(BuildContext context, String code, {String? dir, String? vehicle, String? stop}) {
  final info = AppData.route(code);
  final d = dir ?? (info != null && info.directions.isNotEmpty ? info.directions.first.dir : '0');
  _open(context, LineScreen(code: code, dir: d, vehicle: vehicle, stop: stop));
}

void openStop(BuildContext context, String id, {String? name}) => _open(context, StopScreen(id: id, name: name));
