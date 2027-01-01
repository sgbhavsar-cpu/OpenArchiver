import 'dart:typed_data';

class Source {
  const Source(this.id, this.name);
  final String id;
  final String name;
}

class FolderNode {
  FolderNode(this.name, this.path);
  final String name;

  /// The stored folder path, used to filter by it.
  final String path;
  int count = 0;
  final List<FolderNode> children = [];
}

const _pstRoots = ['Top of Outlook data file', 'Top of Personal Folders'];
const _folderOrder = [
  'Inbox',
  'Drafts',
  'Sent Items',
  'Deleted Items',
  'Junk Email',
  'Outbox',
  'Archive',
];

/// The same tree the web app shows, in Outlook's folder order.
List<FolderNode> buildFolderTree(Iterable<({String path, int count})> folders) {
  final roots = <FolderNode>[];
  for (final folder in folders) {
    if (folder.path.isEmpty) continue;
    var level = roots;
    final parts = <String>[];
    FolderNode? node;
    for (final name in folder.path.split('/')) {
      parts.add(name);
      if (name.isEmpty) continue;
      node = level.where((n) => n.name == name).firstOrNull;
      if (node == null) {
        node = FolderNode(name, parts.join('/'));
        level.add(node);
      }
      level = node.children;
    }
    node?.count += folder.count;
  }
  int rank(String name) {
    final index = _folderOrder.indexOf(name);
    return index == -1 ? _folderOrder.length : index;
  }

  void sort(List<FolderNode> nodes) {
    nodes.sort((a, b) {
      final byRank = rank(a.name) - rank(b.name);
      return byRank != 0
          ? byRank
          : a.name.toLowerCase().compareTo(b.name.toLowerCase());
    });
    for (final node in nodes) {
      sort(node.children);
    }
  }

  sort(roots);
  return [
    for (final root in roots)
      if (_pstRoots.contains(root.name) && root.count == 0)
        ...root.children
      else
        root,
  ];
}

/// Mail that only has an HTML version is indexed with its tags.
String plainPreview(String body) {
  if (RegExp(
    r'<(?:html|body|div|table|p|br|span|h\d)\b',
    caseSensitive: false,
  ).hasMatch(body)) {
    body = body
        .replaceAll(
          RegExp(r'<(style|script|head)\b[\s\S]*?</\1>', caseSensitive: false),
          ' ',
        )
        .replaceAll(RegExp(r'<!--[\s\S]*?-->|<[^>]*>'), ' ')
        .replaceAll('&nbsp;', ' ')
        .replaceAll('&amp;', '&');
  }
  return body.replaceAll(RegExp(r'\s+'), ' ').trim();
}

/// One row of a mail list.
class MailSummary {
  MailSummary({
    required this.id,
    required this.sender,
    required this.subject,
    required this.preview,
    required this.date,
    required this.hasAttachments,
    required this.folder,
    required this.attachmentNames,
  });

  final String id;
  final String sender;
  final String subject;
  final String preview;
  final DateTime date;
  final bool hasAttachments;
  final String folder;
  final List<String> attachmentNames;

  factory MailSummary.fromJson(Map<String, dynamic> json) {
    final name = (json['fromName'] as String? ?? '').trim();
    var body = plainPreview(json['body'] as String? ?? '');
    // Older servers send the whole body.
    if (body.length > 240) body = body.substring(0, 240);
    return MailSummary(
      id: json['id'] as String,
      sender: name.isEmpty ? json['from'] as String? ?? '' : name,
      subject: json['subject'] as String? ?? '',
      preview: body,
      date: DateTime.fromMillisecondsSinceEpoch(
        (json['timestamp'] as num).toInt(),
      ),
      hasAttachments: json['hasAttachments'] == true,
      folder: (json['path'] as String? ?? '').split('/').last,
      attachmentNames: [
        for (final a in json['attachments'] as List<dynamic>? ?? [])
          if (a['removed'] != true) a['filename'] as String,
      ],
    );
  }
}

class SearchPage {
  SearchPage(
    this.hits,
    this.total,
    this.limit,
    this.meaningUnavailable, {
    this.understood = const [],
    this.terms,
  });
  final List<MailSummary> hits;
  final int total;
  final int limit;
  final bool meaningUnavailable;

  /// What the server read out of the sentence, and the words it searched for.
  final List<UnderstoodPart> understood;
  final String? terms;

  factory SearchPage.fromJson(Map<String, dynamic> json) => SearchPage(
    [
      for (final hit in json['hits'] as List<dynamic>)
        MailSummary.fromJson(hit),
    ],
    (json['total'] as num).toInt(),
    (json['limit'] as num).toInt(),
    json['semantic'] == 'unavailable',
    understood: [
      for (final part in json['understood'] as List<dynamic>? ?? const [])
        UnderstoodPart(part['kind'] as String, part['value'] as String),
    ],
    terms: json['terms'] as String?,
  );
}

class UnderstoodPart {
  const UnderstoodPart(this.kind, this.value);
  final String kind;
  final String value;
  String get label => switch (kind) {
    'from' => 'From: $value',
    'to' => 'To: $value',
    'date' => 'Date: $value',
    'type' => 'File: $value',
    _ => 'Has attachment',
  };
}

class Person {
  const Person(this.name, this.address);
  final String name;
  final String address;
  String get label => name.isEmpty ? address : name;
}

class Attachment {
  Attachment(
    this.id,
    this.filename,
    this.mimeType,
    this.size,
    this.storagePath,
  );
  final String id;
  final String filename;
  final String mimeType;
  final int size;
  final String storagePath;
}

class RemovedFile {
  RemovedFile(this.filename, this.size, this.reason);
  final String filename;
  final int size;
  final String reason;
}

class ThreadItem {
  ThreadItem(this.id, this.subject, this.sender, this.date);
  final String id;
  final String subject;
  final String sender;
  final DateTime date;
}

class Email {
  Email({
    required this.id,
    required this.subject,
    required this.from,
    required this.recipients,
    required this.date,
    required this.account,
    required this.folder,
    required this.attachments,
    required this.removed,
    required this.thread,
    required this.raw,
  });

  final String id;
  final String subject;
  final Person from;
  final List<Person> recipients;
  final DateTime date;
  final String account;
  final String folder;
  final List<Attachment> attachments;
  final List<RemovedFile> removed;
  final List<ThreadItem> thread;

  /// The stored message (.eml).
  final Uint8List raw;

  factory Email.fromJson(Map<String, dynamic> json) {
    final data =
        (json['raw'] as Map<String, dynamic>?)?['data'] as List<dynamic>?;
    return Email(
      id: json['id'] as String,
      subject: json['subject'] as String? ?? '',
      from: Person(
        json['senderName'] as String? ?? '',
        json['senderEmail'] as String? ?? '',
      ),
      recipients: [
        for (final r in json['recipients'] as List<dynamic>? ?? [])
          Person(
            r['name'] as String? ?? '',
            r['email'] as String? ?? r['address'] as String? ?? '',
          ),
      ],
      date: DateTime.parse(json['sentAt'] as String).toLocal(),
      account:
          (json['ingestionSource'] as Map<String, dynamic>?)?['name']
              as String? ??
          '',
      folder: (json['path'] as String? ?? '').split('/').last,
      attachments: [
        for (final a in json['attachments'] as List<dynamic>? ?? [])
          Attachment(
            a['id'] as String,
            a['filename'] as String,
            a['mimeType'] as String? ?? '',
            int.tryParse('${a['sizeBytes']}') ?? 0,
            a['storagePath'] as String,
          ),
      ],
      removed: [
        for (final r in json['removedAttachments'] as List<dynamic>? ?? [])
          RemovedFile(
            r['filename'] as String,
            int.tryParse('${r['sizeBytes']}') ?? 0,
            r['reason'] as String? ?? '',
          ),
      ],
      thread: [
        for (final t in json['thread'] as List<dynamic>? ?? [])
          ThreadItem(
            t['id'] as String,
            t['subject'] as String? ?? '',
            (t['senderName'] as String?)?.isNotEmpty == true
                ? t['senderName'] as String
                : t['senderEmail'] as String? ?? '',
            DateTime.parse(t['sentAt'] as String).toLocal(),
          ),
      ],
      raw: Uint8List.fromList(data?.cast<int>() ?? const []),
    );
  }
}
