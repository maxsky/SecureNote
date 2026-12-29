---
description: Add and organize two-step accounts, import from Google Authenticator and other apps, and export safely.
---

# Manage code accounts

First [turn on the authenticator](authenticator.md) and unlock it.

## Add an account

In the website's security settings, turn on two-step verification and choose an authenticator app. The website shows a QR code. Then tap **+** at the top right in the app:

![The menu behind the plus button: Scan QR code, From an image, Paste link, Enter manually, Import from file](../../../app/assets/screenshots/en/app-otp-add.webp)

| Method | When to use it |
|---|---|
| Scan QR code | The code is on a computer or another screen. Allow the camera the first time |
| From an image | The code is a picture on this phone, PNG or JPEG |
| Paste link | You copied a link starting with `otpauth://` |
| Enter manually | The website gives you letters and digits instead |

Then:

1. Check the website and account name, choose a group if you like, and tap **Add**.
2. Tap the new account to see its code and enter it on the website to finish.
3. Save the **backup codes** the website gives you somewhere else. You need them to sign in if something happens to the authenticator.

Camera images are only processed on the phone, never saved or uploaded. Delete screenshots of the QR code when you are done; anyone who has one can generate the same codes.

### Options when entering manually

A secret key contains only the letters A to Z and digits 2 to 7. Leave out the spaces. Under **Advanced**, leave the algorithm, digits and period alone unless the website says otherwise. The defaults are SHA-1, 6 digits and 30 seconds.

### Messages when adding

| Message | Meaning |
|---|---|
| Already added | An existing account uses the same secret key, so it is not added again. Tap **Open it** to see it |
| This account uses codes that cannot be stored | It uses HOTP or Steam codes, or more than 8 digits, which are not supported |
| Not an authenticator link | You scanned a different QR code. Make sure it is the one for two-step verification |
| The authenticator is full | The default limit is 500 items, including groups and everything in Recently deleted. Clear some out first |

## Edit and organize

Long-press an account, or swipe left and tap **Edit**, to change the website, account name, note, icon, group and pinning. Tap **Save** when done.

- **Groups**: choose one on the edit page, or tap **⋯** at the top left, then **New group**. Under **Manage groups** you can rename, reorder and delete them. Deleting a group does not delete its accounts.
- **Order**: tap **⋯** → **Reorder** and drag the handle on the right. This works within one group; to move an account to another group, use its edit page.
- **Pinned**: pinned accounts appear at the top and no longer in their group.

### Icons

The app finds icons by website name and shows the initial when there is none. Tap **Icon** on the edit page to choose one yourself.

Icon packs are downloaded whole from your instance, on Wi-Fi by default, so nothing reveals which websites you use. Under Settings → Authenticator → Icons:

- To download right away on mobile data, tap **Download now**.
- If you do not want them, turn off **Download icon packs**. Downloaded packs are deleted too.
- Tap **Import icon pack** to use a zip in the Aegis format. It takes priority over downloaded packs.

Icon pack settings apply to this phone only.

### When a website gives you a new secret

If you set up two-step verification again, the website shows a new QR code. You do not have to delete the account: open its edit page, tap **Replace secret** and scan the new code. The old secret stops working here right away, so make sure the website has switched first.

## Delete and restore

> Deleting an account here does **not** turn off two-step verification on the website. Disable it there or move it to another authenticator first, or you will be locked out.

Deleted accounts and groups go to **⋯** → **Recently deleted** and can be restored for 90 days by default. After that they are deleted for good.

- **Change how long they are kept**: under Settings → Authenticator, from 30 to 3650 days, with the authenticator unlocked. All phones share this. If you shorten it, items older than the new limit are deleted for good right away.
- **Delete right away**: tap **Delete for good** in Recently deleted and verify with your fingerprint or screen lock. It is deleted from every phone.

## Import from another app

| Your current app | What to do |
|---|---|
| Google Authenticator | Scan its export QR codes; see the steps below |
| Aegis, 2FAS, Ente Auth | Export a file there and import it, encrypted or not |
| Other apps that export `otpauth://` links | Export a text file with one link per line |
| Another SecureNote authenticator | Import its encrypted backup, using the recovery key from when it was made |
| Microsoft Authenticator, Authy | They cannot export. Set up each website again |

### Import a file

1. Export from the other app and put the file on this phone.
2. Tap **+** → **Import from file** → **Choose file**.
3. If the file is encrypted, enter the password you set when exporting.
4. Check how many accounts will be imported, and which were skipped and why.
5. Tap **Import**.

### Import from Google Authenticator

1. In Google Authenticator on the old phone, choose to transfer accounts, then export, to show the QR codes.
2. On this phone, tap **+** → **Import from file** → **Scan Google Authenticator export**.
3. With many accounts there are several codes. After each one, tap **Scan next**.
4. Tap **Import**.

If both apps are on the same phone, the camera cannot scan its own screen. Take a photo of the code with another device and scan it from that device's screen. Delete the photo right afterwards, from the gallery's trash too.

### After importing

1. Try the codes on a few websites.
2. Look at the skipped accounts; you have to handle those yourself.
3. Delete the exported file, especially an unencrypted one, and empty the file manager's trash.
4. Uninstall the old app only when everything works.

Accounts you already have are not imported twice, and groups with the same name are merged.

## Export

Tap **⋯** → **Export**. Each option asks for your fingerprint or screen lock first.

| Option | Contents | Use it for |
|---|---|---|
| Encrypted backup | All accounts and groups, opened with the recovery key | Your own copy; can be imported back into the SecureNote authenticator |
| Plain-text links | One `otpauth://` link per account, **not encrypted** | Moving to another authenticator app |
| Show QR codes one by one | One code on the screen at a time | Scanning a few accounts with another app |

Items in Recently deleted are not exported.

> **Anyone with the plain-text file or a QR code can generate your codes until you set up two-step verification again on the website.** Do not send it through chat, email or cloud storage, and delete it as soon as you are done.

### About encrypted backups

- Export one after adding important accounts, and keep it somewhere other than the phone.
- It opens with the recovery key **from when it was exported**. If you [change the recovery key](authenticator-transfer.md) later, old backups still need the old key, so export a new one afterwards.
- Without the matching recovery key, a backup cannot be opened.

## Questions

### Do accounts sync between phones

Yes, between all phones where the authenticator is set up on the same instance. If two phones change the same account, changes to different fields are both kept. Syncing happens only while the authenticator is open and unlocked.

### Deleted on one phone but edited on another

It is kept, and the app tells you. Delete it again if you really do not want it.

### Can one account be in two authenticator apps

Yes, both show the same codes. Scan the website's QR code with both apps, or tap **Show QR code** on the edit page and scan it with the other app.
