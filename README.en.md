# SecureNote

[简体中文](README.md) | English

A self-hosted notes app that runs on Cloudflare's free plan. Single user, no sign-up, no teams: all your data stays in your own Cloudflare account.

> Current version: 1.1.0: the web app (with separate interfaces for desktop and mobile browsers) and the Android app (Android 10 or later, download it from the [website](https://securenote.maxsky.cc/#download)). See [docs/releases/v1.1.0.md](docs/releases/v1.1.0.md) for the release notes (in Chinese), [CHANGELOG.md](CHANGELOG.md) for changes and [docs/18-roadmap.md](docs/18-roadmap.md) for what comes next.
>
> The design documents under `docs/` are written in Chinese for now.

## What it is

- Personal notes: rich-text and Markdown notes (with math and diagrams), folders, search, and share links that expire. With R2 enabled you can also attach images, videos and files, and back up to an R2 bucket on a schedule.
- **Private notebook**: opened with a second password or a passkey. Its contents are encrypted in the browser; Cloudflare only ever stores ciphertext.
- **Authenticator** (app only): a syncing two-factor code generator, unlocked with the phone and end-to-end encrypted; the server cannot even see account names or groups.
- Uses only resources from Cloudflare's free plan: Workers, D1, and optionally R2 (for images, videos and files).
- Clients: the web app (Nuxt 4, desktop and mobile interfaces, Chinese and English) and the Android app (Flutter). A desktop app is in development; the iOS app is on hold.

The design documents are in [docs/](docs/README.md); start with [docs/19-decisions.md](docs/19-decisions.md).

## Before you use it

- **Your Cloudflare account is the root of trust**: anyone who can sign in to it can reset the master password and read your regular notes. Only the private notebook and the authenticator are end-to-end encrypted.
- **Backups**: scheduled backups live in the same Cloudflare account as the data, so they do not protect you if the account itself is lost. For an off-site copy, export from the app by hand.
- **Limits**: the in-app limits protect the database and storage, not the daily request count, because rejecting a request still runs the Worker. To protect the request count, use Cloudflare Access, WAF rules or the share circuit breaker; the last two only work on a custom domain.
- **Android app**: needs a 64-bit (arm64) phone with Android 10 or later. With a system WebView older than 126, note bodies cannot be edited. Passkeys are not available in the app: you sign in with the master password and open the private notebook with its second password, the recovery key or a fingerprint.
- **App packages**: the one on the website is signed by the maintainer. You can also build `apps/mobile` yourself and sign it with your own key. Packages with different signatures cannot be installed over each other: to switch, uninstall first, and changes not yet synced from the phone are lost.
- **Authenticator**: app only, unlocked with the phone, no password. If every phone and the recovery key are lost, the codes are gone for good. The recovery key is as good as the whole authenticator: keep it like the backup codes a website gives you.
- **Rooted phones and modified apps**: on a rooted phone, or one with injected code, the authenticator's protections no longer hold. The app warns when it detects this, but detection can be bypassed, so no warning does not mean safe. Security claims only cover packages built from this repository and signed with the maintainer's key, not modified forks.
- **Leftovers in memory**: seeds and keys live only in locked memory managed by the native library and are wiped after use. Issuers, account names and codes that were shown on screen stay in memory for a while and cannot be fully wiped (docs/05-threat-model.md section 8.5, in Chinese).
- **Sync before removing the screen lock**: on Android 14 and earlier, removing the screen lock while the phone is locked makes the system delete the key that protects the local data, and changes not yet synced are lost.

The threat model and the other accepted limitations are in [docs/05-threat-model.md](docs/05-threat-model.md) (in Chinese).

## Repository layout

| Path | Contents |
|---|---|
| `apps/server` | The API (Hono, running on Workers) |
| `apps/web` | The web app (Nuxt 4, fully static, served by the same Worker as the API) |
| `apps/site` | The project website (Nuxt 4, fully static, deployed as its own Worker). Not needed for your own instance |
| `apps/mobile` | The Android app (Flutter). The maintainer signs the package and publishes it on the website; not needed for your own instance |
| `packages/api-contract` | The API contract (an OpenAPI document). The web and app API clients are generated from it |
| `packages/crypto` | Client-side key derivation and encryption |
| `packages/editor` | The editor: rich text (Tiptap), Markdown source (CodeMirror), a read-only renderer, math and diagrams, Markdown conversion. No toolbar, no UI library |
| `packages/shared` | Data shared across the project: test vectors read by the tests of both clients, and the logo |
| `docs` | Design documents |
| `wrangler.jsonc` | The Worker configuration. It belongs to the project; don't edit it for your own deployment |
| `deploy` | Your own deploy config goes here and is layered on top of `wrangler.jsonc` at deploy time. Upstream only ships `example.jsonc` |

## Local development

You need Node 24 or later and Yarn 4 (enabled through Corepack). Node 25 and later no longer bundle Corepack, so install it with npm first:

```bash
npm install --global corepack@latest   # not needed on Node 24, which bundles it
corepack enable
yarn install

# Local secrets: copy the example file and fill in your own random values
cp .dev.vars.example .dev.vars

# Build the web app, apply the local database migrations, start
yarn build:web
yarn wrangler d1 migrations apply DB --local
yarn dev
```

Open the address shown in the terminal. The first visit takes you to the claim page; claim the instance with the `SETUP_TOKEN` from `.dev.vars`.

Common commands:

| Command | What it does |
|---|---|
| `yarn test` | Runs the tests of the server, the web app, the packages and the scripts. Server tests run in the real Workers runtime. The Android app's tests run separately with `flutter test` ([docs/17-testing.md](docs/17-testing.md) §9) |
| `yarn typecheck` | Type checking |
| `yarn lint` | Lints the web app and the project website, including boundary rules such as "desktop UI doesn't import Vant, mobile UI doesn't import Naive UI" |
| `yarn build:web` | Builds the web app into `apps/web/.output/public` (not called `build`: when Cloudflare connects to a repository it fills a `build` script in as the build command, but deploying needs `yarn deploy`; see [docs/16-deployment.md](docs/16-deployment.md) §2) |
| `yarn dev` | Runs locally (`wrangler dev`) with a simulated R2, so attachments and scheduled backups work; `yarn dev --no-r2` shows an instance without attachments; `yarn dev --config <deploy config>` layers your deploy config on top |
| `yarn e2e` | End-to-end tests: starts a real Worker locally and walks through claiming and signing in with a browser. Needs `.dev.vars` |
| `yarn format` | Formats code with `.editorconfig` and Prettier |
| `yarn contract:export` | Re-exports the API contract after changing the API |
| `yarn contract:check` | Checks that the API contract matches the code |
| `yarn db:generate` | Generates a new migration after changing the schema |
| `yarn docs:lint` | Checks the docs for Markdown that would render wrong |

## Deploying

Step-by-step guides are in [Help](https://securenote.maxsky.cc/help/) on the website: deploying and claiming, attachments, custom domains, security settings, upgrades and rollback, backup and restore, a forgotten master password, deleting an instance, and how to use each feature. Design and operations details are in [docs/16-deployment.md](docs/16-deployment.md).

### Before you start

- A Cloudflare account with two-factor authentication turned on. The free plan is enough.
- For attachments (images, videos, files), R2 must be enabled on the account. That requires a payment method, but the first 10 GB are free. Without R2 everything else still works.

### Ways to deploy

**One click**: you need a GitHub or GitLab account.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/maxsky/SecureNote/tree/release)

After opening the button, change these before you select "Deploy":

| Setting | Change it to |
|---|---|
| Database location hint | The region closest to you. The default, Automatic, may be far away, and the region can't be changed later |
| `INSTANCE_SECRET`, `SETUP_TOKEN` | They are filled with example text. Replace both with random values, see the table below |
| Enable Preview builds | Off: previews would share the database with your real instance |
| The variable under Advanced settings, for attachments | Name `SECURENOTE_R2_LOCATION`, value a region such as `apac`. R2 must be enabled on the account first |

Before your first upgrade you add one file to the repository, see [Upgrades and rollback](https://securenote.maxsky.cc/help/upgrade/).

**Connect a fork (easiest to upgrade)**: fork this repository, then in the Cloudflare dashboard go to Workers & Pages → Create → Import a repository and pick it. **Leave the build command empty and set the deploy command to `yarn deploy`**, and add the build variables below under the advanced settings. After that, every push deploys automatically.

**Command line**:

```bash
yarn install
yarn wrangler login
yarn deploy --r2-location apac      # without attachments: yarn deploy --no-r2
```

The database is created on the first deploy and migrations run automatically. After deploying, add the secrets (with the button you have already entered them), then open the instance and claim it with `SETUP_TOKEN` to set your master password.

### What to configure

**Secrets** (Worker → Settings → Variables and Secrets, type "Secret"; or `yarn wrangler secret put <name>`):

| Name | Required | Notes |
|---|---|---|
| `INSTANCE_SECRET` | Yes | A random value of at least 32 characters (`openssl rand -base64 48`). Server keys are derived from it; don't change it casually |
| `SETUP_TOKEN` | To claim | A random value of at least 24 characters (`openssl rand -base64 24`), entered when claiming. Delete it afterwards |
| `RESET_TOKEN` | No | Add it temporarily if you forget the master password, reset at `/recover`, then delete it |
| `CF_API_TOKEN` | No | API token for the share circuit breaker (Zone WAF edit). Needs a custom domain |

**Build variables** (Worker → Settings → Build → Variables and secrets). On the command line, use the matching flag or an environment variable of the same name:

| Build variable | Flag | Notes |
|---|---|---|
| `SECURENOTE_R2_LOCATION` | `--r2-location <region>` | Region of the attachment bucket. **Required for attachments**: the bucket is named `securenote-files-<region>` and is created in that region if missing. Setting it turns attachments on |
| `SECURENOTE_D1_LOCATION` | `--d1-location <region>` | Region of the database, optional. Only used when the database is first created; without it Cloudflare places the database near whoever deploys (the Workers Builds machine) |
| `SECURENOTE_R2` | `--no-r2` | Set to `false` to deploy without attachments |
| `SECURENOTE_CONFIG` | `--config <file>` | Path to your own deploy config, see below |

Regions: `apac` (Asia-Pacific), `oc` (Oceania), `weur` (Western Europe), `eeur` (Eastern Europe), `wnam` (Western North America), `enam` (Eastern North America). Pick the one closest to you. A bucket's region can't be changed later (a deleted and recreated bucket of the same name keeps its original region), which is why it's required; a database in the wrong region can be deleted and deployed again.

**Deploy config**: the Worker name, database name, custom domain, email notifications, caps on limits, API rate limits and so on go in your own file under `deploy/` (copy `deploy/example.jsonc`). It is layered on top of `wrangler.jsonc` at deploy time. **Don't edit `wrangler.jsonc`**, so that new upstream versions merge cleanly. Details are in [docs/16-deployment.md](docs/16-deployment.md) §2.3.

| To change | Put in your deploy config |
|---|---|
| Worker name | `"name": "my-notes"` |
| Database name | `"d1_databases": [{ "binding": "DB", "database_name": "my-notes" }]` |
| Custom domain | `"routes": [{ "pattern": "notes.example.com", "custom_domain": true }]`, plus `"workers_dev": false` |
| Email notifications | A `send_email` binding, plus `NOTIFY_FROM` and `NOTIFY_TO` under `vars` ([Email notifications](https://securenote.maxsky.cc/help/notifications/)) |
| Caps on limits | `LIMIT_MAX_STORAGE_BYTES`, `LIMIT_MAX_DAILY_REQUESTS`, `LIMIT_MAX_DAILY_ROWS_WRITTEN` under `vars` |

Secrets can't go in the deploy config; a deploy that contains them is refused.

### Upgrading

Use the bundled GitHub Actions workflow "Sync upstream release". It only merges tagged upstream releases; see [Upgrades and rollback](https://securenote.maxsky.cc/help/upgrade/). What changed in each version is in [CHANGELOG.md](CHANGELOG.md).

## License

Copyright (C) 2026 Max Sky

SecureNote is free software, released under the [GNU Affero General Public License](LICENSE) version 3 or (at your option) any later version (`AGPL-3.0-or-later`). You may use, modify and redistribute it; it comes with no warranty.

The difference between the AGPL and the GPL is network use: if you modify SecureNote and let others use it (even just open a share page), you must make the modified source code available to those users. Settings · About and the bottom of every share page link to the source code, using the `repository` field of the root `package.json`; when you deploy a modified version, point it at your repository. All third-party libraries use licenses compatible with the AGPL (MIT, ISC, Apache-2.0, BSD and so on).
