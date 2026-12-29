---
description: Attach your own domain to an instance, or move an instance in use to a new address.
---

# Custom domain

## Do you need one

It is optional. The default address of an instance is `<Worker name>.<your subdomain>.workers.dev`. Your own domain has two advantages:

- It is easier to remember.
- You can use [WAF rate limiting and the share breaker](limits.md), which only work on custom domains.

The domain must be on the same Cloudflare account as the instance. The examples below use `note.example.com`.

> Attach the domain before you claim the instance if you can. Changing the address later deletes all passkeys.

## Attach the domain

In the Cloudflare dashboard:

1. Open the Worker → **Domains** tab and add the domain. In older versions of the dashboard: **Settings** → **Domains & Routes** → **Add** → **Custom Domain**.
2. Enter `note.example.com` and confirm. The DNS record and certificate are created for you. Wait a few minutes before opening it.

You cannot add a name that already has a CNAME record. Delete that record on the domain's DNS page first, or use another name.

You can also put it in your [deploy config](deploy.md), so that it is attached when you deploy:

```jsonc
"routes": [{ "pattern": "note.example.com", "custom_domain": true }]
```

## If you have not claimed the instance yet

1. Attach the domain.
2. Open the instance at `https://note.example.com` and [claim it](deploy.md).
3. [Turn off the workers.dev address](#turn-off-the-workersdev-address).

## If the instance is already claimed

1. Attach the new domain. Opening it redirects you to the current address, which is expected.
2. Make sure you know your master password. Your passkeys will be gone after the change, so it is the only way to sign in.
3. If the [human check](human-check.md) is on, add the new domain to your widget in Cloudflare Turnstile first. Otherwise you cannot sign in at the new address.
4. Sign in at the current address, open Settings · Address, and select **Use your own domain**.
5. Enter the new domain, select **Use this address**, and verify again when asked. Enter only the domain, without a path.
6. Open the new address, sign in with your master password, and add your passkeys again under Settings · Security · Passkeys.
7. Open the app once on every phone and let it finish syncing. It switches to the new address by itself.
8. Finally, [turn off the workers.dev address](#turn-off-the-workersdev-address).

> Before step 5, make sure the domain is attached to this Worker. If the address is wrong, you cannot get in and have to correct it in the database, see [Forgot password or locked out](forgot-password.md).

If you use [Cloudflare Access](access-setup.md), check two more things: the application that protects your instance has to cover the new domain, and the application for share pages has to use the new domain as its hostname.

Share links you sent earlier use the old address. While it is still on, they redirect to the new one. After you turn it off they stop working, and you have to send new links.

## Turn off the workers.dev address

1. Add this to your deploy config:

   ```jsonc
   "workers_dev": false
   ```

2. Deploy again.
3. Open the old `workers.dev` address and check that it no longer works.

You **must** turn it off if you use WAF rate limiting or the share breaker, because requests to the `workers.dev` address bypass those rules.

> Turning it off only in the dashboard is not enough. Without `"workers_dev": false` in your deploy config, the next deploy turns it on again.

## Questions

### The app says sync failed

The address changed and the old one was turned off before this phone had synced, so the app does not know the new address. Set `workers_dev` back to `true`, deploy, and let the app finish syncing before you turn it off again.

You can also remove the instance under Instances in the app and add it again with the new address. Removing it deletes changes on the phone that have not synced.

### Can I use two addresses at once

No. The instance accepts one address, and any other address redirects to it.

### Can I move to another domain later

Yes. Follow "If the instance is already claimed" again, and detach the old domain only after every phone has synced.
