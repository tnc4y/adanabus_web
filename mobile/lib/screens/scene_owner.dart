// A screen in the sheet that tells the map what to draw. When it is on top of the sheet's
// page stack (pushed, or back on top after a pop), its scene goes to the map.

import 'package:flutter/widgets.dart';

import '../map/scene.dart';

final sheetRoutes = RouteObserver<ModalRoute<void>>();

mixin SceneOwner<T extends StatefulWidget> on State<T> implements RouteAware {
  Scene buildScene();

  ModalRoute<void>? _route;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => updateScene());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final route = ModalRoute.of(context);
    if (route != null && route != _route) {
      if (_route != null) sheetRoutes.unsubscribe(this);
      _route = route;
      sheetRoutes.subscribe(this, route);
    }
  }

  @override
  void dispose() {
    sheetRoutes.unsubscribe(this);
    super.dispose();
  }

  /// Sends this screen's scene to the map, if it is the one showing.
  void updateScene() {
    if (!mounted) return;
    final route = _route;
    if (route != null && !route.isCurrent) return;
    SceneController.instance.show(buildScene());
  }

  @override
  void didPush() {}

  @override
  void didPopNext() => updateScene();

  @override
  void didPop() {}

  @override
  void didPushNext() {}
}
