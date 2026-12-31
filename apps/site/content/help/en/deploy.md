---
description: Deploy your own SecureNote to your Cloudflare account, then claim it with a setup token.
---

# Deploy and claim

## What you need

- **A Cloudflare account with two-factor authentication on.** Anyone who can sign in to that account can reset your master password and read regular notes straight from the database. The vault and the authenticator are stored there only as ciphertext.
- **A way to deploy**: a GitHub or GitLab account, or a computer with Node 24 or later.
- **R2, optional.** Enable it in the Cloudflare dashboard if you want images, videos and files in your notes, or scheduled backups. It requires a payment method; the first 10 GB are free. You can also do this later, see [Enable attachments](attachments.md).
- **Your own domain, optional.** It must be on the same Cloudflare account, see [Custom domain](custom-domain.md).

The Cloudflare free plan is enough.

### Terms used here

| Term | Meaning |
|---|---|
| Instance | Your copy of SecureNote: one Worker and one D1 database, plus an R2 bucket if you enable attachments |
| Claim | Setting the master password the first time you open a new instance. From then on it is yours |
| Address | The address you used when claiming. The instance accepts only this one; other addresses redirect to it |
| Deploy config | Your own settings (Worker name, domain and so on), in a file under `deploy/` in the repository. See [Deploy config](#deploy-config) |

## Step 1: Choose a region

The database and the bucket stay in one region, and every time you open or save a note, that region is contacted. Before you deploy, pick the one closest to you:

| Value | Region |
|---|---|
| `apac` | Asia Pacific |
| `oc` | Oceania |
| `weur` | Western Europe |
| `eeur` | Eastern Europe |
| `wnam` | Western North America |
| `enam` | Eastern North America |

- **Bucket**: required if you want attachments. The bucket name includes the region, such as `securenote-files-apac`.
- **Database**: optional. If you leave it out, Cloudflare places the database near where the deploy runs, which may be far from you.

> The region only applies when something is created. To change it later, you have to [create a new one and move your data](#change-the-region-of-an-instance-in-use).

## Step 2: Deploy

Pick one of three ways:

| Way | Best for |
|---|---|
| [One-click deploy](#one-click-deploy) | Your first instance; the fastest |
| [Connect a fork](#connect-a-fork) | Long-term use; the easiest to upgrade |
| [Use the command line](#use-the-command-line) | No GitHub or GitLab account, or you prefer the command line |

### One-click deploy

1. Generate two random values and save them in your password manager:

   ```bash
   openssl rand -base64 48   # INSTANCE_SECRET
   openssl rand -base64 24   # SETUP_TOKEN
   ```

2. Sign in to Cloudflare and open the [one-click deploy page](https://deploy.workers.cloudflare.com/?url=https://github.com/maxsky/SecureNote/tree/release).
3. Choose a Git account. Cloudflare creates a new repository in it; we suggest checking **Create private Git repository**.
4. Change these and leave the rest:

   | Setting | Change it to |
   |---|---|
   | Database location hint | The region from step 1. **Do not leave it on Automatic** |
   | `INSTANCE_SECRET`, `SETUP_TOKEN` | Remove the example text and enter the values you generated |
   | Enable Preview builds | Off. Previews would share the database with your real instance |

5. For attachments, open **Advanced settings**, enter `SECURENOTE_R2_LOCATION` as the variable name and the region as its value, such as `apac`. R2 must already be enabled on the account. Without attachments, leave both empty; you can [turn them on later](attachments.md).
6. Select **Deploy** and wait a few minutes. The secrets are already in place, so go straight to [step 4](#step-4-claim-the-instance).

> Before your first upgrade, you add one file to the new repository. See [Upgrade](upgrade.md).

### Connect a fork

New versions deploy automatically once you sync them.

1. Fork [the SecureNote repository](https://github.com/maxsky/SecureNote) to your GitHub account.
2. In the [Cloudflare dashboard](https://dash.cloudflare.com/), open **Workers & Pages**, select **Create application**, choose **GitHub**, and select your fork.
3. Fill in the build settings:

   | Setting | Value |
   |---|---|
   | Build command | Leave empty |
   | Deploy command | `yarn deploy` |
   | Production branch | The repository's default branch, `master` |
   | Builds for other branches (preview builds) | Off |

4. Add build variables under the advanced settings:

   | Variable | When to add it |
   |---|---|
   | `SECURENOTE_R2_LOCATION` | You enabled R2 and want attachments. The value is the region from step 1 |
   | `SECURENOTE_D1_LOCATION` | You want to choose the database region. The value is the region |

5. Save to start the first deploy. It creates the Worker and the database, and the bucket if you added `SECURENOTE_R2_LOCATION`.

> Do not keep the default deploy command, `npx wrangler deploy`. It does not create the tables in the database, and the instance will not work.

Without `SECURENOTE_R2_LOCATION`, the instance has no attachments. Everything else works.

### Use the command line

You need Node 24 or later.

```bash
git clone <your repository URL> securenote
cd securenote
npm install --global corepack@latest   # Node 24 includes Corepack; you can skip this
corepack enable
yarn install
yarn wrangler login                    # authorize access to your Cloudflare account in the browser
yarn deploy --r2-location apac         # use the region you chose
```

- If you do not want attachments, use `yarn deploy --no-r2` as the last line.
- To choose the database region, add `--d1-location <region>`.
- If R2 is enabled on the account and you give neither R2 option, the deploy stops and tells you. If R2 is not enabled, the instance is deployed without attachments.
- Every deploy needs `--r2-location`. To avoid typing it, set the environment variable `SECURENOTE_R2_LOCATION` to the region.

## Step 3: Add two secrets

If you used one-click deploy, you already entered them. Skip this step.

| Name | Requirement | Command to generate it |
|---|---|---|
| `INSTANCE_SECRET` | At least 32 random characters | `openssl rand -base64 48` |
| `SETUP_TOKEN` | At least 24 random characters. You enter it when claiming | `openssl rand -base64 24` |

Save both values in your password manager first. The dashboard does not show them again.

- **In the dashboard**: open the Worker → **Settings** → **Variables and Secrets** → **Add**, choose the type **Secret**, and select **Deploy** when you are done so they take effect.
- **On the command line**: run these two commands and paste each value. If your deploy config changes the Worker's name, add `--name <Worker name>`.

  ```bash
  yarn wrangler secret put INSTANCE_SECRET
  yarn wrangler secret put SETUP_TOKEN
  ```

> Do not change `INSTANCE_SECRET` once it is set. If you do, your master password stops working. See [the explanation below](#can-i-change-instance_secret).

## Step 4: Claim the instance

1. **Open the instance at the address you plan to keep.** The default is `<Worker name>.<your subdomain>.workers.dev`, shown in the Domains tab of the Worker (Settings → Domains & Routes in older versions). To use your own domain, [attach it first](custom-domain.md) and open the instance there. If you change the address after claiming, you have to add your passkeys again.
2. The **Claim instance** page opens by itself. Choose a language, enter the value of `SETUP_TOKEN` as the **Setup token**, set a master password (at least 8 characters), and select **Claim and continue**.
3. Go back to the Cloudflare dashboard and **delete `SETUP_TOKEN`** under Variables and Secrets, or run `yarn wrangler secret delete SETUP_TOKEN`. You are reminded once, right after claiming, and not again.

> Your master password is never sent to the server and cannot be recovered. Save it in your password manager. If you forget it, you can only [reset it](forgot-password.md).

## After claiming

- Add a passkey under Settings · Security · Passkeys, so you can also sign in without the master password.
- Look over the defaults under Settings · Limits. If the same Cloudflare account runs other Workers, they share the free quota, so lower the daily budgets. See [Limits](limits.md).
- If you enabled attachments, check that **Scheduled backups** is on under Settings · Backups. Also export a copy by hand from time to time and keep it elsewhere, see [Back up and restore](backup.md).
- To use it on your phone, [install the app](install-app.md).
- To put another gate in front of it, set up [Cloudflare Access](access-setup.md).

## Deploy config

To change things like the Worker's name, the database name or the domain, write them in your own deploy config. **Do not edit `wrangler.jsonc` in the repository root.** It changes with new versions, and your edits would cause conflicts when you upgrade.

1. Copy `deploy/example.jsonc`, for example to `deploy/production.jsonc`. Every option is listed in it, with comments in Chinese.
2. Write only what you want to change. Everything else keeps its default:

   ```jsonc
   {
       "name": "my-notes",
       "d1_databases": [{ "binding": "DB", "database_name": "my-notes" }],
       "routes": [{ "pattern": "note.example.com", "custom_domain": true }],
       "workers_dev": false
   }
   ```

3. Use it when deploying:
   - With a connected GitHub repository: commit the file, then add a build variable `SECURENOTE_CONFIG` with the value `deploy/production.jsonc` under Settings → Build → Variables and secrets of the Worker, and trigger a deploy.
   - On the command line: add `--config deploy/production.jsonc` to every deploy.

The format is the same as a Wrangler configuration file. Plain values replace the default. Bindings such as `d1_databases` are matched by their `binding` name, and only the fields you write change. Lists such as `routes` are replaced as a whole. `null` removes an entry.

> Secrets such as `INSTANCE_SECRET` cannot go in this file; the deploy is refused if they do. If your repository is public, everyone can see the domains and email addresses in it.

Be careful about renaming things after you have deployed. A new `name` creates a second Worker, and a new `database_name` switches to an empty database. The old ones stay, but the new instance has to be claimed again.

## Questions

### The claim page says a secret is missing

The message is "INSTANCE_SECRET or SETUP_TOKEN is missing, too short, or still the placeholder from the example." Check that you added both, that they are long enough, that neither still holds the example text from the one-click page (it starts with `replace-with`), and that they are not among the build variables: they belong under the Worker's own Variables and Secrets. Until both are right, nobody can claim the instance.

### The one-click page says "Failed to get repository contents"

Cloudflare could not read the repository on GitHub. Most likely your network has used up its anonymous GitHub requests. Try again in an hour, or from another network.

### The deploy stopped

Look at the last lines of the deploy output (in the build log if you deploy from GitHub):

| The message contains | Cause and fix |
|---|---|
| `choose the region of its bucket` | Attachments would be included but no bucket region is set. Add the region, or use `--no-r2` if you do not want attachments |
| `R2 is not enabled on this account` | A bucket region is set but the account has no R2. Enable R2 and deploy again, or remove the region |
| `The live version has an R2 binding` | The running instance has attachments and this deploy would remove them. See [Enable attachments](attachments.md) |
| `Secrets must not be in a config file` | The deploy config contains a secret. Remove it and add it under Variables and Secrets instead |
| `the database migration failed` | The database could not be updated, so the Worker was not updated either. See the error above that line |

### Can I change INSTANCE_SECRET

No. If you change it:

- Your master password stops working and you have to [reset it](forgot-password.md).
- Neither the vault password nor the recovery key opens the vault, and **its contents may be lost for good**.
- Password-protected shares cannot be opened; revoke them and create new ones.
- R2 access keys entered in Settings cannot be decrypted; enter them again.

If you changed it by mistake, put the old value back and everything works again, so keep that value safe. If you think it has leaked, change your master password and vault password, then revoke and recreate your current shares. To replace it completely, deploy a new instance and [export and import](backup.md) your data.

### Change the region of an instance in use

**Not claimed yet**: there is no data to move, so the easiest way is to deploy again. Delete the new Worker, database and bucket, and the new repository too if you used one-click deploy, then start over from [step 2](#step-2-deploy). A bucket in another region has a different name, so the old one can also stay.

**Already claimed**: follow the steps below. You can delete the database and create it again under the same name in a new region. Buckets are different: a bucket recreated under the same name stays in its original region, so a new region means a new bucket. Change both together if you can, because with only a new bucket the import leaves you with two copies of every note. If the instance has no attachments yet, you can change just the bucket region and deploy; there is nothing to move.

1. Let all devices finish syncing, then export: under Settings · Export and import, select **Include attachment files**, unlock the vault first, and choose **Export encrypted**. If you use the authenticator, export an encrypted backup in the app as well; it is not part of this file.
2. Open the export and check that everything is there. **The next step deletes the database for good.**
3. Delete the database but keep the Worker: run `yarn wrangler d1 delete <database name>`, or delete it on the D1 page of the dashboard.
4. Set the new region, in the build variables if you use GitHub or in the options on the command line. If you used one-click deploy, first remove the `"database_id"` entry from `wrangler.jsonc` in your repository; it points to the database you deleted. Then deploy again. If the bucket changes, you get a warning that attachments in the old one will no longer show up. This is expected.
5. The new database is empty. Add `SETUP_TOKEN` again, claim the instance, and delete the token.
6. If the export includes a vault, create a new vault and unlock it. Then [import](backup.md) the file from step 1.
7. Add your passkeys again. In the app, remove the instance and add it again, then import the authenticator from the encrypted backup you made in step 1.
8. Once you have checked that all attachments are there, empty and delete the old bucket as described in [Delete an instance](delete.md).
