# Mail Archive (mobile)

View and search the mail archive from a phone. The layout follows the habits of
Outlook mobile. It uses the server's normal API, so each user sees exactly what
they are allowed to see on the web. It cannot send, change or delete mail.

## What it does

- Sign in with server address, email and password, plus a two-step code if set.
- All mail, or one account and folder, newest first and grouped by date.
- Search by describing the mail: sender, recipient, dates and file type are read
  from the sentence and shown as tags to remove. Filters can also be set by hand.
- Read mail and conversations, open attachments, see what was removed and why.
- Pictures from the internet stay hidden until asked for. Scripts never run.

Accounts and folders are listed for users who may view ingestion sources. Others
use "All mail" and search.

## Run it

    flutter run

Server address to type:

| Where the app runs | Address |
| --- | --- |
| Android emulator, server on the same PC | `http://10.0.2.2:3000` |
| Phone on USB, after `adb reverse tcp:3000 tcp:3000` | `http://localhost:3000` |
| Real use | `https://` address of your server |

Plain `http` works only in debug builds. A release build needs HTTPS.

The server's `brief=true` search option keeps lists light. Older servers ignore
it and send full messages.

## Test

    flutter test
    flutter test integration_test --dart-define=SERVER=http://10.0.2.2:3100 -d <device>

The second expects a throwaway server holding the made-up test mail. Do not point
it at a real archive: it signs in as a test administrator.

## Not done yet

- Microsoft Entra ID sign-in.
- iPhone build (needs a Mac) and store release signing.
- Offline reading and new-mail notifications.
