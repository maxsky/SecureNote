---
description: Create a service token so the app can reach an instance behind Cloudflare Access.
---

# Access service token

## When you need this

Cloudflare Access is a gate in front of your instance: you pass its check (an emailed code, for example) before you see the SecureNote sign-in page. A browser can go through that; the app cannot. It uses a service token instead, which is a Client ID and a Client Secret.

Open your instance in a private browser window and see what appears first:

| What appears first | Do you need a service token? |
|---|---|
| The SecureNote sign-in page | No. Leave both fields under Advanced empty; you can stop here |
| A Cloudflare Access page (the address contains `cloudflareaccess.com`) | Yes, follow the steps below |

> A service token only opens the Access gate. It cannot sign in to SecureNote; you still enter your master password.

## Before you start

- You need access to the Cloudflare account that hosts your instance.
- Use a computer if you can: the Client Secret is long and is shown only once.

## Step 1: Create a service token

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/) and open **Zero Trust**.
2. Go to **Access controls** → **Service credentials** → **Service Tokens**.
3. Select **Create Service Token**.
4. Give it a name you will recognize, such as `SecureNote App`.
5. Choose a **Service Token Duration**. The default is one year, and you can also choose one that never expires. When it runs out the app can no longer connect until you [renew the token](#what-if-the-token-expires).
6. Select **Generate token**.
7. Copy the **Client ID** and the **Client Secret** and save them in your password manager.

> This is the only time the Client Secret is shown. If you lose it, you have to create another token.

## Step 2: Create a policy for the token

A token does nothing until an Access policy accepts it.

1. Go to **Access controls** → **Policies** and select **Add a policy**.
2. Fill it in like this:

   | Field | Value |
   |---|---|
   | Policy name | Anything, such as `SecureNote App` |
   | Action | **Service Auth** |
   | Include: Selector | **Service Token** |
   | Include: Value | The token from step 1 |

3. Select **Save**.

> The action must be Service Auth. With Allow, Access still asks for a login, which the app cannot complete. With Bypass, requests without any token get through as well.

## Step 3: Add the policy to your instance's application

1. Go to **Access controls** → **Applications**.
2. Find the application that protects your instance and select **Edit**. If you turned Access on from the Worker's settings, Cloudflare created the application for you, usually with the Worker's name in it.
3. Under **Policies**, add the policy from step 2 and save.

Leave two things as they are:

- **Keep the existing Allow policy.** Browsers still sign in with it.
- **Do not change the application for share pages.** Its paths are `s/*`, `api/v1/public/*` and `_nuxt/*`, and the app does not depend on it.

## Step 4: Enter the token in the app

1. Open the Connect page in the app. If you already have another instance, go to Instances and add a new one.
2. Enter the instance address. If you use a custom domain, enter that.
3. Open **Advanced** and enter the **Client ID** and **Client Secret**.
4. Tap **Next**. When the master password page appears, you are through Access.

Enter only the values. If you copied `CF-Access-Client-Id:` or `CF-Access-Client-Secret:` along with them, remove everything up to and including the colon.

The app keeps the token in the phone's secure storage and sends it automatically from then on.

## If it does not connect

| Message in the app | Cause |
|---|---|
| This instance is behind Cloudflare Access. Enter a service token under Advanced. | Both fields are empty |
| Enter both the Client ID and the Client Secret. | Only one field is filled in |
| Cloudflare Access rejected this service token. | See the checklist below |
| There is no SecureNote instance at this address. | The address is wrong or belongs to another site |

If Access rejected the token, check in this order:

1. Both values are complete and in the right fields. The Client ID ends in `.access`.
2. The policy's action is **Service Auth**.
3. The policy includes this token.
4. The policy is on the application that protects your instance, not the one for share pages.
5. The token has not expired or been turned off under **Service Tokens**.

## Questions

### What if the token expires

Find it under **Service Tokens** and refresh it. The full duration starts again from that day. The Client ID and Client Secret stay the same, so nothing changes in the app.

### What if the token leaks

1. Delete it under **Service Tokens**. Requests using it stop working.
2. Create a new one with the steps above and add it to the policy.
3. In the app, open **Instances**, tap **⋯** next to the instance and choose **Service token**. Enter the two new values and tap **Save**.

The app tries to connect before saving, and keeps the old token if that fails. You stay signed in, and the data on the phone is not touched.

Someone who has the token still needs your master password to sign in, and cannot read your notes without it.

### Can several phones share one token

Yes. With separate tokens, you can revoke just one if you lose a phone.

### What if I stop using Access

You can turn it off, but your instance loses a layer of protection. Know the risks first:

- **The sign-in page becomes public.** Anyone who knows the address can open it and try to sign in. Only your master password and the lockout after failed attempts stand in the way.
- **A leaked master password does more damage.** With Access, someone who has it must also pass the Access check, such as a code sent to your email. Without Access, the password alone is enough to sign in and read all your regular notes. The vault has its own password and stays locked.
- **Others can temporarily block password sign-in.** After too many malicious attempts, the instance turns off master password sign-in until midnight UTC. Devices already signed in and passkey sign-in are not affected.
- **The rest of the API is exposed too.** If the software has a vulnerability, anyone can try to exploit it.
- **Others can use up your free quota.** Requests blocked by Access do not count against the Worker's quota. Without it, a flood of requests can use up the day's allowance, and then notes and sync stop working until midnight UTC. Notes already synced to the app can still be read.

If you still want to turn it off, do these first:

1. Use a long master password that you use nowhere else, and add a passkey as a backup.
2. Turn on the human check under Settings · Security.
3. If you use a custom domain, turn off the `workers.dev` address and add a WAF rate limiting rule for `/api/`.

The app keeps working after you turn Access off, and the saved token does no harm. Once you are sure, delete the token and the policy in Cloudflare.

> If you delete only the token or the policy and leave Access on, the app can no longer connect. Browsers are not affected.

## Cloudflare documentation

- [Service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
- [Access policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)
