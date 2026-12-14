// A short live list of what is coming to a stop, for stop cards (web: ArrivalsPreview).

import 'package:flutter/cupertino.dart';

import '../api.dart';
import '../format.dart';
import '../home.dart';
import '../models.dart';
import '../state.dart';
import '../theme.dart';
import '../widgets/glass.dart';
import '../widgets/ui.dart';

class ArrivalsPreview extends StatefulWidget {
  const ArrivalsPreview({super.key, required this.stopId, this.max = 3});
  final String stopId;
  final int max;

  @override
  State<ArrivalsPreview> createState() => _ArrivalsPreviewState();
}

class _ArrivalsPreviewState extends State<ArrivalsPreview> {
  late final Poller<StopArrivals> _poll = Poller(() => Api.stop(widget.stopId), interval: const Duration(seconds: 20));

  @override
  void dispose() {
    _poll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return ListenableBuilder(
      listenable: _poll,
      builder: (context, _) {
        final data = _poll.data;
        final muted = textStyle(context, size: 12.5, color: p.muted);
        if (data == null && _poll.error != null) return Text('Varış bilgisi alınamadı.', style: muted);
        if (data == null) {
          return Row(children: [
            for (var i = 0; i < 2; i++)
              Container(
                width: 74,
                height: 28,
                margin: const EdgeInsets.only(right: 8),
                decoration: BoxDecoration(color: p.hairline, borderRadius: BorderRadius.circular(9)),
              ),
          ]);
        }
        if (data.arrivals.isEmpty) return Text('Şu an yaklaşan otobüs görünmüyor.', style: muted);
        return Wrap(spacing: 8, runSpacing: 8, children: [
          for (final a in data.arrivals.take(widget.max))
            Pressable(
              onTap: () => a.dir.isEmpty ? openStop(context, widget.stopId) : openLine(context, a.route, dir: a.dir, vehicle: a.vehicleId, stop: widget.stopId),
              child: Container(
                padding: const EdgeInsets.fromLTRB(3, 3, 9, 3),
                decoration: BoxDecoration(color: p.hairline, borderRadius: BorderRadius.circular(10)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  LineBadge(a.route, small: true),
                  const SizedBox(width: 7),
                  Text(formatMinutes(a.minutes),
                      style: textStyle(context, size: 13, weight: FontWeight.w600, tabular: true,
                          color: a.minutes != null && a.minutes! <= 1 ? p.success : null)),
                ]),
              ),
            ),
        ]);
      },
    );
  }
}
