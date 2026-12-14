// The panel over the map, like Apple Maps: a frosted sheet that rests at three heights on a
// phone (a floating side panel on a tablet), with its own page stack inside.

import 'package:flutter/cupertino.dart';

import 'map/scene.dart';
import 'theme.dart';
import 'widgets/glass.dart';

/// Lets a page's header drag the sheet.
class SheetHandle extends InheritedWidget {
  const SheetHandle({
    super.key,
    required this.drag,
    required this.end,
    required this.toggle,
    required this.expand,
    required this.half,
    required super.child,
  });
  final void Function(double dy) drag;
  final void Function(double velocity) end;
  final VoidCallback toggle;

  /// Opens the sheet fully (for typing in search).
  final VoidCallback expand;

  /// Brings the sheet to half height, so the map shows what was opened.
  final VoidCallback half;

  static SheetHandle? of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<SheetHandle>();

  @override
  bool updateShouldNotify(SheetHandle oldWidget) => false;
}

/// A page's top part; dragging it moves the sheet.
class SheetHeader extends StatelessWidget {
  const SheetHeader({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final handle = SheetHandle.of(context);
    return GestureDetector(
      behavior: HitTestBehavior.translucent,
      onVerticalDragUpdate: handle == null ? null : (d) => handle.drag(d.delta.dy),
      onVerticalDragEnd: handle == null ? null : (d) => handle.end(d.velocity.pixelsPerSecond.dy),
      child: child,
    );
  }
}

class MapSheet extends StatefulWidget {
  const MapSheet({super.key, required this.child});
  final Widget child;

  @override
  State<MapSheet> createState() => _MapSheetState();
}

class _MapSheetState extends State<MapSheet> with SingleTickerProviderStateMixin {
  static const _stops = [0.24, 0.52, 0.86];
  late final AnimationController _size = AnimationController.unbounded(vsync: this, value: _stops[1]);
  double _available = 1;

  @override
  void initState() {
    super.initState();
    _size.addListener(_report);
  }

  @override
  void dispose() {
    _size.dispose();
    super.dispose();
  }

  void _report() => SceneController.instance.bottomInset = (_size.value.clamp(_stops.first, _stops[1])) * _available;

  void _drag(double dy) {
    _size.stop();
    _size.value = (_size.value - dy / _available).clamp(_stops.first - 0.04, _stops.last + 0.02);
  }

  void _settle(double velocity) {
    final v = -velocity / _available; // fraction per second, up is positive
    var target = _stops.reduce((a, b) => (a - _size.value).abs() < (b - _size.value).abs() ? a : b);
    if (v.abs() > 0.6) {
      target = v > 0
          ? _stops.firstWhere((s) => s > _size.value + 0.01, orElse: () => _stops.last)
          : _stops.lastWhere((s) => s < _size.value - 0.01, orElse: () => _stops.first);
    }
    _size.animateTo(target, duration: const Duration(milliseconds: 320), curve: Curves.easeOutCubic);
  }

  void _half() {
    if (_size.value > _stops[1] + 0.01) _size.animateTo(_stops[1], duration: const Duration(milliseconds: 320), curve: Curves.easeOutCubic);
  }

  void _expand() => _size.animateTo(_stops.last, duration: const Duration(milliseconds: 320), curve: Curves.easeOutCubic);

  void _toggle() => _settle(_size.value < _stops[1] - 0.01 ? -2000 : (_size.value < _stops.last - 0.01 ? -2000 : 2000));

  /// Pulling down at the top of the list moves the sheet down, as on iOS.
  bool _onScroll(ScrollNotification n) {
    if (n.depth != 0 || n.metrics.axis != Axis.vertical) return false;
    if (n is OverscrollNotification && n.dragDetails != null && n.overscroll < 0) {
      _drag(-n.overscroll);
    } else if (n is ScrollUpdateNotification && n.dragDetails != null && n.metrics.pixels < 0) {
      _drag(-(n.scrollDelta ?? 0));
    } else if (n is ScrollEndNotification && !_stops.contains(_size.value) && !_size.isAnimating) {
      _settle(n.dragDetails?.primaryVelocity ?? 0);
    }
    return false;
  }

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final media = MediaQuery.of(context);
    return LayoutBuilder(builder: (context, constraints) {
      final wide = constraints.maxWidth >= 720;
      final content = SheetHandle(
        drag: _drag,
        end: _settle,
        toggle: _toggle,
        expand: _expand,
        half: _half,
        child: NotificationListener<ScrollNotification>(onNotification: _onScroll, child: widget.child),
      );
      if (wide) {
        SceneController.instance.bottomInset = 0;
        return Stack(children: [Positioned(
          left: 12 + media.padding.left,
          top: media.padding.top + 12,
          bottom: 12 + media.padding.bottom,
          width: 400,
          child: Glass(radius: 26, child: content),
        )]);
      }
      _available = constraints.maxHeight - media.padding.top;
      _report();
      return Stack(children: [AnimatedBuilder(
        animation: _size,
        builder: (context, child) {
          final height = _size.value * _available;
          return Positioned(left: 0, right: 0, bottom: 0, height: height, child: child!);
        },
        child: Glass(
          radius: 28,
          child: Column(children: [
            SheetHeader(
              child: GestureDetector(
                onTap: _toggle,
                child: SizedBox(
                  height: 18,
                  width: double.infinity,
                  child: Center(
                    child: Container(
                      width: 38,
                      height: 5,
                      decoration: BoxDecoration(color: p.muted.withValues(alpha: 0.35), borderRadius: BorderRadius.circular(3)),
                    ),
                  ),
                ),
              ),
            ),
            Expanded(child: MediaQuery.removePadding(context: context, removeTop: true, child: content)),
          ]),
        ),
      )]);
    });
  }
}

/// A page in the sheet. Pages are see-through (the sheet's glass is behind them), so while a
/// new page slides in, the one underneath fades out; the iOS back swipe still works.
class SheetPageRoute<T> extends CupertinoPageRoute<T> {
  SheetPageRoute({required super.builder});

  static final _fadeOut = Tween<double>(begin: 1, end: 0).chain(CurveTween(curve: const Interval(0, 0.6)));

  @override
  Widget buildTransitions(BuildContext context, Animation<double> animation, Animation<double> secondaryAnimation, Widget child) {
    return super.buildTransitions(
      context,
      animation,
      secondaryAnimation,
      FadeTransition(opacity: secondaryAnimation.drive(_fadeOut), child: child),
    );
  }
}
