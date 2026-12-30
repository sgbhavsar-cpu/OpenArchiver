import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

import 'models.dart';

class ApiException implements Exception {
  ApiException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Talks to the archive server with the same API and permissions as the web app.
class Api extends ChangeNotifier {
  Api({http.Client? client}) : _http = client ?? http.Client();

  final http.Client _http;
  final _store = const FlutterSecureStorage();

  String server = '';
  String? _token;
  String? _mfaCookie;
  String userName = '';
  String userEmail = '';

  bool get signedIn => _token != null;

  Future<void> restore() async {
    try {
      server = await _store.read(key: 'server') ?? '';
      _token = await _store.read(key: 'token');
      userName = await _store.read(key: 'name') ?? '';
      userEmail = await _store.read(key: 'email') ?? '';
    } catch (_) {
      // Storage from an earlier install that can no longer be decrypted.
      await _store.deleteAll();
    }
  }

  /// Accepts what people type: with or without the scheme, or a trailing slash.
  static String normalizeServer(String input) {
    var url = input.trim().replaceAll(RegExp(r'/+$'), '');
    if (url.isNotEmpty && !url.contains('://')) url = 'https://$url';
    return url;
  }

  Uri _uri(String path, [Map<String, String>? query]) =>
      Uri.parse('$server/api/v1$path').replace(queryParameters: query);

  Map<String, String> get _headers => {
    'Content-Type': 'application/json',
    if (_token != null) 'Authorization': 'Bearer $_token',
  };

  Future<http.Response> _send(Future<http.Response> request) async {
    try {
      return await request.timeout(const Duration(seconds: 60));
    } on TimeoutException {
      throw ApiException('The server took too long to answer.');
    } on SocketException {
      throw ApiException(
        'Cannot reach the server. Check the address and your network.',
      );
    } on http.ClientException {
      throw ApiException(
        'Cannot reach the server. Check the address and your network.',
      );
    }
  }

  dynamic _decode(http.Response response) {
    dynamic body;
    try {
      body = jsonDecode(utf8.decode(response.bodyBytes));
    } catch (_) {
      body = null;
    }
    if (response.statusCode >= 200 &&
        response.statusCode < 300 &&
        body != null) {
      return body;
    }
    final message = body is Map ? body['message'] as String? : null;
    throw ApiException(
      message ?? 'The server answered ${response.statusCode}.',
    );
  }

  Future<dynamic> get(String path, [Map<String, String>? query]) async {
    final response = await _send(
      _http.get(_uri(path, query), headers: _headers),
    );
    if (response.statusCode == 401) {
      await signOut();
      throw ApiException('Your session has ended. Please sign in again.');
    }
    return _decode(response);
  }

  /// Returns true when a verification code is still needed.
  Future<bool> login(String address, String email, String password) async {
    server = normalizeServer(address);
    _token = null;
    final response = await _send(
      _http.post(
        _uri('/auth/login'),
        headers: _headers,
        body: jsonEncode({'email': email.trim(), 'password': password}),
      ),
    );
    final body = _decode(response) as Map<String, dynamic>;
    if (body['requiresMfa'] == true) {
      if (body['enrollmentRequired'] == true) {
        throw ApiException(
          'Two-step verification has to be set up first. Sign in on the web app to do that.',
        );
      }
      final cookie = RegExp(r'mfaPending=([^;]+)')
          .firstMatch(response.headers['set-cookie'] ?? '');
      if (cookie == null)
        throw ApiException('The server did not start verification.');
      _mfaCookie = cookie.group(1);
      return true;
    }
    await _signedInWith(body);
    return false;
  }

  Future<void> verifyCode(String code) async {
    final response = await _send(
      _http.post(
        _uri('/auth/mfa/verify'),
        headers: {..._headers, 'Cookie': 'mfaPending=$_mfaCookie'},
        body: jsonEncode({'code': code.trim()}),
      ),
    );
    await _signedInWith(_decode(response) as Map<String, dynamic>);
  }

  Future<void> _signedInWith(Map<String, dynamic> body) async {
    _token = body['accessToken'] as String;
    _mfaCookie = null;
    final user = body['user'] as Map<String, dynamic>? ?? {};
    userEmail = user['email'] as String? ?? '';
    userName = [
      user['first_name'],
      user['last_name'],
    ].whereType<String>().join(' ').trim();
    if (userName.isEmpty) userName = userEmail;
    await _store.write(key: 'server', value: server);
    await _store.write(key: 'token', value: _token);
    await _store.write(key: 'name', value: userName);
    await _store.write(key: 'email', value: userEmail);
    notifyListeners();
  }

  Future<void> signOut() async {
    if (_token == null) return;
    _token = null;
    await _store.delete(key: 'token');
    await clearDownloads();
    notifyListeners();
  }

  /// The accounts this user may list. Empty for users without that right:
  /// they still see their mail under "All mail" and in search.
  Future<List<Source>> sources() async {
    try {
      final body = await get('/ingestion-sources') as List<dynamic>;
      return body
          .map((s) => Source(s['id'] as String, s['name'] as String))
          .toList();
    } on ApiException {
      return [];
    }
  }

  Future<List<FolderNode>> folders(String sourceId) async {
    final body = await get(
      '/archived-emails/ingestion-source/$sourceId/folders',
    ) as List<dynamic>;
    return buildFolderTree(
      body.map(
        (f) => (path: f['path'] as String, count: (f['count'] as num).toInt()),
      ),
    );
  }

  Future<SearchPage> search(Map<String, String> query) async =>
      SearchPage.fromJson(
        await get('/search', {...query, 'brief': 'true'})
            as Map<String, dynamic>,
      );

  Future<bool> meaningAvailable() async {
    try {
      return (await get('/search/semantic') as Map)['enabled'] == true;
    } on ApiException {
      return false;
    }
  }

  Future<Email> email(String id) async =>
      Email.fromJson(await get('/archived-emails/$id') as Map<String, dynamic>);

  Future<Uint8List> download(String storagePath) async {
    final response = await _send(
      _http.get(
        _uri('/storage/download', {'path': storagePath}),
        headers: _headers,
      ),
    );
    if (response.statusCode != 200)
      throw ApiException('Could not download the file.');
    return response.bodyBytes;
  }

  Future<Directory> _downloads() async =>
      Directory('${(await getTemporaryDirectory()).path}/attachments');

  /// Saves an attachment to the app's cache, so another app can open it.
  Future<File> saveAttachment(Attachment attachment) async {
    final name = attachment.filename.replaceAll(
      RegExp(r'[\\/:*?"<>|\x00-\x1F]'),
      '_',
    );
    final safe = name.replaceAll('.', '').isEmpty ? 'attachment' : name;
    final file = File('${(await _downloads()).path}/${attachment.id}/$safe');
    await file.parent.create(recursive: true);
    return file.writeAsBytes(await download(attachment.storagePath));
  }

  /// Mail files opened on this phone are not kept after signing out.
  Future<void> clearDownloads() async {
    try {
      final directory = await _downloads();
      if (await directory.exists()) await directory.delete(recursive: true);
    } catch (_) {
      // No app directories in tests.
    }
  }
}
