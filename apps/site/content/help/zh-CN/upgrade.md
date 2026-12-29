---
description: 把实例升级到新版本，升级出了问题怎么退回去。
---

# 升级和回滚

## 升级之前

升级不用停机。数据库先更新，新版本后生效。

1. 看看新版本[改了什么](https://github.com/maxsky/SecureNote/blob/master/CHANGELOG.md)。
2. 在「设置 · 导出与导入」里[导出一份](backup.md)。万一升级弄坏了数据，这是最后的退路。

现在的版本在「设置 · 关于」里看。

## 用 GitHub 升级

[部署](deploy.md)时连接了 GitHub 仓库的用这个办法。仓库里自带一个工作流，把最新的发布版本合并进你的仓库，Cloudflare 随后自动部署。

1. 打开你 fork 的仓库的 **Actions** 页面。第一次要先点一下启用工作流。
2. 左边选 **Sync upstream release**，点 **Run workflow**，填好后运行：

   | 项目 | 填什么 |
   |---|---|
   | Use workflow from | 实例部署用的那个分支，通常是 `master` |
   | 上游仓库 / Upstream repository | 默认的 `maxsky/SecureNote`，不用改 |
   | 也接受预发布版本 / Include pre-releases | 默认不勾。勾上后也会升级到测试版 |

3. 等它跑完。已经是最新版本时什么都不做。
4. 到 Cloudflare 控制台这个 Worker 的构建记录里，看部署有没有成功。
5. 开着的网页会提示「有新版本」，保存好内容后点「刷新」。

> 不要用 GitHub 页面上的 **Sync fork** 按钮。它同步的是还没发布的最新代码，可能不稳定。

### 工作流停下来了

遇到下面几种情况，它什么都不会推送，实例不受影响：

| 提示里有 | 原因 | 怎么办 |
|---|---|---|
| `conflicts with changes in this repository` | 你改过的文件，新版本也改了 | [在电脑上合并](#在电脑上升级)。自己的设置写在部署配置里、不改 `wrangler.jsonc`，就不会冲突 |
| `changes files under .github/workflows` | 新版本改了工作流文件，默认的令牌没有权限推送 | 按下面的步骤加一个令牌，再运行一次 |
| `no common history` | 你的仓库不是 fork 出来的 | 在电脑上合并一次 |
| `No release tag found` | 没找到正式版本 | 检查上游仓库的名字；只有测试版可用时，勾上预发布版本 |

加令牌：

1. 在 GitHub 的个人设置里建一个细粒度的个人访问令牌（Fine-grained personal access token），只选这个仓库，给 **Contents** 和 **Workflows** 的读写权限。
2. 在仓库的 **Settings → Secrets and variables → Actions** 里新建机密 `SYNC_TOKEN`，值是这个令牌。

## 在电脑上升级

用命令行部署的，或者工作流合并不了的，在仓库目录里运行：

```bash
git remote add upstream https://github.com/maxsky/SecureNote.git   # 只需要一次
git fetch upstream --tags
git merge v1.1.0              # 换成要升级到的版本
yarn install
yarn deploy --r2-location apac
```

- 合并时有冲突，先解决、提交，再往下做。没有共同历史的仓库，合并那一行加上 `--allow-unrelated-histories`，要解决的冲突可能比较多。
- `yarn deploy` 的参数和第一次部署时一样：带附件的加 `--r2-location <区域>`，有部署配置的加 `--config <文件>`。
- 连接了 GitHub 仓库的，把最后一行换成 `git push`，由 Cloudflare 部署。

## 带附件的实例

每次部署都要指定存储桶的区域：连接 GitHub 仓库的用构建变量 `SECURENOTE_R2_LOCATION`，命令行的用 `--r2-location`。没指定时部署会中止，线上的实例不变。在部署配置里自己写了 `r2_buckets` 的不用指定。

**从 1.0.0-rc.1 升级的**：那一版的存储桶叫 `securenote-files`，现在默认叫 `securenote-files-<区域>`。直接按区域部署会换到新桶，旧桶里的附件和备份在实例里就看不到了，文件还在。升级之前在[部署配置](deploy.md)里写上旧桶：

```jsonc
"r2_buckets": [{ "binding": "FILES", "bucket_name": "securenote-files" }]
```

那一版设过的构建变量 `SECURENOTE_R2=true` 不再够用：写了上面这一项就照它来，没写就要再加 `SECURENOTE_R2_LOCATION`。

## 回滚

先看数据有没有坏：

| 情况 | 做法 |
|---|---|
| 新版本有问题，数据是好的 | 只退回旧版本的程序 |
| 数据被弄坏了 | 先恢复数据库，再退回旧版本的程序 |

### 退回旧版本的程序

在 Cloudflare 控制台打开这个 Worker → **部署**（Deployments），在上一个版本的菜单里选「回滚」（Rollback）。

也可以运行 `yarn wrangler rollback`。部署配置里改过 Worker 名字的，加上 `--name <Worker 名>`。

旧程序能在更新过的数据库上继续用，笔记不受影响。最近的 100 个版本一直能退回去，更早的保留 30 天。

> 回滚只是暂时的：下一次推送或同步又会部署新版本。问题修好之前先不要同步；自己还要推送别的改动的，先用 `git revert` 把这次合并撤回。

### 恢复数据库

每次部署在更新数据库之前，都会在部署输出里打印一个书签（bookmark），记着当时的数据库。用 GitHub 部署的，在这个 Worker 的构建记录里找。

拿着它按[备份和恢复](backup.md)里的「把数据库恢复到过去」做。**升级之后的改动都会丢掉。** 免费计划只能恢复到 7 天以内。

## 常见问题

### 升级以后 App 要更新吗

App 提示「这个实例需要更新版本的 App」时才必须更新，见[更新 App](app-update.md)。反过来，App 提示实例的版本太旧，就要升级实例。

### 改过代码再部署有什么要求

SecureNote 按 GNU AGPL 3.0 或更新版本发布。改了代码、又给别人用（包括让别人打开分享页），要让他们能拿到改过的源代码。把仓库根目录 `package.json` 里的 `repository` 改成你自己的公开仓库，「设置 · 关于」和分享页底部的「源代码」链接会跟着变。

原样部署、只加了部署配置的，不用改。
