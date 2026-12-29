---
description: Choosing and converting between the two note types, math, diagrams, code and contents, shortcuts, saving and conflicts.
---

# Rich text and Markdown

![The web editor with the contents panel on the right](../../../app/assets/screenshots/en/outline.webp)

## Which type to choose

| | Rich text | Markdown |
|---|---|---|
| What you see while writing | The formatted result | The source, with a preview |
| What is saved | The formatted content | Your source, unchanged |
| Only possible here | Text color, image width | Control over every character |
| Good for | Everyday notes, no syntax to remember | People used to Markdown, or text you will use elsewhere |

If you are not sure, use rich text. You can [convert](#convert-between-types) later.

## Create a note

- **Web on a computer**: click **New note** for the default type, or the arrow next to it for **Rich text note** or **Markdown note**.
- **Web on a phone, and the app**: the new note button at the top right uses the default type. Under **More**, choose **New rich text note** or **New Markdown note**.

The default is rich text. Change it on the web in Settings · Preferences, under **Default type for new notes**; the app follows it.

A new note you leave without writing anything is not kept.

## Rich text

The toolbar has headings (levels 1 to 4), bold, italic, strikethrough, inline code, highlight, text color, lists, task lists, quotes, code blocks, tables, dividers, links, images, math and diagrams. Click inside a table to get buttons for adding and removing rows and columns.

You can also type symbols:

| Type | Get |
|---|---|
| `# ` to `#### ` | Heading 1 to 4 |
| `- ` or `1. ` | Bulleted or numbered list |
| `[] ` | Task list |
| `> ` | Quote |
| `**text**` | Bold |
| Three backticks and Enter | Code block |

Pasted Markdown text turns into formatted content.

Merged table cells, font sizes, text alignment and footnotes are not supported, and you cannot embed other web pages.

## Markdown

- **Web on a computer** has three views: **Source**, **Split** and **Preview**. Split is the default.
- **Web on a phone, and the app** have **Source** and **Preview**. Source is the default.

Each note remembers the view you last used, separately on each device.

The toolbar buttons insert the matching syntax. The preview does not render HTML except for `<u>`, `<mark>`, `<sup>`, `<sub>` and `<br>`. Footnotes and `[TOC]` appear as plain text.

## Convert between types

1. Open the note and select **More** at the top right. It is in the same place in the app.
2. Choose **Convert to Markdown note** or **Convert to rich text note**.
3. Select **Convert** to change this note, or **Convert as a copy** to leave the original untouched.

> Converting loses some things, and converting back does not restore them. If in doubt, choose Convert as a copy.

- **To Markdown**: anything Markdown cannot express is lost, such as image widths and text color.
- **To rich text**: syntax the editor does not know becomes plain text, and the layout of your source, such as indentation and blank lines, is not kept.

## Math, diagrams and code

**Math** uses LaTeX. Write inline math as `$E = mc^2$`. For a formula on its own line, use **Math block** in the toolbar. In rich text, click a formula to edit it with a live preview; mistakes are pointed out.

**Diagrams** use [Mermaid](https://mermaid.js.org/), which covers flowcharts, sequence diagrams, Gantt charts, mind maps and more. **Diagram** in the toolbar inserts an example:

```mermaid
flowchart TD
    A[Start] --> B[End]
```

In rich text, click a diagram to edit its source. The source can be up to 20,000 characters and cannot use external images.

**Code blocks** are colored for more than twenty common languages. You have to name the language; it is not detected. **Copy** at the top right copies the whole block. On a computer it appears when you point at the block.

## Contents, focus and reading

- **Contents** lists the level 1 to 4 headings in the note; select one to jump to it. Headings inside quotes, lists and tables are left out. It is a panel on the right on a computer and slides up from the bottom on a phone.
- **Focus mode** is only on the web on a computer. It hides the top bar, folders and note list and leaves just the editor. Press Esc to leave.
- **Reading view** shows the note read-only. Select **Close** to go back. In the app it also hides the status bar.

On a computer, all three buttons are at the right end of the toolbar. In the mobile web version they are at the right end of the bottom toolbar. In the app they are at the top while reading and at the right end of the toolbar while editing.

## How the app differs

- The app opens a note for reading. Tap **Edit** to change it and **Done** when finished. On the web you can type right away.
- The app displays notes with Android System WebView. Below version 126 you only see plain text. If the app says it is too old, update it in your app store.

## Shortcuts

For the web on a computer. Mod is Command on macOS and Ctrl on Windows and Linux. Press Mod+/ to see this list at any time.

| Shortcut | Action |
|---|---|
| Alt+N | New note |
| Mod+S | Save now |
| Mod+Shift+F | Search |
| Mod+Shift+L | Lock the screen; can be changed in Settings · Preferences |
| Esc | Close a dialog, leave focus mode and reading view |
| Mod+Z | Undo |
| Ctrl+Y (Command+Shift+Z on macOS) | Redo |
| Mod+B, Mod+I, Mod+U | Bold, italic, underline |
| Mod+Shift+S | Strikethrough |
| Mod+E | Inline code |
| Mod+Shift+H | Highlight |
| Mod+K | Insert link, Markdown only |
| Mod+\ | Clear formatting, rich text only |
| Mod+Alt+1, 2, 3… | Headings, rich text only |
| Mod+Shift+7, 8, 9 | Numbered, bulleted, task list, rich text only |
| Mod+Shift+B | Quote, rich text only |
| Mod+Alt+C | Code block, rich text only |

## Saving

You do not need to save by hand. A note is saved 4 seconds after you stop typing, and at most every 30 seconds while you keep typing. It is also saved when you leave the note or switch to another tab or app.

The status above the note tells you where things stand:

| Status | Meaning |
|---|---|
| Saved | It is on the server |
| Unsaved changes, Saving… | Give it a moment |
| Offline, will retry | The server cannot be reached. The changes are on this device and are saved once you are back online |
| Write-protected, saved locally | Today's quota or the database space is nearly used up, so writes are paused. The changes are saved when they resume. See [Limits](limits.md) |
| Daily quota used up, saved locally | Same as above |
| Save failed | Click the status to try again |

On the web, changes that could not be saved stay in the browser. The next time you open the note you see "Unsaved draft found"; select **Restore draft** to carry on.

> Unsaved changes exist only in that browser on that device. Clearing browser data, using a private window or signing out discards them. You are warned before signing out.

If your web sign-in expires, unsaved regular notes are kept for another 7 days and saved automatically when you sign in again in the same browser. Vault notes cannot be edited offline; see [Vault](vault.md).

## The same note changed on two devices

You cannot edit one note on several devices at once. The first version to reach the server wins, and the later one gets a notice.

**On the web** you see "This note was changed elsewhere" with three choices:

| Choice | Result |
|---|---|
| Save as a copy | Both are kept. Yours becomes a new note with "conflicted copy" in the title |
| Overwrite with mine | Yours is kept, the other changes are lost |
| Discard my changes | The other version is kept, yours is lost |

If in doubt, choose Save as a copy and merge them yourself.

**The app** does not ask. It saves the version on the phone as a conflicted copy and tells you on the home screen.

## Questions

### How long can a note be

A Markdown note can hold about 768 KB, roughly 750,000 English letters. Rich text can hold about 512 KB, but formatting takes up space too, so it fits less text. You are warned near the limit. Beyond it the note cannot be saved until you shorten or split it. Images and files do not count.

### A diagram written on an iPhone does not show

Smart Punctuation may have turned straight quotes into curly ones, or two hyphens into a dash. Turn it off in Settings › General › Keyboard on the iPhone, then fix the source.

### Can I get back what I had before a bad edit

There is no version history. Use undo for recent changes. For anything older, restore that note from a [backup](backup.md).
