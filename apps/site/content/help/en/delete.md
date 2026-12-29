---
description: Remove an instance and all of its data when you no longer need it.
---

# Delete an instance

> **Deleted data cannot be recovered.** The database's history and the scheduled backups in the bucket go with it.

## Before you delete

1. To keep a copy, [export](backup.md) your data: select **Include attachment files**, and if you have a vault, unlock it first so that it is included. Open the export and check that everything is there.
2. If you use the authenticator, first switch each website to another authenticator, or [export your accounts](authenticator-accounts.md) from the app. **Once the instance is deleted and its data is removed from the app, your codes are gone, and you may be locked out of those websites.**
3. Make sure you know which instance you are deleting, especially if the Cloudflare account has several.

These are the default names. If you changed them in your [deploy config](deploy.md), use yours:

| What to delete | Default name |
|---|---|
| Worker | `securenote` |
| D1 database | `securenote` |
| R2 bucket (only if you enabled attachments) | `securenote-files-<region>`, or `securenote-files` if you deployed 1.0.0-rc.1. If you created it yourself, the name you gave it |

## Delete in the dashboard

In the [Cloudflare dashboard](https://dash.cloudflare.com/), in this order:

1. **Worker**: open it under Workers & Pages and delete it at the bottom of its Settings.
2. **Database**: open it under D1 and delete it in its settings.
3. **Bucket**: open it under R2 → **Settings** → **Empty Bucket**. When that is done, delete the bucket. A bucket that is not empty cannot be deleted.

## Delete on the command line

```bash
npx wrangler login
npx wrangler delete <Worker name>
npx wrangler d1 delete <database name>
npx wrangler r2 bucket delete <bucket name>
```

- **Always give the Worker's name.** Without it, the command deletes the Worker named in the current directory's configuration, which is `securenote` in the SecureNote repository.
- The commands ask before they delete anything. Read the name before you confirm. In a script they do not ask and delete right away.
- The bucket must be empty. The fastest way is to empty it in the dashboard. You can also add an expiry rule, wait until the bucket is empty (usually a day or two), and then delete it:

  ```bash
  npx wrangler r2 bucket lifecycle add <bucket name> expire-all --expire-days 1
  ```

## Clean up the rest

Only what you used:

- **App**: remove the instance under Instances. This deletes its data from the phone.
- **GitHub repository**: keep or delete the connected repository as you like. It no longer deploys anything.
- **Cloudflare Access**: under Zero Trust → **Access controls** → **Applications**, delete the applications for this instance, including the one for share pages. Delete the service token and policy you made for the app too.
- **Share breaker**: delete the API token you used for `CF_API_TOKEN`, and delete the blocking rule in the domain's WAF.
- **Human check**: delete the widget in Turnstile.
- **R2 access keys entered in Settings**: delete that token under R2 API tokens.
- **Custom domain**: check the domain's DNS records and delete any that still point to this Worker.
- **R2 subscription**: if you no longer use R2, check that no other buckets are left, then cancel it.

## Questions

### I only want to stop using it for a while

You do not need to delete it. Turn off the `workers.dev` address and detach your domain, and nobody can open the instance. Your data stays. To use it again, attach the same address.

### I deleted the Worker by mistake but the database is still there

Your data is safe. [Deploy](deploy.md) again with the same names and deploy config, and the new Worker connects to the existing database. Set `INSTANCE_SECRET` to its **original value** and open the instance at its original address. You can sign in without claiming it again.

If you no longer have the original value, set a new one and [reset your master password](forgot-password.md). Your regular notes are still there, **but the vault can no longer be opened**, not even with the vault password or recovery key.

A deleted database cannot be recovered. Deploy a new instance and import an export.
