---
description: Put Cloudflare Access in front of your instance so strangers cannot reach the sign-in page or use up your quota.
---

# Set up Access

## What it does

Cloudflare Access is a gate in front of your instance. Only requests that pass the check you choose, such as a code sent to your email, reach the instance. You still sign in to SecureNote afterwards with the master password or a passkey.

- Strangers cannot see the sign-in page or reach sign-in and the rest of the API.
- Blocked requests do not count against the daily Worker requests.

It is optional, and it has a cost:

- You need Zero Trust. The Free plan does not charge you, but it requires a payment method.
- Your browser has to pass an extra check from time to time.
- The app needs a [service token](access.md) to connect.
- Share links must be allowed through separately, or nobody else can open them.

## If you already use the phone app

Once Access is on, an app without a service token stops syncing. Add the token and it resumes:

1. [Create a service token](access.md) and add it to the policy.
2. In the app, open **Instances**, tap **⋯** next to the instance and choose **Service token**.
3. Enter the Client ID and Client Secret and tap **Save**.

You stay signed in, and changes that have not synced are kept and upload afterwards.

## Choose what to protect

| | The whole Worker (recommended) | Only a custom domain |
|---|---|---|
| Where you set it up | The Worker's own Access settings | A new application in Zero Trust |
| What it protects | Every address: `workers.dev`, custom domains and so on | Only the domain you enter |
| Do you need a custom domain | No | Yes, and you must turn off the `workers.dev` address, or it can be used to get around Access |

## Step 1: Turn on Zero Trust

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/) and open **Zero Trust**.
2. The first time, choose a team name and the **Free** plan, and add a payment method when asked. If you added one for R2, you usually will not be asked again.

## Step 2: Check the login method

Go to **Zero Trust** → **Integrations** → **Identity providers** and see what is listed:

- **One-time PIN** sends a code to your email. If it is not there, select **Add new identity provider** to add it.
- **Cloudflare** signs you in with your Cloudflare account. New Zero Trust organizations have only this one by default.

Either works. The rest of this page uses the emailed code as the example.

## Step 3: Turn on Access

### The whole Worker

1. Go to **Workers & Pages**, select your Worker and open the **Security** tab (called **Access** in some versions).
2. Select **Protect this Worker behind Access**.
3. Choose **All traffic**. Previews only does not protect your real address.
4. Under **Authentication policy**, allow only your own email address.
5. A session duration of one month works well. Select **Apply Access**.

Older versions of the dashboard have neither tab. There, look for **Enable Cloudflare Access** on the `workers.dev` row under **Settings** → **Domains & Routes**.

### Only a custom domain

1. [Attach a custom domain](custom-domain.md), set `"workers_dev": false` in your deploy config, and deploy again.
2. Go to **Zero Trust** → **Access controls** → **Applications**, select **Create new application** and choose **Self-hosted and private**.
3. Select **Add public hostname** and enter your domain. Leave the path empty.
4. Create a policy as described in step 4. A session duration of one month works well.
5. Select **Create**.

## Step 4: Check the policy

Go to **Access controls** → **Applications**, open the application that protects your instance and make sure the policy looks like this:

| Field | Value |
|---|---|
| Action | **Allow** |
| Include: Selector | **Emails** |
| Include: Value | Your own email address. If you sign in with your Cloudflare account, use that account's address |

Apart from this and the service token policy for the app, leave no other policy that lets people in.

## Step 5: Let share pages through

Skip this if you do not share notes. Share links will then open only for you.

1. Go to **Access controls** → **Applications**, select **Create new application** and choose **Self-hosted and private**.
2. Name it anything, such as `SecureNote share pages`.
3. Select **Add public hostname** and add three entries. Use your instance's address as the hostname each time (the custom domain if you have one), and enter the paths without a leading slash:

   | Path | What it is for |
   |---|---|
   | `s/*` | Share pages |
   | `api/v1/public/*` | Loading shared content and attachments |
   | `_nuxt/*` | Page scripts and styles. They contain none of your data |

4. Create a policy with the action **Bypass** and Include set to **Everyone**.
5. Select **Create**.

> Create a separate application. **Do not add the Bypass policy to the application that protects your instance**, or the whole instance will skip Access.

These paths are open to everyone, and Access neither checks nor logs requests to them, so do not add others. The [sharing limits](limits.md) keep share traffic under control.

## Step 6: Try it

1. Open your instance in a private window. You should see Access first, and the SecureNote sign-in page after passing it.
2. Try both your custom domain and the `workers.dev` address. Each should either show Access first or not open at all.
3. In another private window, open a share link. The content should appear without any check.
4. If you use the app, create a token as described in [Access service token](access.md) and enter it in the app.

## What changes afterwards

| Where | What changes |
|---|---|
| Browser | The first time, and whenever the Access session expires, you pass Access before signing in to SecureNote |
| Access session expires while you work | A "Verify again" message appears. Select **Reload**, pass Access, and you return to the same page. Unsaved changes stay in a local draft |
| Share links | Nothing, if you did step 5 |
| App | Needs a service token |
| Passkeys | Nothing |

## Questions

### I do not get the code

Check your spam folder, then check the email address in the policy: Access does not send a code to an address the policy does not include. Cloudflare sends the code itself. It has nothing to do with SecureNote's email notifications, so you do not need to set those up. To fix the policy, see [Can't sign in](forgot-password.md).

### Share links ask for a login too

Check the application from step 5: all three paths are there, the hostname is your instance's current address, and the action is Bypass. If you changed the address, update the hostname.

### How do I turn it off

Turn it off in the Worker's **Security** tab (or **Access**). If you protected only a custom domain, delete the application under **Applications**. If your account uses **Protect all Workers**, that layer still applies after you turn off Access for one Worker.

For the risks and what to do first, see "What if I stop using Access" in [Access service token](access.md).

## Cloudflare documentation

- [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- [One-time PIN login](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
- [Self-hosted applications](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
