---
description: Upgrade your instance to a new version, and go back if something goes wrong.
---

# Upgrade and roll back

## Before you upgrade

Upgrades need no downtime. The database is updated first, then the new version takes over.

1. See [what changed](https://github.com/maxsky/SecureNote/blob/master/CHANGELOG.md) in the new version. The changelog is in Chinese.
2. [Export a copy](backup.md) under Settings · Export and import. If an upgrade damages your data, this is your last resort.

Your current version is shown under Settings · About.

## Upgrade through GitHub

Use this if you connected a GitHub repository when you [deployed](deploy.md). If you used the one-click deploy button, do [the step below](#if-you-used-the-one-click-deploy-button) first. The repository includes a workflow that merges the latest release into your fork, and Cloudflare then deploys it.

1. Open the **Actions** page of your fork. The first time, you have to enable workflows there.
2. Select **Sync upstream release** on the left, then **Run workflow**. Fill in the form and run it.

   | Field | Value |
   |---|---|
   | Use workflow from | The branch your instance is deployed from, usually `master`, or `main` with the one-click deploy button |
   | Upstream repository | Keep the default, `maxsky/SecureNote` |
   | Include pre-releases | Off by default. Select it to get beta versions too |

3. Wait for it to finish. If you already have the latest version, it does nothing.
4. Check in the Worker's build history in the Cloudflare dashboard that the deploy succeeded.
5. Open pages show **Update available**. Save your work, then select **Reload**.

> Do not use the **Sync fork** button on GitHub. It brings in the latest unreleased code, which may be unstable.

### If you used the one-click deploy button

The repository created by the button does not include this workflow. Add it before your first upgrade; you only do this once:

1. Open the [raw workflow file](https://raw.githubusercontent.com/maxsky/SecureNote/release/.github/workflows/sync-upstream.yml) and copy all of it.
2. Open your repository on GitHub, select **Add file → Create new file**, and enter `.github/workflows/sync-upstream.yml` as the file name.
3. Paste the file unchanged and commit it to the `main` branch.

Then upgrade with the steps above and set **Use workflow from** to `main`. Each upgrade is a single commit and never changes the `.github` directory of your repository.

### If the workflow stops

In these cases it pushes nothing and your instance is not affected:

| The message contains | Cause | What to do |
|---|---|---|
| `conflicts with changes in this repository` | The new version changes a file you edited | [Merge on your computer](#upgrade-on-your-computer), or follow [these steps](#conflicts-in-a-one-click-repository) for a one-click repository. Keep your settings in a deploy config instead of `wrangler.jsonc` and this does not happen |
| `changes files under .github/workflows` | The new version changes a workflow file, which the default token may not push | Add a token as described below and run it again |
| `no common history` | Your repository is not a fork, and its first commit matches nothing upstream | [Merge once on your computer](#upgrade-on-your-computer) with `--allow-unrelated-histories` |
| `No release tag found` | There is no stable release to use | Check the upstream repository name. If only beta versions exist, include pre-releases |

To add a token:

1. In your GitHub account settings, create a fine-grained personal access token. Select only this repository and give it read and write access to **Contents** and **Workflows**.
2. In the repository, go to **Settings → Secrets and variables → Actions** and create a secret named `SYNC_TOKEN` with the token as its value.

## Upgrade on your computer

If you deploy from the command line, or the workflow cannot merge, run this in the repository directory:

```bash
git remote add upstream https://github.com/maxsky/SecureNote.git   # only once
git fetch upstream --tags
git merge v1.1.0              # the version you want
yarn install
yarn deploy --r2-location apac
```

- If there are conflicts, resolve and commit them before you continue.
- If the one-click deploy button created your repository, do not use `git merge`. Follow [the steps below](#conflicts-in-a-one-click-repository) instead.
- For any other repository without common history, add `--allow-unrelated-histories` to the merge command and expect more conflicts.
- Use the same `yarn deploy` options as for your first deploy: `--r2-location <region>` with attachments, `--config <file>` with a deploy config.
- If you connected a GitHub repository, run `git push` instead of the last line and Cloudflare deploys it.

### Conflicts in a one-click repository

When the workflow stops because of a conflict, the end of its log shows a 40-character commit ID after `starting from upstream commit`. This is the starting point. Clone your repository to your computer and run this in its directory, with the version you want:

```bash
git remote add upstream https://github.com/maxsky/SecureNote.git   # only once
git fetch upstream --tags
git diff --binary --output=.git/upgrade.patch <starting point> v1.2.0 -- . ":(exclude).github"
git apply --3way .git/upgrade.patch
```

Open the files with conflicts, keep what you need, and remove the conflict markers. Then commit and push, and Cloudflare deploys it:

```bash
git add -A
git commit -m "chore: upgrade to upstream release v1.2.0" -m "Upstream-Commit: $(git rev-parse 'v1.2.0^{commit}')"
git push
```

Keep the `Upstream-Commit` line: the next upgrade continues from it. After that, use the workflow again as usual.

## Instances with attachments

Every deploy needs the region of the bucket: the build variable `SECURENOTE_R2_LOCATION` if you use GitHub, or `--r2-location` on the command line. Without it the deploy stops and the running instance stays as it is. If your deploy config sets `r2_buckets`, you do not need a region.

**Upgrading from 1.0.0-rc.1**: that version named the bucket `securenote-files`, while the default is now `securenote-files-<region>`. Deploying with just a region switches to a new bucket, and the attachments and backups in the old one no longer show up, although the files are still there. Before you upgrade, set the old bucket in your [deploy config](deploy.md):

```jsonc
"r2_buckets": [{ "binding": "FILES", "bucket_name": "securenote-files" }]
```

The build variable `SECURENOTE_R2=true` from that version is no longer enough on its own. With the setting above, nothing else is needed. Without it, you also have to add `SECURENOTE_R2_LOCATION`.

## Roll back

First find out whether your data is damaged:

| Situation | What to do |
|---|---|
| The new version has a problem but the data is fine | Go back to the previous version of the program |
| The data is damaged | Restore the database first, then go back to the previous version |

### Go back to the previous version

In the Cloudflare dashboard, open the Worker → **Deployments**, open the menu of the previous version, and select **Rollback**.

You can also run `yarn wrangler rollback`. If your deploy config changes the Worker's name, add `--name <Worker name>`.

The old version keeps working with the updated database, and your notes are not affected. You can always go back to any of the latest 100 versions; older ones are kept for 30 days.

> A rollback is temporary: the next push or sync deploys the new version again. Do not sync until the problem is fixed. If you need to push other changes, undo the merge with `git revert` first.

### Restore the database

Before each deploy updates the database, it prints a bookmark in the deploy output that marks the state at that moment. If you deploy from GitHub, find it in the Worker's build log.

Use it as described under "Return the database to an earlier time" in [Back up and restore](backup.md). **Everything changed after the upgrade is lost.** On the free plan you can go back at most 7 days.

## Questions

### Do I have to update the app after upgrading

Only when the app says that the instance needs a newer version of it, see [Update the app](app-update.md). If the app says the instance is too old, upgrade the instance.

### What are the rules if I deploy modified code

SecureNote is released under the GNU AGPL 3.0 or later. If you change the code and let others use it, which includes opening a share page, they must be able to get your modified source. Set `repository` in the root `package.json` to your own public repository, and the source code links under Settings · About and at the bottom of share pages follow.

If you deploy the code as is and only add a deploy config, you do not need to do anything.
