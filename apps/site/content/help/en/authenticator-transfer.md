---
description: Move the authenticator to a new phone, recover it with the recovery key, change the key, and what to do if you lose a phone.
---

# Move the authenticator

Accounts are stored on your instance, but the key that opens them is only on phones you have set up. After signing in on a new phone, you get the key in one of two ways:

| What you have | What to do |
|---|---|
| The old phone, with a working authenticator | [Scan with the old phone](#authorize-with-the-old-phone) |
| Only the recovery key | [Enter the recovery key](#recover-with-the-recovery-key) |
| Neither | [You can only reset](#no-phone-and-no-recovery-key) |

## Prepare the new phone

1. [Install the app](install-app.md). The phone needs a screen lock.
2. Connect to the **same instance** and sign in with your master password.
3. Tap **Codes** at the bottom. It says the authenticator is not set up on this phone.

> Do not reset the old phone or remove the instance from it yet. Wait until you can see codes on the new one.

## Authorize with the old phone

Both phones need a connection.

1. On the new phone, tap **Use my old phone** to show a QR code. It expires after 5 minutes; tap **New code** if it does. Keep this page open.
2. On the old phone, open **Codes** and unlock it. Tap **⋯** at the top left → **Authorize new phone** and scan the code on the new phone.
3. On the old phone, check the device name and sign-in time. If it is the phone in your hand, tap **Authorize** and verify with your fingerprint or screen lock.
4. When the new phone receives it, confirm with your fingerprint, face or screen lock to save it there.

Both phones now work and stay in sync. Do the same to use the authenticator on several phones.

> Only authorize a phone you are holding. It will be able to open every code. Never scan a code someone sends you.

### Messages when authorizing

| Message | Cause and fix |
|---|---|
| That's not a transfer code. | Wrong code. Scan the one shown by **Use my old phone** on the new phone |
| Scan a transfer code with the camera. | Images and pasted links do not work. Point the camera at the new phone |
| The new phone is signed in to a different server. | Both phones must use the same instance |
| The code expired. | Tap **New code** on the new phone |
| This code was started with this phone's own sign-in | A new phone did not create this code, so it cannot be authorized. If this was not your doing, someone may be using your sign-in: check the signed-in devices under Settings · Security on the web and change the master password |

## Recover with the recovery key

1. On the new phone, tap **Enter recovery key**.
2. Type all 11 groups, 55 characters, with the keyboard on the screen.
3. Tap **Recover** and confirm with your fingerprint, face or screen lock.

| Message | Cause and fix |
|---|---|
| That isn't a valid recovery key. | A character is wrong. Compare it with your copy again |
| That's the vault's recovery key. | Wrong key. Use the authenticator's |
| Wrong recovery key. | It was typed correctly but is not the current one. If you changed the key, use the latest |
| Too many attempts | Wait a while and try again |

The recovery key keeps working afterwards, so keep it safe.

## Clear the old phone

Once codes work on the new phone:

1. On the old phone, [let everything finish syncing](app-sync.md), and open the authenticator once too.
2. Open Settings, tap the instance at the top, swipe left on it under Instances and tap **Remove**. This deletes the notes and the authenticator's key from the old phone.
3. If you are selling it or giving it away, also reset it to factory settings.

Do not use **Turn off the authenticator**. That deletes the accounts from all your phones.

## Change the recovery key

Change it if you lost the recovery key but still have a working phone, or if it may have leaked. You need a connection, and all changes must have synced.

1. Unlock the authenticator and tap **⋯** → **New recovery key**.
2. Turn on the options below if you need them and tap **Continue**.
3. Save the new recovery key, then type 3 of its groups to check it.
4. Tap **Change** and confirm with your fingerprint, face or screen lock.

| Option | When to turn it on |
|---|---|
| Also delete server backups | The old key leaked. Your instance's backups contain copies it can open. **Backups of your notes are deleted too**, and you have to enter the master password |
| Mark all accounts to re-link | The old key leaked. Every account gets marked in the list so you can work through them |

Afterwards:

- The old recovery key stops working right away.
- **Every other phone has to be set up again**, with the new recovery key or by scanning with this phone.
- Encrypted backups you exported before still open with the old key. Export a new one, then delete the old ones.

> If the key may have leaked, do it in this order: change the recovery key first, then set up two-step verification again on each website, tapping **Replace secret** on the account's edit page each time. Changing the recovery key alone is not enough. Someone who has already read your accounts can keep generating codes until the websites change them.

## If you lose a phone

The authenticator on a lost phone cannot be opened without your fingerprint or screen lock. Still, act soon:

1. On the web, remove that phone under Settings · Security · Signed-in devices.
2. Use another phone you have set up, or recover on a new one with the recovery key.
3. [Change the recovery key](#change-the-recovery-key). The key on the lost phone stops working.
4. If someone may know your screen lock, set up two-step verification again on important websites.

## No phone and no recovery key

The accounts in the authenticator **cannot be recovered**. Encrypted backups cannot be opened either without the recovery key they were made with. What you can do:

1. Sign in to each website with its backup codes, then turn off two-step verification or set it up again. Without backup codes, contact the website's support.
2. On the new phone's Codes page, tap **Lost the recovery key and every phone? Reset the authenticator**, confirm and enter the master password. All old accounts are deleted, and you can turn the authenticator on again.

Before resetting, think about where else you may have saved the recovery key, and whether another phone still has the authenticator set up.

## Questions

### My phone works but I cannot find the recovery key

[Change it](#change-the-recovery-key) right away while you can still unlock. The old one cannot be shown again. With a single phone and no recovery key, a broken phone means losing everything.

### Does the old phone keep working after I authorize a new one

Yes, it is not turned off. If you no longer need it, remove the instance from the old phone.

### It says the recovery key was changed on another phone

The key on this phone no longer works. Set it up again with the new recovery key, or by scanning with the phone where it was changed. If you did not change it, someone can get into your authenticator: check the signed-in devices, change the master password and set up two-step verification again on each website.

### I turned it off by mistake

There is a chance if your instance has [backups](backup.md). On the web, find a backup from before that and choose **Restore authenticator**, then open it in the app with the recovery key **from the time of that backup**. If you have already turned the authenticator on again, you have to turn it off first, which deletes the accounts in it.
