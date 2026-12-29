// English copy for scheduled backups, export and import.
import type { Translation } from '../../../../utils/helper/locale';
import type zh from './zh-CN';

const en: Translation<typeof zh> = {
    backup: {
        disabledTitle: 'Scheduled backups need attachments enabled',
        disabledMessage:
            'See "Attachment storage" to enable it. Until then, Cloudflare\'s Time Travel can restore the database to any point in the last 7 days.',
        settings: 'Settings',
        enabled: 'Scheduled backups',
        interval: 'Back up every (days)',
        keep: 'Backups to keep',
        keepHint:
            'The oldest are deleted beyond this. Each backup is about the size of your note data and counts toward attachment storage.',
        retain: 'Keep attachments with backups',
        retainHint:
            'Restoring any backup still brings back its images and videos. The cost: space from deleted attachments frees up only after "interval × backups kept" days, about three weeks by default.',
        range: (min, max) => `Allowed range ${min} – ${max}`,
        list: 'Backups',
        startNow: 'Back up now',
        started: 'Backup started. With little data it finishes in seconds.',
        next: (time) => `Next scheduled backup no earlier than ${time} (skipped if nothing changed)`,
        nextDisabled: 'Scheduled backups are off; only manual backups',
        total: (size) => `All backups use ${size}`,
        empty: 'No backups yet',
        time: 'Started',
        status: 'Status',
        size: 'Size',
        notes: 'Notes',
        actions: 'Actions',
        statuses: { running: 'Running', complete: 'Complete', failed: 'Failed' },
        triggers: { schedule: 'Scheduled', manual: 'Manual' },
        errors: {
            storage_full: 'Not enough storage, skipped',
            stalled: 'Took too long, abandoned',
        },
        browse: 'Browse and restore',
        download: 'Download',
        remove: 'Delete',
        removeAll: 'Delete all backups',
        removeTitle: 'Delete backup',
        removeMessage: (time) => `The backup from ${time} will be deleted. This can't be undone.`,
        removeAllMessage: "All backups will be deleted. This can't be undone.",
        removed: 'Deleted',
        storageFull:
            'Not enough storage for a new backup. Delete old backups or raise the limit in "Attachment storage".',
        limits: "Backups live in the same Cloudflare account as the data, so they don't protect against problems with the account itself. Normal notes are plaintext in backups.",
        browser: {
            title: (time) => `Backup from ${time}`,
            loading: (done, total) => `Reading backup ${done} / ${total}`,
            search: 'Filter by title',
            close: 'Close',
            noteTitle: 'Title',
            folder: 'Folder',
            updated: 'Modified',
            root: '(top level)',
            trashed: 'Trash',
            untitled: 'Untitled',
            selected: (count) => `${count} selected`,
            asCopy: 'Restore as copies',
            overwrite: 'Overwrite existing',
            whole: 'Restore everything',
            wholeTitle: 'Restore everything',
            wholeMessage:
                "Everything in the backup is written back, overwriting the existing copies. Content created later isn't affected.",
            overwriteTitle: 'Overwrite',
            overwriteMessage: (count) =>
                `If the ${count} selected notes still exist, their content will be replaced by the backed-up version.`,
            progress: (done, total) => `Restoring ${done} / ${total}`,
            copySuffix: ' (restored from backup)',
            otp: {
                title: 'Authenticator',
                note: (count: number) =>
                    `This backup includes the authenticator (${count} items). After restoring, unlock it in the app with the recovery key or an old phone.`,
                restore: 'Restore authenticator',
                confirmTitle: 'Restore the authenticator?',
                confirmMessage: (time: string) =>
                    `Puts the authenticator from the ${time} backup back on the instance. If one is in use, turn it off or reset it in the app first.`,
                confirmRekeyed: (time: string) => `The recovery key in this backup was set on ${time}.`,
                confirmOldKeys:
                    'If you replaced the recovery key after this backup, the old keys come back: unlock with the recovery key from that time.',
                restoring: (done: number) => `Restoring the authenticator, ${done} parts read`,
                done: 'Authenticator restored. Unlock it in the app to use it.',
                exists: 'The authenticator is in use. Turn it off or reset it in the app first.',
            },
            vault: {
                title: 'Vault',
                count: (count) => `${count} note(s)`,
                absent: (count) =>
                    `This backup has ${count} vault note(s). Create a vault in Settings first to restore them.`,
                locked: (count) =>
                    `This backup has ${count} vault note(s). Unlock the vault to choose what to restore.`,
                unlock: 'Unlock',
                opening: 'Decrypting…',
                needsSecret: (count) =>
                    `This backup has ${count} vault note(s). The vault was rebuilt since then, so they need the vault password or recovery key from that time.`,
                enterSecret: 'Enter the old password',
                unavailable: (count) =>
                    `This backup has ${count} vault note(s), but the vault was rebuilt since then and this backup was made by an older version, so they can't be restored.`,
                broken: "Can't decrypt",
                rebuiltNote:
                    'These are vault notes from before the rebuild. Attachments whose files were already cleaned up show as "Attachment unavailable" after restoring.',
                wholeLocked: (count) => `The ${count} vault note(s) won't be restored this time: the vault is locked.`,
                secretTitle: 'Open the vault notes in this backup',
                secretIntro:
                    'The vault was rebuilt after this backup. Enter the vault password or recovery key from the time of the backup.',
                password: 'Vault password at backup time',
                recoveryKey: 'Recovery key at backup time',
                useRecovery: 'Use recovery key instead',
                usePassword: 'Use vault password instead',
                secretRequired: 'Required',
                submit: 'Open',
                deriving: 'Deriving keys…',
                cancel: 'Cancel',
                wrong: 'Incorrect vault password or recovery key. Try again.',
                noSlot: 'The backup has no key slot for this method. Try the other one (vault password or recovery key).',
                undecryptable: "Can't decrypt: the ciphertext is damaged",
            },
        },
        report: {
            title: 'Restore complete',
            restored: (count) => `${count} restored as they were`,
            copies: (count) => `${count} restored as new notes`,
            folders: (count) => `${count} folder(s)`,
            skippedTrashed: (count) =>
                `${count} note(s) that were in the trash weren't restored; select them to restore individually`,
            skippedVault: (count) =>
                `${count} vault note(s) weren't restored: the vault is locked, or this backup can't be opened`,
            vault: (restored, copies, folders) =>
                `Vault: ${[
                    restored ? `${restored} restored as they were` : '',
                    copies ? `${copies} restored as new notes` : '',
                    folders ? `${folders} folder(s)` : '',
                ]
                    .filter(Boolean)
                    .join(', ')}`,
            failed: (count) => `${count} couldn't be restored:`,
            missing: (count) => `${count} attachment file(s) are gone and show as "Attachment unavailable":`,
            missingHint:
                'Common reasons: "Keep attachments with backups" was off, the note was moved into or out of the vault, the vault was rebuilt, or the bucket was changed.',
        },
        zipName: (stamp) => `securenote-backup-${stamp}.zip`,
    },
    transfer: {
        exportTitle: 'Export',
        exportIntro:
            'Download all notes as a ZIP to this device. Each note comes as JSON (for importing back) and Markdown (to read or move to other tools).',
        includeAttachments: 'Include attachment files',
        includeAttachmentsHint:
            'With many attachments the file gets large and slower to export. Without them, only attachment names and details are exported.',
        attachmentsDisabled: "Attachments aren't enabled on this instance",
        exportNow: 'Export',
        exporting: 'Exporting…',
        exported: (notes, size) => `Exported ${notes} note(s), ${size}`,
        exportMissing: (count) => `${count} attachment file(s) couldn't be fetched; only their names are included`,
        zipName: (stamp) => `securenote-export-${stamp}.zip`,
        untitled: 'Untitled',
        trashName: 'Trash',
        stages: {
            notes: (done, total) => `Notes ${done} / ${total}`,
            attachments: (done, total) => `Attachments ${done} / ${total}`,
            vault: () => 'Vault',
            folders: (done, total) => `Folders ${done} / ${total}`,
        },
        importTitle: 'Import',
        importIntro:
            'Imports only add notes and never overwrite existing ones; importing the same file twice gives two copies.',
        importZip: 'Import an export (ZIP)',
        importFiles: 'Import Markdown files',
        importFolder: 'Import a folder',
        importFolderHint: 'Markdown files become Markdown notes, and directories become folders.',
        importing: 'Importing…',
        imported: (folders, notes, attachments) =>
            `Imported ${notes} note(s), ${folders} folder(s) and ${attachments} attachment(s)`,
        nothingToImport: 'The selected files contain no Markdown files to import',
        skippedTrashed: (count) => `${count} item(s) that were in the trash weren't imported`,
        skippedAttachments: (count) => `${count} attachment(s) weren't imported`,
        skippedAttachmentsNoStorage:
            "Attachments aren't enabled on this instance, so the attachments in the file were skipped and show as placeholders.",
        failed: (count) => `${count} item(s) couldn't be imported`,
        vaultSkipped: "The file also contains vault content, which wasn't imported here.",
        vaultInBackup:
            "This ZIP was made from a backup, so its vault notes weren't imported. Restore them in Settings → Backups.",
        vault: {
            title: 'Vault',
            modes: {
                none: "Don't export",
                encrypted: 'Export encrypted',
                plain: 'Export as plaintext',
            },
            hints: {
                none: 'The file contains only the normal area.',
                encrypted:
                    'Ciphertext and key slots are written as is, so the file itself is safe. Importing it needs the vault password or recovery key from the time of export.',
                plain: 'Decrypted and written as plaintext, for moving to other tools. Anyone with the file can read it.',
            },
            locked: "The vault is locked in this tab, so it won't be exported this time. Unlock it first to include it.",
            plainConfirmTitle: 'Export the vault as plaintext',
            plainConfirm:
                "The vault's contents will be written to the export as plaintext, and anyone who gets the file can read them. Export anyway?",
            plainConfirmButton: 'Export as plaintext',
            exported: (notes, mode) => `Vault: ${notes} note(s) (${mode === 'encrypted' ? 'encrypted' : 'plaintext'})`,
            stage: (inner) => `Vault: ${inner}`,
            importLockedTitle: 'The file contains vault content',
            importLocked:
                "The vault isn't unlocked in this tab (or doesn't exist yet). To import both, cancel, then create and unlock the vault.",
            importLockedContinue: 'Import normal area only',
            secretTitle: 'Import vault',
            secretIntro: 'Enter the vault password or recovery key from the time of export.',
            password: 'Vault password at export',
            recoveryKey: 'Recovery key at export',
            useRecovery: 'Use recovery key instead',
            usePassword: 'Use vault password instead',
            secretRequired: 'Required',
            submit: 'Open and import',
            deriving: 'Deriving keys…',
            skip: 'Skip vault',
            wrong: 'Incorrect vault password or recovery key. Try again.',
            imported: (folders, notes, attachments) =>
                `Vault: imported ${notes} note(s), ${folders} folder(s) and ${attachments} attachment(s)`,
            skippedTrashed: (count) => `Vault: ${count} item(s) that were in the trash weren't imported`,
            skippedAttachments: (count) => `Vault: ${count} attachment(s) weren't imported`,
            failedItems: (count) => `Vault: ${count} item(s) couldn't be imported`,
            undecryptable: (count) => `Vault: ${count} item(s) couldn't be decrypted and weren't imported`,
            skippedLocked: "The vault in the file wasn't imported: the vault isn't unlocked in this tab.",
            skippedCancelled: "The vault in the file wasn't imported: no vault password or recovery key was entered.",
            failed: (reason) => `The vault in the file wasn't imported: ${reason}`,
            missingPart: 'The manifest lists a vault, but its content is missing from the file.',
            packageErrors: {
                no_vault: 'The file has no encrypted vault export.',
                newer: "The vault in this file was exported by a newer version and can't be read here.",
                no_slot:
                    'The file has no key slot for this method. Try the other one (vault password or recovery key).',
                missing_file: 'Vault files are missing from the package; it may be incomplete.',
            },
        },
        reportTitle: 'Import result',
        close: 'Got it',
        errors: {
            notExport: "This file isn't a SecureNote export.",
            newerFormat: "This export was made by a newer version and can't be read here. Upgrade the instance first.",
            badZip: "This file isn't a readable ZIP; it may be incomplete.",
            tooLarge: 'The Markdown file is too large (limit 768 KB)',
            newerSchema: "This note was written by a newer version and can't be opened here",
        },
        untitledFolder: 'Untitled',
    },
};

export default en;
