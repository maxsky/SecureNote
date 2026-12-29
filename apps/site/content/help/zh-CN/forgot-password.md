---
description: 忘记主密码、二级密码，访问地址改错，人机验证配错，被 Cloudflare Access 挡住时怎么进去。
---

# 忘记密码和进不去

## 先找到对应的情况

| 情况 | 看哪里 |
|---|---|
| 忘了主密码 | [忘记主密码](#忘记主密码) |
| 提示失败次数过多，或今日的密码登录已暂停 | [登录被锁定或暂停](#登录被锁定或暂停) |
| 改了访问地址后打不开 | [访问地址改错了](#访问地址改错了) |
| 人机验证通不过或加载不出来 | [人机验证配错了](#人机验证配错了) |
| 先出现 Cloudflare Access 的页面，过不去 | [被 Access 挡住](#被-access-挡住) |
| 忘了私密笔记本的二级密码 | [忘记二级密码](#忘记二级密码) |

大多要登录实例所在的 Cloudflare 账号。能登录这个账号的人，就被当作实例的主人。

## 忘记主密码

主密码不能找回，只能重置。普通笔记和私密笔记本的内容都不会丢。

重置之后：

- 所有设备都会被登出，包括手机 App。
- 所有 Passkey 都会被删除，要重新添加。
- 私密笔记本不受影响，仍然用原来的二级密码或恢复密钥打开。

> App 里还没上传的改动，被登出后只在手机上保留 7 天。重置后尽快在 App 里用新密码登录，它会自动上传。

### 第一步：添加 RESET_TOKEN

1. 准备一个至少 24 个字符的随机值，比如用密码管理器生成，或者运行 `openssl rand -base64 24`。
2. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/)，进入 **计算**（Compute）→ **Workers 和 Pages**（Workers & Pages），点开你的 Worker。
3. 切到 **设置**（Settings），在 **运行时变量和密钥**（Variables and Secrets）里点 **添加变量**。不要加到下面「构建」一段的「变量和机密」里。
4. 类型选 **密钥**（Secret），名字填 `RESET_TOKEN`，值填刚才准备的那个，点 **部署**（Deploy）。

用命令行部署的，也可以在仓库目录里运行下面的命令，再粘贴这个值。Worker 改过名字的，加上 `--name <Worker 名>`：

```bash
yarn wrangler secret put RESET_TOKEN
```

### 第二步：设置新的主密码

1. 在浏览器里打开实例的登录页，点「忘记主密码？」。App 里没有这个入口。
2. 填入「重置密钥」，也就是 `RESET_TOKEN` 的值，再输入两遍新主密码。
3. 点「重置主密码」。开着人机验证的，要先通过验证。

### 第三步：收尾

1. 用新的主密码登录。
2. 回到 Cloudflare 的 **运行时变量和密钥**，**删除 `RESET_TOKEN`**。
3. 到「设置 · 安全 · Passkey」重新添加 Passkey。
4. 在 App 里用新密码登录。

### 重置时的提示

| 提示 | 做法 |
|---|---|
| RESET_TOKEN 未配置或不足 24 个字符 | 检查名字和长度，添加后要点 Deploy 才生效 |
| 重置密钥不正确。 | 输入的和 Cloudflare 里设置的不一致，前后不要多空格 |
| RESET_TOKEN 已用过 | 同一个值只能用一次，换一个新的随机值 |
| 操作太频繁，请一分钟后再试。 | 等一分钟 |

### 主密码没记错，却提示不正确

如果最近改过 Worker 的机密 `INSTANCE_SECRET`，主密码和二级密码都会校验不过。把它改回原来的值就能恢复，不用重置。

原来的值找不到时，可以重置主密码，但二级密码和恢复密钥都打不开私密笔记本了，只有能解锁的 Passkey 还行，而重置会删掉所有 Passkey。**所以重置之前，先用 Passkey 登录并打开私密笔记本，把内容导出。** 更多说明见[部署和认领](deploy.md)。

## 登录被锁定或暂停

| 提示 | 含义 | 做法 |
|---|---|---|
| 失败次数过多 | 连续输错 5 次以上 | 等提示里的时间，最长 1 小时 |
| 今日的密码登录已暂停 | 当天登录失败太多，通常是有人在恶意尝试 | 等到 UTC 零点（北京时间早上 8 点） |

两种情况都能用 Passkey 登录，已经登录的设备也不受影响。规则见[主密码和登录](sign-in.md)。

用 `RESET_TOKEN` 重置主密码会清掉第一种锁定，但不能解除第二种。

## 直接改数据库的方法

有些情况下已经进不去设置页，要直接在数据库里改。两个办法任选：

**在 Cloudflare 控制台**：打开 **存储和数据库** → **D1 SQLite 数据库**（D1 SQL database），点开实例的数据库（默认叫 `securenote`），切到 **控制台**（Console），粘贴语句并执行。

**用命令行**：在仓库目录里运行，把引号里换成要执行的语句。数据库改过名字的，用改过的名字：

```bash
yarn wrangler d1 execute securenote --remote --command "要执行的语句"
```

改完等半分钟左右生效。

> 只执行这里给出的语句，原样照抄。改错数据库可能丢失笔记，不放心就先[备份](backup.md)。

## 访问地址改错了

在「设置 · 访问地址」里填了一个没有绑定到这个 Worker 的域名，之后从任何地址打开，都会被带到那个打不开的地址。

**域名是你的，只是忘了绑**：到 Cloudflare 把它[绑定到这个 Worker](custom-domain.md)，就能打开了。

**域名填错了**：把访问地址改回能打开的那个。换成你自己的地址，要带 `https://`，末尾不带斜杠：

```sql
UPDATE instance SET canonical_origin = 'https://note.example.com' WHERE id = 1
```

如果已经关掉了 `workers.dev` 地址，要改回它，得先在部署配置里把 `workers_dev` 设回 `true` 并重新部署。

改地址时 Passkey 已经全部删除，改回来也不会恢复。用主密码登录，再重新添加。开着人机验证的，小组件里也要有这个域名。

## 人机验证配错了

常见原因是换了访问地址，却没在 Turnstile 的小组件里加上新域名，或者在 Cloudflare 换过机密、删了小组件。按顺序试：

1. 有 Passkey 的，用 Passkey 登录，它不需要人机验证。然后到「设置 · 安全 · 人机验证」换一套密钥或关闭。
2. 只是缺了域名的，在 Cloudflare 的 **Turnstile** 里给小组件加上，再刷新登录页。
3. 都不行，在数据库里关掉人机验证：

   ```sql
   UPDATE instance SET settings = json_remove(settings, '$.turnstile') WHERE id = 1
   ```

进去以后可以重新[开启人机验证](human-check.md)。

## 被 Access 挡住

收不到验证码，或者提示没有权限时，多半是策略里的邮箱写错了。

1. 登录 Cloudflare 控制台，进入 **Zero Trust** → **访问控制**（Access controls）→ **应用程序**（Applications）。
2. 打开保护实例的应用，检查「允许」策略里的邮箱，改成你能收信的那个。
3. 还是进不去，暂时关掉 Access：在 **Workers 和 Pages** 里点开你的 Worker，在 **安全性** 标签里点 **管理 Worker 策略** → **移除 Worker 专属的 Access**。用自定义域名单独保护的，在 **应用程序** 里删掉那个应用。

关掉期间登录页对所有人公开，修好后记得[重新打开](access-setup.md)。

App 连不上时，看 [Cloudflare Access 服务令牌](access.md)里的检查清单。

## 忘记二级密码

用恢复密钥打开，再设一个新的：

1. 在私密笔记本的解锁界面点「忘记二级密码？用恢复密钥解锁」。
2. 输入创建私密笔记本时保存的恢复密钥，共 11 组。
3. 解锁后会问「设置新的二级密码？」，点「去设置」。
4. 再输入一次恢复密钥，然后输入两遍新的二级密码。

里面的内容和恢复密钥都不变。

### 二级密码和恢复密钥都丢了

私密笔记本里的内容再也读不出来，谁都没有办法。普通笔记不受影响。

想继续用私密笔记本，只能清空重建：打开「设置 · 安全 · 私密笔记本」，点「重建私密笔记本…」。在解锁界面点「二级密码和恢复密钥都找不到了？」也能找到它。App 里不能重建，要到网页版。

重建之前先找一找恢复密钥：下载的文件、打印的纸、密码管理器和邮箱。更多说明见[二级密码和恢复密钥](vault-recovery.md)。

### 设置页打不开，又要重建

只有网页版的界面用不了时才用这个办法。它和「重建私密笔记本…」效果相同，**会删除私密笔记本的全部内容，不能撤销**。按[直接改数据库的方法](#直接改数据库的方法)执行：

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

执行后，其它设备会重新同步，再到设置里创建新的私密笔记本。
