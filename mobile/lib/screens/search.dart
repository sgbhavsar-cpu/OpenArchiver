import 'package:material_ui/material_ui.dart';
import 'package:intl/intl.dart';

import '../feed.dart';
import '../main.dart';
import '../widgets.dart';

class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key});

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

class _SearchScreenState extends State<SearchScreen> {
  final _text = TextEditingController();
  final _from = TextEditingController();
  final _to = TextEditingController();
  final _subject = TextEditingController();
  DateTimeRange? _dates;
  bool _attachments = false;
  bool _newest = false;
  MailFeed? _feed;
  List<String> _filterTerms = const [];

  /// Tags the user removed, and the sentence they were removed from.
  final Set<String> _ignored = {};
  String _ignoredFor = '';

  @override
  void dispose() {
    _feed?.dispose();
    for (final c in [_text, _from, _to, _subject]) {
      c.dispose();
    }
    super.dispose();
  }

  void _search() {
    FocusScope.of(context).unfocus();
    final date = DateFormat('yyyy-MM-dd');
    final text = _text.text.trim();
    // A new sentence is read afresh.
    if (text != _ignoredFor) _ignored.clear();
    _ignoredFor = text;
    final filters = {
      for (final (key, c) in [
        ('from', _from),
        ('to', _to),
        ('subject', _subject),
      ])
        if (c.text.trim().isNotEmpty) key: c.text.trim(),
    };
    final query = {
      if (text.isNotEmpty) 'keywords': text,
      ...filters,
      // Any part of a name or address is enough.
      if (filters.isNotEmpty) 'partial': filters.keys.join(','),
      if (_dates != null) 'dateFrom': date.format(_dates!.start),
      if (_dates != null) 'dateTo': date.format(_dates!.end),
      if (_attachments) 'hasAttachments': 'true',
    };
    final old = _feed;
    setState(() {
      _filterTerms = [...filters.values];
      _feed = query.isEmpty
          ? null
          : MailFeed(AppScope.of(context), {
              ...query,
              'sort': _newest || text.isEmpty ? 'date_desc' : 'relevance',
              if (text.isNotEmpty) 'smart': 'true',
              if (_ignored.isNotEmpty) 'ignore': _ignored.join(','),
            });
    });
    old?.dispose();
  }

  Future<void> _pickDates() async {
    if (_dates != null) {
      _dates = null;
    } else {
      final picked = await showDateRangePicker(
        context: context,
        firstDate: DateTime(1995),
        lastDate: DateTime.now(),
      );
      if (picked == null || !mounted) return;
      _dates = picked;
    }
    _search();
  }

  Future<void> _people() async {
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (sheet) => Padding(
        padding: EdgeInsets.fromLTRB(
          16,
          0,
          16,
          MediaQuery.viewInsetsOf(sheet).bottom + 16,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            for (final (label, c) in [
              ('From', _from),
              ('To', _to),
              ('Subject', _subject),
            ])
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: TextField(
                  controller: c,
                  decoration: InputDecoration(
                    labelText: label,
                    border: const OutlineInputBorder(),
                  ),
                  onSubmitted: (_) => Navigator.pop(sheet),
                ),
              ),
            Row(
              children: [
                TextButton(
                  onPressed: () {
                    _from.clear();
                    _to.clear();
                    _subject.clear();
                  },
                  child: const Text('Clear'),
                ),
                const Spacer(),
                FilledButton(
                  onPressed: () => Navigator.pop(sheet),
                  child: const Text('Apply'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    if (mounted) _search();
  }

  List<String> _marked(MailFeed feed) => [
    feed.terms ?? feed.query['keywords'] ?? '',
    ..._filterTerms,
  ].join(' ').split(RegExp(r'[\s,;"]+'))..removeWhere((t) => t.isEmpty);

  Widget _chip(
    String label,
    IconData icon,
    bool selected,
    VoidCallback onTap,
  ) => Padding(
    padding: const EdgeInsets.only(right: 8),
    child: FilterChip(
      avatar: Icon(icon, size: 16),
      label: Text(label),
      selected: selected,
      showCheckmark: false,
      onSelected: (_) => onTap(),
    ),
  );

  @override
  Widget build(BuildContext context) {
    final feed = _feed;
    final people = [_from, _to, _subject].any((c) => c.text.trim().isNotEmpty);
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 12,
        title: TextField(
          controller: _text,
          textInputAction: TextInputAction.search,
          onSubmitted: (_) => _search(),
          onChanged: (_) => setState(() {}),
          style: const TextStyle(color: Colors.black87),
          decoration: InputDecoration(
            hintText: 'Search',
            hintStyle: const TextStyle(color: Colors.black54),
            filled: true,
            fillColor: Colors.white,
            isDense: true,
            prefixIcon: const Icon(Icons.search, color: Colors.black54),
            suffixIcon: _text.text.isEmpty
                ? null
                : IconButton(
                    tooltip: 'Clear',
                    icon: const Icon(Icons.close, color: Colors.black54),
                    onPressed: () {
                      _text.clear();
                      _search();
                    },
                  ),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(8),
              borderSide: BorderSide.none,
            ),
          ),
        ),
      ),
      body: Column(
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
            child: Row(
              children: [
                _chip('Attachments', Icons.attach_file, _attachments, () {
                  _attachments = !_attachments;
                  _search();
                }),
                _chip(
                  'From, To, Subject',
                  Icons.person_search_outlined,
                  people,
                  _people,
                ),
                _chip(
                  _dates == null
                      ? 'Dates'
                      : '${DateFormat('d MMM yy').format(_dates!.start)} – ${DateFormat('d MMM yy').format(_dates!.end)}',
                  Icons.calendar_today_outlined,
                  _dates != null,
                  _pickDates,
                ),
                _chip('Newest first', Icons.sort, _newest, () {
                  _newest = !_newest;
                  _search();
                }),
              ],
            ),
          ),
          const Divider(),
          if (feed != null)
            ListenableBuilder(
              listenable: feed,
              builder: (context, _) => Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  if (feed.understood.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      child: Wrap(
                        spacing: 8,
                        children: [
                          for (final part in feed.understood)
                            InputChip(
                              label: Text(part.label),
                              deleteButtonTooltipMessage:
                                  'Remove and search again',
                              onDeleted: () {
                                _ignored.add(part.kind);
                                _search();
                              },
                            ),
                        ],
                      ),
                    ),
                  if (feed.meaningUnavailable)
                    const Padding(
                      padding: EdgeInsets.all(8),
                      child: Text(
                        'Search by meaning is not responding: keyword results.',
                      ),
                    ),
                ],
              ),
            ),
          Expanded(
            child: feed == null
                ? const Center(
                    child: Padding(
                      padding: EdgeInsets.all(32),
                      child: Text(
                        'Describe the mail you want, for example\n'
                        '"excel of salary from accounts last month".',
                        textAlign: TextAlign.center,
                      ),
                    ),
                  )
                : ListenableBuilder(
                    listenable: feed,
                    builder: (context, _) => MailList(
                      feed,
                      terms: _marked(feed),
                      grouped: feed.byDate,
                    ),
                  ),
          ),
        ],
      ),
    );
  }
}
