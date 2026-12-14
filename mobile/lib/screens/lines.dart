// Every line, as a list (web: LinesView).

import 'package:flutter/cupertino.dart';

import '../data.dart';
import '../format.dart';
import '../home.dart';
import '../map/scene.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets/glass.dart';
import '../widgets/ui.dart';
import 'scene_owner.dart';

class LinesTab extends StatefulWidget {
  const LinesTab({super.key});

  @override
  State<LinesTab> createState() => _LinesTabState();
}

class _LinesTabState extends State<LinesTab> with SceneOwner {
  @override
  Scene buildScene() => Scene.empty;

  @override
  Widget build(BuildContext context) {
    return Polled<List<RouteInfo>>(
      poller: AppData.routes,
      builder: (context, routes) => ListView.builder(
        padding: EdgeInsets.only(bottom: MediaQuery.paddingOf(context).bottom + 20),
        itemCount: routes.length + 1,
        itemBuilder: (context, i) => i == 0 ? SectionTitle('Hatlar', trailing: '${routes.length}') : LineRow(route: routes[i - 1]),
      ),
    );
  }
}

class LineRow extends StatelessWidget {
  const LineRow({super.key, required this.route});
  final RouteInfo route;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Pressable(
      highlight: true,
      onTap: () => openLine(context, route.code),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
        child: Row(children: [
          LineBadge(route.code),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(prettyName(route.name), maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 15, weight: FontWeight.w600)),
              Text(route.directions.length > 1 ? 'Gidiş – dönüş' : 'Tek yön / ring', style: textStyle(context, size: 12.5, color: p.muted)),
            ]),
          ),
          Icon(CupertinoIcons.chevron_right, size: 15, color: p.muted.withValues(alpha: 0.6)),
        ]),
      ),
    );
  }
}
