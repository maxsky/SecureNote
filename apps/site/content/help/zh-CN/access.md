---
description: 实例前面加了 Cloudflare Access 时，创建服务令牌，让 App 连上。
---

# Cloudflare Access 服务令牌

## 什么时候需要

Cloudflare Access 是挡在实例前面的一道门：先通过它的验证（比如邮箱验证码），才看得到 SecureNote 的登录页。浏览器能走这个流程，App 走不了，要靠一对「服务令牌」通过，也就是 Client ID 和 Client Secret。

用浏览器的无痕窗口打开实例地址，看看先出现什么：

| 先出现的页面 | 要不要服务令牌 |
|---|---|
| SecureNote 的登录页 | 不要。App 里「高级」的两项留空，不用往下看 |
| Cloudflare Access 的验证页（地址里有 `cloudflareaccess.com`） | 要，照下面做 |

> 服务令牌只能通过 Access 这道门，不能登录 SecureNote。连上以后仍然要输入主密码。

## 准备

- 能登录实例所在的 Cloudflare 账号。
- 用电脑操作更方便：Client Secret 很长，而且只显示一次。

菜单名写中文控制台的，括号里是英文。只写了英文的，中文界面上的译名可能不同，按位置找就行。

## 第一步：创建服务令牌

1. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/)，在左侧「保护与连接」一组里展开 **Zero Trust**。
2. 展开 **访问控制**（Access controls），点 **服务凭据**（Service credentials），停在 **服务令牌**（Service Tokens）标签。
3. 点右上角的 **创建服务令牌**（Create Service Token）。
4. **服务令牌名称** 填一个认得出的，比如 `SecureNote App`。
5. **服务令牌时长**（Service Token Duration）是有效期，可以选「无期限」。选了期限的，到期后 App 会连不上，需要[续期](#令牌到期了怎么办)。「标记」不用填。
6. 点 **生成令牌**（Generate token）。
7. 复制 **Client ID** 和 **Client Secret**，先存进密码管理器。

> Client Secret 只在这时显示一次。没存下来就只能再建一个。

## 第二步：新建一条放行策略

光有令牌还不够，要让 Access 认它。

1. 进入 **访问控制** → **策略**（Policies），点 **添加策略**（Add a policy）。
2. 按下表填写：

   | 项目 | 填什么 |
   |---|---|
   | 策略名称（Policy name） | 随意，比如 `SecureNote App` |
   | 操作（Action） | **服务身份验证**（Service Auth）。默认是「允许」，要改掉 |
   | 包含（Include）的第一个框 | **服务令牌**（Service Token） |
   | 包含的第二个框 | 第一步建的那个令牌 |

3. 点 **保存**（Save）。

其余的保持默认。

> 操作要选「服务身份验证」。选「允许」（Allow）时 Access 仍然要求登录，App 过不去，页面上也会出现黄色提示；选「绕过」（Bypass）会让不带令牌的请求也通过。

## 第三步：把策略加到保护实例的应用

1. 进入 **访问控制** → **应用程序**（Applications）。
2. 点开保护实例的那个应用。在 Worker 设置里一键打开 Access 的，应用是 Cloudflare 自动建的，名字是「Worker 名 - Cloudflare Workers」。
3. 点 **策略**（Policies），在 **添加现有策略** 里选第二步建的那条。
4. 列表里应当有两条：原来的，操作是 **Allow**；新加的，操作是 **Service Auth**。先后顺序不影响。
5. 点右下角的 **保存**（Save）。

有两处不要动：

- **原来的「允许」策略要留着**，浏览器还要靠它登录。
- **放行分享页的那个应用不用改**。它的路径是 `s/*`、`api/v1/public/*` 和 `_nuxt/*`，和 App 无关。

## 第四步：填进 App

1. 打开 App 的「连接实例」页面。已经连着别的实例的，在「实例」里点「添加实例」。
2. 填实例地址。绑了自定义域名的填自定义域名。
3. 点开「高级」，填入 **Client ID** 和 **Client Secret**。
4. 点「下一步」，出现主密码页面就说明 Access 已经通过。

只填值本身。从 Cloudflare 复制时如果带上了 `CF-Access-Client-Id:` 或 `CF-Access-Client-Secret:`，把冒号和前面的部分删掉。

令牌存在手机系统的安全存储里，之后 App 会自动带上。

## 连不上时

| App 的提示 | 原因和做法 |
|---|---|
| 这个实例前面有 Cloudflare Access，请在「高级」里填写服务令牌 | 两项都没填 |
| Client ID 和 Client Secret 要一起填 | 只填了一项 |
| Cloudflare Access 没有放行这个服务令牌 | 见下面的检查清单 |
| 这个地址上不是 SecureNote 实例 | 地址写错了，或者打开的是别的网站 |

Access 没有放行时，依次检查：

1. 两个值有没有复制完整、有没有填反。Client ID 以 `.access` 结尾。
2. 策略的操作是不是 **服务身份验证**（Service Auth）。
3. 策略里选的是不是这个令牌。
4. 策略是不是加在了保护实例的应用上，而不是分享页的应用。
5. 在 **服务令牌** 里看令牌有没有过期或被停用。

## 常见问题

### 令牌到期了怎么办

在 **服务令牌** 里找到它，点刷新（Refresh），有效期从当天重新算起。Client ID 和 Client Secret 不变，App 里不用改。

### 令牌泄露了怎么办

1. 在 **服务令牌** 里删除它，用它的请求就进不来了。
2. 按上面的步骤建一个新的，加到策略里。
3. 在 App 的「实例」里，点这个实例右边的「⋯」，选「服务令牌」，填上新的两个值，点「保存」。

保存前会先试着连一次，连不上时旧的还在。不用重新登录，手机上的数据也不受影响。

拿到令牌的人仍然要有主密码才能登录，看不到你的笔记。

### 几台手机可以共用一个令牌吗

可以。分开建的好处是丢了一台时只作废那一台的。

### 不想用 Access 了

可以关，但实例会少一道门。关之前先看清带来的风险：

- **登录页对所有人公开。** 知道地址的人都能打开它、尝试登录，能挡住对方的只剩主密码和失败锁定。
- **主密码泄露的后果更重。** 有 Access 时，拿到主密码的人还要通过 Access 的验证（比如你的邮箱验证码）；关掉后，凭主密码就能登录，读到全部普通笔记。私密笔记本另有二级密码，不会一起打开。
- **别人能让你暂时用不了主密码登录。** 恶意尝试太多时，实例会关闭主密码登录，直到 UTC 零点（北京时间早上 8 点）。已经登录的设备和 Passkey 登录不受影响。
- **登录以外的接口也直接暴露。** 程序万一有漏洞，任何人都能从外面尝试利用。
- **别人能耗掉你的免费额度。** 被 Access 拦下的请求不占 Worker 的额度；关掉后，大量恶意请求会用掉当天的请求数，用完后笔记和同步都不可用，同样到 UTC 零点恢复。App 里已经同步的笔记还能看。

决定要关的话，建议先做好这几件事：

1. 主密码换成足够长、没在别处用过的，再添加一个 Passkey 备用。
2. 在「设置 · 安全」里打开人机验证。
3. 用自定义域名的，关掉 `workers.dev` 地址，再给 `/api/` 加一条 WAF 速率限制规则。

关掉以后 App 照常能连，已经填的令牌不影响使用。确认不再用了，把 Access 里的令牌和策略删掉。

> 只删令牌或策略、不关 Access，App 会连不上，浏览器不受影响。

## Cloudflare 的说明

- [Service tokens](https://developers.cloudflare.com/cloudflare-one/access-controls/service-credentials/service-tokens/)
- [Access policies](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/)
