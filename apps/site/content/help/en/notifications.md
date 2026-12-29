---
description: Get an email when a budget runs out, a backup fails or a new device signs in, and how to set it up.
---

# Email notifications

## What they do

Your instance can email you when something needs your attention. This is optional: until you set it up nothing is sent, the instance runs as usual, and you can still see the same information in Settings.

Emails never contain note titles or content, keys, the recovery key, share links or full IP addresses.

## What you are notified about

Everything is on by default. Turn off what you do not need under Settings · Email notifications.

| Kind | When it is sent |
|---|---|
| Daily budget used up | The write budget is used up and notes are read-only, or the request budget is used up and search and sync checks are paused |
| Storage almost full | The database reached its warning size, or attachments use 80% of their storage limit |
| Backup problems | A scheduled backup failed 3 times, was abandoned after three days, or was skipped for lack of space |
| Share circuit breaker | Share traffic reached the threshold and shares are paused |
| New device signed in | A device that has not signed in before signed in. Cleared browser data, private windows and different browsers count too |
| Master password changed or reset | The master password was changed, or reset with `RESET_TOKEN` |

- For states such as budgets and storage, you get one email when the state begins, and another only if it clears and comes back. The instance checks every 10 minutes, so the email can be about 10 minutes late.
- For events such as a new device or a changed password, you get one email each time.
- A lockout after wrong passwords **does not send an email**. The lockout has already stopped the guessing, and anyone could trigger it, so the emails would only be a nuisance.

## Before you start

- A domain on Cloudflare to send from. It can differ from your instance's address but must be in the same Cloudflare account.
- An inbox to receive the emails, verified in Cloudflare.
- The ability to edit your deploy config and deploy again.

The free plan is enough: sending to a verified address is free.

## Set it up

### Step 1: Turn on sending

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/) and go to **Compute** → **Email Service** → **Email Sending**.
2. Select **Onboard Domain**, choose the domain to send from, review the DNS records and select **Done**. DNS usually takes a few minutes, at most 24 hours.

If the domain already uses Email Routing, you can send from it as well and skip this step.

### Step 2: Verify your inbox

1. Go to **Compute** → **Email Service** → **Email Routing** → **Destination Addresses**.
2. Enter the address that should receive the emails and submit it.
3. Open the message Cloudflare sends and select **Verify email address**.

### Step 3: Edit the deploy config

Add this to your [deploy config](deploy.md), such as `deploy/production.jsonc`:

```jsonc
{
    "send_email": [{ "name": "MAILER", "destination_address": "you@example.com" }],
    "vars": {
        "NOTIFY_FROM": "securenote@example.com",
        "NOTIFY_TO": "you@example.com"
    }
}
```

| Field | Value |
|---|---|
| `name` | Always `MAILER`. Do not change it |
| `destination_address` | The address you verified in step 2 |
| `NOTIFY_FROM` | The sender. It must be on the domain from step 1; the part before `@` is up to you |
| `NOTIFY_TO` | The recipient, the same as `destination_address` |

- The recipient appears twice and both must match. It is fixed when you deploy and cannot be changed in Settings, so someone who gets into your instance cannot redirect the notifications.
- If your repository is public, everyone can see the addresses in this file.
- If the file already has `vars`, add the two lines there. Do not write a second `vars`.

### Step 4: Deploy and test

1. Deploy again with the same options you normally use:

   ```bash
   yarn deploy --config deploy/production.jsonc
   ```

   If Cloudflare deploys from your repository, commit and push the file instead. The build variable `SECURENOTE_CONFIG` must point to it.
2. On the web, open Settings · Email notifications. The state should be "Set up".
3. Select **Send test email** and check that it arrives.

## How many a day

All notifications together are limited to 20 a day. You can set this from 1 to 100. Days are counted in UTC, and test emails count too. The email that reaches the limit says that no more will follow. Settings shows how many were sent today and how many were not.

Changing the switches or the daily limit asks you to verify again.

Emails use the language set under Settings · Preferences, and times are in UTC.

## If emails do not arrive

| What you see | What to do |
|---|---|
| Settings shows "Not set up" | `MAILER`, `NOTIFY_FROM` or `NOTIFY_TO` is missing, or an address is malformed. Deploy again after fixing it |
| The test says "Couldn't send" | Read the reason in the message. Often the recipient is not verified, the two recipient addresses differ, or the sender's domain is not set up for sending |
| "Last email that couldn't be sent" appears | Failed emails are not retried. Fix the cause shown; the notice disappears after the next successful email |
| The test was sent but is not in your inbox | Check the spam folder and allow the sender's address |
| Today's email limit is reached | Wait until midnight UTC or raise the daily limit |
| Only one kind is missing | Check whether its switch is off |

## Questions

### A new device I do not recognize signed in

1. Sign it out under Settings · Security · Signed-in devices.
2. [Change the master password](sign-in.md).
3. Under Settings · Security · Passkeys, delete any passkey you do not recognize.

### The master password was changed or reset, and it was not me

- **Changed**: someone knew the old master password. [Reset it](forgot-password.md) with `RESET_TOKEN`, which signs out every device.
- **Reset**: someone got `RESET_TOKEN` and may be in your Cloudflare account. First change that account's password, check its two-factor authentication and API tokens, and replace `RESET_TOKEN`. Then reset the master password.

### Will an email ever contain my recovery key

No. The recovery key never passes through the server, so notifications cannot send it.
