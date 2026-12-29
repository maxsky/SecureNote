---
description: Insert images, videos and files, choose how external images load, and see when deleting attachments frees up space.
---

# Images and attachments

## Two kinds of media

| | Uploaded attachments | External images and media |
|---|---|---|
| Where the file is | Your own Cloudflare storage | Someone else's site; the note only has the URL |
| What you need | [Attachments enabled](attachments.md) | A URL starting with `https://` |
| If the site deletes it | Nothing changes | It disappears from your note too |
| When you view it | Only your instance is contacted | That site may learn that you are looking |

Upload the images that matter. Images that come along when you paste from a web page are external, and no copy is made for you.

## Insert files

Without attachments enabled there is no upload button; you can only enter an external image URL.

**Web on a computer**, any of these:

- Click **Image** in the toolbar, then **Upload from this device**.
- Click **Upload an image, video or file**.
- Drag a file into the note, or copy and paste it.

**Web on a phone**: tap **Image** or **Upload an image, video or file** in the toolbar.

**App**:

- Tap **Image** and choose **Choose from photos**, **Take a photo** or **Enter an image URL**.
- Tap **Upload images, videos or files**. You can pick several at once.
- In another app, tap Share and pick SecureNote. The content becomes a new note.

> On the web, stay on the page while a file uploads. Leaving interrupts it and you have to add the file again. In the app you do not have to wait: files upload in the background, and those added offline upload once you are connected.

## Size and type

| Limit | Default | Notes |
|---|---|---|
| One attachment | 2 GB | Can be raised to 5 GB |
| All attachments | 5 GB by default | Going over R2's 10 GB free tier costs money |
| Attachments in one note | 500 | Fixed |
| Videos | Allowed | Can be turned off |

Change the first two and the video switch on the web in Settings · Attachment storage.

You can upload any type of file. Common formats are shown in the note:

- **Images**: JPG, PNG, WebP, GIF, AVIF, BMP.
- **Video and audio**: MP4, WebM; MP3, M4A, AAC, OGG, WAV, FLAC.

Everything else appears as a file card that you select to download or open, including HEIC photos from an iPhone and SVG files.

> Photos are stored exactly as they are and may contain the place where they were taken. Before you [share](share.md) a note, remove anything you do not want others to see.

## Attachments in the vault

- They are encrypted on your device before upload. The server only has ciphertext and cannot see even the file name.
- On the web, a video has to be downloaded and decrypted in full before it plays. Large files take a while, and you get a notice above 200 MB. The app can play while downloading.
- When you open a file in another app from the SecureNote app, you are warned first: the other app gets the plaintext and may keep a copy.

## External images and media

Select **Image** and paste a URL under **Or enter an external image URL**. URLs ending in `mp4`, `webm`, `mov` or `m4v` are treated as video, `mp3`, `m4a`, `wav` or `ogg` as audio, and anything else as an image.

The URL must point to the file itself. You cannot embed a video site's player page.

### How they load

To show an external image, your browser fetches it from that site, which then knows your IP address and when you looked. That is why they load only when you click, by default.

Change this in Settings · Preferences; in the app it is called **External images and media**. Regular notes and the vault have separate settings, shared by all devices.

| Option | What happens | What the site learns |
|---|---|---|
| Load on click (default) | A placeholder until you click | Your IP address, once you click |
| Load safely | Your instance fetches the image for you | Your instance's domain, not your IP address |
| Always load | Loads as soon as you open the note | Your IP address, every time |
| Don't load | Always a placeholder | Nothing |

About Load safely:

- It is only for regular notes. The instance must not learn the image URLs in your vault, so the option is not offered there.
- It only covers images. Video and audio still connect directly to the site when clicked.
- An image can be up to 20 MB. Some sites refuse; then select **Load directly**.

If a note has media that has not loaded, a line at the top says so. **Load all** loads it this one time.

> These settings only affect you. On a share page, external images always load directly, and that site sees the visitor's IP address.

## Delete attachments and free up space

There is no separate delete button. Remove the attachment from the note. Once no note uses it, it is deleted after a while:

| Keep attachments with backups | Space is freed after |
|---|---|
| On (default) | The backup interval times the number of backups kept, about 21 days by default |
| Off | About 8 days |

The switch is in Settings · Backups. While it is on, restoring any backup brings back its images. Turning it off frees space sooner, but an older backup may then be missing attachments.

Attachments of notes in the trash still take up space. If you need it back soon, delete those notes permanently from the trash.

**Largest attachments** in Settings · Attachment storage lists the biggest files and the notes that use them.

## If something goes wrong

| What you see | Cause and fix |
|---|---|
| Attachment unavailable | Attachments are paused or off, the file has been deleted, or another device has not finished uploading it. Check Settings · Attachment storage first |
| Attachment storage is full | Delete attachments you no longer need or raise the limit |
| Exceeds the per-attachment limit | Raise it in Settings · Attachment storage |
| Video uploads are disabled | Turn on **Allow video uploads** in Settings · Attachment storage |
| The upload was interrupted | The connection dropped. Add the file again |
| The image couldn't be loaded | The site removed it or does not allow use elsewhere |

## Questions

### Can I store an external image in my own instance

Not automatically. Save the image to your device, upload it, then delete the original from the note.

### Does the app use a lot of data

By default the app downloads images ahead of time only on Wi-Fi, and videos stream when you open them. In the app, Settings · Sync and cache lets you turn off the download and lower the cache limit.
