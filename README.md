# SecureNote

简体中文 | [English](README.en.md)

跑在 Cloudflare 免费计划上的自部署笔记系统。单用户、无注册、无团队，数据都在你自己的 Cloudflare 账号里。

> 当前版本 1.1.1：Web 版（桌面和手机浏览器各有一套界面）和 Android App（需要 Android 10 起，在[官网](https://securenote.maxsky.cc/zh/#download)下载）。发布说明见 [docs/releases/v1.1.1.md](docs/releases/v1.1.1.md)，改了什么见 [CHANGELOG.md](CHANGELOG.md)，之后的计划见 [docs/18-roadmap.md](docs/18-roadmap.md)。

## 是什么

- 类似有道云笔记的个人笔记：富文本笔记和 Markdown 笔记两种类型（含公式和图表），文件夹，搜索，带有效期的分享链接。开通了 R2 的话可以放图片、视频、文件，并定期备份到存储桶。
- **私密笔记本**：需要二级密码或 Passkey 才能进入，内容在浏览器里加密，Cloudflare 上只有密文。
- **验证码器**（只在 App 里）：可同步的两步验证码器，靠手机解锁，端到端加密，服务端连账号名和分组都看不到。
- 只用 Cloudflare 免费计划内的资源：Workers、D1，以及可选的 R2（放图片、视频、文件）。
- 客户端：Web（Nuxt 4，桌面和移动两套界面，中文和英文）；Android App（Flutter）。桌面版在开发中，iOS 版暂缓。

设计文档在 [docs/](docs/README.md)，建议从 [docs/19-decisions.md](docs/19-decisions.md) 看起。

## 使用须知

- **Cloudflare 账号是信任根**：能登录这个账号的人可以重置主密码、直接读到普通笔记。只有私密笔记本和验证码器是端到端加密的。
- **备份**：定期备份和原数据在同一个 Cloudflare 账号里，防不了账号本身出问题；异地备份要在应用里手动导出。
- **限额**：应用内的限额保得住数据库和存储，保不住每天的请求数，因为拒绝请求本身也要运行一次 Worker。要保请求数，用 Cloudflare Access、WAF 规则或分享熔断；后两者只作用于自定义域名。
- **Android App**：需要 Android 10 起的 64 位（arm64）手机，系统 WebView 低于 126 时不能编辑正文。App 里不能用 Passkey：登录用主密码，私密笔记本用二级密码、恢复密钥或指纹。
- **App 的安装包**：官网上的由维护者签名。也可以从 `apps/mobile` 自己构建、用自己的密钥签名。签名不同的安装包不能互相覆盖安装，换的时候要先卸载，手机上没同步的改动会丢。
- **验证码器**：只在 App 里用，靠手机解锁，没有密码。所有手机都丢了、恢复密钥也丢了，验证码就永久找不回。恢复密钥等于整个验证码器，要像网站给的备用恢复码一样保管。
- **root 和改过的 App**：手机被 root 或被注入代码时，验证码器的保护都会失效。App 检测到时会提醒，但检测可能被绕过，没提醒不代表安全。安全上只对按本仓库构建、用维护者的密钥签名的安装包负责，fork 后改过的不在此列。
- **内存里的残留**：种子和密钥只放在原生库管理的锁定内存里，用完清零。屏幕上显示过的发行方、账号名和验证码会在内存里留一阵，清不干净（[05](docs/05-threat-model.md) 第 8.5 节）。
- **去掉手机的锁屏密码之前先同步**：Android 14 及更早的手机，在手机锁着时去掉锁屏密码，系统会删掉保护本地数据的密钥，没同步的改动会丢。

威胁模型和其他接受了的局限见 [docs/05-threat-model.md](docs/05-threat-model.md)。

## 仓库结构

| 路径 | 内容 |
|---|---|
| `apps/server` | 后端接口（Hono，运行在 Workers 上） |
| `apps/web` | Web 前端（Nuxt 4，纯静态，与接口同一个 Worker） |
| `apps/site` | 项目官网（Nuxt 4，纯静态，单独的一个 Worker）。部署自己的实例用不到它 |
| `apps/mobile` | Android App（Flutter）。安装包由维护者签名后放在官网，部署自己的实例用不到它 |
| `packages/api-contract` | 接口契约（OpenAPI 文档）。Web 和 App 的接口客户端都由它生成 |
| `packages/crypto` | 客户端的口令派生与加解密 |
| `packages/editor` | 编辑器：富文本（Tiptap）、Markdown 源码（CodeMirror）、只读渲染器、公式与图表、Markdown 转换。不带工具栏，不依赖界面库 |
| `packages/shared` | 各端共用的数据：两端的测试读同一份的测试向量，以及标志 |
| `docs` | 设计文档 |
| `wrangler.jsonc` | Worker 的配置。属于项目，自己的部署不要改它 |
| `deploy` | 自己的部署配置放这里，部署时叠加在 `wrangler.jsonc` 上。上游只提供 `example.jsonc` |

## 本地开发

需要 Node 24 以上和 Yarn 4（通过 Corepack 启用）。Node 25 起不再自带 Corepack，要先用 npm 装上：

```bash
npm install --global corepack@latest   # Node 24 自带，可以跳过
corepack enable
yarn install

# 本地机密：复制示例文件后填入自己的随机值
cp .dev.vars.example .dev.vars

# 构建前端，应用本地数据库迁移，启动
yarn build:web
yarn wrangler d1 migrations apply DB --local
yarn dev
```

打开终端里显示的地址，第一次访问会进入认领页面，用 `.dev.vars` 里的 `SETUP_TOKEN` 认领。

常用命令：

| 命令 | 作用 |
|---|---|
| `yarn test` | 运行服务端、前端、各个包和脚本的测试。服务端的测试跑在真实的 Workers 运行时里。Android App 的测试用 `flutter test` 另跑（[docs/17-testing.md](docs/17-testing.md) 第 9 节） |
| `yarn typecheck` | 类型检查 |
| `yarn lint` | 前端和官网的代码检查，包括「桌面界面不引用 Vant、移动界面不引用 Naive UI」这类边界规则 |
| `yarn build:web` | 构建前端，产物在 `apps/web/.output/public`（不叫 `build`：Cloudflare 连接仓库时会把 `build` 脚本自动填成构建命令，而部署要用的是 `yarn deploy`，见 [docs/16-deployment.md](docs/16-deployment.md) 第 2 节） |
| `yarn dev` | 本地运行（`wrangler dev`），带一个本地模拟的 R2，附件和定期备份都能用；`yarn dev --no-r2` 看没有启用附件时的样子；`yarn dev --config <部署配置>` 叠加上自己的部署配置 |
| `yarn e2e` | 端到端测试：在本地起真实的 Worker，用浏览器走认领和登录。需要先有 `.dev.vars` |
| `yarn format` | 按 `.editorconfig` 和 Prettier 整理代码格式 |
| `yarn contract:export` | 改了接口之后，重新导出接口契约 |
| `yarn contract:check` | 检查接口契约与代码是否一致 |
| `yarn db:generate` | 改了表结构之后，生成新的迁移 |
| `yarn docs:lint` | 检查文档里会导致渲染失败的 Markdown 写法 |

## 部署

完整的分步说明在官网的[帮助](https://securenote.maxsky.cc/zh/help/)：部署和认领、启用附件、自定义域名、安全设置、升级和回滚、备份和恢复、忘记主密码、删除实例，以及各项功能怎么用。设计和运维细节见 [docs/16-deployment.md](docs/16-deployment.md)。

### 准备

- 一个开启了两步验证的 Cloudflare 账号，免费计划就够。
- 要放图片、视频、文件（附件）的话，账号要开通 R2：需要绑定支付方式，10 GB 以内不扣费。不开通也能用，只是没有附件。

### 部署方式

**一键部署**：需要一个 GitHub 或 GitLab 账号。

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/maxsky/SecureNote/tree/release)

点按钮之后、点「Deploy」之前，这几项要自己改：

| 项目 | 改成 |
|---|---|
| Database location hint | 离你最近的区域。默认的 Automatic 不一定离你近，建好之后改不了 |
| `INSTANCE_SECRET`、`SETUP_TOKEN` | 里面填着示例文字，换成自己生成的随机值，见下表 |
| Enable Preview builds | 关掉：预览会和正式的实例共用数据库 |
| Advanced settings 的变量，要附件时填 | 名字 `SECURENOTE_R2_LOCATION`，值是区域，如 `apac`。账号要先开通 R2 |

以后升级，第一次要在仓库里加一个文件，见[升级和回滚](https://securenote.maxsky.cc/zh/help/upgrade/)。

**连接 fork 的仓库（升级最省事）**：fork 这个仓库，在 Cloudflare 控制台「Workers 和 Pages → 创建 → 导入仓库」选它。**构建命令留空，部署命令填 `yarn deploy`**，在高级设置里加下面的构建变量。之后推送代码就会自动部署。

**命令行**：

```bash
yarn install
yarn wrangler login
yarn deploy --r2-location apac      # 不要附件就换成 yarn deploy --no-r2
```

数据库在第一次部署时创建，迁移自动执行。部署之后添加机密（一键部署时已经填好），再打开实例地址，用 `SETUP_TOKEN` 认领并设置主密码。

### 要设的东西

**机密**（Worker → 设置 → 运行时变量和密钥，类型选「密钥」；或者 `yarn wrangler secret put <名字>`）：

| 名字 | 必填 | 说明 |
|---|---|---|
| `INSTANCE_SECRET` | 是 | 至少 32 个字符的随机值（`openssl rand -base64 48`），用来派生服务端的各种密钥。之后不要随意更换 |
| `SETUP_TOKEN` | 认领时 | 至少 24 个字符的随机值（`openssl rand -base64 24`），认领时输入。认领后删掉 |
| `RESET_TOKEN` | 否 | 忘了主密码时临时加上，打开 `/recover` 重置，用完删掉 |
| `CF_API_TOKEN` | 否 | 分享熔断用的 API 令牌（区域 WAF 编辑），需要自定义域名 |

**构建变量**（Worker → 设置 → 构建 → 变量和机密）。命令行部署时用对应的参数，或者设成同名的环境变量：

| 构建变量 | 命令行参数 | 说明 |
|---|---|---|
| `SECURENOTE_R2_LOCATION` | `--r2-location <区域>` | 附件存储桶的区域。**要附件就必须设**：存储桶叫 `securenote-files-<区域>`，不存在就在那个区域建好。设了它就会带上附件 |
| `SECURENOTE_D1_LOCATION` | `--d1-location <区域>` | 数据库的区域，可选。只在数据库第一次创建时起作用；不设的话 Cloudflare 放在发起部署的地方附近（Workers Builds 的构建机那里） |
| `SECURENOTE_R2` | `--no-r2` | 设成 `false` 就不带附件 |
| `SECURENOTE_CONFIG` | `--config <文件>` | 自己的部署配置的路径，见下 |

区域的值：`apac`（亚太）、`oc`（大洋洲）、`weur`（西欧）、`eeur`（东欧）、`wnam`（北美西部）、`enam`（北美东部）。选离你近的。存储桶的区域建好之后改不了（同名的桶删掉重建还是原来的区域），所以是必填的；数据库建错了可以删掉重新部署。

**部署配置**：Worker 的名字、数据库的名字、自定义域名、邮件通知、限额的封顶、接口限流的阈值等，写在 `deploy/` 下自己的文件里（复制 `deploy/example.jsonc`），部署时叠加在 `wrangler.jsonc` 上。**不要改 `wrangler.jsonc`**：这样上游的新版本能直接合并进来。写法见 [docs/16-deployment.md](docs/16-deployment.md) 第 2.3 节。

| 想改的 | 在部署配置里写 |
|---|---|
| Worker 的名字 | `"name": "my-notes"` |
| 数据库的名字 | `"d1_databases": [{ "binding": "DB", "database_name": "my-notes" }]` |
| 自定义域名 | `"routes": [{ "pattern": "notes.example.com", "custom_domain": true }]`，再加 `"workers_dev": false` |
| 邮件通知 | `send_email` 绑定，加上 `vars` 里的 `NOTIFY_FROM`、`NOTIFY_TO`（[邮件通知](https://securenote.maxsky.cc/zh/help/notifications/)） |
| 限额的封顶 | `vars` 里的 `LIMIT_MAX_STORAGE_BYTES`、`LIMIT_MAX_DAILY_REQUESTS`、`LIMIT_MAX_DAILY_ROWS_WRITTEN` |

机密不能写进部署配置，写了部署会被拒绝。

### 升级

用仓库自带的 GitHub Actions 工作流「Sync upstream release」，它只合并上游打了标签的发布版本，见[升级和回滚](https://securenote.maxsky.cc/zh/help/upgrade/)。每个版本改了什么见 [CHANGELOG.md](CHANGELOG.md)。

## 许可

Copyright (C) 2026 Max Sky

SecureNote 是自由软件，按 [GNU Affero 通用公共许可证](LICENSE)第 3 版或（由你选择）任何更新的版本发布（`AGPL-3.0-or-later`）。可以自由使用、修改和再发布；发布时不附带任何担保。

AGPL 和 GPL 的区别在于网络服务：修改之后部署给别人使用（包括只是让别人打开分享页），要让这些用户能拿到修改后的源代码。设置 · 关于和分享页底部都有源代码的链接，地址取自仓库根目录 `package.json` 的 `repository`；部署修改版时把它改成你的仓库地址即可。用的第三方库都是可以并入 AGPL 项目的协议（MIT、ISC、Apache-2.0、BSD 等）。
