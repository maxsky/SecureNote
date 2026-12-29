---
description: Check for, download and install new versions inside the app, and how to turn the check off.
---

# Update the app

The app checks for new versions regularly, and you download and install them inside the app. Your data stays.

## Automatic check

When you open the app or return to it, it checks if 7 days have passed since the last check. Nothing runs in the background. If there is a new version, a dialog shows the version, its size and what changed:

- Tap **Update** to download it.
- Tap **Cancel** and this version is not offered automatically again. You will be told about the next one.

If the check fails, nothing is shown.

## Check now

1. Open Settings → About.
2. Tap **Check now**.

A version you canceled earlier can still be installed from here.

## Download and install

1. Tap **Update** in the dialog. Progress appears in the notifications and under Settings → About. You can switch to other apps.
2. When it is done, the system installer opens if the app is in front. Otherwise tap the notification that says **Tap to install**. You can also tap **Install** under Settings → About.
3. The first time, the system asks you to let SecureNote install apps. Allow it, go back and continue.

To stop a download, tap the progress under Settings → About, or **Cancel** in the notification.

Before opening the package, the app verifies its contents and signature, and deletes it if it is not the original.

## Change how often, or turn it off

1. Open Settings → About and tap **Check for updates**.
2. Choose **Every 7 days**, **Every 30 days** or **Off**.

The setting applies to this phone only.

> With the check off you will not hear about new versions, so security fixes reach you late. After an instance upgrade, an app that is too old may also [stop syncing](app-sync.md). If you turn it off, tap **Check now** yourself from time to time.

## Update from the website

You can also download a new version from the [download section of the website](https://securenote.maxsky.cc/#download) and install it over the old one. **Download page** under Settings → About opens it. Use this if updating in the app does not work.

> Do not uninstall first. Uninstalling deletes changes that have not synced and the authenticator's key.

## If it fails

| Message | Cause and fix |
|---|---|
| Log in to an instance first | Checking and downloading go through your instance, so you have to be signed in |
| Not supported by your instance yet. Upgrade the instance first | The instance is too old. [Upgrade it](upgrade.md), or update from the website |
| Can't reach your instance | Check your network and try opening the instance in a browser |
| Your instance couldn't check for updates. Try again later | The instance cannot reach GitHub right now |
| The new version doesn't support this Android version | It needs a newer Android. Update the system or stay on your current version |
| Download interrupted. Update again to resume | Tap **Update** again; it continues where it stopped |
| Not enough storage | Free up some space and try again |
| Session expired | Sign in again, then update |
| The package failed verification and was deleted | Download it again. If it keeps happening, download from the website and [verify the package](install-app.md) |
| Can't open the system installer | Download and install from the website |

## Questions

### Does checking for updates reveal anything

The app only contacts your own instance, and the instance asks GitHub. GitHub does not see your phone's IP address.

### Will I be offered beta versions

With a stable version installed, only stable versions are offered. With a beta installed, newer betas and stable versions both are.

### Do I have to upgrade the instance first

Usually not. If the instance is too old for the app, the app stops syncing and tells you to upgrade the instance. Data on the phone is not affected.

### Can I go back to an older version

The system does not allow installing an older version over a newer one. You would have to uninstall and reinstall, which clears the phone's data. Before uninstalling, follow [Offline and sync](app-sync.md) to make sure everything has synced.
