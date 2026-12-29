---
description: Use Cloudflare Turnstile to stop automated password guessing, and what to do if it goes wrong.
---

# Human check

## What it does

With the human check on, signing in with the master password and resetting it with `RESET_TOKEN` require passing a Cloudflare Turnstile check first. This stops automated programs from guessing the password. It usually passes by itself in a few seconds; sometimes you need to click it.

- It is optional and off by default. Turnstile has a free plan and does not need a custom domain.
- It works on the web and in the app.
- Passkey sign-in, unlocking the screen and verifying again are not affected.
- It does not reduce the number of requests: those that fail still reach your instance and count against the day's quota. To keep them out, use [Cloudflare Access](access-setup.md) or [WAF rate limiting](limits.md).

> [Add a passkey](sign-in.md) before you turn this on. If the keys stop working or the check does not load, you can still sign in with it and change the setting.

## Turn it on

### Step 1: Create a widget

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/), open **Turnstile** and select **Add widget**.
2. Name it anything, such as `SecureNote`. If you are asked for a **Region**, choose the one you usually sign in from. It cannot be changed later.
3. Under **Hostname management**, add your instance's address. Enter only the domain, such as `note.example.com`, without `https://`, a port or a path. The settings page shows which domain to use.
4. For **Widget mode**, choose **Managed**.
5. Select **Create**, then copy the site key and the secret key.

### Step 2: Enter the keys

1. On the web, open Settings · Security · Human check.
2. Fill in **Site key** and **Secret**, then select **Verify and turn on**.
3. Complete the check that appears. It saves automatically and the state changes to On.

The check runs for real before anything is saved, so a wrong key or a missing domain shows up here instead of locking you out.

The secret stays on the server and is not shown again.

## Messages when turning it on

| Message | What to do |
|---|---|
| The site key or secret is malformed. Copy them from the Cloudflare dashboard. | Copy them again and look for extra characters |
| These keys didn't pass verification. | The two values belong to different widgets, or the secret was copied wrong |
| This widget's domains don't include `note.example.com`. | Add the domain in the widget's settings in Turnstile, save, and try again |
| Can't reach Cloudflare right now. Try again later. | Try again in a while |
| The human check widget didn't load. Check the site key and your connection. | Check the site key, turn off browser extensions that may block it, or try another network |

## New address, new keys, turning it off

- **Changing the address**: add the new domain to the widget first, then change it under Settings · Address. Changing the address deletes all passkeys, so if you skip this you can sign in with neither the master password nor a passkey.
- **Changing the keys**: select **Use different keys**, enter the new site key and secret, and complete the check again.
- **Rotating the secret in Cloudflare**: the old secret works for only 2 more hours. Enter the new one in Settings before then.
- **Turning it off**: select **Turn off human check**. The saved keys are deleted too. Delete the widget in Cloudflare only after it is off, not before.

All of these ask you to verify again.

## If it does not pass in the app

1. Update Android System WebView on the phone and try again.
2. Check the network.
3. If the app says the instance is too old, [upgrade the instance](upgrade.md) first.
4. If nothing helps, turn off the human check in the web settings.

## Questions

### Does a failed check count as a wrong password

No. The password is not checked at all, and the failure is not counted.

### The check does not load and I cannot get in

If you have a passkey, sign in with it, then turn the check off or change the keys. If not, turn it off directly in the database; see [Can't sign in](forgot-password.md).

### What if Cloudflare's service is down

Signing in with the master password shows "The human check isn't available right now. Try again later." and lets nobody through. Devices already signed in and passkey sign-in are not affected.
