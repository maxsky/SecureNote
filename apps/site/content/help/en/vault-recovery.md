---
description: Store the recovery key, change the vault password, replace the recovery key, and what to do when you lose one or both.
---

# Vault recovery

## Three things to keep apart

| | What it is for | If you lose it |
|---|---|---|
| Master password | Signs in to the web version and the app | [Reset it through your Cloudflare account](forgot-password.md) |
| Vault password | Opens the vault | Use the recovery key |
| Recovery key | Opens the vault when you forget the vault password | Generate a new one while you still know the vault password |

Neither the vault password nor the recovery key is ever sent to the server, so nobody can recover them for you, not even with your Cloudflare account.

> If you lose both, the contents of the vault can never be opened again.

The authenticator in the app has a recovery key of its own. The two are not interchangeable; see [Move to a new phone](authenticator-transfer.md).

## Store the recovery key

The recovery key consists of 11 groups of 5 digits and capital letters. It is shown when you create the vault, and **only that once**.

| Method | Where | Recommended |
|---|---|---|
| In a password manager | **Copy** on the web and in the app | Yes |
| On paper | **Print** on the web | Yes |
| As a file | **Download as a file** on the web, **Save as file** in the app | Fine if you move it elsewhere, such as a USB drive |
| In your own mailbox | **Email it to yourself** on the web | No. Email is plaintext, and the key leaks if your mailbox is compromised |

Ideally, keep two copies in two places.

- **Do not keep it only on this device.** If the device is lost, so is the key.
- **Do not keep it in a regular note**, which is plaintext, or only in the vault, where you cannot get at it when you need it.
- Someone who has the recovery key and can sign in to your instance can open the vault. Guard it like the vault password.

## Change the vault password

1. Unlock the vault.
2. Go to Settings · Security · Vault and choose **Change vault password**. In the app it is in Settings · Security, under Vault.
3. Enter the current vault password, then the new one twice.

Your notes, the recovery key and any passkeys or fingerprint you set up stay the same.

> If you think the vault password has leaked, changing it is not enough: older scheduled backups can still be opened with the old one. Delete them in Settings · Backups. Cloudflare's database history expires by itself after 7 days.

## Replace the recovery key

If you lost the recovery key or worry that someone has seen it, generate a new one:

1. Unlock the vault.
2. Go to Settings · Security · Vault, find **New recovery key** and select **Generate a new recovery key**. In the app, tap **New recovery key**.
3. Enter the current vault password. If you forgot it, [set a new one](#set-a-new-vault-password) first.
4. Save the new recovery key and check **I've saved the new recovery key**.
5. Enter the groups you are asked for and select **Activate the new recovery key**.

The old key stops working only after the last step. If you leave before that, the old key still works and the new one is not valid.

Afterwards, delete your saved copies of the old key so that you do not mix them up.

## You forgot the vault password

1. On the unlock page, select **Forgot the vault password? Unlock with recovery key**.
2. Enter the recovery key. Upper and lower case do not matter, and spaces and hyphens are fine.

In the app, unlocking with the recovery key needs a connection.

### Set a new vault password

After you unlock with the recovery key you are asked once **Set a new vault password?** Select **Set it now**. If you chose **Later**:

1. Unlock the vault, go to Settings · Security · Vault and find **Change vault password**.
2. Select **Forgot it? Use the recovery key**.
3. Enter the recovery key, then the new vault password twice.

Your notes, the recovery key, passkeys and fingerprint stay the same. If the app does not show **Forgot it? Use the recovery key**, your instance is too old. [Upgrade it](upgrade.md) first.

## You lost both

Do not reset yet. See whether there is another way in:

1. On the web, select **Unlock with a passkey** if you set one up.
2. In the app, use your fingerprint if you turned that on.
3. Look in your password manager, among printed papers, in your downloads for a file with `securenote-recovery-key` in its name, and in your mailbox.

If one of these works, move the important notes to the normal area or copy them elsewhere right away, then reset. Remember that notes in the normal area are plaintext.

If none of them works, the contents are gone and all you can do is start with an empty vault:

1. On the web, go to Settings · Security · Vault and select **Reset vault…** at the bottom.
2. Read the warning and type `erase my vault`.
3. Select **Erase and reset**.

> This permanently deletes every folder, note and attachment in the vault, on all devices, and cannot be undone. Regular notes are not affected.

You cannot reset the vault in the app. Changes to vault notes that a phone has not synced are lost as well.

Scheduled backups from before the reset still contain the old ciphertext. If you find the vault password or recovery key from that time later, you can restore from a [backup](backup.md). Backups are rotated, so download one if you want to keep it.

## Too many wrong attempts

| Situation | What happens |
|---|---|
| 5 in a row in one sign-in session | Paused for 1 minute, doubling with further mistakes, up to 1 hour |
| 10 across all devices | Paused for 15 minutes, doubling with further mistakes, up to 1 hour |

Attempts with the vault password and the recovery key count together. Passkeys and fingerprints keep working in the meantime. Nothing is deleted because of wrong attempts.

## Questions

### The recovery key is rejected

- **It has characters that aren't used**: the key never contains I, L, O or U. If you read a 0 as O, or a 1 as I or L, it is corrected for you.
- **It has the wrong length**: there should be 11 groups. Check whether one is missing.
- **It failed its check**: a character is wrong. Compare it group by group.
- **Incorrect recovery key**: the format is right, but it is not the current key. It may be from before you replaced it or reset the vault.

### Can the vault password be the same as the master password

No. If your master password leaks, the vault password is all that protects the vault.

This is checked when you create the vault and when you change the password. After you reload the page, reopen the app or sign in with a passkey, there is nothing on the device to compare with, so take care of it yourself.

### How do I check that the recovery key works

Lock the vault, then unlock it once with the recovery key. Do this right after saving it, and again from time to time.
