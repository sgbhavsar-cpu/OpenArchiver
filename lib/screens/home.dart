import 'package:material_ui/material_ui.dart';

import '../api.dart';
import '../feed.dart';
import '../main.dart';
import '../models.dart';
import '../widgets.dart';
import 'search.dart';

/// Where the mail list is looking. No source means every account.
class Scope {
  const Scope([this.source, this.folder]);
  final Source? source;
  final FolderNode? folder;
  String get title => folder?.name ?? source?.name ?? 'All mail';
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  int _tab = 0;
  final _mail = GlobalKey<ScaffoldState>();
  bool _drawerOpen = false;
  Scope _scope = const Scope();
  bool _attachmentsOnly = false;
  MailFeed? _feed;
  Future<List<Source>>? _sources;
  final Map<String, Future<List<FolderNode>>> _folders = {};

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _sources ??= AppScope.of(context).sources();
    _feed ??= _newFeed();
  }

  @override
  void dispose() {
    _feed?.dispose();
    super.dispose();
  }

  MailFeed _newFeed() => MailFeed(AppScope.of(context), {
    'sources': ?_scope.source?.id,
    'folder': ?_scope.folder?.path,
    if (_attachmentsOnly) 'hasAttachments': 'true',
    'sort': 'date_desc',
  });

  void _reload() {
    final old = _feed;
    setState(() => _feed = _newFeed());
    old?.dispose();
  }

  void _show(Scope scope) {
    Navigator.pop(context);
    _scope = scope;
    _reload();
  }

  Future<void> _refresh() async {
    _folders.clear();
    _sources = AppScope.of(context).sources();
    _reload();
  }

  @override
  Widget build(BuildContext context) {
    final api = AppScope.of(context);
    final mail = Scaffold(
      key: _mail,
      onDrawerChanged: (open) => setState(() => _drawerOpen = open),
      appBar: AppBar(
        leading: Builder(
          builder: (context) => IconButton(
            tooltip: 'Folders',
            onPressed: () => Scaffold.of(context).openDrawer(),
            icon: Avatar(api.userName, radius: 16),
          ),
        ),
        title: Text(_scope.title),
        actions: [
          IconButton(
            tooltip: 'Search',
            onPressed: () => setState(() => _tab = 1),
            icon: const Icon(Icons.search),
          ),
        ],
      ),
      drawer: _drawer(api),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
            child: Row(
              children: [
                if (_scope.folder != null)
                  Expanded(
                    child: Text(
                      _scope.source!.name,
                      overflow: TextOverflow.ellipsis,
                      style: Theme.of(context).textTheme.labelMedium,
                    ),
                  )
                else
                  const Spacer(),
                FilterChip(
                  avatar: const Icon(Icons.attach_file, size: 16),
                  label: const Text('Attachments'),
                  selected: _attachmentsOnly,
                  showCheckmark: false,
                  onSelected: (value) {
                    _attachmentsOnly = value;
                    _reload();
                  },
                ),
              ],
            ),
          ),
          const Divider(),
          Expanded(child: MailList(_feed!, onRefresh: _refresh)),
        ],
      ),
    );

    // Back closes the folders, then returns to Mail, and only then leaves.
    return PopScope(
      canPop: _tab == 0 && !_drawerOpen,
      onPopInvokedWithResult: (didPop, _) {
        if (didPop) return;
        if (_drawerOpen) {
          _mail.currentState?.closeDrawer();
        } else {
          setState(() => _tab = 0);
        }
      },
      child: Scaffold(
        body: IndexedStack(
          index: _tab,
          children: [mail, const SearchScreen(), _account(api)],
        ),
        bottomNavigationBar: NavigationBar(
          height: 64,
          selectedIndex: _tab,
          onDestinationSelected: (index) => setState(() => _tab = index),
          destinations: const [
            NavigationDestination(
              icon: Icon(Icons.mail_outline),
              selectedIcon: Icon(Icons.mail),
              label: 'Mail',
            ),
            NavigationDestination(icon: Icon(Icons.search), label: 'Search'),
            NavigationDestination(
              icon: Icon(Icons.person_outline),
              selectedIcon: Icon(Icons.person),
              label: 'Account',
            ),
          ],
        ),
      ),
    );
  }

  Widget _account(Api api) => Scaffold(
    appBar: AppBar(title: const Text('Account')),
    body: ListView(
      children: [
        ListTile(
          leading: Avatar(api.userName),
          title: Text(api.userName),
          subtitle: Text(api.userEmail),
        ),
        const Divider(),
        ListTile(
          leading: const Icon(Icons.dns_outlined),
          title: const Text('Server'),
          subtitle: Text(api.server),
        ),
        ListTile(
          leading: const Icon(Icons.logout),
          title: const Text('Sign out'),
          onTap: api.signOut,
        ),
      ],
    ),
  );

  Widget _drawer(Api api) => Drawer(
    child: SafeArea(
      child: ListView(
        padding: EdgeInsets.zero,
        children: [
          ListTile(
            leading: Avatar(api.userName),
            title: Text(
              api.userName,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            subtitle: Text(api.userEmail, overflow: TextOverflow.ellipsis),
          ),
          const Divider(),
          ListTile(
            leading: const Icon(Icons.all_inbox_outlined),
            title: const Text('All mail'),
            selected: _scope.source == null,
            onTap: () => _show(const Scope()),
          ),
          FutureBuilder<List<Source>>(
            future: _sources,
            builder: (context, snapshot) => Column(
              children: [
                for (final source in snapshot.data ?? <Source>[])
                  ExpansionTile(
                    key: PageStorageKey(source.id),
                    leading: const Icon(Icons.account_circle_outlined),
                    title: Text(source.name, overflow: TextOverflow.ellipsis),
                    initiallyExpanded: _scope.source?.id == source.id,
                    shape: const Border(),
                    children: [_SourceFolders(this, api, source)],
                  ),
              ],
            ),
          ),
        ],
      ),
    ),
  );
}

/// The folders of one account, fetched when it is first opened.
class _SourceFolders extends StatelessWidget {
  const _SourceFolders(this.home, this.api, this.source);
  final _HomeScreenState home;
  final Api api;
  final Source source;

  @override
  Widget build(BuildContext context) => FutureBuilder<List<FolderNode>>(
    future: home._folders.putIfAbsent(source.id, () => api.folders(source.id)),
    builder: (context, snapshot) {
      if (snapshot.hasError) {
        return ListTile(title: Text('${snapshot.error}'));
      }
      if (!snapshot.hasData) {
        return const Padding(
          padding: EdgeInsets.all(12),
          child: CircularProgressIndicator(),
        );
      }
      final rows = <Widget>[
        _row(
          context,
          const Icon(Icons.all_inbox_outlined),
          'All folders',
          0,
          null,
          null,
        ),
      ];
      void add(List<FolderNode> nodes, int depth) {
        for (final node in nodes) {
          rows.add(
            _row(
              context,
              Icon(_icon(node.name)),
              node.name,
              depth,
              node,
              node.count,
            ),
          );
          add(node.children, depth + 1);
        }
      }

      add(snapshot.data!, 0);
      return Column(children: rows);
    },
  );

  static IconData _icon(String name) => switch (name) {
    'Inbox' => Icons.inbox_outlined,
    'Sent Items' => Icons.send_outlined,
    'Drafts' => Icons.drafts_outlined,
    'Deleted Items' => Icons.delete_outline,
    'Junk Email' => Icons.report_gmailerrorred_outlined,
    'Archive' => Icons.archive_outlined,
    _ => Icons.folder_outlined,
  };

  Widget _row(
    BuildContext context,
    Icon icon,
    String name,
    int depth,
    FolderNode? node,
    int? count,
  ) => ListTile(
    dense: true,
    contentPadding: EdgeInsets.only(left: 32.0 + depth * 18, right: 20),
    leading: icon,
    title: Text(name, overflow: TextOverflow.ellipsis),
    trailing: (count ?? 0) > 0 ? Text('$count') : null,
    selected:
        home._scope.source?.id == source.id &&
        home._scope.folder?.path == node?.path,
    onTap: () => home._show(Scope(source, node)),
  );
}
