---
description: 在自己的 Cloudflare 账号里部署一份 SecureNote，再用认领密钥把它变成你的。
---

# 部署和认领

## 要准备什么

- **Cloudflare 账号，开启两步验证。** 能登录这个账号的人可以重置主密码、直接读数据库里的普通笔记。私密笔记本和验证码器在那里只有密文。
- **一种部署方式**：一个 GitHub 或 GitLab 账号，或者一台装了 Node 24 以上的电脑。
- **R2，可选。** 要在笔记里放图片、视频、文件，或者定期备份，就在 Cloudflare 控制台开通它。开通要绑定支付方式，10 GB 以内不扣费。以后再开也行，见[启用附件](attachments.md)。
- **自己的域名，可选。** 要托管在同一个 Cloudflare 账号下，见[自定义域名](custom-domain.md)。

Cloudflare 免费计划就够用。

### 几个名词

| 名词 | 意思 |
|---|---|
| 实例 | 你部署的这一份 SecureNote：一个 Worker、一个 D1 数据库，启用附件时再加一个 R2 存储桶 |
| 认领 | 部署后第一次打开时设置主密码，实例从此属于你 |
| 访问地址 | 认领时用的那个地址。实例只认它，从别的地址打开会被带回来 |
| 部署配置 | 你自己的设置（Worker 的名字、域名等），写在仓库 `deploy/` 目录下的一个文件里。见[部署配置](#部署配置) |

## 第一步：选好区域

数据库和存储桶固定在一个区域里，每次打开、保存笔记都要访问那里。部署之前选一个离你近的：

| 值 | 区域 |
|---|---|
| `apac` | 亚太 |
| `oc` | 大洋洲 |
| `weur` | 西欧 |
| `eeur` | 东欧 |
| `wnam` | 北美西部 |
| `enam` | 北美东部 |

- **存储桶**：要附件就必须指定。它的名字带着区域，例如 `securenote-files-apac`。
- **数据库**：可以不指定。这时 Cloudflare 把它放在发起部署的地方附近，不一定离你近。

> 区域只在创建时起作用，之后改不了，只能[重建再搬数据](#已经在用了想换区域)。

## 第二步：部署

三种方式选一种：

| 方式 | 适合 |
|---|---|
| [一键部署](#一键部署) | 第一次用，最快 |
| [连接 fork 的仓库](#连接-fork-的仓库) | 长期用，升级最省事 |
| [在电脑上用命令行](#在电脑上用命令行) | 没有 GitHub、GitLab 账号，或者习惯用命令行 |

### 一键部署

1. 先生成两个随机值，存进密码管理器：

   ```bash
   openssl rand -base64 48   # INSTANCE_SECRET
   openssl rand -base64 24   # SETUP_TOKEN
   ```

2. 登录 Cloudflare，打开[一键部署页面](https://deploy.workers.cloudflare.com/?url=https://github.com/maxsky/SecureNote/tree/release)。
3. 选好 Git 账号。Cloudflare 会在里面新建一个仓库，建议勾上 **Create private Git repository**。
4. 改这几项，其余不动：

   | 项目 | 改成 |
   |---|---|
   | Database location hint | 第一步选的区域。**不要留在 Automatic** |
   | `INSTANCE_SECRET`、`SETUP_TOKEN` | 清掉里面的示例文字，填刚才生成的值 |
   | Enable Preview builds | 关掉。预览会和正式的实例共用数据库 |

5. 要附件的，展开 **Advanced settings**，变量名填 `SECURENOTE_R2_LOCATION`，值填区域，例如 `apac`。账号要先开通 R2；不要附件就留空，以后也能[再开](attachments.md)。
6. 点 **Deploy**，等几分钟。机密已经填好了，直接到[第四步](#第四步认领)。

> 以后要升级，第一次得在新仓库里加一个文件，见[升级](upgrade.md)。

### 连接 fork 的仓库

以后同步新版本时会自动部署。

1. 把 [SecureNote 的仓库](https://github.com/maxsky/SecureNote) fork 到你的 GitHub 账号下。
2. 在 [Cloudflare 控制台](https://dash.cloudflare.com/)打开 **Workers 和 Pages**（Workers & Pages），点「创建」，选「导入仓库」，再选刚才 fork 的仓库。
3. 填构建设置：

   | 项目 | 填什么 |
   |---|---|
   | 构建命令 | 留空 |
   | 部署命令 | `yarn deploy` |
   | 生产分支 | 仓库的默认分支 `master` |
   | 非生产分支的构建 | 关掉 |

4. 在高级设置里加构建变量：

   | 变量 | 什么时候加 |
   |---|---|
   | `SECURENOTE_R2_LOCATION` | 账号开通了 R2、要附件时加，值是第一步选的区域 |
   | `SECURENOTE_D1_LOCATION` | 想指定数据库的区域时加，值是区域 |

5. 保存，开始第一次部署。它会创建 Worker 和数据库，加了 `SECURENOTE_R2_LOCATION` 的还有存储桶。

> 部署命令不要用默认的 `npx wrangler deploy`：它不建数据库里的表，实例用不了。

没加 `SECURENOTE_R2_LOCATION` 的，部署出来不带附件，不影响别的功能。

### 在电脑上用命令行

需要 Node 24 以上。

```bash
git clone <你的仓库地址> securenote
cd securenote
npm install --global corepack@latest   # Node 24 自带 Corepack，可以跳过
corepack enable
yarn install
yarn wrangler login                    # 在浏览器里授权访问你的 Cloudflare 账号
yarn deploy --r2-location apac         # 区域换成你选的
```

- 不要附件，把最后一行换成 `yarn deploy --no-r2`。
- 要指定数据库的区域，加上 `--d1-location <区域>`。
- 账号开通了 R2、又没写这两个参数时，部署会中止并提示。没开通 R2 的，部署出来不带附件。
- 每次部署都要带 `--r2-location`。嫌麻烦可以把环境变量 `SECURENOTE_R2_LOCATION` 设成这个区域。

## 第三步：添加两个机密

一键部署的已经填过，跳过这一步。

| 名字 | 要求 | 生成的命令 |
|---|---|---|
| `INSTANCE_SECRET` | 至少 32 个字符的随机值 | `openssl rand -base64 48` |
| `SETUP_TOKEN` | 至少 24 个字符的随机值，认领时要输入 | `openssl rand -base64 24` |

两个值都先存进密码管理器，保存后在控制台里就看不到了。

- **在控制台里加**：打开这个 Worker → **设置**（Settings）→ **运行时变量和密钥**（Variables and Secrets）→ **添加变量**，类型选「密钥」（Secret），加完点「部署」让它生效。
- **用命令行加**：依次运行下面两条，粘贴各自的值。部署配置里改过 Worker 名字的，加上 `--name <Worker 名>`。

  ```bash
  yarn wrangler secret put INSTANCE_SECRET
  yarn wrangler secret put SETUP_TOKEN
  ```

> `INSTANCE_SECRET` 设好以后不要换。换了主密码就登录不了，见[下面的说明](#instance_secret-能换吗)。

## 第四步：认领

1. **用打算长期使用的地址打开实例。** 默认地址是 `<Worker 名>.<你的子域>.workers.dev`，在 Worker 的「域」标签里能看到，旧版控制台在「设置 → 域和路由」。想用自己的域名，先[绑好域名](custom-domain.md)，再用它打开。认领之后换地址，已经添加的 Passkey 都要重新加。
2. 页面自动进入「认领实例」。选好语言，在「认领密钥」里填 `SETUP_TOKEN` 的值，设置主密码（至少 8 个字符），点「认领并进入」。
3. 回到 Cloudflare 控制台，在「运行时变量和密钥」里**删除 `SETUP_TOKEN`**，或者运行 `yarn wrangler secret delete SETUP_TOKEN`。认领完成时会提醒一次，之后不再提醒。

> 主密码不会发给服务器，也找不回来，请存进密码管理器。忘了只能[重置](forgot-password.md)。

## 认领之后

- 在「设置 · 安全 · Passkey」里添加一个 Passkey，之后不输主密码也能登录。
- 在「设置 · 限额」里看一眼默认值。同一个 Cloudflare 账号里还有别的 Worker 时，免费额度是共用的，把每日预算调低，见[限额](limits.md)。
- 启用了附件的，在「设置 · 备份」里确认「定期备份」开着，另外每隔一段时间手动导出一份存到别处，见[备份和恢复](backup.md)。
- 在手机上用：[安装 App](install-app.md)。
- 想再加一道门：[Cloudflare Access](access-setup.md)。

## 部署配置

要改 Worker 的名字、数据库的名字、域名这些，写在自己的部署配置里。**不要改仓库根目录的 `wrangler.jsonc`**，它跟着新版本变，改了升级时会冲突。

1. 把 `deploy/example.jsonc` 复制一份，例如 `deploy/production.jsonc`。里面每一项都有注释。
2. 只写要改的几项，其余沿用默认：

   ```jsonc
   {
       "name": "my-notes",
       "d1_databases": [{ "binding": "DB", "database_name": "my-notes" }],
       "routes": [{ "pattern": "note.example.com", "custom_domain": true }],
       "workers_dev": false
   }
   ```

3. 让部署用上它：
   - 连接 GitHub 仓库的：把文件提交进仓库，在 Worker 的「设置 → 构建 → 变量和机密」里加构建变量 `SECURENOTE_CONFIG`，值是 `deploy/production.jsonc`，再触发一次部署。
   - 命令行的：每次部署加上 `--config deploy/production.jsonc`。

写法和 Wrangler 的配置文件一样。普通的值直接覆盖；绑定（如 `d1_databases`）按 `binding` 的名字对应，只改写了的字段；`routes` 这样的列表整个换掉；写成 `null` 是删掉这一项。

> `INSTANCE_SECRET` 这类机密不能写进去，写了部署会被拒绝。仓库是公开的话，里面的域名和邮箱地址所有人都看得到。

已经部署过再改名字要小心：改 `name` 会多出一个新的 Worker，改 `database_name` 会换到一个空的数据库，原来的都还在，但新的实例要重新认领。

## 常见问题

### 认领时提示机密未配置

提示是「INSTANCE_SECRET 或 SETUP_TOKEN 没有设置、太短，或者还是示例里的占位文字」。检查两个机密是不是都加了、长度够不够、是不是还留着一键部署页面上的示例文字（`replace-with` 开头）、有没有加到「构建」的变量里去：它们要加在 Worker 的「运行时变量和密钥」里。没加好之前谁也认领不了。

### 一键部署页面提示 Failed to get repository contents

Cloudflare 暂时读不到 GitHub 上的仓库，多半是你这个网络匿名访问 GitHub 的次数用完了。过一小时再打开，或者换个网络。

### 部署中止了

看部署输出（用 GitHub 部署的看构建记录）最后几行：

| 提示里有 | 原因和做法 |
|---|---|
| `choose the region of its bucket` | 要带附件，但没指定存储桶的区域。加上区域，不要附件就用 `--no-r2` |
| `R2 is not enabled on this account` | 指定了存储桶的区域，但账号没开通 R2。开通后再部署，或者去掉区域 |
| `The live version has an R2 binding` | 线上的实例带着附件，这次部署会把它去掉。见[启用附件](attachments.md) |
| `Secrets must not be in a config file` | 部署配置里写了机密，删掉它，改到「运行时变量和密钥」里加 |
| `the database migration failed` | 数据库升级没成功，Worker 没有更新。看它上面的报错 |

### INSTANCE_SECRET 能换吗

不要换。换了以后：

- 主密码登录不了，只能[重置主密码](forgot-password.md)；
- 二级密码和恢复密钥都解不开私密笔记本，**里面的内容可能再也读不出来**；
- 带访问密码的分享打不开，要撤销后重建；
- 在设置里填的 R2 访问密钥解不开，要重新填。

误换了，改回原来的值就全部恢复，所以要把它存好。怀疑它泄露了，先修改主密码和二级密码，撤销并重建现有的分享。要彻底换掉，部署一个新实例，把数据[导出再导入](backup.md)。

### 已经在用了，想换区域

**还没认领的**，没有数据要搬，最省事的是重新部署一份：把刚建的 Worker、数据库和存储桶删掉，一键部署的连同新建的仓库一起删，再从[第二步](#第二步部署)做一遍。存储桶选了别的区域就是另一个名字，旧的删不删都行。

**已经认领的**，照下面做。数据库删掉后，用同一个名字、新的区域重建就行。存储桶不一样：同名的桶删掉再建，仍然在原来的区域，所以换区域就是换一个新桶。两样最好一起换：只换存储桶的话，导入会让每篇笔记多出一份。实例里还没有附件时，只换存储桶不用搬数据，改好区域重新部署就行。

1. 让各设备同步完，然后导出：「设置 · 导出与导入」里勾上「包含附件的文件」，先解锁私密笔记本，再选「加密导出」。用了验证码器的，在 App 里另外导出一份加密备份，它不在这个包里。
2. 打开导出的包，确认内容都在。**下一步会永久删除数据库。**
3. 删掉数据库，Worker 留着：`yarn wrangler d1 delete <数据库名>`，或者在控制台的 D1 页面里删。
4. 设好新的区域：连接 GitHub 仓库的改构建变量，命令行的改参数。一键部署的，先在仓库的 `wrangler.jsonc` 里删掉 `"database_id"` 那一项，它指着已经删掉的数据库。然后重新部署。换了存储桶时会警告旧桶里的附件看不到了，这是正常的。
5. 新的数据库是空的。重新加上 `SETUP_TOKEN`，认领，再删掉它。
6. 包里有私密笔记本的，先创建一个新的私密笔记本并解锁，再[导入](backup.md)第 1 步的包。
7. 重新添加 Passkey。App 里移除这个实例，再重新添加；验证码器从第 1 步的加密备份导入。
8. 确认附件都在之后，清空并删掉旧的存储桶，做法见[删除实例](delete.md)。
