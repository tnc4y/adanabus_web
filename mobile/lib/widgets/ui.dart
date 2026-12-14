// Small building blocks shared by the screens (the web site's src/components/ui.tsx).

import 'package:flutter/cupertino.dart';

import '../format.dart';
import '../models.dart';
import '../state.dart';
import '../theme.dart';
import 'glass.dart';

TextStyle textStyle(BuildContext context, {double size = 15, FontWeight weight = FontWeight.w400, Color? color, bool tabular = false}) {
  final p = Palette.of(context);
  return TextStyle(
    fontSize: size,
    fontWeight: weight,
    color: color ?? p.text,
    letterSpacing: size >= 20 ? -0.4 : -0.1,
    height: 1.25,
    fontFeatures: tabular ? const [FontFeature.tabularFigures()] : null,
    decoration: TextDecoration.none,
  );
}

/// The line number in its colour.
class LineBadge extends StatelessWidget {
  const LineBadge(this.code, {super.key, this.small = false});
  final String code;
  final bool small;

  @override
  Widget build(BuildContext context) {
    final long = code.length > 3;
    return Container(
      constraints: BoxConstraints(minWidth: small ? 30 : 40),
      height: small ? 22 : 28,
      padding: EdgeInsets.symmetric(horizontal: long ? 5 : 7),
      alignment: Alignment.center,
      decoration: BoxDecoration(color: routeColor(code), borderRadius: BorderRadius.circular(small ? 7 : 9)),
      child: Text(
        code,
        style: TextStyle(
          color: const Color(0xFFFFFFFF),
          fontSize: small ? (long ? 10 : 12) : (long ? 11.5 : 14),
          fontWeight: FontWeight.w800,
          letterSpacing: -0.3,
          decoration: TextDecoration.none,
        ),
      ),
    );
  }
}

class SectionTitle extends StatelessWidget {
  const SectionTitle(this.title, {super.key, this.trailing});
  final String title;
  final String? trailing;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 8),
      child: Row(children: [
        Expanded(
          child: Text(title.toUpperCase(),
              style: textStyle(context, size: 12, weight: FontWeight.w700, color: p.muted).copyWith(letterSpacing: 0.6)),
        ),
        if (trailing != null) Text(trailing!, style: textStyle(context, size: 12, color: p.muted, tabular: true)),
      ]),
    );
  }
}

class Note extends StatelessWidget {
  const Note(this.text, {super.key, this.icon, this.action, this.onAction});
  final String text;
  final IconData? icon;
  final String? action;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 6, 16, 6),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: p.hairline, borderRadius: BorderRadius.circular(16)),
      child: Row(children: [
        if (icon != null) ...[
          Container(
            width: 38,
            height: 38,
            decoration: BoxDecoration(color: p.accent.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(11)),
            child: Icon(icon, color: p.accent, size: 20),
          ),
          const SizedBox(width: 12),
        ],
        Expanded(child: Text(text, style: textStyle(context, size: 13, color: p.muted))),
        if (action != null) ...[
          const SizedBox(width: 10),
          CupertinoButton(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
            minimumSize: Size.zero,
            color: p.accent,
            borderRadius: BorderRadius.circular(999),
            onPressed: onAction,
            child: Text(action!, style: textStyle(context, size: 13.5, weight: FontWeight.w600, color: const Color(0xFFFFFFFF))),
          ),
        ],
      ]),
    );
  }
}

class ErrorNote extends StatelessWidget {
  const ErrorNote(this.message, {super.key, this.onRetry});
  final String message;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) =>
      Note(message, icon: CupertinoIcons.exclamationmark_triangle, action: onRetry == null ? null : 'Tekrar dene', onAction: onRetry);
}

class EmptyNote extends StatelessWidget {
  const EmptyNote({super.key, required this.icon, required this.title, required this.text});
  final IconData icon;
  final String title, text;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(32, 28, 32, 28),
      child: Column(children: [
        Icon(icon, size: 34, color: p.muted),
        const SizedBox(height: 10),
        Text(title, textAlign: TextAlign.center, style: textStyle(context, size: 16, weight: FontWeight.w600)),
        const SizedBox(height: 4),
        Text(text, textAlign: TextAlign.center, style: textStyle(context, size: 13.5, color: p.muted)),
      ]),
    );
  }
}

class Skeleton extends StatelessWidget {
  const Skeleton({super.key, this.rows = 4});
  final int rows;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    Widget bar(double w, double h) =>
        Container(width: w, height: h, decoration: BoxDecoration(color: p.hairline, borderRadius: BorderRadius.circular(8)));
    return Column(children: [
      for (var i = 0; i < rows; i++)
        Padding(
          padding: const EdgeInsets.fromLTRB(20, 10, 20, 10),
          child: Row(children: [
            bar(40, 28),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                bar(170, 13),
                const SizedBox(height: 7),
                bar(110, 11),
              ]),
            ),
          ]),
        ),
    ]);
  }
}

class PhaseBadge extends StatelessWidget {
  const PhaseBadge(this.phase, {super.key});
  final String phase;

  @override
  Widget build(BuildContext context) {
    final tone = phaseTone(phase, Palette.of(context).dark);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 3),
      decoration: BoxDecoration(color: tone.bg, borderRadius: BorderRadius.circular(7)),
      child: Text(phaseShort[phase] ?? phase, style: textStyle(context, size: 11.5, weight: FontWeight.w600, color: tone.fg)),
    );
  }
}

/// The big minutes at the end of a row: "3 dk", or "Geliyor" in green.
class Minutes extends StatelessWidget {
  const Minutes({super.key, required this.minutes, this.stopsAway, this.struck = false});
  final int? minutes;
  final int? stopsAway;
  final bool struck;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final soon = minutes != null && minutes! <= 1;
    return Opacity(
      opacity: struck ? 0.5 : 1,
      child: Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisSize: MainAxisSize.min, children: [
        Text(
          formatMinutes(minutes),
          style: textStyle(context, size: 17, weight: FontWeight.w700, color: soon ? p.success : null, tabular: true)
              .copyWith(decoration: struck ? TextDecoration.lineThrough : null),
        ),
        if (stopsAway != null)
          Text(stopsAway == 0 ? 'durakta' : '$stopsAway durak önce',
              style: textStyle(context, size: 11.5, color: p.muted, tabular: true)),
      ]),
    );
  }
}

class Amenities extends StatelessWidget {
  const Amenities({super.key, required this.accessible, required this.ac, required this.bike});
  final bool accessible, ac, bike; // no bicycle glyph in the iOS icon set

  @override
  Widget build(BuildContext context) {
    final c = Palette.of(context).muted;
    return Row(mainAxisSize: MainAxisSize.min, children: [
      if (accessible) Padding(padding: const EdgeInsets.only(left: 4), child: Icon(CupertinoIcons.person_crop_circle, size: 13, color: c)),
      if (ac) Padding(padding: const EdgeInsets.only(left: 4), child: Icon(CupertinoIcons.snow, size: 13, color: c)),
    ]);
  }
}

/// A one-line warning under an arrival when the bus is not behaving like a bus on its way.
({bool danger, String text})? arrivalWarning(Arrival a) {
  final since = a.phaseSince;
  final minutes = since == null ? 0 : ((DateTime.now().millisecondsSinceEpoch - since) / 60000).round();
  return switch (a.phase) {
    'leaving' => (danger: true, text: '${a.note ?? 'Güzergâhtan ayrıldı'} · gelmeyebilir'),
    'lost' => (danger: false, text: 'Canlı yayından düştü, süre güvenilir değil'),
    'offRoute' => (danger: false, text: a.note ?? 'Güzergâh dışında'),
    'stuck' => minutes >= 2 ? (danger: false, text: '${a.note ?? 'Duruyor'} · $minutes dk') : null,
    'jam' => (danger: false, text: 'Yoğun trafikte, gecikebilir'),
    'terminal' => (danger: false, text: 'Henüz ilk duraktan kalkmadı'),
    _ => null,
  };
}

class ArrivalRow extends StatelessWidget {
  const ArrivalRow(this.a, {super.key, this.onTap});
  final Arrival a;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final warning = arrivalWarning(a);
    return Pressable(
      onTap: onTap,
      highlight: true,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        child: Row(children: [
          LineBadge(a.route),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(prettyName(a.headSign).isEmpty ? '${a.route} numaralı hat' : prettyName(a.headSign),
                  maxLines: 1, overflow: TextOverflow.ellipsis, style: textStyle(context, size: 15, weight: FontWeight.w600)),
              const SizedBox(height: 2),
              Row(children: [
                if (a.plate.isNotEmpty) Text(a.plate, style: textStyle(context, size: 12, color: p.muted, tabular: true)),
                if (a.speedKmh != null) ...[
                  const SizedBox(width: 8),
                  Text('${a.speedKmh!.round()} km/sa', style: textStyle(context, size: 12, color: p.muted, tabular: true)),
                ],
                Amenities(accessible: a.accessible, ac: a.ac, bike: a.bike),
              ]),
              if (warning != null) ...[
                const SizedBox(height: 3),
                Row(children: [
                  Icon(warning.danger ? CupertinoIcons.exclamationmark_triangle_fill : CupertinoIcons.clock,
                      size: 12, color: warning.danger ? p.danger : p.warning),
                  const SizedBox(width: 4),
                  Expanded(
                    child: Text(warning.text,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: textStyle(context, size: 12, weight: FontWeight.w500, color: warning.danger ? p.danger : p.warning)),
                  ),
                ]),
              ],
            ]),
          ),
          const SizedBox(width: 8),
          Minutes(minutes: a.minutes, stopsAway: a.stopsAway, struck: a.phase == 'leaving'),
        ]),
      ),
    );
  }
}

/// A round, translucent back button for the top of a pushed screen.
class BackButton extends StatelessWidget {
  const BackButton({super.key});

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Pressable(
      onTap: () => Navigator.of(context).maybePop(),
      scale: 0.9,
      child: Container(
        width: 34,
        height: 34,
        decoration: BoxDecoration(color: p.hairline, shape: BoxShape.circle),
        child: Icon(CupertinoIcons.chevron_back, size: 18, color: p.text),
      ),
    );
  }
}

class FavButton extends StatelessWidget {
  const FavButton({super.key, required this.on, required this.onTap});
  final bool on;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Pressable(
      onTap: onTap,
      scale: 0.9,
      child: Container(
        width: 34,
        height: 34,
        decoration: BoxDecoration(color: p.hairline, shape: BoxShape.circle),
        child: Icon(on ? CupertinoIcons.star_fill : CupertinoIcons.star,
            size: 17, color: on ? const Color(0xFFF5A524) : p.text),
      ),
    );
  }
}

/// Rebuilds with a poller's data, and shows its first load and errors.
class Polled<T> extends StatelessWidget {
  const Polled({super.key, required this.poller, required this.builder, this.loading, this.onRetry});
  final Poller<T> poller;
  final Widget Function(BuildContext context, T data) builder;
  final Widget? loading;
  final VoidCallback? onRetry;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: poller,
      builder: (context, _) {
        final data = poller.data;
        final error = poller.error;
        if (data == null && error != null) {
          return Align(alignment: Alignment.topCenter, child: ErrorNote(error, onRetry: onRetry ?? () => poller.refresh()));
        }
        if (data == null) return loading ?? const Skeleton();
        return builder(context, data as T);
      },
    );
  }
}
