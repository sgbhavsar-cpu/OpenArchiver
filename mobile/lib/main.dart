import 'package:material_ui/material_ui.dart';

import 'api.dart';
import 'screens/home.dart';
import 'screens/login.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final api = Api();
  await api.restore();
  runApp(MailArchiveApp(api));
}

/// Makes the signed-in connection available to every screen.
class AppScope extends InheritedWidget {
  const AppScope({super.key, required this.api, required super.child});
  final Api api;

  static Api of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<AppScope>()!.api;

  @override
  bool updateShouldNotify(AppScope old) => api != old.api;
}

class MailArchiveApp extends StatefulWidget {
  const MailArchiveApp(this.api, {super.key});
  final Api api;

  @override
  State<MailArchiveApp> createState() => _MailArchiveAppState();
}

class _MailArchiveAppState extends State<MailArchiveApp> {
  final _navigator = GlobalKey<NavigatorState>();
  late bool _signedIn = widget.api.signedIn;

  @override
  void initState() {
    super.initState();
    widget.api.addListener(_changed);
  }

  @override
  void dispose() {
    widget.api.removeListener(_changed);
    super.dispose();
  }

  void _changed() {
    if (_signedIn == widget.api.signedIn) return;
    // A session can end while a message is open.
    _navigator.currentState?.popUntil((route) => route.isFirst);
    setState(() => _signedIn = widget.api.signedIn);
  }

  @override
  Widget build(BuildContext context) => AppScope(
    api: widget.api,
    child: MaterialApp(
      title: 'Mail Archive',
      navigatorKey: _navigator,
      debugShowCheckedModeBanner: false,
      theme: appTheme(Brightness.light),
      darkTheme: appTheme(Brightness.dark),
      home: _signedIn ? const HomeScreen() : const LoginScreen(),
    ),
  );
}
