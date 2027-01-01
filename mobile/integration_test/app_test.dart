// Drives the app against a throwaway server holding made-up mail.
// flutter test integration_test --dart-define=SERVER=http://10.0.2.2:3100 -d <device>
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:mail_archive/api.dart';
import 'package:mail_archive/main.dart';
import 'package:mail_archive/widgets.dart';
import 'package:material_ui/material_ui.dart';

const server = String.fromEnvironment(
  'SERVER',
  defaultValue: 'http://10.0.2.2:3100',
);
const password = String.fromEnvironment(
  'PASSWORD',
  defaultValue: 'Test-only-Passw0rd!',
);

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  Future<void> waitFor(WidgetTester tester, Finder finder) async {
    for (var i = 0; i < 150; i++) {
      await tester.pump(const Duration(milliseconds: 100));
      if (finder.evaluate().isNotEmpty) return;
    }
    throw TestFailure(
      'Never appeared: $finder. On screen: '
      '${find.byType(Text).evaluate().map((e) => (e.widget as Text).data).whereType<String>().join(' | ')}',
    );
  }

  // Frames for a little while, so drawers and page changes finish moving.
  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 8; i++) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  Future<void> tap(WidgetTester tester, Finder finder) async {
    await waitFor(tester, finder);
    await settle(tester);
    await tester.tap(finder.first);
    await settle(tester);
  }

  Finder row(String text) => find.descendant(
    of: find.byType(MailRow),
    matching: find.textContaining(text),
  );

  testWidgets('sign in, browse, search, read and sign out', (tester) async {
    final api = Api();
    await api.restore();
    await api.signOut();
    await tester.pumpWidget(MailArchiveApp(api));

    await tester.enterText(find.byType(TextField).at(0), server);
    await tester.enterText(find.byType(TextField).at(1), 'admin@example.com');
    await tester.enterText(find.byType(TextField).at(2), 'wrong-password');
    await tap(tester, find.text('Sign in'));
    await waitFor(tester, find.textContaining('Invalid'));
    await tester.enterText(find.byType(TextField).at(2), password);
    await tap(tester, find.text('Sign in'));

    // Every account, newest first, under date headings.
    await waitFor(tester, row('Asha Mehta'));
    expect(find.text('All mail'), findsOneWidget);
    expect(find.text('Today'), findsOneWidget);
    expect(find.text('Yesterday'), findsWidgets);

    // Older pages load on the way down.
    final list = find.byType(Scrollable).first;
    await tester.scrollUntilVisible(
      row('Daily report 40'),
      600,
      scrollable: list,
      maxScrolls: 80,
    );

    // The phone's Back button closes the folders and leaves the app open.
    await tap(tester, find.byTooltip('Folders'));
    await waitFor(tester, find.text('Test mailbox'));
    await tester.binding.handlePopRoute();
    await settle(tester);
    expect(find.text('Test mailbox'), findsNothing);
    await tap(tester, find.text('Account'));
    await tester.binding.handlePopRoute();
    await settle(tester);
    expect(find.byTooltip('Folders'), findsOneWidget);

    // Folders.
    await tap(tester, find.byTooltip('Folders'));
    await tap(tester, find.text('Test mailbox'));
    await tap(tester, find.text('Sent Items'));
    await waitFor(tester, row('Re: Consignment'));
    expect(find.byType(MailRow), findsOneWidget);

    await tap(tester, find.widgetWithText(FilterChip, 'Attachments'));
    await waitFor(tester, find.text('No mail found'));
    await tap(tester, find.widgetWithText(FilterChip, 'Attachments'));
    await waitFor(tester, row('Re: Consignment'));

    // Keyword search.
    await tap(tester, find.text('Search').last);
    final box = find.byType(TextField).last;
    Future<void> search(String words) async {
      await tap(tester, box);
      await tester.enterText(box, words);
      await settle(tester);
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await settle(tester);
    }

    await search('database');
    await waitFor(tester, row('Ravi Kumar'));

    // Words that appear in no email are found by meaning, with no switch to turn on.
    await search('vacation request');
    await waitFor(tester, row('Asha Mehta'));

    // The sender is read out of the sentence, and its tag can be removed.
    await search('production database from ravi');
    await waitFor(tester, find.widgetWithText(InputChip, 'From: ravi'));
    await waitFor(tester, row('Ravi Kumar'));
    await tap(tester, find.byTooltip('Remove and search again'));
    await waitFor(tester, row('Ravi Kumar'));
    expect(find.byType(InputChip), findsNothing);

    // Reading a message with an attachment.
    await search('pending amount bill');
    await tap(tester, row('Accounts Team'));
    await waitFor(tester, find.textContaining('statement.txt'));
    expect(find.textContaining('To: Admin User'), findsOneWidget);
    await tap(tester, find.textContaining('To: Admin User'));
    expect(find.textContaining('Cc: Priya Shah'), findsOneWidget);

    final found = await api.search({
      'keywords': 'bill',
      'hasAttachments': 'true',
    });
    final email = await api.email(found.hits.first.id);
    final file = await api.saveAttachment(email.attachments.single);
    expect(await file.readAsString(), contains('Bill 221'));
    await tester.pageBack();
    await tester.pump(const Duration(seconds: 1));

    await tap(tester, find.text('Account'));
    await tap(tester, find.text('Sign out'));
    await waitFor(tester, find.text('Sign in'));
    expect(
      await file.exists(),
      isFalse,
      reason: 'downloads are cleared on sign out',
    );
  });
}
