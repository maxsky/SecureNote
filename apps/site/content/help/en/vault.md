---
description: Create, unlock and lock the vault, move notes in and out, and know what it protects and what it does not.
---

# Vault

## How it differs from regular notes

Regular notes are plaintext on the server, readable by anyone with access to your Cloudflare account. Vault notes are encrypted on your device before upload, so the server only holds ciphertext. Opening the vault takes a second password, the **vault password**.

![The vault after unlocking](../../../app/assets/screenshots/en/vault.webp)

| | Regular notes | Vault |
|---|---|---|
| Can the server read them | Yes | No |
| To open them | Master password | Master password to sign in, then the vault password |
| Offline | You can write | Read-only, after unlocking |
| Sharing | Yes | No |
| Forgotten password | Can be reset | Only the recovery key helps |

Use it for ID numbers, bills, medical records or a diary nobody else should read. For everyday notes, the normal area is more convenient.

## Create the vault

You can do this on the web or in the app, and only once.

1. Open the vault. On a computer it is at the bottom of the left column. In the mobile web version and the app, it is the shield with a keyhole at the top left of the home screen.
2. Set a vault password of at least 8 characters. It must be different from your master password.
3. Save the recovery key and check **I've saved the recovery key**.
4. Enter a few groups from your saved copy to show that it is correct.
5. Select **Create vault**.

You may be asked for your master password again along the way.

> The vault password is never sent to the server. If you forget it, nobody can recover it for you, and only the recovery key helps. If you lose both, the contents can never be opened again. See [Vault password and recovery key](vault-recovery.md) for how to store them.

Choose a long vault password. Someone who obtains the server's data or a backup can guess on their own computer without any limit, and a short password will not hold. Several unrelated words in a row are both long and easy to remember.

## Unlock

| Method | Web | App | Notes |
|---|---|---|---|
| Vault password | Yes | Yes, online | |
| Recovery key | Yes | Yes, online | For when you forget the vault password |
| Passkey | Yes | No | Set it up first; not every passkey supports it |
| Fingerprint | No | Yes, also offline | Turn it on in the settings first |

**Passkey on the web**: unlock once, go to Settings · Security · Passkeys and select **Use to unlock the vault** on the one you want.

**Fingerprint in the app**: unlock once, go to Settings · Security and turn on **Unlock with fingerprint** under Vault. If you add a new fingerprint to the phone it stops working, and you have to turn it on again.

> With a passkey or fingerprint you rarely type the vault password, and it is easy to forget over time. Make sure you still have the recovery key.

After 5 wrong attempts in a row, unlocking pauses for 1 minute. Further mistakes make the wait longer, up to 1 hour. Passkeys and fingerprints are not affected.

## Lock

Select **Lock** to lock it at once. If you forget, it locks by itself:

| Web | App |
|---|---|
| Reloading or closing the tab | Turning the screen off |
| 5 minutes without activity | Leaving the app for longer than the set time, 1 minute by default |
| Tab in the background for 5 minutes | |
| Locking the screen or signing out | Signing out |
| 8 hours after unlocking | 8 hours after unlocking |

On the web, each tab has to be unlocked separately. Locking one tab locks the others too.

Change the time for the app in Settings · Security under **Lock after leaving for**: immediately, 1, 5 or 15 minutes. The 5 minutes on the web are fixed.

Unfinished text is stored encrypted, and you can carry on after unlocking.

## Write in the vault

Creating and editing notes, folders, images and files work as in the normal area. The differences:

- **You need a connection to change anything.** Offline you can read, but not create, edit, move or delete.
- **Search is separate.** Regular search leaves the vault out. Unlock it and search inside; titles and content are both covered.
- **The trash is separate.** Opening the trash inside the vault shows the vault's own.
- **No screenshots in the app.** From Android 14 on, the app asks after you take one; once you verify, you can choose **Allow once** or **Allow for 5 minutes**. On earlier versions screenshots are always blocked.

## Move notes in and out

Choose **Move to vault** in the menu of a note or folder. The vault must exist and be unlocked.

- The content and its attachments are encrypted and placed at the top level of the vault. The original is deleted permanently, without going to the trash.
- Existing share links are revoked.
- A folder moves with everything in it.

For the other direction, choose **Move to normal area**. The note then becomes a regular note that the server can read.

> The old plaintext does not vanish at once. It stays in Cloudflare's database history for up to 7 days, in scheduled backups until they rotate out, and in files you exported for good. A phone that has not synced removes its old copy once it is online.

When moving in, you can check **Also delete all existing backups** to remove the plaintext from scheduled backups. You then have no older backups until new ones are made. The safest way is to write sensitive notes in the vault from the start.

Stay on the page until the move finishes. If it is interrupted, you see "Continue the last move" the next time you unlock; select **Continue**. If you select **Discard**, the note may exist on both sides, and you have to check and delete the plaintext in the normal area yourself.

## What it does not protect against

- **The server still knows** how many items there are, how large they are, when they were changed and how folders are nested. It cannot see titles, content or folder names.
- **An unlocked device.** Anyone holding your unlocked computer or phone can read the vault. Lock it when you leave.
- **Malware on your device.** It can see your screen and keyboard.
- **Someone in control of your Cloudflare account.** The web version is downloaded from the server each time, and they could replace it with one that steals the vault password. The app does not download its code from the server, so this does not affect it. This is why two-factor authentication on your Cloudflare account is a must.

## Delete the vault

This is at the bottom of Settings · Security · Vault on the web. Only an empty vault can be deleted: delete its contents first, then empty its trash. The app does not offer this.

## Questions

### Can I export vault notes

Yes. In Settings · Export and import, unlock the vault first, then choose the encrypted or the plaintext export. It goes into the same file as your regular notes. Importing an encrypted export takes the vault password or recovery key from the time of export. Anyone who gets a plaintext export can read it.

### Are vault notes included in backups

Yes, as ciphertext. You have to unlock the vault to restore them. See [Backups](backup.md).

### Some items cannot be decrypted

Their ciphertext is damaged or belongs to a vault from before a reset. Everything else is unaffected. Renaming a folder repairs it. A note cannot be read anymore; try restoring it from a backup, then delete the damaged one permanently.

### Does resetting the master password affect the vault

No. The vault password, the recovery key and the contents stay the same.
