import 'package:material_ui/material_ui.dart';
import 'package:intl/intl.dart';
import 'package:open_filex/open_filex.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../api.dart';
import '../main.dart';
import '../message_body.dart';
import '../models.dart';
import '../widgets.dart';

void openMessage(BuildContext context, String id) =>
    Navigator.of(context)
        .push(MaterialPageRoute(builder: (_) => MessageScreen(id)));

class MessageScreen extends StatefulWidget {
  const MessageScreen(this.id, {super.key});
  final String id;

  @override
  State<MessageScreen> createState() => _MessageScreenState();
}

class _MessageScreenState extends State<MessageScreen> {
  Email? _email;
  MessageBody? _body;
  String? _error;
  bool _pictures = false;
  bool _details = false;
  String? _opening;
  WebViewController? _web;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_email == null && _error == null) _load();
  }

  Future<void> _load() async {
    try {
      final email = await AppScope.of(context).email(widget.id);
      final body = MessageBody.parse(email.raw);
      if (!mounted) return;
      final web = WebViewController()
        // Mail is someone else's HTML: no scripts, and links leave the app.
        ..setJavaScriptMode(JavaScriptMode.disabled)
        ..setBackgroundColor(Colors.white)
        ..setNavigationDelegate(
          NavigationDelegate(onNavigationRequest: _navigate),
        );
      await web.loadHtmlString(body.page(pictures: false));
      if (!mounted) return;
      setState(() {
        _email = email;
        _body = body;
        _web = web;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } catch (_) {
      if (mounted) setState(() => _error = 'This message could not be shown.');
    }
  }

  NavigationDecision _navigate(NavigationRequest request) {
    final uri = Uri.tryParse(request.url);
    if (uri != null &&
        const ['http', 'https', 'mailto', 'tel'].contains(uri.scheme)) {
      launchUrl(uri, mode: LaunchMode.externalApplication);
      return NavigationDecision.prevent;
    }
    return uri?.scheme == 'about' || uri?.scheme == 'data'
        ? NavigationDecision.navigate
        : NavigationDecision.prevent;
  }

  Future<void> _open(Attachment attachment) async {
    if (_opening != null) return;
    setState(() => _opening = attachment.id);
    final messenger = ScaffoldMessenger.of(context);
    try {
      final file = await AppScope.of(context).saveAttachment(attachment);
      final result = await OpenFilex.open(file.path);
      if (result.type != ResultType.done) {
        messenger.showSnackBar(
          const SnackBar(
            content: Text('No app on this phone can open this file.'),
          ),
        );
      }
    } on ApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _opening = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final email = _email;
    return Scaffold(
      appBar: AppBar(title: Text(email?.folder ?? '')),
      body: _error != null
          ? Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Text(_error!),
              ),
            )
          : email == null
          ? const Center(child: CircularProgressIndicator())
          : _content(email),
    );
  }

  Widget _content(Email email) {
    final text = Theme.of(context).textTheme;
    final muted = Theme.of(context).colorScheme.onSurfaceVariant;
    // Attachments are kept apart from the message, so To and Cc come from its headers.
    final to = _body!.to.isNotEmpty ? _body!.to : email.recipients;
    final cc = _body!.cc;
    final files = email.attachments
        .where((a) => !_body!.isShownInText(a))
        .toList();
    final names = to.map((p) => p.label).join(', ');
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.4,
          ),
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  email.subject.isEmpty ? '(no subject)' : email.subject,
                  style: text.titleLarge?.copyWith(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 12),
                InkWell(
                  onTap: () => setState(() => _details = !_details),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Avatar(email.from.label),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(email.from.label, style: text.titleMedium),
                            if (_details) ...[
                              SelectableText(
                                email.from.address,
                                style: text.bodySmall,
                              ),
                              SelectableText(
                                'To: ${to.map(_full).join('; ')}',
                                style: text.bodySmall,
                              ),
                              if (cc.isNotEmpty)
                                SelectableText(
                                  'Cc: ${cc.map(_full).join('; ')}',
                                  style: text.bodySmall,
                                ),
                              Text(
                                [
                                  email.account,
                                  email.folder,
                                ].where((s) => s.isNotEmpty).join(' · '),
                                style: text.bodySmall?.copyWith(color: muted),
                              ),
                            ] else
                              Text(
                                'To: $names',
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: text.bodySmall?.copyWith(color: muted),
                              ),
                            Text(
                              DateFormat('EEE, d MMM yyyy, h:mm a')
                                  .format(email.date),
                              style: text.bodySmall?.copyWith(color: muted),
                            ),
                          ],
                        ),
                      ),
                      Icon(
                        _details ? Icons.expand_less : Icons.expand_more,
                        color: muted,
                      ),
                    ],
                  ),
                ),
                if (files.isNotEmpty || email.removed.isNotEmpty) ...[
                  const SizedBox(height: 10),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final a in files)
                        ActionChip(
                          avatar: _opening == a.id
                              ? const CircularProgressIndicator(strokeWidth: 2)
                              : const Icon(Icons.description_outlined),
                          label: Text(
                            '${a.filename}  ${fileSize(a.size)}',
                            overflow: TextOverflow.ellipsis,
                          ),
                          onPressed: () => _open(a),
                        ),
                    ],
                  ),
                  for (final r in email.removed)
                    Padding(
                      padding: const EdgeInsets.only(top: 6),
                      child: Text(
                        '${r.filename} (${fileSize(r.size)}) was removed by an administrator: ${r.reason}',
                        style: text.bodySmall?.copyWith(
                          color: muted,
                          fontStyle: FontStyle.italic,
                        ),
                      ),
                    ),
                ],
                if (email.thread.length > 1)
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      onPressed: () => _showThread(email),
                      icon: const Icon(Icons.forum_outlined, size: 18),
                      label: Text(
                        '${email.thread.length} messages in this conversation',
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
        const Divider(),
        if (_body!.hasRemotePictures && !_pictures)
          Material(
            color: Theme.of(context).colorScheme.surfaceContainerHighest,
            child: InkWell(
              onTap: () {
                setState(() => _pictures = true);
                _web!.loadHtmlString(_body!.page(pictures: true));
              },
              child: const Padding(
                padding: EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                child: Text(
                  'Pictures from the internet are hidden. Tap to show them.',
                ),
              ),
            ),
          ),
        Expanded(
          child: SafeArea(top: false, child: WebViewWidget(controller: _web!)),
        ),
      ],
    );
  }

  static String _full(Person p) =>
      p.name.isEmpty ? p.address : '${p.name} <${p.address}>';

  void _showThread(Email email) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (sheet) => ListView(
        shrinkWrap: true,
        children: [
          for (final item in email.thread)
            ListTile(
              selected: item.id == email.id,
              leading: Avatar(item.sender),
              title: Text(
                item.sender,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              subtitle: Text(
                item.subject,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              trailing: Text(shortDate(item.date, DateTime.now())),
              onTap: () {
                Navigator.pop(sheet);
                if (item.id != email.id) openMessage(context, item.id);
              },
            ),
        ],
      ),
    );
  }
}
