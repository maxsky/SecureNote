---
description: Download and verify the Android app, connect it to your instance, and use more than one instance.
---

# Install and connect

## Requirements

| Item | Requirement |
|---|---|
| System | Android 10 or later |
| Processor | 64-bit (arm64) |
| Android System WebView | 126 or later. With an older one, notes show as plain text only; update it from your app store |
| Instance | [Deployed and claimed](deploy.md) |

The app is not in any app store; download it from the official website. On iPhone, use the web app.

## Download and install

1. On your phone, open the [download section of the website](https://securenote.maxsky.cc/#download) and download the package.
2. Open the downloaded file. The first time, allow the browser to install unknown apps when the system asks.
3. Tap **Install**.

Later you can [update inside the app](app-update.md), or download a new version and install it over the old one. Your data stays.

> Do not uninstall before updating. Uninstalling deletes everything on the phone, including changes that have not synced and the authenticator's key.

## Verify the package

To make sure the file is the original, check it on a computer. The download section lists both values:

| What to check | Command |
|---|---|
| The file's SHA-256 (macOS, Linux) | `shasum -a 256 <file>` |
| The file's SHA-256 (Windows PowerShell) | `Get-FileHash <file>` |
| The signing certificate's fingerprint | `apksigner verify --print-certs <file>` |

- The SHA-256 is different for every version; compare it with the current one.
- The certificate fingerprint is the same for every version. `apksigner` comes with the Android SDK Build Tools.

If either value differs, do not install the file. Delete it and download again.

## Connect to your instance

1. Open the app. On the Connect page, enter the **Instance address**, the same one you open in a browser, such as `note.example.com`. If you use a custom domain, enter that.
2. If your instance is behind Cloudflare Access, open **Advanced** and enter a service token; see [Access service token](access.md). Otherwise leave it alone.
3. Tap **Next**.
4. Enter your **Master password** and tap **Sign in**.

If the [human check](human-check.md) is on, signing in has one more step. It usually passes by itself in a few seconds; sometimes you need to tap it.

The first sync then starts: folders and the note list appear first, and the text of your notes follows. If you open a note that has not downloaded yet, it is fetched first.

> The app signs in with the master password only; passkeys work on the web. The master password is never sent to the server.

## Use several instances

The app can hold several instances and keeps their data apart.

- **Add**: open Settings, tap the instance name at the top to open Instances, then tap **Add instance**.
- **Switch**: tap the one you want under Instances. You can also use **Switch instance** in the **More** menu at the top right of the notes page.
- **Remove**: under Instances, tap **⋯** next to it and choose **Remove**. Swiping left works too.
- **Change the service token**: choose **Service token** in the same menu, if the instance is behind [Cloudflare Access](access.md).

Only the current instance syncs while the app is open. Regular notes in the others sync periodically in the background; see [Offline and sync](app-sync.md).

> Removing an instance deletes its data from this phone, including changes that have not synced and the authenticator's key. If some changes have not been uploaded, the confirmation says how many. Read [what removing an instance does](app-sync.md) first.

## If it does not connect

| Message in the app | Cause and fix |
|---|---|
| That address doesn't look right. | Check for extra characters |
| The address must start with https. | Remove `http://` or change it to `https://` |
| Connection failed. Check the address and your network. | Try the same address in the phone's browser |
| There's no SecureNote instance at this address. | The address is wrong or belongs to another site |
| This instance is behind Cloudflare Access. | Enter a [service token](access.md) |
| This instance hasn't been claimed yet. | Open it in a browser and [claim it](deploy.md) |
| This instance needs a newer version of the app. | [Update the app](app-update.md) |
| This instance is too old for this app. | [Upgrade the instance](upgrade.md) |
| This address now points to a different instance. | Remove the old one under Instances, then add it again |

## If you cannot sign in

| Message in the app | Cause and fix |
|---|---|
| Incorrect master password. | If you forgot it, see [Forgot password](forgot-password.md) |
| Too many failed attempts. | Wait for the time shown, then try again |
| Password sign-in is paused for today | There were too many failures today. It resumes at midnight UTC. Devices already signed in are not affected |
| The human check never passes | Update Android System WebView and try again, or turn off the human check in the web app's settings |

## Questions

### Where do I change the language

After you sign in, the app follows the instance's language, which you change under Settings → Preferences on the web. Without an instance it follows the phone.

### How long do I stay signed in

Until the app has not been used for 90 days. Signing this phone out under Settings · Security · Signed-in devices on the web, or changing the master password on another device, ends it earlier.
