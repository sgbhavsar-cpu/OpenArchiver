import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:mail_archive/api.dart';
import 'package:mail_archive/message_body.dart';
import 'package:mail_archive/models.dart';
import 'package:mail_archive/widgets.dart';

void main() {
  test('server addresses are accepted as typed', () {
    expect(
      Api.normalizeServer(' archive.example.com/ '),
      'https://archive.example.com',
    );
    expect(Api.normalizeServer('http://10.0.2.2:3000'), 'http://10.0.2.2:3000');
  });

  test('dates are grouped like Outlook', () {
    final now = DateTime(2026, 12, 30, 15);
    expect(dateGroup(DateTime(2026, 12, 30, 1), now), 'Today');
    expect(dateGroup(DateTime(2026, 12, 29, 23), now), 'Yesterday');
    expect(dateGroup(DateTime(2026, 12, 27), now), 'Sunday');
    expect(dateGroup(DateTime(2026, 12, 20), now), 'Last week');
    expect(dateGroup(DateTime(2026, 3, 2), now), 'March');
    expect(dateGroup(DateTime(2024, 3, 2), now), 'March 2024');
  });

  test('initials', () {
    expect(Avatar.initials('Asha Mehta'), 'AM');
    expect(Avatar.initials('ravi.kumar@alpha.test'), 'RK');
    expect(Avatar.initials('"'), '?');
  });

  test('folder tree hides the PST root and follows Outlook order', () {
    final tree = buildFolderTree([
      (path: 'Top of Outlook data file/Sent Items', count: 2),
      (path: 'Top of Outlook data file/Inbox/Vendors', count: 3),
      (path: 'Top of Outlook data file/Inbox', count: 5),
    ]);
    expect(tree.map((n) => '${n.name}:${n.count}'), [
      'Inbox:5',
      'Sent Items:2',
    ]);
    expect(tree.first.children.single.name, 'Vendors');
  });

  test('mail with bare newlines is read', () {
    final body = MessageBody.parse(
      utf8.encode(
        'To: Asha <a@b.test>\nContent-Type: multipart/related; boundary=R\n\n'
        '--R\nContent-Type: text/html\n\n<p>Shipment delayed <img src="cid:logo@t"></p>\n'
        '--R\nContent-Type: image/png\nContent-ID: <logo@t>\nContent-Transfer-Encoding: base64\n\n'
        'aGVsbG8=\n--R--\n',
      ),
    );
    expect(body.to.single.name, 'Asha');
    expect(body.page(pictures: false), contains('Shipment delayed'));
    expect(
      body.page(pictures: false),
      contains('data:image/png;base64,aGVsbG8='),
    );
  });

  test('previews of HTML mail show words, not tags', () {
    expect(
      plainPreview('<html><style>p{}</style><p>Shipment <b>delayed</b></p>'),
      'Shipment delayed',
    );
    expect(plainPreview('price < 5 and > 2'), 'price < 5 and > 2');
  });

  test('a message cannot fetch from the internet until asked', () {
    final body = MessageBody.parse(
      utf8.encode(
        'To: a@b.test\r\nContent-Type: text/html\r\n\r\n'
        '<meta http-equiv="refresh" content="0;url=https://x.test"><img src="https://x.test/p.png">',
      ),
    );
    expect(body.hasRemotePictures, isTrue);
    expect(body.page(pictures: false), contains('img-src data:;'));
    expect(body.page(pictures: false), isNot(contains('http-equiv="refresh"')));
    expect(body.page(pictures: true), contains('img-src data: https:;'));
  });

  test('plain text is shown as text, not markup', () {
    final body = MessageBody.parse(
      utf8.encode('Content-Type: text/plain\r\n\r\n<script>alert(1)</script>'),
    );
    expect(body.page(pictures: false), contains('&lt;script&gt;'));
    expect(body.hasRemotePictures, isFalse);
  });
}
