---
description: How to get back in after a forgotten password, a wrong address, a broken human check or a blocked Access login.
---

# Can't sign in

## Find your situation

| Situation | Go to |
|---|---|
| You forgot the master password | [Forgotten master password](#forgotten-master-password) |
| Too many failed attempts, or password sign-in is paused for today | [Sign-in locked or paused](#sign-in-locked-or-paused) |
| Nothing opens after you changed the address | [Wrong address](#wrong-address) |
| The human check fails or does not load | [Broken human check](#broken-human-check) |
| Cloudflare Access appears first and will not let you in | [Blocked by Access](#blocked-by-access) |
| You forgot the vault password | [Forgotten vault password](#forgotten-vault-password) |

Most of these need the Cloudflare account that hosts the instance. Whoever can sign in to it is treated as the owner.

## Forgotten master password

The master password cannot be recovered, only reset. You lose neither regular notes nor the vault.

After a reset:

- Every device is signed out, including the phone app.
- All passkeys are deleted and have to be added again.
- The vault is not affected. It still opens with its own password or recovery key.

> Changes the app has not uploaded stay on the phone for only 7 days after it is signed out. Sign in there with the new password soon, and they upload automatically.

### Step 1: Add RESET_TOKEN

1. Prepare a random value of at least 24 characters, from a password manager or by running `openssl rand -base64 24`.
2. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/), go to **Workers & Pages** and select your Worker.
3. Go to **Settings** → **Variables and Secrets** and select **Add**.
4. Choose the type **Secret**, enter `RESET_TOKEN` as the name and your random value as the value, then select **Deploy**.

If you deploy from the command line, you can run this in the repository instead and paste the value. If you renamed the Worker, add `--name <Worker name>`:

```bash
yarn wrangler secret put RESET_TOKEN
```

### Step 2: Set a new master password

1. Open your instance's sign-in page in a browser and select **Forgot master password?** The app does not have this link.
2. Under **Reset token**, enter the value of `RESET_TOKEN`, then enter the new password twice.
3. Select **Reset master password**. If the human check is on, pass it first.

### Step 3: Clean up

1. Sign in with the new master password.
2. Go back to **Variables and Secrets** in Cloudflare and **delete `RESET_TOKEN`**.
3. Add your passkeys again under Settings · Security · Passkeys.
4. Sign in to the app with the new password.

### Messages while resetting

| Message | What to do |
|---|---|
| RESET_TOKEN isn't set or is shorter than 24 characters | Check the name and length. A new secret takes effect only after you select Deploy |
| Incorrect reset token. | It does not match the value in Cloudflare. Look for extra spaces |
| This RESET_TOKEN has already been used | Each value works once. Set a new random one |
| Too many requests. Wait a minute and try again. | Wait a minute |

### The password is right but is rejected

If you recently changed the Worker's `INSTANCE_SECRET`, neither the master password nor the vault password can be verified. Put the original value back and everything works again, with no reset needed.

If you no longer have the original value, you can reset the master password, but neither the vault password nor the recovery key will open the vault. Only a passkey set up to unlock it still can, and a reset deletes all passkeys. **So before you reset, sign in with that passkey, open the vault and export its contents.** See [the deployment article](deploy.md) for more.

## Sign-in locked or paused

| Message | Meaning | What to do |
|---|---|---|
| Too many failed attempts | 5 or more wrong passwords in a row | Wait as long as the message says, at most 1 hour |
| Password sign-in is paused for today | Too many failed sign-ins that day, usually an attack | Wait until midnight UTC |

In both cases a passkey still works, and devices already signed in are not affected. See [Signing in](sign-in.md) for the rules.

Resetting the master password with `RESET_TOKEN` clears the first kind of lockout, but not the second.

## Editing the database directly

When you cannot reach Settings, some things have to be changed in the database. There are two ways:

**In the Cloudflare dashboard**: open **D1 SQL database**, select your instance's database (`securenote` by default), choose **Console**, paste the statement and run it.

**From the command line**: run this in the repository with the statement inside the quotes. If you renamed the database, use that name:

```bash
yarn wrangler d1 execute securenote --remote --command "the statement"
```

It takes about half a minute to take effect.

> Run only the statements given here, exactly as written. A mistake in the database can cost you notes. If you are unsure, make a [backup](backup.md) first.

## Wrong address

If you entered a domain under Settings · Address that is not attached to this Worker, every other address now sends you to one that does not open.

**The domain is yours, but you forgot to attach it**: [attach it to this Worker](custom-domain.md) in Cloudflare, and it opens.

**The domain is wrong**: change the address back to one that opens. Replace the example with your own, starting with `https://` and with no slash at the end:

```sql
UPDATE instance SET canonical_origin = 'https://note.example.com' WHERE id = 1
```

If you want to go back to the `workers.dev` address and have already turned it off, first set `workers_dev` to `true` in the deploy config and deploy again.

Changing the address deleted all passkeys, and changing it back does not restore them. Sign in with the master password and add them again. If the human check is on, its widget must include this domain too.

## Broken human check

This usually happens when you changed the address without adding the new domain to the Turnstile widget, rotated the secret in Cloudflare, or deleted the widget. Try these in order:

1. If you have a passkey, sign in with it; it needs no human check. Then change the keys or turn the check off under Settings · Security · Human check.
2. If only the domain is missing, add it to the widget under **Turnstile** in Cloudflare and reload the sign-in page.
3. Otherwise, turn the check off in the [database](#editing-the-database-directly):

   ```sql
   UPDATE instance SET settings = json_remove(settings, '$.turnstile') WHERE id = 1
   ```

Once you are in, you can [turn the human check on](human-check.md) again.

## Blocked by Access

If no code arrives, or Access says you do not have permission, the email address in the policy is probably wrong.

1. Sign in to the Cloudflare dashboard and go to **Zero Trust** → **Access controls** → **Applications**.
2. Open the application that protects your instance and check the address in the Allow policy. Change it to one you can receive mail at.
3. If you still cannot get in, turn Access off for now: select your Worker under **Workers & Pages** and turn it off in the **Security** tab (or **Access**). If you protected only a custom domain, delete that application under **Applications**.

While Access is off, anyone can open the sign-in page. [Turn it back on](access-setup.md) once it is fixed.

If the app cannot connect, see the checklist in [Access service token](access.md).

## Forgotten vault password

Open the vault with the recovery key, then set a new password:

1. On the vault's unlock screen, select **Forgot the vault password? Unlock with recovery key**.
2. Enter the recovery key you saved when you created the vault. It has 11 groups.
3. When asked **Set a new vault password?**, select **Set it now**.
4. Enter the recovery key once more, then the new vault password twice.

The contents and the recovery key stay the same.

### Both the vault password and the recovery key are lost

The contents of the vault can never be read again, by anyone. Regular notes are not affected.

To use a vault again, you have to erase it and start over: open Settings · Security · Vault and select **Reset vault…**. **Can't find the vault password or the recovery key?** on the unlock screen leads there too. The app cannot reset the vault; use the web.

Before you reset, look for the recovery key in downloaded files, on paper, in your password manager and in your email. See [the article on the vault password and recovery key](vault-recovery.md) for more.

### Reset the vault when Settings does not open

Use this only if the web interface does not work at all. It does the same as **Reset vault…**: **it deletes everything in the vault and cannot be undone**. Run it as described in [Editing the database directly](#editing-the-database-directly):

```sql
DELETE FROM note_attachments WHERE note_id IN (SELECT id FROM notes WHERE scope = 'vault');
DELETE FROM note_contents WHERE note_id IN (SELECT id FROM notes WHERE scope = 'vault');
DELETE FROM notes WHERE scope = 'vault';
DELETE FROM folders WHERE scope = 'vault';
UPDATE attachments SET unreferenced_at = 0 WHERE scope = 'vault' AND status = 'committed';
DELETE FROM vault_keyslots;
DELETE FROM vault;
UPDATE sessions SET vault_unlocked_until = NULL, vault_unlock_started = NULL, device_unlock_verifier = NULL;
UPDATE instance SET sync_epoch = sync_epoch + 1;
```

Other devices then sync again from scratch. Create a new vault in Settings.
