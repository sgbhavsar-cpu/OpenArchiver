import 'dart:convert';
import 'dart:typed_data';

import 'package:enough_mail/enough_mail.dart';

import 'models.dart';

/// The parser only understands CRLF line ends, and archived mail has both.
Uint8List _withCrLf(Uint8List raw) {
  final out = BytesBuilder();
  var start = 0;
  for (var i = 0; i < raw.length; i++) {
    if (raw[i] == 10 && (i == 0 || raw[i - 1] != 13)) {
      out
        ..add(Uint8List.sublistView(raw, start, i))
        ..addByte(13);
      start = i;
    }
  }
  if (start == 0) return raw;
  out.add(Uint8List.sublistView(raw, start));
  return out.takeBytes();
}

/// What the message screen shows, taken from the stored .eml.
class MessageBody {
  MessageBody(
    this._html,
    this.to,
    this.cc,
    this.hasRemotePictures,
    this._shown,
  );

  final String _html;
  final List<Person> to;
  final List<Person> cc;
  final bool hasRemotePictures;

  /// Sizes of the pictures already shown inside the text.
  final Set<int> _shown;

  /// The server also lists pictures that are part of the text as unnamed files.
  bool isShownInText(Attachment file) =>
      file.filename == 'untitled' &&
      file.mimeType.startsWith('image/') &&
      _shown.contains(file.size);

  factory MessageBody.parse(Uint8List raw) {
    final message = MimeMessage.parseFromData(_withCrLf(raw));
    var html = message.decodeTextHtmlPart();
    final shown = <int>{};
    if (html == null || html.trim().isEmpty) {
      final plain = message.decodeTextPlainPart() ?? '';
      html =
          '<div style="white-space:pre-wrap">${const HtmlEscape().convert(plain)}</div>';
    } else {
      // Pictures that travel inside the message are referred to by id.
      for (final part in message.allPartsFlat) {
        final id = part
            .getHeaderValue('content-id')
            ?.replaceAll(RegExp(r'[<>\s]'), '');
        if (id == null ||
            id.isEmpty ||
            !part.mediaType.text.startsWith('image/'))
          continue;
        final bytes = part.decodeContentBinary();
        if (bytes == null || !html!.contains('cid:$id')) continue;
        shown.add(bytes.length);
        html = html!.replaceAll(
          'cid:$id',
          'data:${part.mediaType.text};base64,${base64Encode(bytes)}',
        );
      }
    }
    List<Person> people(List<MailAddress>? list) => [
      for (final a in list ?? <MailAddress>[])
        Person(a.personalName ?? '', a.email),
    ];
    final remote = RegExp(
      r'''(src|background)\s*=\s*["']?\s*https?:|url\(\s*["']?https?:''',
      caseSensitive: false,
    ).hasMatch(html!);
    return MessageBody(
      html,
      people(message.to),
      people(message.cc),
      remote,
      shown,
    );
  }

  /// The page to show. Until asked, nothing is fetched from the internet, so
  /// opening an old mail does not tell its sender that it was read.
  String page({required bool pictures}) {
    final images = pictures ? 'data: https:' : 'data:';
    return '<!DOCTYPE html><html><head><meta charset="utf-8">'
        '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; '
        'img-src $images; style-src \'unsafe-inline\'">'
        '<meta name="viewport" content="width=device-width, initial-scale=1">'
        '<style>body{margin:12px;font-family:sans-serif;font-size:15px;'
        'overflow-wrap:break-word;color:#201f1e;background:#fff}'
        'img{max-width:100%;height:auto}pre{white-space:pre-wrap}</style>'
        '</head><body>'
        // A message's own refresh or base tags would act outside the text.
        '${_html.replaceAll(RegExp(r'<(meta|base)\b[^>]*>', caseSensitive: false), '')}'
        '</body></html>';
  }
}
