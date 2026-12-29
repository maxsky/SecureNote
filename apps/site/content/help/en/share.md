---
description: Show a note to someone with a link, set an expiry and a password, revoke it, and know what visitors see and what the limits are.
---

# Share links

Sharing creates a link to one note. Anyone with the link can read it in a browser without signing in, but cannot change it. They see your later edits after reloading.

![A share page as a visitor sees it](../../../app/assets/screenshots/en/share.webp)

## Create a share link

1. Open the note and select the share button at the top right.
2. Choose when it expires: 1 hour, 24 hours, 7 days, 30 days or custom. The default is 7 days and the maximum 90 days.
3. If you like, set a password (at least 4 characters) and a view limit.
4. Select **Create share link**.
5. Select **Copy link** and send it. If you set a password, send that through a different channel.

A link looks like this. The part after `#` belongs to it; without it, the page does not open:

```text
https://note.example.com/s/abc123#a-long-string
```

> On the web, the full link is shown only once, when you create it. After you close the window you cannot see it again. If you did not copy it, revoke it and create a new one.

The app remembers links created on that phone. When you open the share panel again you can copy them, or tap **Send to…** to pass them to another app. Full links created on the web or on another phone are not available there.

Creating a link in the app needs a connection, and the note must have synced to the server.

## What visitors can see

- The title and content, including math, diagrams and code.
- The table of contents.
- Images. They can also view and download videos and files. To prevent that, turn off **Serve video and file attachments on share pages** in Settings · Sharing.
- When the note was last edited and when the link expires.

They cannot see your other notes, your folders or your vault. Search engines do not index share pages.

If the note contains external images, the visitor's browser fetches them directly from that site.

> Photos are passed on exactly as they are and may contain the place where they were taken. If that matters, remove the location before you upload.

## Expiry, password and views

- **An expiry** is required, and the link stops working then. You cannot extend it; create a new link instead.
- **A password** stops people who get the link by accident. Visitors can try 5 times a minute.
- **The view limit** is approximate. One person reloading counts as another view, and there may be a few more than you set. Do not rely on it as "read once, then destroy".

A note can have several links with different expiries and passwords. Give each person their own, and you can revoke just one.

## Revoke

- In the note's share panel, select **Revoke**.
- Or go to Settings · Sharing, where all active shares are listed. Select several to revoke them together.

It takes effect immediately and cannot be undone. A page that is already open stops showing the note after a reload.

> Revoking cannot take back what someone has already read, copied or saved. Do not count on it to undo a mistake.

These actions revoke a note's links automatically, and restoring the note does not bring them back:

- moving the note or its folder to the trash;
- moving it to the vault.

## Limits

- You can share single regular notes only, not folders and not vault notes.
- Notes in the trash cannot be shared.
- Visitors can only read. They cannot comment or edit.

The limits below keep visitors from using up your own quota. Adjust them on the web in Settings · Sharing:

| Setting | Default | When it is reached |
|---|---|---|
| Daily share page budget | 5,000 | All share pages pause for the day; your own use continues. 0 turns sharing off |
| Daily requests per share | 500 | That share pauses for the day |
| Active shares | 50 | You cannot create more |
| Maximum share lifetime (days) | 90 | You cannot choose anything longer |

Paused shares resume at midnight UTC. One visit takes several requests, and notes with many images use them up faster.

If you share with many people, or worry about someone flooding a link, see the share circuit breaker in [Limits](limits.md).

## If the link does not open

| What the visitor sees | Cause and fix |
|---|---|
| Invalid link | The link is incomplete, usually missing the part after `#`. Send it again |
| Share no longer available | It expired, was revoked or reached its view limit. Create a new one |
| Today's view limit reached | It resumes at midnight UTC, or raise the limits above |
| Too many requests, Too many attempts | Wait a minute and try again |
| A Cloudflare Access page | The instance is behind Access and share pages are not let through. See [Set up Cloudflare Access](access-setup.md) |

## Questions

### There is no share button

The note may be in the vault or in the trash, or sharing is off. Check whether **Daily share page budget** in Settings · Sharing is 0.

### Can I change the expiry or the password

Not on an existing link. Create a new one, send it, then revoke the old one.

### Do old links work after I change the domain

A link contains the address at the time. It works as long as the old address still reaches your instance. Once you turn that off, create new links. See [Custom domain](custom-domain.md).

### Can I see who opened it

No. There is only an approximate number of views, with nothing about the visitors.
