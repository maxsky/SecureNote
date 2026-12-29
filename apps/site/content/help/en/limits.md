---
description: Daily budgets and size limits, deploy-time caps, WAF rate limiting and the share circuit breaker.
---

# Limits and rate limiting

## Why there are limits

The Cloudflare free plan has daily allowances: 100,000 requests, 100,000 database rows written and 5 million rows read. When the database allowance runs out, even reading fails for the rest of the day. When requests run out, notes can be neither opened nor saved.

SecureNote has limits of its own, most of them set to 80% of the free allowance. When you reach one of these first, only some features pause and you can still read your notes. You rarely need to change them.

There are several layers. Add them as you need:

| Layer | What it guards against | What it needs |
|---|---|---|
| [Limits in the app](#limits-in-the-app) | Running out of quota, which takes the whole instance down for the day | Nothing, on by default |
| [Caps set at deploy time](#caps-set-at-deploy-time) | Someone who got into your account raising the limits | A deploy config |
| [WAF rate limiting](#waf-rate-limiting) | Many requests from one IP in a short time | A custom domain |
| [Share circuit breaker](#share-circuit-breaker) | Someone hammering a share link until the day's requests are gone | A custom domain and an API token |
| [Cloudflare Access](access-setup.md) | Strangers' requests reaching the instance | Zero Trust |

> The limits in the app protect the database and storage, but not the number of requests: refusing a request uses one up as well. To protect that, use the last three, which stop requests before they reach your instance.

## Limits in the app

Change them on the web under Settings · Limits. You have to verify again. The allowed range is shown under each field.

### Daily budgets

They start over at midnight UTC.

| Setting | Default | Range | Once used up |
|---|---|---|---|
| Daily request budget | 80,000 | 1,000 – 100,000 | Share pages, search, sync checks and thumbnails pause. Opening and saving notes still works |
| Daily rows written budget | 80,000 | 1,000 – 100,000 | The instance becomes write-protected: you can read but not save |
| Daily rows read budget | 4,000,000 | 100,000 – 5,000,000 | Search pauses. Nothing else is affected |
| Daily anonymous writes budget | 2,000 | 0 – 20,000 | Master password sign-in pauses for the day. Devices already signed in and passkeys still work |

- At 80% of the request or write budget, things slow down first: sync checks run at least 10 minutes apart, and continuous typing is saved at least 2 minutes apart.
- While write-protected, unsaved changes stay as a local draft on the web and wait in a queue in the app, then are saved once the budget resets. If it is urgent, raise the daily rows written budget for the day.
- The anonymous writes budget is mostly used by failed sign-ins, 2 rows each. Setting it to 0 means failures are not counted at all, so **repeated wrong passwords no longer cause a lockout** and only the per-minute rate limit remains. This is not recommended.

### Other settings

| Setting | Default | Range | Notes |
|---|---|---|---|
| Longest time between saves while typing | 30 seconds | 10 – 300 seconds | Longer means fewer writes |
| How often to check for changes elsewhere | 60 seconds | 30 – 600 seconds | Longer means fewer requests, but changes made elsewhere appear later |
| Days to keep items in the trash | 30 days | 1 – 365 days | After that they are deleted for good |
| Database size warning | 400 MB | 50 – 480 MB | Sends an [email notification](notifications.md) when reached |
| Database size limit | 480 MB | 50 – 490 MB | No new notes, and no saves that make a note longer. Deleting and shortening still work |

> If you shorten the time items stay in the trash, anything already older than that is permanently deleted at the next cleanup.

### Sharing limits

These are under Settings · Sharing. They keep outside traffic from using up your own budget.

| Setting | Default | Range | Once reached |
|---|---|---|---|
| Daily share page budget | 5,000 | 0 – 50,000 | All shares pause for the day. 0 turns sharing off |
| Daily requests per share | 500 | 10 – 50,000 | That share pauses for the day |
| Active shares | 50 | 0 – 1,000 | No new shares can be created |
| Maximum share lifetime | 90 days | 1 – 365 days | New shares cannot last longer |
| Circuit breaker threshold | 0, the same as the daily share page budget | 0 – 100,000 | See [Share circuit breaker](#share-circuit-breaker). If it is lower than the daily budget, the budget is used |
| Serve video and file attachments on share pages | On | On / off | When off, share pages show only text and images |

### Attachment limits

Once attachments are enabled, these are under Settings · Attachment storage.

| Setting | Default | Range | Once reached |
|---|---|---|---|
| Attachment storage limit | 5 GB | 100 MB – 1 TB | No more uploads |
| Maximum attachment size | 2 GB | 1 MB – 5 GB | That file cannot be uploaded |
| Allow video uploads | On | On / off | When off, videos cannot be uploaded. Existing ones stay |

> R2 charges for anything beyond its free 10 GB. Scheduled backups count towards the total too, so think twice before you raise the limit above 10 GB.

### See how much you have used

Settings · Usage shows today's usage, the database size and the last 30 days.

- The instance keeps count itself. Figures can lag by about a minute, and real usage can go slightly over a budget.
- **It counts only this instance.** The free allowance is shared by your whole Cloudflare account. If the account has other Workers or D1 databases, lower the daily budgets here.

## Caps set at deploy time

Anyone who can sign in and verify again can change the limits in Settings. To stop them from going too high, set caps in your deploy config:

```jsonc
{
    "vars": {
        "LIMIT_MAX_STORAGE_BYTES": "10200547328",
        "LIMIT_MAX_DAILY_REQUESTS": "90000",
        "LIMIT_MAX_DAILY_ROWS_WRITTEN": "90000"
    }
}
```

| Variable | What it caps |
|---|---|
| `LIMIT_MAX_STORAGE_BYTES` | Attachment storage limit, in bytes |
| `LIMIT_MAX_DAILY_REQUESTS` | Daily request budget |
| `LIMIT_MAX_DAILY_ROWS_WRITTEN` | Daily rows written budget |

The [deploy config](deploy.md) is a file of your own, such as `deploy/production.jsonc`. Deploy again after editing it, with the same options you normally use:

```bash
yarn deploy --config deploy/production.jsonc
```

After that, daily budgets already set higher are treated as the cap. The attachment storage limit is not lowered for you; if it is above the cap, lower it in Settings.

### Request rate limits

The instance has two built-in rate limits per IP. They are not in Settings:

| Name | Default | What it covers |
|---|---|---|
| `RL_AUTH` | 5 per minute | Signing in, claiming, resetting the master password, and entering a share's password |
| `RL_SHARE` | 60 per minute | Opening the content of share pages |

To change one, add it to the deploy config and deploy again. `period` is in seconds and can only be 10 or 60:

```jsonc
{
    "ratelimits": [{ "name": "RL_AUTH", "simple": { "limit": 5, "period": 60 } }]
}
```

Cloudflare counts approximately, so a few extra requests may get through.

## WAF rate limiting

This blocks floods of requests from one IP at Cloudflare's edge. Blocked requests do not count against your Worker. The free plan allows one such rule.

**Before you start**: your instance needs a [custom domain](custom-domain.md) and `"workers_dev": false` in the deploy config. The rule does not cover the `workers.dev` address, so leaving it on lets people go around the rule. Turning it off only in the dashboard is not enough, because the next deploy turns it back on.

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/), select your domain and go to **Security** → **Security rules**. In some versions it is **Security** → **WAF** → **Rate limiting rules**.
2. Select **Create rule** → **Rate limiting rules** and give it a name.
3. Fill it in like this:

   | Field | Value |
   |---|---|
   | Field | **URI Path** |
   | Operator | **starts with** |
   | Value | `/api/` |
   | With the same characteristics | **IP** |
   | Requests | `100` |
   | Period | **10 seconds** |
   | Action | **Block** |
   | Duration | **10 seconds** |

4. Select **Deploy**.

- The rule covers the whole domain, including `/api/` on other sites under it.
- You may hit it yourself when opening a note with many images. Wait 10 seconds. If it happens often, raise the number of requests.
- It stops a single source, not requests spread across many IPs. To stop those, use [Cloudflare Access](access-setup.md).

## Share circuit breaker

When share requests reach a threshold, the share API is blocked at Cloudflare's edge. The rest of the day's share requests never reach your instance, and the block lifts by itself the next day. Your own use is not affected. Without it, sharing still works; you just do not have this layer.

**Before you start**: as with WAF rate limiting, you need a custom domain and you **must** turn off the `workers.dev` address. The domain also needs room for one more custom firewall rule; the free plan allows 5.

### Set it up

1. In the Cloudflare dashboard, [create an API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) from scratch:
   - Give it only the **Zone WAF** → **Edit** permission. Do not pick the similar **Firewall Services**; it does not work.
   - Limit it to the one domain your instance uses.
   - If you set an expiration, replace the token before then, or the breaker stops working.
2. Go to **Workers & Pages**, select your Worker → **Settings** → **Variables and Secrets**, add a **Secret** named `CF_API_TOKEN` with this token as its value, and select **Deploy**.
3. On the web, open Settings · Sharing and, under Share circuit breaker, select **Set up the breaker rule**. When you see "Ready: protecting `note.example.com`", you are done.

This adds one rule to your domain, turned off. Your existing rules are not touched.

You normally do not need a Zone ID; the instance looks it up by domain. If that fails, add `CF_ZONE_ID` to `vars` in the deploy config and deploy again. You can find the value on the domain's overview page.

### After it trips

- Share pages show "Today's view limit reached". The block lifts after midnight UTC. If [email notifications](notifications.md) are set up, you get an email.
- To restore sharing sooner, select **Lift now** under Settings · Sharing. It will not trip again that day.
- If it trips too early, raise **Circuit breaker threshold**.

### If something is wrong

| Message in Settings | What to do |
|---|---|
| Not configured | The Worker has no `CF_API_TOKEN`. Check the name for typos |
| An API token is configured, but the blocking rule hasn't been set up (or the instance domain changed) | Select **Set up the breaker rule**. Do this every time you change the address |
| Cloudflare API call failed | Check the token's permission, domain and expiration. After changing the token, set up the rule again |

If the token leaks, someone could change this domain's firewall rules but could not read your notes. Delete it in Cloudflare and create a new one.

## Questions

### It says today's write budget is used up

Raise the daily rows written budget for now under Settings · Limits, or wait until midnight UTC. Importing many notes can cause this; spread a large import over several days.

### It says Cloudflare's daily database quota is used up

That is Cloudflare's own limit. No setting in SecureNote can change it, so you have to wait until midnight UTC. Usually another project in the same account is using the quota; lower this instance's budgets to avoid it next time. In the app, you can still read and edit synced notes, and changes upload later.

### Could I get an unexpected bill

On the free plan, Workers and D1 pause when the allowance runs out; they do not charge you. R2 does charge beyond its free tier, so keep the attachment storage limit below 10 GB (the default is 5 GB). On a paid plan, usage beyond what is included is charged, so set up a usage alert under **Notifications** in the Cloudflare dashboard.
