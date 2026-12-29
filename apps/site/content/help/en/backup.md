---
description: What each kind of backup protects against, and how to export, import and restore.
---

# Back up and restore

## Your options

| Method | Automatic | How far back | Where it is stored | Protects against |
|---|---|---|---|---|
| [Scheduled backups](#scheduled-backups) | Yes, once attachments are enabled | About three weeks by default | Your R2 bucket | Deletions and edits you notice only days later |
| [Export](#export) | No | As long as you keep the files | Your computer | Problems with the Cloudflare account: suspended, stolen or deleted |
| [Time Travel](#return-the-database-to-an-earlier-time) | Yes, always on | 7 days on the free plan | Cloudflare | A large mistake you just made, or an upgrade that damaged data |
| [Database export](#export-the-whole-database) | No | As long as you keep the files | Your computer | Same as Export, without attachments |

Recommended: keep scheduled backups on if you have attachments enabled, and in any case export a copy from time to time and store it outside Cloudflare.

> **Back up the authenticator separately.** It is not part of an export. In the app's authenticator, go to More → Export → Encrypted backup, and keep your recovery key safe. See [Manage authenticator accounts](authenticator-accounts.md).

If you only deleted a note or two by mistake, look in the [trash](organize.md) first. Notes stay there for 30 days by default.

## Export

On the web, under Settings · Export and import:

1. Select **Include attachment files** to export attachments too. The file can get large. Without this, only names and details of attachments are included, **not the files themselves**.
2. To export the vault, first unlock it in this tab, then choose one:

   | Option | What the file contains |
   |---|---|
   | Export encrypted (default once unlocked) | Ciphertext. Importing it needs the vault password or recovery key from the time of export |
   | Export as plaintext | Decrypted content. Anyone with the file can read it, so use this only to move to another tool |
   | Don't export | No vault content |

3. Select **Export** to download a ZIP.
4. Check the number of notes in the result, then store the file somewhere else.

Each note is in the file twice: once for importing, and once as Markdown that you can read or move to another tool.

> Regular notes in the file are plaintext. If you keep it on a cloud drive or USB stick, mind who can open it.

If the vault is locked, it is left out of this export.

## Import

Use this to move to another instance or account, or to get content back from an export:

1. For a new instance, [deploy and claim](deploy.md) it first. If the export has attachments, [enable attachments](attachments.md) first, or they are skipped.
2. If the export includes a vault, [create a vault](vault.md) on the new instance and unlock it. Its password can be different from the old one.
3. Open Settings · Export and import, select **Import an export (ZIP)**, and choose the file.
4. When asked, enter the vault password or recovery key **from the time of export** and select **Open and import**.
5. Check the import result: how many notes and attachments came in, and what was skipped.

Good to know:

- **Importing only adds, it never overwrites.** Importing the same file twice gives you two copies.
- Notes that were in the trash when you exported are not imported.
- Share links, passkeys, signed-in devices and settings such as limits are not included. Set them up again.

You can also bring in Markdown files from other tools here with **Import Markdown files** or **Import a folder**. Each file can be up to 768 KB.

## Scheduled backups

These are on by default once you [enable attachments](attachments.md). Manage them under Settings · Backups:

| Setting | Default | Notes |
|---|---|---|
| Scheduled backups | On | Runs in the background. Skipped if nothing changed |
| Back up every (days) | 7 | 1 to 90 |
| Backups to keep | 3 | 1 to 30. The oldest are deleted beyond this |
| Keep attachments with backups | On | See below |

Select **Back up now** to make one immediately. With little data it finishes in seconds.

- **A backup contains** your notes, folders, attachment records, limits and the authenticator. The vault and the authenticator stay encrypted.
- **Attachment files are not copied**, because they are already in the same bucket. With **Keep attachments with backups** on, a deleted attachment is only removed for good once the oldest backup is gone, so restoring any backup still brings back its images and videos. With it off, deleted attachments are gone after about 7 days.
- **The space used** counts toward your attachment storage. Each backup is about the size of your note data. If there is not enough room, the backup is skipped and the list shows "Not enough storage, skipped".

> Scheduled backups are in the same Cloudflare account as your data. They do not help if you lose the account or the bucket is deleted.

### Restore from a backup

1. Under Settings · Backups, pick a backup, select **Browse and restore**, and verify again when asked.
2. To restore vault notes, unlock the vault first. If you rebuilt the vault after the backup, enter the vault password or recovery key from that time.
3. Choose how to restore:

   | Option | Result |
   |---|---|
   | Restore as copies | Creates new notes from the selected ones and leaves your current notes alone. Use this if you are not sure |
   | Overwrite existing | The selected notes go back to the backed-up version, and **their current content is replaced** |
   | Restore everything | Writes back everything in the backup, overwriting the existing copies. Content created later is not affected |

4. Check the result. It lists notes that could not be restored and attachments whose files are gone.

Restoring everything leaves out notes that were in the trash at backup time; select them individually if you want them. It also leaves out the vault if the vault is locked.

Restoring does not change your current limits.

If the backup includes the authenticator, there is also a **Restore authenticator** button. It never overwrites one that is in use: you would have to turn it off or reset it in the app first. **That deletes all accounts you have now**, so export them before you do. After restoring, unlock it with the recovery key from the time of the backup or with an old phone.

### Download a backup

**Download** saves a backup as a ZIP that you can import under Export and import. It is less complete than an export: attachment files and the authenticator are missing, and vault notes are ciphertext without the information needed to open them, so they **cannot be imported**. To keep a copy elsewhere, use Export instead.

## Return the database to an earlier time

Cloudflare keeps the last 7 days of your database's history (30 days on the paid plan) and can restore it to any minute in that period. This is called Time Travel.

> **This overwrites the whole database.** Everything changed after that moment is lost, and your master password, passkeys, signed-in devices and settings go back too. To recover just a few notes, use a scheduled backup.

[Export](#export) your current data first. Then, on a computer with Node, run:

```bash
npx wrangler login
npx wrangler d1 time-travel restore <database name> --timestamp=<time>
npx wrangler d1 execute <database name> --remote --command "UPDATE instance SET sync_epoch = sync_epoch + 1"
```

- The database name is `securenote` unless you changed it in your [deploy config](deploy.md).
- Write `<time>` in UTC, such as `2026-11-29T13:39:30Z`. The web app shows local time by default, so convert it, or set **Time display** to UTC under Settings · Preferences and read it there.
- After a bad upgrade, the bookmark printed in the deploy output is more precise. Use `--bookmark=<bookmark>` instead of `--timestamp=<time>`.
- **Always run the last command.** It makes every device drop its old local data and sync again. Without it, your devices will show different content.

Then reload any open pages.

If you picked the wrong time, you can undo it. The output of the second command ends with a bookmark from before the restore. Restore again with `--bookmark=<that bookmark>`, then run the last command again too.

## Export the whole database

```bash
npx wrangler d1 export <database name> --remote --output backup.sql
```

This gives you a complete SQL file without attachments. It cannot be imported under Export and import; it is meant for people who know their way around databases.

- The instance does not respond during the export, so choose a quiet moment.
- Regular notes in the file are plaintext. Keep it safe.
- The output contains a download address that works for one hour. Do not share it.

## Questions

### How often should I export

It depends on how much you could stand to lose. Once a month, plus once before every upgrade, is enough for most people.

### How do I know an export is good

Unzip it and read a few of the Markdown files. To be more certain, deploy a new instance, import the file there, and [delete it](delete.md) afterwards.

### A scheduled backup shows "Failed"

Look at the reason next to the status. For "Not enough storage, skipped", delete old backups or raise the limit under Settings · Attachment storage. For "Took too long, abandoned", it starts over next time, or you can select **Back up now**.

To get an email when this happens, see [Email notifications](notifications.md).
