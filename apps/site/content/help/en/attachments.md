---
description: Enable Cloudflare R2 to put images, videos and files in your notes and to run scheduled backups.
---

# Enable attachments

## What you get

Attachments are the images, videos, audio and files you upload to a note. They are stored in Cloudflare R2, and so are [scheduled backups](backup.md). Without R2 you can still write notes and use external images, audio and video from `https://` addresses.

You can enable attachments at any time. Existing notes are not affected.

## Before you start

Open R2 in the [Cloudflare dashboard](https://dash.cloudflare.com/) and complete the subscription. It requires a payment method; the first 10 GB are free.

Then choose one of two ways to connect it:

| | Bind it when deploying (recommended) | Enter access keys in Settings |
|---|---|---|
| Redeploy needed | Yes | No |
| Bucket | Created for you | You create it |
| Limits | None beyond R2's own | Each file operation counts as an outgoing request, and the free plan allows 50 per run. Large files and bulk deletions reach that sooner |

If both are set up, the binding is used and the keys in Settings have no effect.

## Bind it when deploying

First choose the region closest to you: `apac` (Asia Pacific), `oc` (Oceania), `weur` (Western Europe), `eeur` (Eastern Europe), `wnam` (Western North America) or `enam` (Eastern North America).

1. Deploy again with the region:
   - **Connected GitHub repository**: open the Worker → **Settings** → **Build** → **Variables and secrets**, and add a build variable `SECURENOTE_R2_LOCATION` with the region as its value. Then push a commit to trigger a deploy.
   - **Command line**: run `yarn deploy --r2-location <region>`.
2. The deploy uses a bucket named `securenote-files-<region>` and creates it in that region if it does not exist. If you already created a bucket with that name in the dashboard, it is used as is.
3. Open Settings · Attachment storage. You are done when it says **Attachments enabled**.

> A bucket's region cannot be changed. If you delete it and create it again under the same name, it stays in the original region. If you chose the wrong one, use another region, which means a new bucket.

Every later deploy needs the same region. A build variable stays in place. On the command line, add `--r2-location` each time or set the environment variable `SECURENOTE_R2_LOCATION`.

### Use a different bucket name

Put the bucket name in your [deploy config](deploy.md). The binding must be called `FILES`:

```jsonc
"r2_buckets": [{ "binding": "FILES", "bucket_name": "my-notes-files" }]
```

This setting then decides which bucket is used. If the bucket already exists, you no longer need to give a region.

## Enter access keys in Settings

1. Create a bucket in R2, such as `securenote-files`.
2. On the R2 overview page, select **Manage** next to **API Tokens** and create a token. Choose the **Object Read & Write** permission and limit it to this bucket.
3. Copy the **Access Key ID** and the **Secret Access Key**. The second one is shown only once.
4. Open Settings · Attachment storage and enter the account ID, the bucket name and these two values. The account ID is on the R2 overview page; you can also paste the S3 API URL.
5. Select **Test and enable** and verify again when asked. The instance writes, reads back and deletes a test file, and saves the keys only if all of that works.

The Secret Access Key is stored encrypted on the server. It is not shown again and is not included in backups or exports.

### If the test fails

| Message | What to do |
|---|---|
| This token can't read and write the bucket. | Check the bucket name first: with a token limited to one bucket, a misspelled name gives this message too. Then check the token's permission |
| The Access Key ID or Secret Access Key is wrong. | Copy them again and make sure they are complete |
| That bucket wasn't found. | Check the bucket name and the account ID |
| The account ID is 32 hexadecimal characters | The account ID was not copied correctly |
| Can't reach R2 right now. | Try again later |

## After enabling

- **Check the storage limit.** **Attachment storage limit** under Settings · Attachment storage is 5 GB by default. New uploads are refused once it is reached. Going above 10 GB may cost money, and other buckets on the same account count toward the same 10 GB.
- **A single attachment** can be up to 2 GB by default. You can change that on the same page, or turn off **Allow video uploads**.
- **Scheduled backups** are on by default: one every 7 days, keeping 3. They count toward the storage limit.

## Pause or turn off

| What you want | How | Result |
|---|---|---|
| Pause | Turn off **Enable attachments** under Settings · Attachment storage | Attachments show as "Attachment unavailable", uploads are refused, and scheduled backups stop. Turn it back on to restore everything |
| Remove the access keys | Select **Delete keys** on the same page | Same as above. Enter keys for the same bucket to restore everything |
| Remove the binding | Deploy with `--no-r2`, or set the build variable `SECURENOTE_R2` to `false` | Same as above. Bind the same bucket again to restore everything |
| Delete the files for good | Empty and delete the bucket in the dashboard, see [Delete an instance](delete.md) | **Permanent.** Attachments and scheduled backups are gone |

A binding is never removed silently. If the running instance has attachments and a deploy does not name a region, the deploy stops.

## Questions

### Will I lose attachments if I switch from access keys to a binding

The files stay, but you have to bind the same bucket. Deploying with just a region switches to a new bucket, `securenote-files-<region>`, and the attachments and backups in the old one no longer show up. Before you switch, set `bucket_name` in your deploy config to the old bucket.

If you have already switched and attachments are missing, set the old bucket the same way and deploy again. Files uploaded in between are in the new bucket and will stop showing up.

### I deleted attachments but the space did not shrink

Deleted attachments are kept for a while so that you can still restore them from a backup. With **Keep attachments with backups** on, the space frees up after about three weeks by default; with it off, after about 7 days. To speed this up, turn it off under Settings · Backups or delete old backups.

### It says the R2 access keys can't be decrypted

`INSTANCE_SECRET` was changed. Enter the keys again for the same bucket under Settings · Attachment storage. Your files are still there.
