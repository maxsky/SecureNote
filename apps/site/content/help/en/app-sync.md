---
description: What the app can do offline, when it syncs, what happens when both sides changed, and what signing out or removing an instance deletes.
---

# Offline and sync

The app keeps your notes on the phone. You can read and write without a connection, and changes sync once you are back online.

![Editing a note in the app while offline, with an attachment waiting to upload](../../../app/assets/screenshots/en/app-offline.webp)

## What works offline

| Content | Offline |
|---|---|
| Read and search regular notes | Yes, once their text has been downloaded |
| Create, edit, move and delete regular notes and folders | Yes, uploaded later |
| Insert images and files | Yes, they wait and upload once you are online |
| View images | Those already downloaded |
| Play videos, open other attachments | Those already cached on the phone |
| The vault | With fingerprint unlock on, you can open it and read what has synced, read-only. Unlocking with the vault password needs a connection |
| The authenticator | You can unlock it, see codes and add accounts. Turning it on, moving to a new phone and recovery need a connection |
| Create share links | No |
| Change the sort order or preferences | No |

Notes that have not been uploaded are marked **Offline, not uploaded** in the list.

## When it syncs

While the app is open:

- When you open the app or come back to it.
- About 2 seconds after a change.
- At a regular interval while you stay in the app, every 60 seconds by default.
- When you pull down a list, or tap **Sync now** under Settings → Sync and cache.

**Last synced** and **Changes waiting to upload** on the same page tell you whether everything is up. The number covers notes and folders, not the authenticator.

### Background sync

When the app is not in front, the system lets it sync about every 15 minutes, less often when saving power. Some limits:

- Only regular notes and unfinished attachments sync. The vault and the authenticator sync only while open and unlocked.
- By default it pauses while the phone is locked and continues after you unlock. **Open only while unlocked** under Settings → Security → Local data controls this.
- With several instances, each of them syncs.

If you need a change on another device right away, wait for **Changes waiting to upload** to reach 0 before you leave.

## When both sides changed

| Situation | Result |
|---|---|
| The text of one note was edited on two devices | Whichever synced first stays in the original note. The phone's version is saved as a separate note in the same folder, with "conflicted copy" and the time in its title |
| One side edited the text, the other renamed, moved or pinned the note | Both are kept |
| Both sides changed the title | The later sync wins |
| You edited it on the phone and it was moved to the trash elsewhere | The note stays in the trash with the latest text |
| You edited it on the phone and it was deleted permanently elsewhere | Your version is saved as a new note |

The notes page shows a notice when this happens. To resolve a conflicted copy:

1. Tap **View** in the notice to open the copy.
2. Compare it with the original and merge what you want to keep into one note.
3. Delete the other.

Authenticator accounts are merged field by field and never produce copies.

## What gets downloaded

- **Text**: all of it, automatically, most recently edited first.
- **Images**: downloaded in advance on Wi-Fi by default, so you can see them offline. Turn off **Download images on Wi-Fi** under Settings → Sync and cache if you prefer.
- **Videos and other files**: downloaded when you open them.
- **Cache limit**: 1 GB by default, from 256 MB to 5 GB. When it is full, files viewed longest ago go first and are downloaded again when needed. Downloading in advance uses at most 80% of it.
- **Clear cache**: deletes only attachments that have been uploaded. Unfinished uploads are kept.

If you leave the app during an upload, it continues with a notification. The system asks for permission to show notifications the first time you add an attachment. If you decline, uploads still run but you cannot see their progress.

## Share from other apps

In a browser, a gallery or another app, tap the system's Share button and choose SecureNote to save what you share as a note. Text, links, images and files work, up to 50 files at a time.

1. On the **Save to SecureNote** page, check the title and text. You can edit them.
2. Remove attachments you do not want with the button on the right. Files marked in red are not added, for example because they are too large or [attachments are not enabled](attachments.md).
3. Choose where to save it. While the vault is unlocked, you can save there too.
4. Tap **Save**. You return to the other app and uploads continue in the background.

The note uses the default note type from your preferences.

## Sign out, remove, uninstall

All three delete changes on the phone that have not synced. Nothing on the server is affected.

| Action | Notes on the phone | Authenticator | Afterwards |
|---|---|---|---|
| **Sign out** in Settings | Deleted | Key is kept | Sign in and everything syncs back; the authenticator unlocks as before |
| **Remove** under Instances | Deleted | Key is deleted too | Add the instance and sign in again. Restore the authenticator with the recovery key or another phone |
| Uninstall the app | Deleted for every instance | Key is deleted too | As with removing, for each instance |

Before you do any of these:

1. Open Settings → Sync and cache, tap **Sync now**, and wait for **Changes waiting to upload** to reach 0.
2. If you changed something in the vault, unlock it before syncing.
3. If you use the authenticator, open it once while online so recent changes sync. Its unsynced changes are not included in that number.
4. Before removing or uninstalling, make sure you have the [authenticator's recovery key](authenticator-transfer.md).

> Signing out and removing tell you how many changes have not been uploaded, including the authenticator's. Uninstalling does not.

If you sign out or remove an instance while offline, the data on the phone is still deleted, but the server still counts this phone as signed in. Remove it under Settings · Security · Signed-in devices on the web.

## When your session expires

If your session expires, or this phone was signed out from elsewhere, the notes page asks you to sign in again. Your notes stay on the phone for 7 more days. You can still read and edit them, and changes upload after you sign in.

> **After 7 days without signing in, the data on the phone is cleared, including changes that were never uploaded.** Authenticator accounts are cleared as well and sync back after you sign in.

## Sync messages

| Message | Cause and fix |
|---|---|
| Couldn't connect to the server. Changes are saved on this phone. | No connection, or the instance is down. It syncs once that is resolved |
| The server's request quota for today is used up. | It resets at midnight UTC; see [Limits](limits.md) |
| Couldn't be saved: it's too long | The note is over the size limit. Tap **Fix** and shorten it, or discard the changes |
| This address no longer serves the same instance | The instance was redeployed, or the domain points elsewhere. Once you are sure, remove it and add it again |
| This instance is too old for this app | [Upgrade the instance](upgrade.md) |
| This instance needs a newer version of the app | [Update the app](app-update.md) |

## Questions

### What if I remove the phone's screen lock

On some system versions this deletes the key that protects local data. The app then has to clear it and sync again, and changes that were not uploaded are lost. Sync first and make sure **Changes waiting to upload** is 0.

The authenticator's key stops working too. You have to set it up again with the recovery key or another phone.

### Background sync has not run for a long time

The system's battery settings can restrict background activity. Allow SecureNote to run in the background in the system settings, or open the app once.
