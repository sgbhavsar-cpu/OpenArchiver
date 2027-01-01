import 'package:flutter/foundation.dart';

import 'api.dart';
import 'models.dart';

/// The search API stops at this many results for one query.
const _resultCap = 1000;

/// A mail list that loads page by page. In date order it carries on past the
/// server's result limit by asking for what is older than the last one shown.
class MailFeed extends ChangeNotifier {
  MailFeed(this.api, this.query) {
    loadMore();
  }

  final Api api;
  final Map<String, String> query;

  final List<MailSummary> items = [];
  final Set<String> _ids = {};
  int _page = 1;
  String? _olderThan;
  bool loading = false;
  bool done = false;
  bool meaningUnavailable = false;
  String? error;
  bool _disposed = false;

  List<UnderstoodPart> understood = const [];
  String? terms;

  /// Newest first: asked for, or the sentence was all filters and no words.
  bool get byDate => query['sort'] == 'date_desc' || terms == '';

  Future<void> loadMore() async {
    if (loading || done) return;
    loading = true;
    error = null;
    _notify();
    try {
      final result = await api.search({
        // The server needs a word or a filter, so "everything" is a date limit.
        if ((query['keywords'] ?? '').isEmpty) 'dateTo': '2999-12-31',
        ...query,
        'dateTo': ?_olderThan,
        'page': '$_page',
        'limit': '25',
      });
      meaningUnavailable = result.meaningUnavailable;
      understood = result.understood;
      terms = result.terms;
      final fresh = result.hits.where((hit) => _ids.add(hit.id)).toList();
      items.addAll(fresh);
      final lastPage =
          result.hits.isEmpty || _page * result.limit >= result.total;
      if (!lastPage) {
        _page++;
      } else if (byDate && result.total >= _resultCap && items.isNotEmpty) {
        final oldest = items.last.date.toUtc().toIso8601String().substring(
          0,
          10,
        );
        if (oldest == _olderThan && fresh.isEmpty) {
          done = true;
        } else {
          _olderThan = oldest;
          _page = 1;
        }
      } else {
        done = true;
      }
    } on ApiException catch (e) {
      error = e.message;
    } finally {
      loading = false;
      _notify();
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
