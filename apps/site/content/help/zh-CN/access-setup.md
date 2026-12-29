---
description: 在实例前面加一道 Cloudflare Access 的验证，陌生人连登录页都打不开，也耗不掉你的额度。
---

# 设置 Access

## 有什么用

Cloudflare Access 是挡在实例前面的一道门。只有通过你设定的验证（比如邮箱验证码），请求才能到达实例；之后仍然要用主密码或 Passkey 登录 SecureNote。

- 陌生人看不到登录页，碰不到登录和其它接口。
- 被拦下的请求不占每天的 Worker 请求额度。

它是可选的，代价是：

- 要开通 Zero Trust。Free 计划不扣费，但要绑定支付方式。
- 浏览器每隔一段时间要多验证一次。
- App 要填[服务令牌](access.md)才能连接。
- 分享链接要单独放行，外人才打得开。

## 手机上已经在用 App

启用后，没有服务令牌的 App 会停止同步，补上令牌就恢复：

1. [创建服务令牌](access.md)，加到策略里。
2. 在 App 的「实例」里，点这个实例右边的「⋯」，选「服务令牌」。
3. 填上 Client ID 和 Client Secret，点「保存」。

不用重新登录，没同步的改动也还在，填好后会自动上传。

## 选一种保护方式

| | 整个 Worker（推荐） | 只保护自定义域名 |
|---|---|---|
| 在哪里开 | Worker 自己的 Access 设置 | 在 Zero Trust 里新建应用 |
| 保护哪些地址 | `workers.dev`、自定义域名等全部地址 | 只有填写的那个域名 |
| 要自定义域名吗 | 不要 | 要，而且必须关掉 `workers.dev` 地址，否则能绕过去 |

「访问控制」「应用程序」等菜单名写中文控制台的，括号里是英文。只写了英文的，中文界面上的译名可能不同，按位置找就行。

## 第一步：开通 Zero Trust

1. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/)，打开 **Zero Trust**。
2. 第一次进入时起一个团队名，计划选 **Free**，按提示绑定支付方式。开通 R2 时绑过的，通常不会再要。

## 第二步：确认登录方式

进入 **Zero Trust** → **集成**（Integrations）→ **标识提供程序**（Identity providers），看看有哪些登录方式：

- **One-time PIN**（一次性 PIN）：把验证码发到你的邮箱。列表里没有的话，点 **Add new identity provider** 添加。
- **Cloudflare**：用 Cloudflare 账号登录。新开通的 Zero Trust 默认只有这一种。

两种都可以，下面以邮箱验证码为例。

## 第三步：打开 Access

### 整个 Worker

1. 进入 **计算**（Compute）→ **Workers 和 Pages**（Workers & Pages），点开你的 Worker，切到 **安全性** 标签（有的版本叫 **Access**）。
2. 点 **Protect this Worker behind Access**。
3. 范围选 **所有流量**（All traffic）。选「仅预览」（Previews only）不会保护正式地址。
4. 在 **身份验证策略**（Authentication policy）里设成只允许你自己的邮箱。
5. **会话持续时间**（Session duration）建议选 1 个月，然后点 **Apply Access**。

打开之后，同一页的「策略」里会列出生效的策略，流量一栏是「所有流量」；要改就点 **管理 Worker 策略**。

旧版控制台没有这个标签，在 **设置**（Settings）→ **域和路由**（Domains & Routes）里，`workers.dev` 那一行有「启用 Cloudflare Access」。

### 只保护自定义域名

1. 先[绑定自定义域名](custom-domain.md)，并在部署配置里写上 `"workers_dev": false`，重新部署。
2. 进入 **Zero Trust** → **访问控制**（Access controls）→ **应用程序**（Applications），点 **新建应用程序**（Create new application），选 **自托管和私有**（Self-hosted and private），点右下角的 **继续使用 自托管和私有**。
3. 在「目标」里点 **添加公共主机名**（Add public hostname），填你的域名，路径留空。如果有一行空的「私有 IP」，删掉它。
4. 在「Access 策略」里点 **创建新策略**，内容见第四步，填完点 **保存策略**。会话时长建议 1 个月。
5. 点 **Create**。

## 第四步：检查策略

进入 **访问控制**（Access controls）→ **应用程序**（Applications），打开保护实例的应用，确认策略是这样：

| 项目 | 填什么 |
|---|---|
| 操作（Action） | **允许**（Allow） |
| 包含（Include）的第一个框 | **电子邮件**（Emails） |
| 包含的第二个框 | 你自己的邮箱。用 Cloudflare 账号登录的，填那个账号的邮箱 |

除了它和给 App 用的服务令牌策略，不要留别的放行策略。

## 第五步：放行分享页

不对外分享可以跳过，那样分享链接只有你自己能打开。

1. 进入 **访问控制**（Access controls）→ **应用程序**（Applications），点 **新建应用程序**（Create new application），选 **自托管和私有**（Self-hosted and private），点右下角的 **继续使用 自托管和私有**。
2. 名字随意，比如 `SecureNote 分享页`。
3. 在「目标」里点 **添加公共主机名**（Add public hostname），加三条。如果有一行空的「私有 IP」，删掉它。主机名都填实例的访问地址，用了自定义域名就填它；路径不带开头的斜杠：

   | 路径 | 用途 |
   |---|---|
   | `s/*` | 分享页 |
   | `api/v1/public/*` | 读取分享的内容和附件 |
   | `_nuxt/*` | 页面的脚本和样式，不含你的数据 |

4. 在「Access 策略」里点 **创建新策略**：操作（Action）选 **绕过**（Bypass），包含（Include）选 **所有人**（Everyone），点 **保存策略**。
5. 点 **Create**。

> 一定要新建一个应用，**不要把「绕过」策略加进保护实例的应用**，那样整个实例都不用过 Access 了。

放行的路径对所有人开放，Access 不检查也不记录，所以别加其它路径。分享的访问量由[分享的限额](limits.md)控制。

## 第六步：试一下

1. 开一个无痕窗口，打开实例地址。应当先看到 Access 的页面，通过后才是 SecureNote 的登录页。
2. 自定义域名和 `workers.dev` 两个地址都试一遍：要么先出现 Access，要么打不开。
3. 另开一个无痕窗口，打开一个分享链接。不用验证就能看到内容。
4. 用 App 的，按 [Cloudflare Access 服务令牌](access.md)创建令牌，填进 App。

## 启用后的变化

| 场景 | 变化 |
|---|---|
| 浏览器 | 第一次打开和 Access 会话过期后，先过 Access，再登录 SecureNote |
| 使用中会话过期 | 弹出「需要重新验证」。点「刷新」，过了 Access 会回到原来的页面，没保存的改动留在本地草稿里 |
| 分享链接 | 做了第五步就和原来一样 |
| App | 要有服务令牌 |
| Passkey | 不受影响 |

## 常见问题

### 收不到验证码

先看垃圾邮件，再检查策略里的邮箱有没有写错：邮箱不在策略里时，Access 不会发验证码。验证码由 Cloudflare 发出，和 SecureNote 的邮件通知无关，不需要配置发信。改策略的方法见[忘记密码和进不去](forgot-password.md)。

### 分享链接也要求验证

检查第五步的应用：三条路径是否齐全，主机名是不是实例现在的访问地址，操作是不是「绕过」。换过访问地址的，要改成新的。

### 怎么关掉

在 Worker 的 **安全性** 标签里点 **管理 Worker 策略** → **移除 Worker 专属的 Access**；用第二种方式的，在 **应用程序** 里删掉保护实例的应用。账号开了 **Protect all Workers** 的，关掉单个 Worker 的 Access 后，账号那一层仍然生效。

关掉的风险和该先做的事，见 [Cloudflare Access 服务令牌](access.md)里的「不想用 Access 了」。

## Cloudflare 的说明

- [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- [One-time PIN login](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
- [Self-hosted applications](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/self-hosted-public-app/)
