---
description: Require your fingerprint or screen lock to open the app, and what the root warning means.
---

# App lock, root warning

## What app lock does

If your unlocked phone ends up in someone else's hands, app lock keeps them out of SecureNote. When it is on, starting the app or coming back after a while requires your fingerprint, face or the phone's screen lock.

It is off by default, applies to this phone only and protects the whole app, however many instances you have.

It is separate from two other locks:

| | What it protects | How to open it |
|---|---|---|
| App lock | The whole app | Fingerprint, face or the phone's screen lock |
| [The vault](vault.md) | Private notes | Vault password, recovery key, or fingerprint once you turn that on |
| [The authenticator](authenticator.md) | Two-step codes | Fingerprint, face or the phone's screen lock |

> App lock does not encrypt your notes. Put truly sensitive content in the vault: without unlocking it there is no key, and the content cannot be read.

## Turn it on

The phone needs a screen lock first.

1. Open Settings → Security.
2. Turn on **App lock** and verify once.
3. Under **Require after**, choose Immediately, 1 min (the default), 5 min or 15 min.

Turning app lock off or choosing a longer time needs verification. Choosing a shorter one does not.

## When it asks

- When the app starts.
- When you come back after longer than the time you chose, having switched to another app, gone to the home screen or turned the screen off.

Pulling down the notification shade does not count as leaving. Neither does picking an image, taking a photo or choosing a file from within the app, but after 15 minutes it always asks.

The prompt appears by itself when you return. If you cancel it, tap **Unlock** to try again. Pressing Back while locked goes to the home screen. With app lock on, the card in the app switcher does not show your notes.

## Local data while the phone is locked

**Open only while unlocked** under Settings → Security → Local data is on by default:

| | Effect |
|---|---|
| On | Local data cannot be read while the phone is locked. Background sync and attachment uploads pause until you unlock |
| Off | Sync also runs while locked. But once the phone has been unlocked after starting, someone extracting data through a system vulnerability may read the local data |

Without a screen lock on the phone it has no effect; it takes effect once you set one.

> Before you remove the phone's screen lock, tap **Sync now** under Settings → Sync and cache and make sure **Changes waiting to upload** is 0, or changes that were not uploaded may be lost. The authenticator's key also stops working; you have to set it up again with the [recovery key or another phone](authenticator-transfer.md).

## Root warning

Apps with root access can read SecureNote's data and remove protections such as screenshot blocking. The vault and the authenticator are at risk too while they are open.

The app checks once each time it starts. If it finds signs of root, it warns you and lists what it found. **It only warns; nothing is blocked.**

| Title of the warning | Meaning |
|---|---|
| This phone may be rooted | It found a usable su or a root manager, or the bootloader is unlocked, or the system failed verification |
| Signs of root tools found | It found a hooking framework, a hiding tool or similar, which usually need root to run |

If you see it:

- **You rooted the phone yourself**: carry on if you accept the risk. Tap **Don't remind me** if you do not want to see it again.
- **You did not root it**: the phone may be second-hand, or someone may have tampered with it. Avoid opening the vault and the authenticator on it until you have reinstalled the official system.
- **You use a custom system**: it may be a false alarm. Judge by what is listed.

The check can also miss things. Tools made to hide root can fool it, so no warning does not prove the phone is safe.

### Turn the warning back on

Turn on **Warn when rooted** under Settings → Security → Root detection. The result of the latest check is shown below it, even with the warning off.

## Questions

### What if my fingerprint does not work

Use the phone's screen lock in the same prompt. If it says there were too many attempts, wait a while and try again.

### What if I forget the phone's screen lock

SecureNote cannot help. You have to reset the phone the way its maker describes, which erases it. Notes that have synced are on your instance and come back after you reinstall and sign in. Restore the authenticator with the [recovery key or another phone](authenticator-transfer.md).

### App lock turned itself off

Without a screen lock on the phone there is nothing to verify with, so app lock turns off and tells you. Set a screen lock again, then turn it back on.
