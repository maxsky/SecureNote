---
description: What SecureNote is, what it consists of, where your data lives, what is encrypted, and where to start.
---

# What is SecureNote

## What it is

SecureNote is a notes system you host yourself. It runs in your own Cloudflare account and stores your notes there. No other company is involved, and the free plan is enough.

One instance serves one person. There is no registration, no second user and no editing a note together.

It suits you if you:

- want your notes somewhere you control, without renting or maintaining a server;
- have a Cloudflare account, or are willing to create one;
- mostly write for yourself and now and then send a note to someone.

It does not suit you if you need to collaborate, or to look back at every past version of a note. SecureNote keeps no version history. To get old content back, you use the [trash](organize.md) and [backups](backup.md).

## What it consists of

| Part | What it does |
|---|---|
| Web version | Runs in the browser on computers and phones. All settings are here |
| Android app | Keeps all your notes on the phone, so you can read and write offline and sync later. Needs Android 10 or later |
| Vault | A separate area. Its contents are encrypted on your device before upload and need a second password |
| Authenticator | Generates two-factor codes for other sites. End-to-end encrypted, only in the app |
| Share links | Show one note to someone without an account. Read-only, and they expire |

There is no iPhone app. On an iPhone, use the web version in the browser.

You can use the web version and the app side by side. They connect to the same instance and show the same notes.

## Where your data lives

- **Notes** are in a database in your Cloudflare account.
- **Images, videos and files** are in R2 storage in the same account. R2 includes 10 GB free but requires a payment method, so attachments are optional. Notes work without them. See [Attachments](attachments.md).
- **The app** keeps a second copy on the phone, and that copy is encrypted.
- **The web version** keeps only titles, excerpts and similar details in the browser, plus drafts not yet saved to the server. Signing out clears them.

## What is encrypted and what is not

| Content | Stored on the server as | Who can read it |
|---|---|---|
| Regular notes and attachments | Plaintext | Anyone signed in to the instance, and anyone with access to your Cloudflare account |
| Vault | Ciphertext | Only someone with the vault password or the recovery key |
| Authenticator | Ciphertext | Only a phone that has unlocked it, or someone with its recovery key |

Everything is encrypted in transit. The table describes how it is stored.

> Regular notes are not end-to-end encrypted. Put ID documents, account passwords and the like in the [vault](vault.md).

## What to keep safe

| Item | What it is for | If you lose it |
|---|---|---|
| Cloudflare account | Controls the whole instance | The instance and all data are in it. Turn on two-factor authentication |
| Master password | Signs in to the web version and the app | [You can reset it](forgot-password.md) with your Cloudflare account |
| Vault password | Opens the vault | You need the recovery key |
| Recovery key | Opens the vault if you forget the vault password | If the vault password is gone too, the contents are lost for good |

Whoever controls your Cloudflare account can reset the master password, read all regular notes and delete everything. Its security matters more than that of the master password.

## Where to start

1. [Deploy and claim](deploy.md): set up the instance and choose a master password.
2. [Add a passkey](sign-in.md): sign in with a fingerprint or your face from then on.
3. If you want to upload images and files, [enable attachments](attachments.md). Scheduled backups need this too.
4. If you have an Android phone, [install the app and connect it](install-app.md).
5. If you have sensitive content, [create the vault](vault.md) and store the recovery key safely.
6. Look at [Backups](backup.md) and make sure they are on.

Then start writing; see [Rich text and Markdown](editor.md).

## Questions

### Does it cost anything

It runs on Cloudflare's free plan, and personal use rarely reaches the limits. A custom domain requires a domain of your own. R2 charges for anything over 10 GB; attachment storage is capped at 5 GB by default to leave some margin.

### What happens when the free quota runs out

You may not be able to save or open the web version for the rest of the day. It recovers at midnight UTC, and saved notes are not affected. See [Limits](limits.md).

### Can I import from other note apps

You can import Markdown files, a folder of Markdown files, and ZIP files exported by SecureNote, under Settings · Export and import. Export from the other app as Markdown first.

### Can I take my notes with me if I leave

Yes. Settings · Export and import packs all your notes into a ZIP. Each one comes with a Markdown copy that any text editor can open.
