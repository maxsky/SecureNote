---
description: 不再使用时，怎么把实例和里面的数据全部删掉。
---

# 删除实例

> **删除后数据无法恢复。** 数据库的历史记录和存储桶里的定期备份也一起没了。

## 删除之前

1. 要留一份的，先[导出](backup.md)：勾上「包含附件的文件」；有私密笔记本的先解锁，一起导出。打开导出的包，确认内容都在。
2. 用了验证码器的，先在各网站换成别的验证器，或者从 App 里[导出](authenticator-accounts.md)。**删掉实例又移除了 App 里的数据，验证码就找不回来了，可能登录不了那些网站。**
3. 确认要删的是哪一个。同一个 Cloudflare 账号里有好几个实例时尤其要小心。

默认的名字如下，[部署配置](deploy.md)里改过的用改过的：

| 要删的 | 默认的名字 |
|---|---|
| Worker | `securenote` |
| D1 数据库 | `securenote` |
| R2 存储桶（启用过附件才有） | `securenote-files-<区域>`，1.0.0-rc.1 部署的是 `securenote-files`，自己建的是你起的名字 |

## 在控制台里删

在 [Cloudflare 控制台](https://dash.cloudflare.com/)里按这个顺序：

1. **Worker**：在 Workers 和 Pages（Workers & Pages）里打开它，在「设置」最下面的「危险区域」里删除。
2. **数据库**：在 **存储和数据库** → **D1 SQLite 数据库** 里打开它，在「设置」最下面删除。
3. **存储桶**：在 R2 里打开它 → **设置**（Settings）→ **清空存储桶**（Empty Bucket），等清空完，再删除这个桶。没清空的桶删不掉。

## 用命令行删

```bash
npx wrangler login
npx wrangler delete <Worker 名>
npx wrangler d1 delete <数据库名>
npx wrangler r2 bucket delete <存储桶名>
```

- **Worker 的名字一定要写。** 不写时，删的是当前目录配置里的那个，在 SecureNote 的仓库目录里就是 `securenote`。
- 命令执行前会先问一句，看清楚名字再确认。在脚本里运行时不会问，直接删。
- 存储桶要先清空。在控制台里清空最快；也可以加一条过期规则，等它自动清空（一般一两天）再删：

  ```bash
  npx wrangler r2 bucket lifecycle add <存储桶名> expire-all --expire-days 1
  ```

## 顺手清理

用过哪项就清理哪项：

- **App**：在「实例」里移除这个实例，手机上的数据随之删除。
- **GitHub 仓库**：连接过的仓库要不要删随你。留着也不会再部署。
- **Cloudflare Access**：在 Zero Trust → **访问控制**（Access controls）→ **应用程序**（Applications）里删掉对应的应用，包括放行分享页的那个。给 App 建的服务令牌和策略也删掉。
- **分享熔断**：删掉 `CF_API_TOKEN` 对应的 API 令牌，再到域名的 WAF 里删掉那条封禁规则。
- **人机验证**：在 Turnstile 里删掉那个小组件。
- **在设置里填过 R2 访问密钥的**：在 R2 的 API 令牌里删掉它。
- **自定义域名**：到域名的 DNS 记录里看一眼，删掉还指向这个 Worker 的。
- **R2 订阅**：不再用 R2 的，确认里面没有别的存储桶，再取消订阅。

## 常见问题

### 只想暂时停用

不用删。关掉 `workers.dev` 地址、解绑域名，实例就打不开了，数据都还在。恢复时绑回原来的地址就行。

### 误删了 Worker，数据库还在

数据没丢。用同样的名字和部署配置重新[部署](deploy.md)，会接上原来的数据库，再把 `INSTANCE_SECRET` 填回**原来的值**，用原来的地址打开就能登录，不用重新认领。原来的值找不到了，只能填一个新的，再[重置主密码](forgot-password.md)。普通笔记都还在，**但私密笔记本会打不开**，二级密码和恢复密钥都没用。

误删了数据库就找不回来了，只能部署新的实例，从导出的包导入。
