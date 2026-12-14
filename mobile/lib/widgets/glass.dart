// Liquid Glass, as on the web site: frosted, slightly saturated panels over the map, a
// thin bright rim and a soft highlight. The same on iPhone and Android.

import 'dart:ui' as ui;

import 'package:flutter/cupertino.dart';

import '../theme.dart';

// Only a plain blur: on iOS, Flutter blurs a native view underneath (the map) only with
// ImageFilter.blur, so no saturation or other filters are composed in.
final _frost = ui.ImageFilter.blur(sigmaX: 24, sigmaY: 24);

/// A frosted panel. [strong] is nearly opaque, for text-heavy surfaces.
class Glass extends StatelessWidget {
  const Glass({
    super.key,
    required this.child,
    this.radius = 22,
    this.strong = false,
    this.padding,
    this.shadow = true,
  });

  final Widget child;
  final double radius;
  final bool strong;
  final EdgeInsetsGeometry? padding;
  final bool shadow;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final shape = BorderRadius.circular(radius);
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: shape,
        boxShadow: shadow
            ? [BoxShadow(color: Color(p.dark ? 0x80000000 : 0x240F172A), blurRadius: 30, offset: const Offset(0, 8))]
            : null,
      ),
      child: ClipRRect(
        borderRadius: shape,
        child: BackdropFilter(
          filter: _frost,
          // The fill, then a soft highlight from the top and a thin bright rim, under the content (a
          // gradient would replace the fill if both were on one BoxDecoration).
          child: DecoratedBox(
            decoration: BoxDecoration(color: strong ? p.surfaceStrong : p.surface, borderRadius: shape),
            position: DecorationPosition.background,
            child: DecoratedBox(
              position: DecorationPosition.background,
              decoration: BoxDecoration(
                borderRadius: shape,
                border: Border.all(color: p.dark ? const Color(0x1FFFFFFF) : const Color(0xB3FFFFFF), width: 0.8),
                gradient: LinearGradient(
                  begin: Alignment.topCenter,
                  end: Alignment.bottomCenter,
                  colors: [(p.dark ? const Color(0x0FFFFFFF) : const Color(0x40FFFFFF)), const Color(0x00FFFFFF)],
                  stops: const [0, 0.35],
                ),
              ),
              child: Padding(padding: padding ?? EdgeInsets.zero, child: child),
            ),
          ),
        ),
      ),
    );
  }
}

/// A round glass button with an icon, for controls floating over the map.
class GlassIconButton extends StatelessWidget {
  const GlassIconButton({super.key, required this.icon, required this.onPressed, this.size = 44, this.color, this.label});

  final IconData icon;
  final VoidCallback? onPressed;
  final double size;
  final Color? color;
  final String? label;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Semantics(
      button: true,
      label: label,
      child: Pressable(
        onTap: onPressed,
        scale: 0.92,
        child: Glass(
          radius: size / 2,
          child: SizedBox.square(dimension: size, child: Icon(icon, size: size * 0.45, color: color ?? p.text)),
        ),
      ),
    );
  }
}

/// Shrinks slightly and dims while pressed, like an iOS control.
class Pressable extends StatefulWidget {
  const Pressable({super.key, required this.child, this.onTap, this.scale = 0.97, this.highlight = false, this.radius = 16});

  final Widget child;
  final VoidCallback? onTap;
  final double scale;
  final bool highlight;
  final double radius;

  @override
  State<Pressable> createState() => _PressableState();
}

class _PressableState extends State<Pressable> {
  bool _down = false;

  void _set(bool v) {
    if (widget.onTap != null && _down != v) setState(() => _down = v);
  }

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    Widget child = widget.child;
    if (widget.highlight) {
      child = AnimatedContainer(
        duration: const Duration(milliseconds: 120),
        decoration: BoxDecoration(
          color: _down ? p.hairline : const Color(0x00000000),
          borderRadius: BorderRadius.circular(widget.radius),
        ),
        child: child,
      );
    }
    return GestureDetector(
      behavior: HitTestBehavior.opaque,
      onTapDown: (_) => _set(true),
      onTapUp: (_) => _set(false),
      onTapCancel: () => _set(false),
      onTap: widget.onTap,
      child: AnimatedScale(
        scale: _down && !widget.highlight ? widget.scale : 1,
        duration: const Duration(milliseconds: 120),
        child: child,
      ),
    );
  }
}
