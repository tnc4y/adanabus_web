// AdanaBus: live buses in Adana. An iOS-style app on every phone, with the same engine and
// Liquid Glass look as the web site (https://tnc4y.github.io/adanabus_web/).

import 'package:flutter/cupertino.dart';
import 'package:flutter/services.dart';

import 'data.dart';
import 'engine/engine.dart';
import 'home.dart';
import 'state.dart';
import 'theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  Engine.instance.warmUp();
  Favorites.instance.load();
  Location.instance.resume();
  // Start loading the line list and the stop catalogue (search, line names).
  AppData.routes;
  AppData.stops;
  runApp(const AdanaBusApp());
}

class AdanaBusApp extends StatefulWidget {
  const AdanaBusApp({super.key});

  @override
  State<AdanaBusApp> createState() => _AdanaBusAppState();
}

class _AdanaBusAppState extends State<AdanaBusApp> {
  late final AppLifecycleListener _life = AppLifecycleListener(
    onStateChange: (state) {
      final visible = state == AppLifecycleState.resumed;
      if (appVisible.value == visible) return;
      appVisible.value = visible;
      Engine.instance.setVisible(visible);
    },
  );

  @override
  void initState() {
    super.initState();
    _life;
  }

  @override
  void dispose() {
    _life.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final brightness = MediaQuery.platformBrightnessOf(context);
    final p = brightness == Brightness.dark ? Palette.night : Palette.light;
    SystemChrome.setSystemUIOverlayStyle(brightness == Brightness.dark ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark);
    return CupertinoApp(
      title: 'AdanaBus',
      debugShowCheckedModeBanner: false,
      theme: CupertinoThemeData(
        brightness: brightness,
        primaryColor: p.accent,
        scaffoldBackgroundColor: p.bg,
        textTheme: CupertinoTextThemeData(primaryColor: p.accent, textStyle: TextStyle(color: p.text, fontSize: 15)),
      ),
      home: const HomeScreen(),
    );
  }
}
