---
description: How to turn on the authenticator, keep its recovery key, unlock it, use it every day and turn it off.
---

# Authenticator

The authenticator generates the two-step codes websites ask for when you sign in (usually 6 digits, changing every 30 seconds). It can replace apps such as Google Authenticator. Accounts are encrypted, stored on your own instance and synced between your phones.

![The list of codes: the pinned account shows its code, the others show it when tapped](../../../app/assets/screenshots/en/app-otp.webp)

## Before you start

- **It is only in the app**, not on the web. A web page loads its code from the server each time, and whoever controls the server could replace it. The app's code does not change once installed, and it works offline.
- **The instance cannot see your accounts.** They are encrypted on the phone before upload.
- **There is no separate password.** You unlock it with your fingerprint, face or the phone's screen lock.
- **Only time-based codes (TOTP) work.** Counter-based codes (HOTP), Steam codes and codes longer than 8 digits cannot be stored.
- **Each instance has its own authenticator.** They are not connected.

> **If none of your phones work any more and the recovery key is lost too, your codes are gone for good.** Nobody can help. Keep the recovery key safe when you turn the authenticator on, and store each website's backup codes separately.

## Turn it on

The phone needs a screen lock and a connection. If there is no **Codes** tab at the bottom, [upgrade the instance](upgrade.md) first.

1. Tap **Codes** at the bottom, then **Turn on the authenticator**.
2. The **recovery key** appears: 11 groups of 5 characters. Tap **Save as file** or **Copy**, or write it down, then tap **Saved it, next**.
3. Using the copy you saved, type 3 of its groups to make sure it is correct.
4. Tap **Done** and confirm with your fingerprint, face or screen lock.

If you stop halfway, that recovery key becomes useless and a new one is created next time.

You can now [add accounts or import them from another app](authenticator-accounts.md).

## Keep the recovery key safe

The recovery key is shown only once, when you turn the authenticator on. You need it when you move to a new phone without the old one, or when a phone's key stops working.

- Keep it somewhere other than this phone, such as a password manager, a USB drive or paper. If it is only on the phone, you lose both together.
- It is not the [vault's recovery key](vault-recovery.md), and one does not work for the other. Label them clearly.
- Anyone who has it and can sign in to your instance can read all your codes. If it may have leaked, [change it](authenticator-transfer.md).
- If you tap **Copy**, it leaves the clipboard after 30 seconds, so paste it right away.

If you have a second phone, [set up the authenticator there](authenticator-transfer.md) too. If you lose one, you still have the other.

## Unlock and auto-lock

Opening **Codes** asks for your fingerprint, face or screen lock. It locks by itself:

- When you leave the app or the screen turns off, immediately by default.
- After being unlocked for 1 hour.
- When you switch to another instance.

You can also tap the lock at the top right.

**Lock after leaving for** under Settings → Authenticator can be set to 15 seconds, 30 seconds, 1 minute or 5 minutes, which helps when you move back and forth between apps.

> A longer time is more convenient and less secure. During that time the authenticator is not really locked, and on a rooted phone other programs may be able to read it. The setting applies to this phone only.

Adding or removing fingerprints and changing the screen lock do not affect unlocking. **Removing the screen lock makes the key on this phone stop working**, and you have to set it up again with the recovery key or another phone.

## Everyday use

- **See a code**: tap an account to show and copy its code. It hides again after 30 seconds and leaves the clipboard too. The ring on the right shows how long until the next one.
- **Search**: by website, account or note.
- **Pin, edit, delete**: swipe left on an account. A long press also opens the edit page.

Settings → Authenticator has two more switches, both off by default and for this phone only:

| Option | What it does |
|---|---|
| Show codes right away | All codes are visible when you open it; tapping only copies |
| Show the next code | Shows the next code below the current one, so you do not have to wait near the end |

You cannot take screenshots of the codes. On Android 14 or later, you can allow it temporarily from the prompt that appears after you try. On earlier versions it is always blocked.

If an accessibility service is running on the phone, the app warns you before you enter. Such services can read the screen; turn off any you do not recognize.

## Messages about the time

Codes are calculated from the time, and a website rejects them if the clock is far off. When online, the app checks the time with your instance and **uses the server's time**, so codes work even if the phone's clock is wrong.

| Message | Meaning and fix |
|---|---|
| This phone's clock is … ahead of (behind) the server | The difference is over 10 seconds. The codes are fine, but turn on automatic time in the system settings |
| Checking time | Wait a moment |
| Couldn't check the time with the server | Codes use the phone's clock for now. They work if it is right |

Offline, the app uses the time it checked earlier, or the phone's clock. If a website rejects a code then, check the phone's date, time and time zone.

## Turn it off

Turning it off deletes the authenticator and all accounts **from every phone and the instance**. This cannot be undone.

1. First disable two-step verification on each website, or move it to another authenticator. You can also [export](authenticator-accounts.md) your accounts, import them into another app and check that they work.
2. Unlock the authenticator, tap **⋯** at the top left, then **Turn off the authenticator**.
3. Confirm and enter your master password.

> If you turn it off without dealing with two-step verification on those websites, you will be locked out of them.

If you just do not want to use it on one phone, do not turn it off; leave it unopened there. Before giving away or selling a phone, [remove the instance](app-sync.md) from it, which deletes both the notes and the authenticator from that phone.

## Questions

### Does it work offline

Yes. You can unlock it, see codes, and add or edit accounts; changes sync later. Turning it on or off, moving to a new phone and changing the recovery key need a connection.

### How does it relate to the vault

They are independent, with separate keys, recovery keys and locks. Opening one does not open the other, and forgetting the vault password does not affect the authenticator.

### Does forgetting the master password affect it

Nothing is lost. After you [reset the master password](forgot-password.md) and sign in again, this phone unlocks it as before.

### Can I keep my Cloudflare code here

Yes, but save Cloudflare's own backup codes elsewhere. Your instance runs on Cloudflare. If you lose the phone and cannot sign in to Cloudflare either, fixing problems with the instance becomes very hard.

### It says the key saved on this device no longer works

Usually the phone's screen lock was removed at some point. Your accounts are not lost; set it up again with the [recovery key or another phone](authenticator-transfer.md).
