import 'package:material_ui/material_ui.dart';
import 'package:intl/intl.dart';

import 'feed.dart';
import 'models.dart';
import 'screens/message.dart';

/// The coloured circle with initials beside each sender.
class Avatar extends StatelessWidget {
  const Avatar(this.name, {super.key, this.radius = 20});
  final String name;
  final double radius;

  static const _colors = [
    Color(0xFF0F6CBD),
    Color(0xFF8764B8),
    Color(0xFF038387),
    Color(0xFFC239B3),
    Color(0xFFCA5010),
    Color(0xFF498205),
    Color(0xFFA4262C),
    Color(0xFF4F6BED),
  ];

  static String initials(String name) {
    final words = name
        .split('@')
        .first
        .split(RegExp(r'[\s._\-]+'))
        .map((w) => w.replaceAll(RegExp(r'[^\p{L}\p{N}]', unicode: true), ''))
        .where((w) => w.isNotEmpty)
        .toList();
    if (words.isEmpty) return '?';
    final first = words.first.characters.first;
    final last = words.length > 1 ? words.last.characters.first : '';
    return (first + last).toUpperCase();
  }

  @override
  Widget build(BuildContext context) => CircleAvatar(
    radius: radius,
    backgroundColor:
        _colors[name.toLowerCase().hashCode.abs() % _colors.length],
    child: Text(
      initials(name),
      style: TextStyle(
        color: Colors.white,
        fontSize: radius * 0.72,
        fontWeight: FontWeight.w500,
      ),
    ),
  );
}

DateTime _day(DateTime date) => DateTime(date.year, date.month, date.day);

/// The heading a date belongs under, as Outlook groups mail.
String dateGroup(DateTime date, DateTime now) {
  final days = _day(now).difference(_day(date)).inHours ~/ 24;
  if (days <= 0) return 'Today';
  if (days == 1) return 'Yesterday';
  if (days < 7) return DateFormat.EEEE().format(date);
  if (days < 14) return 'Last week';
  return DateFormat(date.year == now.year ? 'MMMM' : 'MMMM yyyy').format(date);
}

/// The short date at the right of a row.
String shortDate(DateTime date, DateTime now) {
  final days = _day(now).difference(_day(date)).inHours ~/ 24;
  if (days <= 0) return DateFormat.jm().format(date);
  if (days == 1) return 'Yesterday';
  if (days < 7) return DateFormat.E().format(date);
  return DateFormat(date.year == now.year ? 'd MMM' : 'd MMM yy').format(date);
}

String fileSize(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).round()} KB';
  return '${(bytes / 1024 / 1024).toStringAsFixed(1)} MB';
}

/// Text with the searched words marked.
class Highlighted extends StatelessWidget {
  const Highlighted(this.text, this.terms, {super.key, this.style});
  final String text;
  final List<String> terms;
  final TextStyle? style;

  @override
  Widget build(BuildContext context) {
    final words = terms.where((t) => t.length > 1).map(RegExp.escape).toList();
    if (words.isEmpty) {
      return Text(
        text,
        style: style,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
      );
    }
    final dark = Theme.of(context).brightness == Brightness.dark;
    final mark = TextStyle(
      backgroundColor: dark ? const Color(0xFF6B5900) : const Color(0xFFFFF100),
    );
    final spans = <TextSpan>[];
    var end = 0;
    for (final match in RegExp(
      words.join('|'),
      caseSensitive: false,
    ).allMatches(text)) {
      spans
        ..add(TextSpan(text: text.substring(end, match.start)))
        ..add(TextSpan(text: match.group(0), style: mark));
      end = match.end;
    }
    spans.add(TextSpan(text: text.substring(end)));
    return Text.rich(
      TextSpan(children: spans),
      style: style,
      maxLines: 1,
      overflow: TextOverflow.ellipsis,
    );
  }
}

class MailRow extends StatelessWidget {
  const MailRow(this.mail, {super.key, this.terms = const [], this.onTap});
  final MailSummary mail;
  final List<String> terms;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    // A file that matched the search is worth showing even if nothing else did.
    final matched = mail.attachmentNames
        .where(
          (n) => terms.any((t) => n.toLowerCase().contains(t.toLowerCase())),
        )
        .firstOrNull;
    return InkWell(
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Avatar(mail.sender),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Highlighted(
                          mail.sender,
                          terms,
                          style: text.titleMedium?.copyWith(
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                      if (mail.hasAttachments)
                        Padding(
                          padding: const EdgeInsets.only(left: 6),
                          child: Icon(
                            Icons.attach_file,
                            size: 16,
                            color: muted,
                          ),
                        ),
                      const SizedBox(width: 6),
                      Text(
                        shortDate(mail.date, DateTime.now()),
                        style: text.bodySmall?.copyWith(color: muted),
                      ),
                    ],
                  ),
                  Highlighted(
                    mail.subject.isEmpty ? '(no subject)' : mail.subject,
                    terms,
                    style: text.bodyMedium,
                  ),
                  Highlighted(
                    mail.preview,
                    terms,
                    style: text.bodyMedium?.copyWith(color: muted),
                  ),
                  if (matched != null)
                    Row(
                      children: [
                        Icon(
                          Icons.description_outlined,
                          size: 14,
                          color: muted,
                        ),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Highlighted(
                            matched,
                            terms,
                            style: text.bodySmall,
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A mail list with date headings, endless scrolling and pull to refresh.
class MailList extends StatelessWidget {
  const MailList(
    this.feed, {
    super.key,
    this.terms = const [],
    this.grouped = true,
    this.onRefresh,
  });

  final MailFeed feed;
  final List<String> terms;
  final bool grouped;
  final Future<void> Function()? onRefresh;

  @override
  Widget build(BuildContext context) => ListenableBuilder(
    listenable: feed,
    builder: (context, _) {
      final now = DateTime.now();
      // Headings and rows as one flat list, so it builds only what is on screen.
      final rows = <Object>[];
      String? group;
      for (final mail in feed.items) {
        if (grouped) {
          final next = dateGroup(mail.date, now);
          if (next != group) rows.add(group = next);
        }
        rows.add(mail);
      }
      if (rows.isEmpty && feed.done) {
        return const Center(child: Text('No mail found'));
      }
      final list = ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        itemCount: rows.length + 1,
        itemBuilder: (context, index) {
          if (index == rows.length) return _footer(context);
          if (index > rows.length - 8 && feed.error == null) {
            WidgetsBinding.instance.addPostFrameCallback(
              (_) => feed.loadMore(),
            );
          }
          final row = rows[index];
          if (row is String) {
            return Container(
              width: double.infinity,
              color: Theme.of(context).colorScheme.surfaceContainerHighest
                  .withValues(alpha: 0.5),
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              child: Text(row, style: Theme.of(context).textTheme.labelLarge),
            );
          }
          final mail = row as MailSummary;
          return Column(
            children: [
              MailRow(
                mail,
                terms: terms,
                onTap: () => openMessage(context, mail.id),
              ),
              const Divider(indent: 68),
            ],
          );
        },
      );
      return onRefresh == null
          ? list
          : RefreshIndicator(onRefresh: onRefresh!, child: list);
    },
  );

  Widget _footer(BuildContext context) {
    if (feed.error != null) {
      return Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          children: [
            Text(feed.error!, textAlign: TextAlign.center),
            TextButton(
              onPressed: feed.loadMore,
              child: const Text('Try again'),
            ),
          ],
        ),
      );
    }
    if (feed.done) return const SizedBox(height: 24);
    return const Padding(
      padding: EdgeInsets.all(24),
      child: Center(child: CircularProgressIndicator()),
    );
  }
}
