---
description: Folders, sorting and pinning, what search can find, how long the trash keeps things and how to restore them.
---

# Folders, search, trash

## Folders

Folders can be nested up to 16 levels deep. A name can have up to 200 characters.

**My folders** lists the top-level folders and the notes that are not in a folder. The web app opens here. **Recent** lists the notes in every folder, last edited first. A note you create inside a folder stays there; one created in Recent goes to the top level.

| To do this | Web on a computer | Web on a phone, and the app |
|---|---|---|
| New folder | The plus next to My folders on the left | **New folder**, under **More** on the home screen |
| New subfolder, rename, delete | Right-click the folder | **More** next to the folder |
| Move a folder | Drag it onto another folder | **Move to…** under More |
| Change the order | Drag it up or down | **Move up** and **Move down** under More |

In the app, you can also press and hold a folder or note to get the same menu.

## Organize notes

On a computer, right-click a note in the list. On a phone, tap **More** next to the note or swipe it left. Swiping shows Delete on the mobile web version, and Pin, Move and Delete in the app.

- **Pin** keeps the note at the top of its folder. Recent does not move it up.
- **Move to…** puts it in another folder. Choose **Top level (no folder)** to take it out. You cannot drag notes into folders.
- **Move to vault** stores it encrypted; see [Vault](vault.md).
- **Delete** moves it to the trash and revokes its share links.

## Sorting

Change this in Settings · Preferences. All devices share it.

- **Folder order**: custom, name, created or modified.
- **Note order**: edited, created or title. The default is most recently edited first.

Pinned notes always come first in their folder. Recent is always sorted by last edited.

> Dragging a folder, or using Move up and Move down, switches the folder order to Custom on all devices. To sort by name again, choose it in Settings · Preferences.

## Search

Type a keyword and press Enter. On a computer the search box is above the note list, and the shortcut is Ctrl+Shift+F (Command+Shift+F on macOS). On a phone, tap the magnifying glass at the top right of the list. It searches every folder, wherever you are.

- It searches titles and content and ignores upper and lower case.
- It looks for the text as a whole. `meeting notes` finds those two words next to each other, not notes that contain both somewhere.
- A keyword can have up to 100 characters.
- It does not cover the trash, or text inside images and files.
- Results are sorted by edit time, most recent first.

The app searches on the phone, so it works offline. The web version needs a connection. When the day's quota is used up it only searches titles and excerpts, and says so.

**The vault is searched separately.** Regular search never shows anything from vault notes. Unlock the vault and use the search inside it. It covers titles and content. On the web, the first search downloads the notes and decrypts them on your device, so it takes a moment if you have many.

## Trash

Deleted notes and folders go to the trash. They are kept for 30 days by default and then deleted permanently.

To open the trash:

- Web on a computer: **Trash** at the top right.
- Web on a phone, and the app: **Trash**, under **More** on the home screen.

What you can do there:

| Action | Result |
|---|---|
| Restore | Goes back to its folder, or to the top level if that folder is gone |
| Delete permanently | Deleted at once; cannot be undone |
| Empty trash (**Empty** in the app) | Everything is deleted permanently; cannot be undone |

Good to know:

- Deleting a folder takes its contents along, and restoring brings them back together.
- Notes in the trash are read-only until you restore them.
- Share links revoked by deleting do not come back. Create new ones.
- Attachments start freeing up space only after the note is permanently deleted; see [Images and attachments](media.md).
- The vault has its own trash, which you open from inside the vault.

> After permanent deletion, the only way back is a [backup](backup.md). Without one, the note is gone.

### Change how long items are kept

On the web, go to Settings · Limits and change **Days to keep items in the trash**, from 1 to 365. The new number also applies to items already there, so lowering it may soon delete a batch of them permanently.

## Questions

### I cannot find a note

1. Search for its title; it may be in another folder. Search covers every folder.
2. Look in the trash.
3. You may have moved it to the vault. Unlock the vault and look there.
4. If it is nowhere, restore it from a [backup](backup.md).

### Can I organize notes offline

- **App**: yes, you can move, pin, delete and rename regular notes and folders, and it syncs later. Changing the folder order needs a connection.
- **Web**: no. Offline you can only keep writing or create regular notes.
- **Vault**: no. It is read-only offline.

### Are there tags

No. Use folders, or write something like `#keyword` in the note and search for it.
