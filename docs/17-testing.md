# 17 · 测试策略

## 1. 分层

| 层 | 测什么 | 工具 |
|---|---|---|
| 服务端单元与集成 | 业务规则、并发控制、权限、限流、配额 | Vitest + `@cloudflare/vitest-plugin`（在真实的 Workers 运行时里跑，带本地 D1 和 R2） |
| 加密 | 两端实现与规范逐字节一致 | 共用的测试向量（JSON），TypeScript 用 Vitest，Dart 用 `dart test`（`apps/mobile/packages/sn_crypto`） |
| 编辑器 | schema、Markdown 输出、粘贴清洗、版本降级为只读；真实浏览器里的编辑、预览和 App 的桥 | Vitest（Node 里，以及 jsdom 里的 `*.jsdom.test.ts`）+ Playwright（`packages/editor/e2e/`） |
| 同步 | 多设备并发下数据最终一致、不丢失 | 服务端测试；`sn_store` 对内存里的假服务端；App 与「Web」对真实本地实例交替写；双端联合测试：App 的同步引擎和 Web 自己的代码对同一个本地实例，走冲突矩阵和按种子随机的多端操作（第 5 节） |
| Web 端到端 | 完整的用户流程 | Playwright |
| 部署脚本 | 部署配置的叠加规则、`--config` 和 `SECURENOTE_CONFIG`、拒绝写进配置的机密；数据库和存储桶的区域参数、选存储桶的规则（`location.test.mjs`）；「同步上游版本」工作流里的脚本，对着本地模拟的上游、fork 和一键部署按钮建的仓库运行（`sync-upstream.test.mjs`）；依赖的检查在 `scripts/deps/`：pub 和 OTPWard 的 Rust 包的公告查询、pub 的年龄门（第 7 节） | `node --test`（`scripts/` 下的 `*.test.mjs`，含子目录，`yarn test:scripts`） |
| 升级 | 在有数据的旧库上执行之后的迁移；从上一个版本升级上来，数据、会话、旧笔记都在 | 服务端测试（每个迁移边界）；`yarn e2e:upgrade`（Playwright，真的跑两个版本，见 [16](16-deployment.md) 第 6.3 节） |
| 新旧版本兼容 | 旧 App 连新实例照常能用；新 App 连旧实例照常能用，实例太旧时提示先更新实例；App 太旧时提示先更新 App | 契约兼容检查（第 9 节）；`apps/mobile/tool/compat.py`（模拟器上真的跑两个版本，第 10 节） |
| App（第二阶段） | 本地数据库（每条列表查询的查询计划里没有临时排序）、同步引擎、桥协议、加密、接口客户端、各页；设备上的平台通道、WebView、附件、应用锁；断网读写、联网后和 Web 一致的验收 | `flutter_test`、`dart test`（三个本地包）、`integration_test`（模拟器、真机）；桥的网页一侧用编辑器包的 Playwright。见第 9 节末尾 |

## 2. 服务端

重点覆盖下面这些容易出错的地方：

| 主题 | 用例 |
|---|---|
| 认领 | 机密缺失 / 过短 / 为占位值时拒绝；并发认领只有一个成功；认领后接口永久关闭 |
| 登录 | 正确与错误的认证值；失败锁定的触发与解除；按 IP 段分桶互不影响；匿名写入预算耗尽后关闭密码登录 |
| 会话 | 过期、吊销、cookie 与 Bearer 两种携带方式、跨站请求被拒；凭 cookie 的请求不带 `X-Requested-With`（地址栏直接打开）时读不到数据；网页会话的闲置时长可设，改了对已登录的会话立即生效，锁屏期间的请求不顺延；开着自动锁屏时服务端判断闲置（`POST /auth/activity`、`sessions.active_at`），超时后返回 `423 session_locked`，App 的会话不受它管（`test/session-lock.test.ts`） |
| 解锁态 | 未解锁访问私密接口返回 `vault_locked`；到期；8 小时绝对上限；上锁立即生效 |
| 并发控制 | 基准版本过期返回冲突且**没有任何部分写入**；重试同一个变更返回成功；目标不存在返回 `gone` |
| 文件夹 | 成环被拒；深度上限；删除后子项的可见性；恢复 |
| 同步 | 一个序号不跨页；墓碑；游标过期；纪元变化 |
| 附件 | 配额预留与释放；并发上传不超限；Range；响应头；分片续传；引用计数与回收延迟 |
| 附件存储的两种来源 | `yarn test` 先按 R2 绑定跑全部测试，再用 `TEST_STORAGE=s3` 让附件、备份、私密附件、分享的测试改走 S3 接口（`test/fake-s3.ts` 核对签名和内容哈希，转到本地模拟的存储桶）。另测：测试并开启的各种失败原因、机密加密存库且不进备份、换了 `INSTANCE_SECRET` 后提示重填、定时任务一次调用里的对外请求不超过 50 个 |
| 分享 | 过期、撤销、密码；**附件归属校验**（不能通过分享读到别的附件）；笔记删除或移入私密时分享同时失效；私密笔记不可分享 |
| 匿名路径 | 断言这些接口在处理请求时的 `rows_written` 为 0 |
| 限额 | 每一项可配置的限额：低于、等于、超过时的行为；设置值超出可设范围或部署级封顶时被拒绝；缺失的设置项取默认值 |
| 每日预算 | 到达 80% 进入节流、到达 100% 进入写保护或暂停非核心功能；写保护期间读取和白名单写入仍可用；跨过 00:00 UTC 后恢复 |
| 分享限额 | 访问次数上限到达后分享失效；单个分享每日上限只影响这一个分享；全局预算用完后所有分享暂停而主人接口不受影响 |
| 定期备份 | 到期触发；跨多次定时任务接续完成；没有清单的备份不出现在列表里并被清理；数据无变化时跳过；超出保留份数时删除最旧的；配额不足时跳过并提示；节流状态下暂停；私密条目在备份里仍是密文，清单里有两个密钥槽、没有校验值；会话和校验值不在备份里；从备份恢复后内容一致；私密笔记从备份恢复（同一把 Vault Key、重建过用备份时的二级密码或恢复密钥、格式 1 的备份、覆盖和副本、id 被彻底删除过时换新 id、私密附件的密钥换到现在的 Vault Key 下；Web 的 `apps/web/test/backup-vault.test.ts`，端到端在 `vault-more.steps.ts`）；「附件随备份保留」开启时附件的删除被推迟 |
| 邮件通知 | 各类事件触发发信（测试里替换为假的发信绑定）；只有没登录过的设备登录才发「新设备登录」，带着认得的设备 cookie 不发，移除会话、重置主密码、长期不用之后再登录又算新设备；同一类一天可以发多封，状态类只在进入时发、回到正常后再进入才再发；同一份备份出错到第三次才发；每日合计上限，几个请求同时占名额不超额；连续输错被锁定不发；单独关闭某类事件后不发；未配置时不发也不报错；发不出去时记下原因、邮箱地址隐去；语言跟着偏好；**邮件正文不含笔记标题、密码、令牌、机密、会话 cookie、完整 IP**，插入的值经过转义（`test/notify.test.ts`） |
| 分享熔断 | 到达阈值时调用启用规则的接口（测试里替换为假的）；次日停用；接口调用失败不影响其它功能；未配置令牌时不触发 |
| 规范源 | 主机名不符返回 `wrong_origin` |
| 迁移 | 每个历史边界：应用到这里为止的迁移、放进各种数据、再应用剩下的，每一行原样还在、新列是默认值、表结构和全新安装的一样、现在的代码读出来和没升级过的一样、能登录、写入、创建私密笔记本（`test/migrations-upgrade.test.ts`） |
| 没有外键 | 表上没有外键；每个测试结束时检查没有指向不存在的父行的子行（`test/setup.ts`），漏删子行的删除路径会让那条测试失败 |

每个测试用独立的 D1 状态。时间和随机数通过注入控制，不依赖真实时钟。

### 2.1 额度相关的测试

对最常用的几个操作，在测试里读取 D1 返回的 `rows_read` 和 `rows_written`，与 [03-quota-budget.md](03-quota-budget.md) 里的预算比较。超出预算时测试失败。实测本地模拟器给出的行数与真实 D1 完全相同，所以这项检查在本地跑就有效。这样无意中引入的额外读写（例如多了一个索引、多了一次查询）能被立刻发现。

CPU 时间本地量不准，要在部署的实例上量：`wrangler tail --format json` 每个事件的 `cpuTime`（毫秒）。实时日志有采样，不是每个请求都抓得到，每类请求多发几次。

## 3. 加密

- 测试向量见 [06-crypto-spec.md](06-crypto-spec.md) 第 8 节。
- 正向：给定输入，输出与向量逐字节相同。
- 反向：换 id、换种类、换修订号、重排分块、截断文件，都必须解密失败。
- 跨端：TypeScript 加密的数据 Dart 能解，反之亦然。通过双方都对同一份向量通过测试来保证。
- KDF 参数低于下限时拒绝。

## 4. 编辑器

- **Markdown 固定样例**：一组覆盖所有节点和标记的文档，每个都保存着期望的 Markdown。输出有任何变化即失败。
- **往返**：文档 → JSON → 载入 → JSON，结果不变。
- **版本**：载入版本号更高的文档、含未知节点的文档，进入只读，且原 JSON 不被改动。
- **粘贴**：带脚本、事件属性的 HTML，清洗后只剩白名单内容；其中的外部图片保留为外部图片。
- **解析相关的测试要在有 DOM 的环境里跑**（浏览器或 jsdom）。所用的 Markdown 解析库在没有 DOM 的 Node 里和在浏览器里行为不同，只在 Node 里测会漏掉原始 HTML 的问题。
- **只读渲染器与编辑器的一致性**：同一份文档分别用手写的只读渲染器和编辑器渲染，比较得到的结构。覆盖 schema 的全部节点和标记。
- **图表里的外部请求**：标签文字、初始化指令、文件头里的外部图片地址都不能发出请求。
- **外部媒体**：`https://` 的图片、视频、音频能显示；`http://` 的显示为链接；按扩展名正确区分图片、视频、音频；三种加载策略各自生效，普通笔记和私密笔记本的设置互不影响；默认策略下未点击前没有任何外部请求，「全部加载」一次加载整篇；请求不带来路信息；加载失败时显示占位；导入带图床链接的 Markdown 文件后图片可见。
- **Markdown 笔记**：
  - 源码保真：载入、编辑、保存、同步、导出后，未改动的部分逐字节不变（包括空行、缩进、行尾空格、列表符号）。
  - 预览：与内容相同的富文本笔记渲染结果一致；源码里的原始 HTML 和脚本不被执行，按文字显示；不认识的语法按文字显示且不报错。
  - 附件：从源码里提取出的附件 id 列表正确；粘贴图片后插入正确的语法。
  - 类型转换：两个方向各一组固定样例；转换后再转回来，内容等价。
  - 大文档：1 MiB 的源码能流畅编辑，预览不阻塞输入。
- **公式与图表**：
  - Markdown 往返：`$…$`、`$$…$$`、`mermaid` 代码块转成文档再转回 Markdown，内容不变。
  - 错误的 LaTeX 和 Mermaid 源码不抛出未捕获的异常，显示错误提示。
  - 恶意输入：KaTeX 的 `\href`、`\includegraphics` 不生效；Mermaid 源码里的 HTML 和脚本不被执行；超大的图和深度嵌套的宏被拒绝而不是卡死。
  - 不含公式和图表的笔记不会加载 KaTeX 和 Mermaid（检查网络请求）。
- **附件能力**：告知编辑器未启用附件后，插入和粘贴图片被拒绝并发出提示，已有的附件节点显示占位，文档 JSON 不被改动。

工具：纯逻辑的测试在 Node 里跑 Vitest；要 DOM 的（编辑器实例、粘贴、Markdown 解析、只读渲染的一致性）是 `*.jsdom.test.ts`，在 jsdom 里跑。另有 Playwright 在真实的 Chromium 里跑的浏览器测试（`packages/editor/e2e/`：富文本、Markdown、只读渲染、下载，以及 App 的 WebView 入口 `webview.spec.ts`），用 `yarn workspace @securenote/editor run e2e`，CI 里在 `e2e.yml` 的桌面任务里跑（第 9 节）。

## 5. 同步

同步现在靠这几处测（第 9 节）：服务端的测试覆盖并发控制和每种推送结果；`sn_store` 对着内存里的假服务端，冲突矩阵（[09](09-sync-protocol.md) 第 7.1 节）每一行一条，另有合并、响应丢了之后的重试、全量重同步；对真实的本地实例，App 一侧和 Web 一侧交替写，最后比较逐字段一致；M10 的验收在设备上断网、联网再比较一次。

**双端联合测试**（M12 阶段 2，D44）：App 一侧是真的同步引擎和本地库（`sn_store`），Web 一侧在 Node 里跑 Web 自己的代码（store、同步、`NoteSession`、冲突时的三选一 `note-conflict.ts`、私密笔记本的创建和解锁），用 Web 的会话，对着同一个本地实例。Web 一侧在 `apps/mobile/tool/joint/`：`web-env.ts` 只补环境（相对地址的 `Request`、带 cookie 的 `fetch`、Pinia、同一进程里跑 Web 自己的 Argon2id Worker 文件），不改 Web 的代码；`web-side.ts` 一行一条命令。App 一侧和用例在 `packages/sn_store/test/joint/`：

- `conflict_matrix_test.dart`：冲突矩阵九行 × 普通区、私密笔记本，先后顺序有关的两种顺序都走，Web 冲突时的三种选择各走一遍，加上推送的响应丢了；还有响应丢了、重发之前 Web 又改过这一条的四种（改了标题、接着改了正文、又改了标题、文件夹又改了名：都不多出副本，Web 后来的修改留着，[09](09-sync-protocol.md) 第 5.3 节）。每一步都比较两边看到的全部内容（Web 从服务端读、私密的在 Web 里解密；App 读本地库、私密的在本机解密），最后 App 的本地库和服务端逐字段一致。
- `random_test.dart`：两台手机（各自的本地库）和 Web 一侧，按固定的种子在两个区里随机地新建、改正文、改标题、移动、置顶、删除、恢复、彻底删除，手机随时同步或断网，四分之一的推送丢了响应。全部同步之后（两台手机一台接一台地同步，直到一整轮里谁都没推上去东西）检查三边看到的一样、每台手机的本地库和服务端逐字段一致、每段写过的正文最多出现一次（重试不多建、不多出副本）、每篇最后写的那段正文还在（除非之后被彻底删除）、文件夹树合法。Web 遇到冲突只选「另存副本」或「覆盖」（「放弃」是用户自己选的丢弃）。附件没放进随机操作：普通附件的上传要浏览器的 `XMLHttpRequest`，App 一侧的附件由 M10、M11 的测试覆盖。

本机跑：`node --import tsx apps/mobile/tool/test-instance.ts --port 8791 --attachments`，然后在 `packages/sn_store` 里 `SN_BASE_URL=http://localhost:8791 dart test --concurrency=1 test/joint test/real_instance_test.dart`；`SN_JOINT_SEEDS=1-50` 多跑些种子（默认 1-3）。标题、正文都带每次跑的记号，同一个实例上可以反复跑；同一个种子在全新的实例上每次走的步骤一样，可以重现。某个种子失败时，测试打印出它每一步做了什么（谁、在哪个区、对哪一条、同步的结果）。登录每分钟最多 5 次：App 的会话令牌存在临时目录里接着用，碰上限流等一会儿再试；ci-local 和 `joint.yml` 起实例时加 `--auth-limit 100`，只对这个实例放宽登录的限流，几个测试文件各自登录时不用干等一分钟（2026-12-12 起，原来每次在这里空等 61 秒；整步从 112 秒到 21 秒）。第一次跑就查出私密笔记的标题会被盖掉（[09](09-sync-protocol.md) 第 7.1 节、D44），两边都修了；之后本机跑过 50 个种子。

## 6. Web 端到端

用 Playwright，对着本地的 `wrangler dev` 跑。

- 桌面和移动两套界面各跑一遍核心流程（Playwright 可以模拟移动视口）。同一份用例两种视口都跑，按视口不同的操作（打开菜单、进入文件夹、返回、切换标签……）集中在 `e2e/support.ts` 的 `viewportActions`；只在移动端跳过的只有手机上本来就没有的功能（快捷键、右键菜单、左栏、顶部的进度条）。
- 移动视口默认是 Chromium 的 Pixel 7。`yarn e2e --iphone` 改用 WebKit 的 iPhone 15、只跑移动视口，专门找 iOS 上才有的问题；截图的文件名多一个 `-iphone`。第一次用之前在仓库根目录装一次 WebKit：`node node_modules/@playwright/test/cli.js install webkit`。`yarn e2e --safari` 用 WebKit 跑桌面视口（桌面 Safari 的引擎），文件名多一个 `-safari`。WebKit 上跳过 Chromium 才有的：虚拟认证器（Passkey 的两条）、生成 PDF、读剪贴板。
- **分链并行**（2026-12-12 起）：用例分成三条互不依赖的链（`e2e/chains.mjs`），每个视口的每条链用一个全新的实例，各条链同时跑。
  - `shell`（`shell.spec.ts`）：认领、登出、登录；账号（Passkey、锁屏、快捷键、导出导入等）、分享、邮件通知；最后是响应头、伪造响应的几个界面和首屏体积。
  - `library`（`library.spec.ts`）：文件夹、笔记、编辑器、离线和草稿、设置、附件、备份。
  - `vault`（`vault.spec.ts`）：私密笔记本，从创建到删除和重建；恢复演练另起一个实例导入。
  - `library`、`vault` 开始前在界面上认领好实例（`e2e/flow.ts`）。每条链最后各自核对：没有内容安全策略违规、控制台错误、发往第三方的请求，加载的界面库是这个视口自己的。
  - Playwright 里的项目名是「视口-链」（`desktop-library`），截图、首屏体积的文件名照旧只带视口。
  - 各条链的实例把认证接口的限流放宽到每分钟 30 次（线上 5 次，`local-instance.mjs` 的 `withAuthLimit`）：一条链里认领、登录、Passkey 登录、再次验证加起来，一分钟内会超过 5 次。限流本身由服务端的测试覆盖，界面上的「操作太频繁」靠伪造的响应看。
  - 原来两个视口各一条链、串着走，本机全套约 7 分钟（ci-local 的 e2e 一步 420 秒）；拆开之后 164 秒，最长的是 `library`（约 2.5 分钟）。新加的用例放进相关的链；哪条链明显比别的长了，再拆一条出来（新的 `<链>.spec.ts`，加进 `e2e/chains.mjs`）。
- **针对性地跑**：每条链是一条按顺序走的流程，后面的用例要用前面留下的数据，不能单跑中间的一条。
  - `yarn e2e --until <标题里的一段文字>`：只跑含有这条用例的链，前面的照常跑（准备数据），这一条跑完就停，后面的跳过。
  - `--project=desktop` 或 `--project=mobile` 只跑一个视口；`--project=desktop-library` 这样只跑一条链。`e2e/run.mjs` 只起选中的链的实例。
  - 平时改完用这两个看结果；全套（两个视口，界面有改动时加上深色和 iPhone）在提交之前跑一次。
- `yarn e2e --dark`：浏览器报告系统是深色（应用默认跟随系统），整套流程照常跑，截图全部是深色的，文件名多一个 `-dark`。改界面之后用它看深色下的样子；可以和 `--iphone` 一起用。
- Passkey 用 Playwright 的虚拟认证器，包括支持 PRF 和不支持 PRF 两种。「登记时说支持、用于解锁时给不出」由用例改写断言的扩展结果来扮演。
- **模拟时钟**：闲置自动锁屏、私密笔记本的自动上锁在单独的浏览器上下文里装上 Playwright 的时钟，快进几分钟；快进之前先等接口请求都回来（`e2e/support.ts` 的 `clockForwarder`），不然半路的请求会被判成超时。「后台时定时器没跑」用 `setSystemTime` 只改时间、不触发定时器来扮演。
- **伪造的 404**：扮演文件已经不在的附件时，把那个附件的接口改成 404，并用 `expectFakedNotFound` 登记，全程检查的控制台错误里放过它。
- **断网时的请求失败**：Chromium 记成 `net::ERR_INTERNET_DISCONNECTED`，WebKit 只说「内部错误」（`WebKit encountered an internal error`）。两种说法都只在 `e2e/support.ts` 登记过会断网的接口上放过，别的接口报出来仍然算错误。
- **等请求，不等提示**：保存之后马上重新载入、或者马上调接口核对的，等那个请求的响应回来；「已保存」的提示可能是上一次操作留下的。
- **邮件通知**：桌面 `shell` 链的实例配了发信（`e2e/run.mjs` 给它加上 wrangler 本地模拟的 `send_email` 绑定和 `NOTIFY_FROM`、`NOTIFY_TO`），邮件存成文件，路径打印在实例的日志里，`e2e/notify.steps.ts` 从日志里读出发了哪些邮件：测试邮件的两个版本、新浏览器登录发「新设备登录」而同一个浏览器再登录不发、关掉之后不发。邮件本身在浅色、深色下各截一张图。移动的实例不配，看「未配置」的样子。
- **恢复演练**：`e2e/run.mjs` 给 `vault` 链另起两个全新的实例（每个视口一个），`e2e/vault-more.steps.ts` 的「恢复演练」把 `vault` 链的实例带附件、私密笔记本加密地整个导出，导入进去，核对数量、图片、私密笔记（[16](16-deployment.md) 第 8.4 节）。WebKit 上拿不到下载的文件，跳过。
- **升级**：`yarn e2e:upgrade` 单独跑，有自己的配置（`playwright.upgrade.config.ts`）和用例（`e2e/upgrade/`）：旧版本跑完它自己的流程后记下快照，升级之后逐项比较（当前版本可以多出字段，不能少、不能变），再看旧会话、旧笔记、新功能。要构建两个版本，不进 CI，发布前跑。
- 多标签页：一个标签页上锁，另一个随之上锁。
- 冲突：两个浏览器上下文编辑同一篇笔记。



## 7. 安全相关的检查

| 检查 | 方式 |
|---|---|
| 响应头 | 测试断言页面、API、附件、分享各类响应的安全响应头 |
| 附件执行 | 上传 HTML 和 SVG，确认直接访问不执行脚本 |
| 第三方请求 | 端到端测试里监听网络，断言发往第三方的请求只有笔记里的外部图片和音视频，没有脚本、样式、字体和接口请求；加载策略设为「不加载」时没有任何第三方请求 |
| 日志脱敏 | 测试里收集每个请求的日志，断言只有路由模板，不含分享 id、令牌、密码、cookie（`apps/server/test/shares.test.ts` 的「日志」）；登录、会话、Passkey、改密码、重置的日志里也没有密码、令牌、cookie、会话 id 和设备名（`apps/server/test/log-redaction.test.ts`） |
| 私密数据不落地 | 解锁、浏览、上锁后，检查 localStorage、sessionStorage、IndexedDB 里没有明文 |
| 依赖 | 持续集成里按部分跑依赖漏洞扫描（`yarn npm audit --recursive --severity high`，高危及以上失败，见第 9 节）；每周一另跑一次全部（`.github/workflows/audit.yml`：npm 三部分，加上用 OSV 查 App 的 pub 依赖，`scripts/deps/pub-advisories.mjs`，2026-12-08 安全自查加的；链进 App 的 OTPWard 的 Rust 包，`scripts/deps/cargo-advisories.mjs`，2026-12-17 起，见下面；App 的 Android 依赖，`scripts/deps/maven-advisories.mjs` 读 `apps/mobile/android/release-dependencies.txt`，2026-12-17 起），锁文件里已有的包新出了公告时，没人改代码也能发现；依赖版本锁定（Gradle 的发行包核对 SHA-256）；Yarn 不装发布不满 1 天的版本，pub 用 `scripts/deps/pub-age.mjs` 查（见下面）；CI 装的 corepack 钉了版本 |

- OTPWard 的 Rust 包（`scripts/deps/cargo-advisories.mjs`）：按 `apps/mobile/pubspec.lock` 钉的 OTPWard 提交取 `Cargo.lock`，用 OSV 的 `crates.io` 查里面全部 crates.io 来的包（和 `cargo audit` 一样，含只在构建、测试时用的），忽略清单读同一个提交的 `.cargo/audit.toml`（和 OTPWard 的 `deny.toml` 同步），按公告编号和别名比。「不再维护」的公告也算，和 `deny.toml` 的 `unmaintained = "all"` 一致。`Cargo.lock` 先从 pub 的缓存取（跑过 `flutter pub get` 就有），取不到再从 GitHub 的接口取（CI 里带 Actions 自带的令牌，放宽请求次数的限制），还取不到就失败。查本机还没推送的 OTPWard 改动：`--dir <OTPWard 的目录>`。
- pub 的年龄门（`scripts/deps/pub-age.mjs`）：Yarn 有 `npmMinimalAgeGate`，pub 没有。升级 App 的依赖后、跑构建和测试之前在仓库根目录跑 `node scripts/deps/pub-age.mjs`：比出 `pubspec.lock` 里新加、换了版本的 hosted 包，查 pub.dev 的发布时间，不满 24 小时的列出来并失败，这时退回原来的版本，等满 1 天再升。默认看还没提交的锁文件（从现在算）；已经提交了就查最近一次提交（从提交时间算），`--commit <提交>` 补查以前的提交，`--base <版本>` 换比较的基准。查不到发布时间的包提示后跳过。不放进 CI：一次推送带好几个提交，按提交时间算会放过「装的时候还不满 1 天」的情况。

每一项的证据和结论记在 [22-security-review.md](22-security-review.md)。

## 8. 手工测试

自动化覆盖不到的部分，每个里程碑结束时手工走一遍：

- 各浏览器（Chrome、Edge、Firefox、Safari）和真实手机上的表现。iPhone 的 Safari 用 Xcode 的 iOS 模拟器测最低能装的 17.0 和最新版（`xcodebuild -downloadPlatform iOS -buildVersion <版本> -architectureVariant arm64` 下载模拟器系统）；Web 的最低要求是 16.4（[14](14-web-client.md) 第 1 节），16.x 只能用真机。`yarn e2e --iphone` 用的是 Playwright 自己的 WebKit，只带 iPhone 的屏幕和 UA，验不了 iOS 后台的行为（切走时暂停、内存紧张时回收标签页）。
- 真实的 Passkey 设备：Windows Hello、Android、iPhone、安全密钥。
- 中文输入法下的编辑体验。
- App（M10 起）：真手机上走一遍登录、同步、编辑、附件（集成测试可以直接对真机跑，第 9 节）；真实的指纹；国产手机和搜狗、百度、讯飞输入法（M9 没测，等有国产手机）。
- 大文件：上传 1 GB 视频，中途断网后续传，播放并拖动进度。
- 真实的 Cloudflare 免费账号上的一键部署全流程。

**iOS 模拟器里的 Safari 怎么测**（2026-12-02 第一次，D40）：

- 起实例：`node --import tsx apps/mobile/tool/test-instance.ts --port 8790 --https [--attachments]`（会话 cookie 要求 Secure，WebKit 不把 `http://localhost` 当作安全的来源）。
- 驱动：macOS 自带的 `safaridriver -p 4444`，新建会话时带 `platformName: iOS`、`safari:useSimulator: true`、`safari:deviceUDID`、`acceptInsecureCerts: true`；iOS 17.0 的模拟器不用改设置就能连。截图用 `xcrun simctl io <设备> screenshot`，深浅色用 `xcrun simctl ui <设备> appearance dark|light`。
- 要注意的几处（都是自动化通道的毛病，和页面无关）：
  - WebDriver 自己的 click 在模拟器上只发出按下、不发抬起，会变成长按（出现放大镜、选中文字）。改用 Actions 接口的触摸：按下、停 50 毫秒、抬起。
  - 点的坐标没算窗口的滚动（Safari 的工具栏让页面能滚几十像素），要自己加上 `scrollY`。不要滚动整个窗口，应用的布局是按不滚动做的。
  - 一次发一串字时，按键先全部发完、输入事件后到，两者对不齐；对话框弹出、视图切换的动画期间输入会丢字。输入前停一下，要模拟真人时一个字一个字地发。
  - 发出去的字经过 iOS 的智能标点（这正是 D40 发现问题的方式）；含换行的长字符串会乱，要粘贴源码就在页面里派发带剪贴板数据的 paste 事件。
  - 整个 Safari 切到后台（打开别的 App）时会话会断、自动化的窗口被关掉，只能测「切到别的标签页」；切到后台、内存紧张时回收标签页这两种只能手动看。
  - 选文件这一步点不了系统的选择器：在页面里替换文件选择框的 `click()`，塞进一个文件再触发 change。
- iOS 27.2 的模拟器 `safaridriver` 找不到，最新版用 `yarn e2e --iphone` 代替。
- 测试脚本没有入库（放在临时目录，写法照上面）。

## 9. 持续集成

各个工作流按改动的路径触发，分工见下面。其中 Server 带**契约一致性检查**：重新从服务端导出 OpenAPI 文档，与仓库里提交的 `openapi.json` 比较，不一致则失败。接口契约包的测试里还有**兼容检查**（`packages/api-contract/test/compat.test.ts`，M12 阶段 1）：拿当前的契约和上一个正式版的快照（`packages/api-contract/baseline/` 里版本号最大的那份；第一份 `v1.0.0.json` 是 2026-12-08 改版本号时存的，以后每个正式版改版本号时存一份）比较，规则见 [10](10-api.md) 第 1.1 节，跟着 Web 工作流里共用包的测试跑。推 `release` 之前，确认 master 上这次触发的工作流都通过了。`yarn e2e:upgrade`（从上一个发布版本升级上来）不进 CI，发布前在本机跑（[16](16-deployment.md) 第 6.3 节）。

触发方式（GitHub Actions，2026-11-29 起；11-30 服务端、前端、端到端拆成三个工作流）：

- 只有推送到 master、以及目标是 master 的合并请求才触发，dev 不触发。
- 什么时候推 master（2026-12-08 定的，为了不超过每月 2000 分钟的免费额度，D44）：提交照常推 dev（备份、换电脑用），master 每天收尾或一个阶段做完时推一次，一批提交只跑一轮 CI。白天用 `scripts/ci-local.sh` 在本机自查（见下面）。12 月 1–8 日每个提交都推 master，8 天用了 2033 分钟（98 次推送、305 次运行，E2E 占 42%、Mobile 占 38%）；一天推一次、E2E 推送时只跑桌面，估计每月 1000 分钟左右。
- 改什么跑什么：按部分分成几个工作流，各自只在自己用到的路径变了时才跑。除了 Site，各处的 Markdown 只算文档。
  - `server.yml`（Server）：服务端（`apps/server/`）和根目录的部署脚本（`scripts/`）。格式、类型检查、测试（附件存储走 R2 绑定和 S3 接口各一遍）、契约、部署脚本的测试、服务端和根目录依赖的漏洞扫描。接口契约包（`packages/api-contract/`）和 `deploy/`（部署配置的测试读 `deploy/example.jsonc`）、`wrangler.jsonc` 和 `sync-upstream.yml`（「同步上游版本」的测试要用）变了也跑。`scripts/ci-local.sh`（本机照跑各工作流的脚本，见本节的「生产的上线」）不算。
  - `web.yml`（Web）：前端（`apps/web/`）和共用包（`packages/`）。格式、代码检查、类型检查、单元测试、构建前端、它们依赖的漏洞扫描。服务端的 `src/version.ts`、`package.json` 和根目录的 `LICENSE` 变了也跑：前端的单元测试核对版本号、协议和作者。
  - `e2e.yml`（E2E）：端到端。测的是服务端、前端和共用包连起来的样子，哪一处变了都跑；根目录的 `wrangler.jsonc` 和 `scripts/` 里的两个部署配置脚本也算，`e2e/run.mjs` 用它们拼本地实例的配置。各处的单元测试（服务端、前端、共用包各自的 `test/`）不算，这里不跑它们；编辑器包的 `test/fixtures/` 例外，它的浏览器测试要用（2026-12-08 起）。
  - `site.yml`（Site）：官网的格式、代码检查、类型检查、构建和依赖漏洞扫描。触发的路径和 Workers Builds 里官网的构建监视路径一致（[19](19-decisions.md) D36），另加 `tsconfig.base.json`（官网的工具脚本继承它），以及官网用到的前端两个文件 `apps/web/build/source-url.ts`、`apps/web/scripts/lib/headers.mjs`。它不排除 Markdown：`apps/site/` 下的 Markdown 变了也跑。
  - `docs.yml`（Docs）：改了文档就跑，检查会导致渲染失败的 Markdown 写法。
  - `joint.yml`（Joint，M12 起）：双端联合测试（第 5 节）。装 Node 和 Flutter（缓存和 Mobile 共用），构建网页，后台起一个开着附件的本地实例，跑 `sn_store` 的 `test/joint/`（随机多端跑种子 1-5）和 `test/real_instance_test.dart`（平时在 Mobile 里跳过）。服务端、网页、共用包、App 的本地包、Web 一侧的脚本改了都跑。用不到的不算（2026-12-08 起）：端到端的用例（`apps/web/e2e/` 里 `tool/test-instance.ts` 用到的 `local-instance.mjs`、`worktree.mjs` 除外）、服务端和前端、共用包的单元测试和浏览器测试、编辑器的演示页。
  - `mobile.yml`（Mobile，M10 起）：App（`apps/mobile/`），以及它用到的共用文件：接口契约 `packages/api-contract/openapi.json`（生成客户端）、测试向量 `packages/shared/vectors/`（加密、排序键）、编辑器包 `packages/editor/`（WebView 入口打进 App）、构建时收集许可声明的插件 `packages/shared/build/`（WebView 入口的 `licenses.json`）。根目录的 `package.json`、`yarn.lock` 也算：要用 Yarn 构建编辑页。用不到的不算（2026-12-08 起）：`apps/mobile/tool/` 里只有 `generate.sh` 算，别的是本机跑的脚本和探针 App；编辑器包的单元测试、浏览器测试和演示页不进 WebView 入口。不跑模拟器（D37），步骤见下面的「App」。
  - `audit.yml`（Audit，2026-12-08 起）：不按路径触发，每周一定时跑一次（也能在 Actions 页面手动运行），扫全部工作区的 npm 依赖，再用 OSV 查 App 的 pub 依赖和 OTPWard 的 Rust 包（第 7 节）。
  - 根目录的 `package.json`、`yarn.lock`、`.yarnrc.yml`、`tsconfig.base.json` 变了，用到它们的工作流都跑；Prettier 的配置变了跑 Server 和 Web（两边都查整个仓库的格式）。

常见的几种改动跑哪几个工作流（照 GitHub 的路径规则模拟过，2026-12-08 按收紧后的路径重新模拟、补上了 Joint）：

| 这次推送改的是 | 跑哪几个工作流 |
|---|---|
| 只改文档（`docs/`、各处的 Markdown） | Docs |
| 只改官网（`apps/site/`） | Site |
| 只改 App（`apps/mobile/`） | Mobile；改了本地包（`apps/mobile/packages/`）或 `pubspec.lock` 时加上 Joint |
| App 的本机工具（`apps/mobile/tool/`） | 不跑；`generate.sh` 跑 Mobile，Joint 用到的（`tool/joint/`、`test-instance.ts`、`test-password.ts`）跑 Joint |
| 服务端的代码或迁移 | Server、E2E、Joint |
| 服务端的单元测试（`apps/server/test/`） | Server |
| 前端的代码 | Web、E2E、Joint |
| 前端的单元测试（`apps/web/test/`） | Web |
| 端到端的用例（`apps/web/e2e/`） | Web、E2E；`local-instance.mjs`、`worktree.mjs` 加上 Joint |
| 编辑器包 | Web、E2E、Joint、Mobile；只改单元测试时只跑 Web，只改浏览器测试、演示页时跑 Web、E2E |
| 加密包（`packages/crypto/`） | Web、E2E、Joint；只改单元测试时只跑 Web |
| 测试向量（`packages/shared/vectors/`） | Web、E2E、Joint、Mobile |
| 许可声明的构建插件（`packages/shared/build/`） | Web、E2E、Joint、Mobile |
| 接口契约包 | Server、Web、E2E、Joint；改了 `openapi.json` 时加上 Mobile |
| 部署脚本（`scripts/`） | Server；改的是端到端用到的那两个时加上 E2E；`ci-local.sh` 都不跑 |
| `wrangler.jsonc` | E2E |
| 依赖（`yarn.lock`）、版本号 | Server、Web、E2E、Joint、Site、Mobile |

- 服务端单独拆出来（2026-11-30）：只改服务端时不跑前端的代码检查、单元测试和构建，只改前端时也不跑服务端的测试；端到端两边改了都跑。依赖漏洞扫描也按部分拆开，各扫各的：Server 扫服务端和根目录（wrangler 等），Web 扫前端和共用包，Site 扫官网。
- `e2e.yml` 推送和合并请求时只跑桌面，手动运行时（Actions 页面的「Run workflow」，或 `gh workflow run e2e.yml --ref master`）两个任务同时跑、各用一台机器（2026-12-08 定的，D44）：
  - **端到端（桌面，含编辑器包）**：先跑编辑器包的浏览器测试，再跑 `yarn e2e --project=desktop`。
  - **端到端（移动）**：`yarn e2e --project=mobile`，只在手动运行时有。推 `release` 之前手动跑一次，或者在本机跑过 `yarn e2e`（两个视口）。
- 端到端拆成两个任务的原因（2026-11-29 量过）：两条流程放在同一台 2 核的机器上时，两套浏览器和本地实例抢 CPU，每条用例都比本机慢三倍左右，光 Playwright 就要 12.8 分钟，离任务 20 分钟的超时不远。拆开之后每次多用几分钟的 Actions 时长。一边失败不取消另一边；失败现场按视口分别保留（`e2e-results-desktop`、`e2e-results-mobile`）。
- Yarn 的下载缓存用 `actions/cache` 按 `yarn.lock` 存，几个工作流共用同一个：锁文件没变时不用再下载。不设 `restore-keys`，锁文件一变就整个重新下载一次，缓存里不会越积越多旧版本的包。浏览器每次照常装：下载只要几秒，慢的是装系统依赖，缓存省不下来。
- Flutter 一侧的缓存（Flutter、pub、原生库的构建钩子的产物）只由 Mobile 存，Joint 用 `actions/cache/restore` 只读（2026-12-08 起）。原来两边用同一个键各自存：同一个键只能存一次，Joint 跑得快、先存上的是只有 Linux 产物的一份（它不构建 APK），Mobile 带 Android 产物的那份存不进去（「Unable to reserve cache」），2026-12-05 起 Mobile 每次构建 APK 都重编三种 CPU 架构的 libsodium。
- Gradle 的缓存（压缩后约 2.3 GB）：键（Gradle 的配置）变了时先取上一份（`restore-keys`），不用从头下载、编译；从头来的话构建 APK 要多 5 分钟左右（12 月量的）。没有原样命中、作业结束要存新的一份时，最后一步先腾磁盘空间：停掉 Gradle 的守护进程，删掉构建产物和 .NET、Swift、Haskell、Boost、CodeQL 这几个用不到的预装 SDK。12 月至少 6 次存的时候磁盘满了（`Failed to save: "/usr/bin/tar" failed … exit code 2`）、没存上，之后的几次又从头来。
- 工作流里用到的官方 action 跟着依赖升级的规矩用最新的大版本，运行时都是 Node 24：`actions/checkout`、`actions/setup-node`、`actions/upload-artifact` 是 v7，`actions/cache` 是 v6。GitHub 已经不再支持运行时是 Node 20 的 action（v4 会出警告）。`setup-node` 的 `node-version` 是 CI 用的 Node（26），和 action 自身的运行时无关；项目最低支持 24，Workers Builds 部署时用的是它默认的 24（[19](19-decisions.md) 的 D34）。

App 的测试（M10 起，`apps/mobile/`）分三处跑：

| 哪里跑 | 测什么 | 命令 |
|---|---|---|
| CI（`mobile.yml`）和本机 | App 的部件测试和单元测试（本地库用内存里的，接口用假的网络层）；三个本地包：加密读 `packages/shared/vectors` 的向量和 Web 核对同一份，接口客户端外面那层（认证头、错误分类、推送直接发 JSON）用假的网络层，本地库和同步引擎对着内存里的假服务端跑（冲突矩阵的每一行、合并、幂等重试、写保护和配额、被拒绝、全量重同步、租约，排序键读同一份向量），列表查询的顺序、筛选和查询计划（没有临时排序）；App 的各页（列表、文件夹和笔记的操作、回收站、搜索、排序、通知、设置） | `flutter test`；包目录里 `dart test` |
| 只在本机，提交前跑一次 | 同步引擎对真实的本地实例：App 一侧用引擎，另一侧直接调接口扮演 Web，两边交替写、制造冲突，最后比较手机的本地库和服务端逐字段一致，新设备从头同步也一样（M10 阶段 4） | `packages/sn_store` 里 `SN_BASE_URL=http://localhost:<端口> dart test test/real_instance_test.dart`；没有 `SN_BASE_URL` 时跳过，CI 里就是这样 |
| CI 和本机 | 桥协议的网页一侧：在 Chromium 里扮演 App，走一遍各条消息，页面带 App 下发的内容安全策略 | 编辑器包的浏览器测试（`e2e/webview.spec.ts`），在 `e2e.yml` 里跑 |
| 只在本机（模拟器、真机），提交前跑一次 | M10 的验收（阶段 8，`tool/acceptance.py`，见下）；M11 的验收（阶段 9，`tool/acceptance.py --vault`，见下）；平台通道、App 启动；对本地实例连接、登录（带不带人机验证）、移除（M10 阶段 3）；登录后同步下来、首页列出来，手机上新建的推上去，本地库是随机名字的加密文件（阶段 4、5）；编辑器和阅读视图：真的 WebView 里阅读、编辑、工具栏、保存和推送、断网编辑，回环服务在设备上的规矩（阶段 6，M9 的 29 项里除附件和上锁以外的部分）；附件：「Web」传的图片和视频在阅读视图里显示、视频能拖动进度，App 插入的图片、视频、文件传上去且服务端读到的一样，断网插入、联网后传完，上传到一半强行结束 App、重开后接着传（阶段 7）；分享（阶段 7½）；应用锁：真的指纹框、离开再回来、最近任务、通知栏（阶段 8） | `flutter test integration_test -d <设备> --dart-define=SN_BASE_URL=…`，本地实例见下 |

**App 的开发机和模拟器**（macOS、Apple 芯片；工具版本和镜像 2026-12-26 核对，模拟器里的状态 2026-12-14 核对）

- 工具链：Flutter 3.50.4（Dart 3.14.4），用 fvm 装在 `~/fvm/versions/stable`，版本以 `.github/workflows/mobile.yml` 的 `FLUTTER_VERSION` 为准；JDK 21（Temurin）；Android SDK 的 platform-tools 37.0.3、模拟器 37.3.10、build-tools 37.0.0；Rust 见 [15](15-mobile-client.md) 第 2.2 节。
- 第一次构建要能访问 GitHub（下载预编译的 SQLite3MultipleCiphers）；libsodium 在本机现编，Windows 上跑 `sn_crypto` 的测试要有 Visual Studio 的 C++ 工具。
- 模拟器都是 arm64，屏幕 1080×2424、420 dpi。Android 16 不装（2026-12-05 定的）。

| 模拟器 | 系统（镜像） | 说明 |
|---|---|---|
| `securenote-m9` | Android 17（`google_apis_ps16k`） | 平时用这台。锁屏 PIN 1111，录了 1 号手指；Gboard 加了「简体中文 拼音」；系统 WebView 149 |
| `securenote-d44-api37` | Android 17（`google_apis_ps16k`） | PIN 1111，没录指纹，专门跑会去掉锁屏密码的测试 |
| `securenote-api35` | Android 15（`google_apis`） | 没设锁屏密码、没录指纹 |
| `securenote-m9-api34` | Android 14（`google_apis`） | 同上；系统 WebView 113，低于编辑页的门槛 |
| `securenote-api31` | Android 12（`google_apis`） | 没设锁屏密码、没录指纹 |
| `securenote-api29` | Android 10（`google_apis`） | 同上；系统 WebView 91；录不了指纹（见下面的验收） |

- 没设锁屏密码的几台，要测锁屏时先设 PIN 1111，测完去掉。
- 不带窗口运行，同一时间只开一台（都叫 `emulator-5554`）。量耗时和滚动时加 `-gpu host`：默认的 SwiftShader 软件渲染每秒只有约 15 帧，量出来的数字会大三到八倍。

对本地实例的集成测试（M10 阶段 3）：`node --import tsx apps/mobile/tool/test-instance.ts --port <端口> [--turnstile <密钥文件>] [--attachments]` 起一个全新的实例并认领（主密码固定，认领密钥读 `.dev.vars`），一直跑到 Ctrl+C，结束时删掉临时数据；`adb reverse` 把端口转给模拟器。

检查更新（D57）：起一个模拟的发布页（回 `releases.atom`、`android.json`、安装包，认 `Range`，能限速、断开），`test-instance.ts --app-update-upstream http://127.0.0.1:<端口>` 让实例去看它；新版本用 `flutter build apk --debug --build-name <更高的版本> --build-number <更大的>` 构建，和装着的同一把调试密钥签名。走一遍：弹窗、通知栏的进度和取消、回到桌面和锁屏接着下、杀掉 App 后续传、断线后自动重试、后台下完的通知、内容或签名不对时拒绝、装上后数据还在。结果缓存 1 小时，换模拟的版本要重新起实例。

- 要测真实的人机验证时，给 `--turnstile` 一个允许 `localhost` 的真实小部件的密钥：开启人机验证要当场过一次挑战，命令行里做不到，所以脚本认领之后停掉实例，把密钥直接写进本地库的设置再起来。测试用的站点密钥不行：siteverify 报的主机名固定是 `example.com`，过不了服务端的主机名核对。小部件用 wrangler 的登录权限建（有 `challenge-widgets.write`），或者由维护者在控制台建好给密钥，用完删掉。要用 debug 包测：正式版的网络安全配置只对 `127.0.0.1` 放开明文 HTTP，WebView 打不开 `http://localhost` 上的小页面，会报「人机验证没加载出来」；真实的实例都是 HTTPS，不受影响。2026-12-22 在 Android 16 的真机上测过：点「登录」后小部件自己通过，十几秒进到首页，服务端的令牌核对（含主机名）也过了。
- 界面截图（M10 阶段 5）：`integration_test/screens_test.dart` 先扮演 Web 建一些数据，App 登录后走一遍各页，每到一页打印 `SNSHOT <名字>` 并停两秒；`uv run --no-project python3.13 tool/screens.py --out build/screens/<名字> -- flutter test integration_test/screens_test.dart -d <设备> --dart-define=SN_BASE_URL=…` 看到这一行就用 adb 截屏，带系统栏，和真机看到的一样。要深色的，先 `adb shell cmd uimode night yes`。它会往实例里写数据，每次用全新的实例。实例带 `--attachments` 时第一篇里有一段「Web」传的录像，要用到下面说的电脑上生成的视频。
- 官网的截图（2026-12-06）：中英文各一套，界面语言和示例数据都跟页面一致，放在 `apps/site/app/assets/screenshots/en/`、`zh/`。都是 2 倍的无损 WebP，每张一份：页面上和图片预览里看的是同一张，都按一半的尺寸显示（构建时从文件头读出宽高、除以 2，`modules/image-size.ts`，宽高不是偶数时构建失败），苹果的高清屏上看得清楚。两个脚本都先存 PNG，再用 `cwebp -lossless -z 9` 转（要装 libwebp 的命令行；比同样无损的 PNG 小一半左右，比 sharp 的无损档小 1%–2%）。Web 版：`cd apps/site && yarn shots:web [--lang en|zh-CN]`（`scripts/web-shots.mjs`），每种语言起一个全新的本地实例，浏览器用这种语言登录、把实例的语言偏好设成它，用同步接口写进示例数据（`scripts/lib/samples.mjs`），设备像素比是 2，拍桌面八张（1440×900，图片 2880×1800：图表的预览、开着目录栏的编辑页、深色的全屏阅读、深色的富文本编辑器（鼠标停在代码块上，露出语言名和复制）、分享页（不带会话的新浏览器）、设置 · 偏好、「安全加载」的外部图片（实例向本机的小图床 `apps/web/e2e/image-host.mjs` 要）、私密笔记本（在创建向导里现建））和手机浏览器的登录、主页、笔记三张（Playwright 的 Pixel 7 设备参数，设备像素比换成 2，按原尺寸拼成一张，背景透明），登录页的访问地址换成 `https://note.example.com`。原图在 `apps/site/.screenshots/web/<语言>/`，只想重新拼、重新转时加 `--convert-only`。App：`uv run --no-project python3.13 tool/site_shots.py [--lang en zh-CN] [--port 8795]`，每种语言起全新的带附件的实例，经 `tool/screens.py --screencap` 跑 `integration_test/site_screens_test.dart`（`SN_LANG`），「Web」设好实例的语言、建同一套示例数据，App 拍首页、阅读（深色）、编辑（键盘）、录像（深色）、左滑、断网插图（深色）、验证码器的列表（显示着置顶的那一条）和「+」菜单（深色）；验证码器真的启用一遍（模拟器要设了锁屏密码、录了 1 号手指，测试打印 `SNFINGER`），账号是常见网站配假账号，图标包由本机的实例从上游取（要能上网）；验证码器的页面开着截屏保护、设备里截的是黑的，这条测试把 `windowPlatformProvider` 换成不开保护的，正式的 App 不变；深浅色由测试打印 `SNNIGHT yes|no` 切换，状态栏用系统的演示模式（9:41、满电），结束时恢复；`--screencap` 让 `SNSHOT` 在模拟器上也在设备里截（不带模拟器画的圆角和摄像头开孔）。每张按模拟器的原尺寸（1080×2424）转成 `app-*.webp`，官网上显示成 540×1212。只想重新转换、不重新拍时加 `--convert-only`（读 `build/screens/site-<语言>/`，截图在别处时再加 `--from <目录>`，只能和一种语言一起用），不用模拟器。编辑那张带着 Gboard，拍之前先把键盘切到这种语言（英文 English、中文拼音）：在任意输入框里切，或者 `adb shell settings put secure selected_input_method_subtype <编号>`（编号在 `settings get secure enabled_input_methods` 里 Gboard 那一项的分号后面）。分享卡片：`yarn og-image` 生成 `app/assets/og-en.png`、`og-zh.png`，每种语言的入口页面用自己的那张。
- 官网的浏览器检查（本机，改了官网的界面时跑）：在 `apps/site` 里 `yarn build`，另一个终端 `yarn preview`（wrangler dev，和线上一样带上 `_headers` 和 404 的处理），再跑两个脚本，地址默认 `http://localhost:8790`。`yarn screenshots` 拍中英文、桌面和手机、浅色和深色的整页，加两个 404 页面；`yarn check:lightbox` 检查截图的图片预览（PhotoSwipe，[19](19-decisions.md) D36）：每张截图是 2 倍图，缩略图和链接上的宽高是图片实际的一半，预览里显示的就是这一张，核心点开时才载入；手机（触摸）上点开第一张、左滑切换、双击放大再复原、双指放大，点关闭后焦点回到那张缩略图；桌面上方向键切换、Esc 关闭后焦点回到缩略图，键盘打开时露出焦点框，首屏那张单独一组；中英文的提示文字和加载失败的提示。它还检查页脚的「开源许可」（`scripts/lib/license-checks.mjs`）：清单打开时才下载、文件名只有 hash，中文浅色、英文深色（用键盘打开）、手机上都能打开和关闭，打开后焦点在弹窗上、关闭后回到页脚的按钮；列出的库和产物里打包的一致（官网的运行时依赖都在、版本和 `package.json` 一样，开发依赖一个都不在，列出的版本在 `node_modules` 里确实有），点开 PhotoSwipe 一行看得到它的许可全文。打开时的样子拍在 `.screenshots/lightbox/`。两个脚本都检查控制台没有报错（内容安全策略拦下的会报在这里）、除了 GitHub 的接口和 Cloudflare 的访问统计没有站外请求，共用 `scripts/lib/page-checks.mjs`。
- 编辑器（M10 阶段 6）：`integration_test/editor_test.dart` 也是先扮演 Web 建数据，对同一个实例可以重复跑（标题带这一轮的编号）。要用 `tool/screens.py --port <端口>` 跑：测试打印 `SNNET offline` / `SNNET online` 时去掉、恢复这个端口的 `adb reverse`（断网编辑），打印 `SNKEYS <文字>` 时用 `adb shell input text` 在焦点里打字。CodeMirror 在 Chromium 126 起走 EditContext，脚本里的 `execCommand('insertText')` 它收不到，只能用真的输入法；模拟器的拼音输入法会把字母留在候选里，所以打数字。测试里的「Web」客户端也在设备上，断网时它也连不上。系统 WebView 低于 126 的模拟器（Android 14 的是 113）上测的是纯文本和提示；截图那条也跳过编辑器的几张。
- 中文输入法（M12 阶段 8，M9 的 12 项清单）：`integration_test/ime_test.dart` 经 `tool/screens.py --port <端口>` 跑，模拟器上的 Gboard 要加了「简体中文 拼音」并切到拼音（`securenote-m9` 是这样设的）。测试在编辑页里点出键盘，打印 `SNHOST … ime-keys <记号…>`，`tool/screens.py` 在电脑上按屏幕键盘上的键（代码在 `tool/ime.py`）：键位从键盘窗口的无障碍树里按名字找（Gboard 每个键都有名字：字母就是字母，删除键叫「删除」，回车键的名字随输入框变，认不出时取空格键那一行最右边的键），换屏幕尺寸、Gboard 版本都不用改；按完测试从编辑器取 Markdown 核对，等它符合并且停了 0.8 秒不再变（Inline composing 打开时组合中的拼音也在里面）。长按、点屏幕下部也是电脑上用 adb 做的真实触摸。富文本、Markdown 两种编辑器各走一遍，Gboard 的「Inline composing」关、开各一遍（`ime-inline on|off`：从系统设置的「屏幕键盘」点进 Gboard 的设置按文字找开关，Gboard 自己的设置页不对外公开），做完恢复原来的设置，一共 48 项，约 5 分半钟。平时只改了一种编辑器时加 `--dart-define=SN_IME_EDITORS=rich`（或 `markdown`）、`SN_IME_INLINE=off`。键在无障碍树里没有名字的输入法（比如真机上的第三方输入法）给 `tool/screens.py` 加 `--ime-keys tool/ime_keys/shuangpin14-1080x2400.json`（M9 量的键位和双拼的编码），测试加 `SN_IME_INLINE=keep`、`SN_IME_TITLE=`、`SN_IME_LOOSE=true`（候选词只看上屏的是不是汉字），写法在测试文件开头。
- 附件（M10 阶段 7）：实例要带 `--attachments`（本地模拟的 R2，配置写在根目录的 `wrangler.mobile-test.jsonc`，结束时删掉，已在 `.gitignore` 里）。`integration_test/attachments_test.dart` 用 `tool/screens.py --port <端口>` 跑（断网插入、续传）。选择器是系统的界面，集成测试里从「选好了文件」开始（`UploadController.add` 加上桥的 `beginUpload`、`finishUpload`），和工具栏按钮之后走的是同一条路；工具栏和选择器在部件测试里测。要上传的图片用 `dart:ui` 现画；视频在电脑上用 ffmpeg 现生成（`tool/samples.py`，放在 `build/samples/`，要先装 ffmpeg，带 libx264）：测试打印 `SNPUSH <包名> <名字>`，`tool/screens.py` 看到后生成（已有的不再生成），经 `adb shell run-as <包名>` 从标准输入写进 App 的 `cache/samples/`（`integration_test/support/host_samples.dart`，只有 debug 包能 `run-as`，集成测试就是）。所以带视频的测试都要经 `tool/screens.py` 跑。附件测试用的视频像手机竖着拍的：H.264 High 带 B 帧和 AAC 音轨，画面按 1280×720 存、带 90 度旋转，索引（moov）在文件末尾；截图用的是一段 8 秒的横拍录像。仓库里不放二进制样例。
- 分享（M10 阶段 7½）：`integration_test/share_test.dart` 用 `tool/screens.py --port <端口>` 跑，每次用全新的实例（它数设置 · 分享里有几条）。「发送给…」打开的是系统的分享面板，测试等 App 退到「不活跃」后打印 `SNSHOT` 截一张、再打印 `SNBACK`，`tool/screens.py` 用 adb 按返回键关掉它。访客读分享用不带会话的接口客户端，令牌从链接的 `#` 后面取。
- 应用锁（M10 阶段 8）：`integration_test/applock_test.dart` 用 `tool/screens.py --port <端口>` 跑，模拟器要设了锁屏密码、录了指纹（`securenote-m9`：PIN 1111，录了 1 号手指）。测试打印的标记：`SNFINGER`（`adb emu finger touch 1`，按 1 号手指）、`SNKEY <KEYCODE_…>`（按键：回桌面、最近任务）、`SNFRONT <包名>`（像从桌面点图标一样打开 App：先 `cmd package resolve-activity` 问现在是哪个入口，启动图标可以换；`monkey` 在没有实体键的模拟器上不肯跑）、`SNSHADE expand|collapse`（拉下、收起通知栏）、`SNHOSTSHOT <名字>`（`adb emu screenrecord screenshot` 从电脑上截，系统的指纹框在设备里截屏是黑的）。测试开始前把这台手机上的应用锁关掉（上次中途失败时可能还开着，后面的测试会被锁住）。没设锁屏密码的模拟器加 `--dart-define=SN_NO_SCREEN_LOCK=true`，只测打开时的说明。`bool.fromEnvironment` 只认 `true`，写 `1` 不算。
  - 只有锁屏密码、没录指纹的模拟器（没设锁屏密码的，测之前 `adb shell locksettings set-pin 1111`，测完 `locksettings clear --old 1111`）加 `--dart-define=SN_PIN=1111`：验证时打印 `SNKEYS`、`SNKEY KEYCODE_ENTER`。输 PIN 的是系统另开的「确认 PIN 码」界面、打开时焦点在「取消」按钮上时（M10 在 Android 8 上遇到过），`adb shell input text` 直接打字会落空、回车等于点了取消，再加 `--dart-define=SN_PIN_FIELD=<x>,<y>`，先打印 `SNTAP <x> <y>` 点一下输入框。Android 10 上也是另开一个全屏的输锁屏密码界面，但打开时焦点在输入框里，直接打字就行，不用 `SN_PIN_FIELD`（2026-12-06 实测）。
  - **App 在后台时别 `tester.pump`**：集成测试的 `pump` 要等下一帧，App 到了 `hidden`、`paused`（回桌面、被另一个界面整个盖住，比如系统另开的「确认 PIN 码」）就不出帧，`pump` 一直等着，后面的标记都打印不出来，看着像输出卡住了。App 正要进后台的那一下也一样：pump 开始时还在前台，200 毫秒里进了后台，这一帧就等不到了（收尾时重跑碰上过一次，之前两次通过是时机凑巧）。所以这条测试把帧策略设成 `fullyLive`（框架要的每一帧都画，不用 pump 界面也会更新），`waitFor` 只用计时器等、从不 pump；`pump`、`pumpAndSettle` 只在确定 App 在前台、不会被盖住的时候用。Android 14 起 App 退到后台约 10 秒还会被冻结，回桌面到重新打开之间要快。
  - 想不登录就看锁屏：debug 包可以经 `run-as` 往 `files/settings.json` 写 `{"app_lock":true,"app_lock_after":0}`，App 一启动就锁着。
- 私密笔记本的界面截图（M11 阶段 4）：`integration_test/vault_screens_test.dart` 走一遍创建向导（真的 Argon2id）、首页、解不开的条目、文件夹、笔记页、搜索、解锁页，同样经 `tool/screens.py` 跑。服务端上的私密笔记本会留下来，每次用全新的实例。部件测试 `test/vault_test.dart` 用真的加解密（`flutter test` 下 libsodium 能加载）和假的服务端（`test/support/fake_vault.dart`），二级密码的派生换成 HKDF；「Web」用同一把 Vault Key 往假服务端放密文。阅读视图第一次用时要加载渲染器，截图前等它画出内容（和 `screens_test.dart` 一样查 DOM），不能只等几秒。
- 指纹解锁（M11 阶段 5）：`integration_test/vault_device_test.dart` 也经 `tool/screens.py --port <端口>` 跑，模拟器的要求和应用锁的一样（`SNFINGER` 按 1 号手指，`SNHOSTSHOT` 截系统的指纹框），`SNNET offline|online` 断网、联网。每次用全新的实例。走一遍打开、关掉指纹解锁，上锁后自动弹指纹框，断网时按指纹解开、读写，联网后用凭据续上服务端的解锁态并推上去，修改二级密码，重新生成恢复密钥，Keystore 里的密钥没了时退回二级密码。部件测试 `test/vault_device_test.dart` 的指纹通道是假的（`test/support/fake_vault_key.dart`），覆盖密钥失效、服务端不认凭据、自动弹指纹框的时机、指纹框开着时 App 到了后台、会话失效、没有指纹硬件和没录指纹的手机、修改二级密码时服务端的解锁态过期。
- 目录和全屏阅读（D49）：`integration_test/outline_test.dart` 经 `tool/screens.py --port <端口>` 跑，核对跳转、正在看的一节、系统返回键、从编辑进出，顺便截图。跑之前先 `adb shell settings put secure immersive_mode_confirmations confirmed`，不然系统的全屏提示会收走返回键。
- D46 在 App 这一边的界面截图（2026-12-15）：`integration_test/d46_screens_test.dart` 经 `tool/screens.py --port <端口>` 跑（`SNNET` 断网、联网），每次用全新的实例，实例加 `--auth-limit 60`（要登录三次）。拍设置里的「编辑」、编辑区底部留白（富文本、Markdown 各三档，用 JS 收起键盘、滚到最后）、还没输入的新笔记、普通区断网新建、私密笔记本断网（只读、新建的说明、不能新建、不能整理）、登录失效（保留到某时、登录页的说明、满 7 天清掉以后）。登录失效是直接调 `Instances.markNeedsLogin` 做的；满 7 天那张用 `withClock` 把失效时间放到 8 天前，再调 `purgeLapsed`。断网后私密笔记变只读时 WebView 改了尺寸，刚变的那一下正文是白的，等 2 秒再截。
- root 提示（M13 阶段 1，[15](15-mobile-client.md) 第 6.8 节）：
  - 证书链的核对在 JVM 上单元测试：`apps/mobile/android` 里 `./gradlew :sn_device:testDebugUnitTest`（`KeyAttestationTest`）。测试里自己写 DER 编码器、现场造根和证书链（EC P-384、RSA 两种根），不放二进制样例；也读仓库里的两份快照。CI（`mobile.yml`）和 `scripts/ci-local.sh mobile` 在构建 debug APK 之后跑。
  - 判断和界面：部件测试 `test/root_check_test.dart`、`test/root_warning_test.dart`。信号是假的（`test/support/fake_root_signals.dart`），默认什么都没找到，别的测试不会弹提醒框。
  - 设备上：`integration_test/platform_test.dart` 里一条调真的通道，原始结果和耗时打在输出里（`SNROOT`）；模拟器上核对证书链读得懂、不提醒。真机加 `--dart-define=SN_PHYSICAL=true`，只核对证书链读得懂。
  - 截图：`integration_test/root_screens_test.dart` 经 `tool/screens.py` 跑，要本地实例。root 的信号换成假的（`runSecureNote(overrides: …)`），登录后看两种提醒框和设置里的一节。
- OTPWard（M13 阶段 2 起，[20](20-otp-authenticator-plan.md) 第 5.1 节）：检查在它自己的仓库里跑（英文的 `docs/building.md`）。模糊测试（2026-12-21 起）也在那里：`scripts/fuzz.sh` 用 cargo-fuzz 跑 13 个目标（要 nightly 工具链和 cargo-fuzz，做法见它的 `docs/fuzzing.md`），不进 CI；改了解析外部输入的代码、发版之前跑一次，查出的崩溃先写成普通的单元测试再修。
  - `scripts/check.sh`：rustfmt、clippy（本机和 Android）、`cargo test`、`cargo deny check`、`cargo audit`，Dart 包的格式、分析和本机测试。
  - `scripts/android-test.sh <设备>`：把 Rust 的单元测试推到 arm64 的模拟器或手机上跑，看 Android 内核上的锁定内存和保护页。
  - 阶段 3 起带上 `otp.json` 跑：`OTPWARD_VECTORS=<主仓库>/packages/shared/vectors/otp.json scripts/check.sh`，`android-test.sh` 也认这个变量（把文件推到设备上一起核对）。没设时这一步显示 `SKIPPED`；这些测试平时标成 ignored，单独用 `--ignored` 跑却没设变量会直接失败，不会悄悄算通过。
  - 示例 App 的设备测试：`cd dart/example && flutter test integration_test -d <设备>`。4 KB 页（Android 10）、16 KB 页（Android 17）的模拟器各跑一次，一次只开一台。带锁屏密码的模拟器冷启动后要先解锁一次，否则 App 的界面起不来（报 `Activity class … does not exist`）。
    - `ward_test.dart`：在应用进程里看锁定内存（`VmLck`），以及 Kotlin 和 Dart 共用同一份状态。
    - `exchange_test.dart`（阶段 4）：用系统文件选择器那样的文件描述符导入、导出，相机画面（直接内存）、PNG、JPEG 识别二维码，经 JNI 交粘贴的迁移链接，换手机的二维码。示例 App 的 `MainActivity.kt` 替测试写文件、生成图片。
  - Android 给每个进程最多锁 64 KiB，OTPWard 里会锁内存的测试一次只跑一个（`memory::test_serial`）。
  - 导入的样本（阶段 4，D45 维护者定的）：每种导入格式至少要有一份不是我们自己写的样本，App 真实导出的、公开的现成样本，或者别的实现生成的都行；自己造的只补边界情况。照着自己对格式的理解造样本，理解错了样本也跟着错，测试照样能过。每份样本的来源列在 OTPWard 的 `docs/testing.md`，样本只用假账号。加密的 Aegis 样本由 `scripts/fixtures/aegis-encrypted.mjs` 用 Node 的 OpenSSL 生成（另一套实现）。
  - 主仓库这边：`scripts/ci-local.sh mobile` 打调试包时三种架构都会编一遍 Rust。
- 验证码器的 App 一侧（M13 阶段 6，[15](15-mobile-client.md) 第 4.9、6.9 节）：
  - 同步：`packages/sn_store/test/otp_sync_test.dart` 对着假服务端（`fake_server.dart` 里的验证码器那一段），加解密用 `test/support/fake_otp.dart`：不加密，信封是带着验证码器 id、条目 id、版本号的 JSON，合并、算不算删除的规则和 OTPWard 一样。真正的合并在 OTPWard 自己的测试和 `otp.json` 里。
  - 界面和状态：部件测试 `test/otp_test.dart`，OTPWard 和平台那一侧都是假的（`test/support/fake_otp.dart`）：恢复密钥的字形编号按位置算出来，测试据此在自带键盘上输入；Keystore 的「密文」是根密钥接上附加数据，附加数据对不上就解不开。
  - 设备上：`integration_test/otp_test.dart` 经 `tool/screens.py --port <端口>` 跑，用真的 OTPWard 和 Keystore，模拟器的要求和应用锁的一样（录了手指的按手指，只有锁屏密码的加 `--dart-define=SN_PIN=1111`）。走一遍启用（复制后看剪贴板约 30 秒后被清空、`VmLck` 是 16 kB）、建一条 RFC 6238 的账号并同步上去、上锁（根密钥清零）、解锁（算得出同一个验证码）、回桌面立即锁、停用。每次用全新的实例。
  - 阶段 7 加了列表、添加（粘贴后剪贴板被清空、手动输入）、编辑页、设置的截图，和扫码页：第一次问相机权限时测试打印 `SNHOST … permission-allow camera`，`tool/screens.py` 在电脑上点「仅在使用该应用时允许」；之后看预览画出来、权限框开着时没上锁。扫到之后的流程在部件测试 `test/otp_scan_test.dart`（假的扫码视图直接说「扫到了」）。模拟器的相机拍不到二维码：默认的 emulated 相机是一段像素动画；`-camera-back virtualscene -virtualscene-poster wall=<图>` 能把图贴进虚拟场景，但贴的位置不在初始视角里，命令行转不动视角（`adb emu sensor set` 不影响场景相机）。从真的相机画面认出二维码在真机上走查。
- 验证码器的导入导出、换手机、恢复、换恢复密钥（M13 阶段 8，[15](15-mobile-client.md) 第 6.11 节）：
  - OTPWard 的 Dart 包装在主机上测（OTPWard 的 `dart/test/exchange_test.dart`）：找回（输错的、对的）、换恢复密钥（放弃、同一套新密钥重来、换上后旧的密文解不开、新的恢复密钥解得开新的槽）、换手机的码（画出来当成相机画面扫回去、读出 id、放进去）、导出加密备份和链接列表再导入（重复的跳过、自己的备份要恢复密钥、HOTP 跳过）、二维码清零。文件描述符用 libc 的 `open()` 拿。
  - 部件测试：`test/otp_transfer_test.dart`（找回、新手机显示码和收下、旧手机授权）、`otp_import_test.dart`、`otp_export_test.dart`、`otp_rekey_test.dart`。假 OTPWard 的恢复密钥槽、中转内容前 32 个字节就是根密钥；导入的「文件」是 `FakeImportFile`；假实例上有恢复、中转、换密钥、删备份的接口（`test/support/fake_otp.dart`）。
  - 设备上：`integration_test/otp_move_test.dart`，和 `otp_test.dart` 一样经 `tool/screens.py --port <端口>` 跑，截图在 `build/screens/otp-stage8/`。系统的文件选择器换成临时目录里的文件（测试里的 `_FilePlatform` 用 libc 的 `open()` 拿描述符，照样交给 OTPWard），别的都是真的。走一遍：导出（核对备份文件里的格式、条数、恢复密钥槽，链接列表的行数）、逐个看二维码；换恢复密钥（两个选项都开，在服务端换上、删备份、验证码不变、标着建议重新绑定）；一个账号「更换密钥」（真的剪贴板粘贴新的链接：名字不变、标记去掉、剪贴板被清空）；导入 Aegis 3.4.3 的加密样本（`support/otp_samples.dart`，输错一次密码；重复的、HOTP、Steam 跳过，分组并入）和自己换之前导出的备份（新的恢复密钥打不开，旧的打得开，除了换过种子的那个都算重复）；授权新手机（另开一个 App 会话，经接口用主密码登录，扮演新手机发起中转；OTPWard 画出换手机的码、当成相机画面扫进去，验证身份、确认后放进中转，新手机那个会话取出来核对长度；这台手机自己的会话发起的，授权页说明原因、不让授权）；导出、显示二维码、授权新手机前都按一次手指（安全审查 A-4）；删掉设备槽当成新手机：显示换手机的码（扫得出来、是这个实例），用新的恢复密钥找回。上一次跑到一半留下的验证码器先重置掉。
  - 两台手机之间真的换（新手机收下旧手机放进来的）：模拟器一次只开一台，留到阶段 9 用模拟器和真机走查；收下的逻辑由部件测试和 OTPWard 的测试管。
- 验证码器的验收（M13 阶段 9）：`tool/otp_acceptance.py` 一条命令跑完（只在模拟器上：要 `adb root`，google_apis 的镜像可以，结束时改回来）。
  - 要找的标记由电脑生成（`tool/otp_markers.py`：随机的种子、发行方、账号名），不写进测试的源码：集成测试和 App 是同一个进程，源码里的字面量本身就在内存里。测试只拿到种子在 Base32 字母表里的序号，逐个点 App 自带的键盘；发行方、账号名由电脑用 `adb shell input text` 打进输入框；恢复密钥由测试把 OTPWard 给的字形序号报给电脑，电脑还原成文字和 32 字节原文。对照是标记账号的条目 id，一定要找得到，证明扫描确实读到了数据。
  - 恶意服务端是夹在 App 和实例之间的代理（`tool/evil_proxy.py`）：平时原样转发，测试经 `/__evil/*` 让它在下一次拉取里加上换过的密文（另一条的密文当成这条的新版本、冒充一条新条目）、旧版本的密文、伪造的墓碑，在换手机的取走里给随机字节和另一次中转的真内容。App 都不收、各出一条通知，本地的密文和版本不变；换手机停在「收不下」。
  - 内存：解锁着、上锁后各读一次 App 进程全部有常驻内容的映射（`/proc/<pid>/smaps` 里 Rss 大于 0 的，经 `/proc/<pid>/mem` 读，root 读得到不可访问的页）。种子（原始字节、Base32）、恢复密钥（文字、带短横线的、32 字节原文）都不许出现；发行方、账号名如实记下（看得见的条目解开后在 Dart 的堆里，[05](05-threat-model.md) 第 8.5 节）。
  - 文件和日志：上锁后经 `run-as` 读 App 的全部目录（`scan @`），读整个 logcat：种子、恢复密钥、发行方、账号名都不许出现。
  - 服务端：测试实例的数据放在指定目录（`test-instance.ts --persist-dir`），停掉后扫里面的全部文件（本地的 D1 和它的 -wal、R2 里的备份文件）：四样都不许出现，条目 id 在 D1 和备份里都要找得到（测试里做过一份实例备份）。
  - 结果写进 `build/acceptance/otp-api<级别>.json`，截图在 `build/screens/otp-acceptance-api<级别>/`。
- 模拟器刚启动时设了锁屏密码的（`securenote-m9`）要先解锁一次：用户的存储没解开时 App 的入口解析不出来，`flutter test` 报「Activity class … does not exist」。`adb shell input keyevent KEYCODE_WAKEUP`，上滑（`adb shell input swipe 540 2000 540 400 300`），`adb shell input text 1111`，回车。
- 验收（M10 阶段 8，路线图的验收标准：断网时可读可写，联网后与 Web 端的数据一致）：`uv run --no-project python3.13 tool/acceptance.py [--port <端口>]`（先 `source /tmp/env.sh` 或自己把 flutter、adb 放进 PATH，设好 `ANDROID_SERIAL`）。它起一个全新的本地实例、转发端口，经 `tool/screens.py` 跑 `integration_test/acceptance_test.dart`，测试通过后在电脑上再读一遍服务端逐项核对，最后停掉实例、去掉转发，没过时退出码非零。
  - 测试走一遍：「Web」建两个文件夹、四篇笔记；App 登录同步后断网，读一篇，新建文件夹、新建一篇富文本、改一篇的正文、左滑移动一篇、删掉一篇；同时「Web」改同一篇的正文、新建一篇、给文件夹改名；联网同步后，那篇是 Web 的版本，App 的改动另存成冲突副本，首页有提示；最后本地库和服务端逐字段一致（`package:sn_store/testing.dart`，和 `sn_store` 的真实实例测试共用）。截图在 `build/screens/acceptance/`。
  - 断网期间的「Web」在电脑上：集成测试里扮演 Web 的接口客户端也在手机上，和 App 走同一个转发的端口，App 断网它也断了。测试打印 `SNWEB <包名> <命令>`，`tool/screens.py` 在电脑上跑 `tool/web-actor.ts`（直接调本机实例的接口，主密码在 `tool/test-password.ts`），把它打印的一行 JSON 经 `run-as` 写进 App 的 `cache/web/<命令>.json`，测试看到文件接着走。给「Web」另开一个转发端口不行：实例只认规范地址，端口不同就是 421。
  - 「断网」是去掉端口转发：adb 的转发不走设备的网络，打开飞行模式拦不住它。
- 真机（M10 阶段 8，无线调试）：和模拟器一样用 `adb reverse` 连本机的实例（无线调试也支持），`ANDROID_SERIAL` 换成手机在 `adb devices` 里显示的名字。测试里模拟的点击、输入不算用户操作，屏幕照样按超时熄灭、App 跟着到后台：测之前临时把屏幕超时调长（`settings put system screen_off_timeout`），测完改回原来的值。附件测试在真机上加 `--dart-define=SN_PHYSICAL=true`：最后「交给系统打开一个没人认领的类型」在真机上常有 App 认领，会真的打开它。应用锁的测试要按手指，`adb emu finger` 只对模拟器有用。
- 缓存加密（M12 阶段 5）：`attachments_test.dart` 最后扫一遍 App 的全部文件（数据目录、缓存、WebView 的目录），找不到几个附件的明文；「Web」一侧上传用的临时文件传完就删，测试自己放的视频样例先删掉。几条带实例的测试要各用全新的实例（前一条留下的附件、私密笔记本会让后一条失败）。
- 验证码器的平台通道在 Activity 重建时（安全审查 A-10）：`integration_test/otp_channel_test.dart` 不要实例，经 `tool/screens.py` 跑。选文件、新建文件、选图片的系统界面开着时，测试打印 `SNHOST … font-weight 300`，脚本打开系统的「粗体文字」（清单的 configChanges 里没有它，回到 App 时 Activity 被重建，和换壁纸、改主题色一样；Android 17 的模拟器上「不保留活动」不销毁被盖住的 Activity），再按返回键取消，结果要照样回到 Dart（旧代码三处都等不到）；结束时 `font-weight off` 去掉这项设置。
- 交出去的副本（M12 阶段 5）：`integration_test/hand_offs_test.dart` 不要实例，经 `tool/screens.py` 跑，带 `SN_PIN` 时解锁输它。测试打印 `SNHOST … frozen-off`，脚本回到桌面、等 App 被冻住（`dumpsys activity processes` 里的 `isFrozen`）、息屏，看副本多久没了，再亮屏、解锁、回到 App；结果里有设备上的时间和 logcat 里兜底清理（`SecureNoteHandOffs`，只记个数）的记录。没有冻结的系统上照样跑。实测的结果见 [15](15-mobile-client.md) 第 4.8 节。
- 接收分享（M12 阶段 6，[15](15-mobile-client.md) 第 5.10、5.11 节）：`integration_test/receive_test.dart` 经 `tool/screens.py --port <端口> --ask-notifications` 跑，实例带 `--attachments`，每次用全新的（最后会建私密笔记本）。
  - 分享由分享探针发出：`apps/mobile/tool/share_probe`，一个最小的 App，文件放在自己的私有目录里，经自己的 ContentProvider 给出、带临时的读权限，和相册、文件管理器一样。用 App 的 Gradle 包装器构建：`apps/mobile/android/gradlew -p apps/mobile/tool/share_probe assembleDebug`，再 `adb install -r apps/mobile/tool/share_probe/app/build/outputs/apk/debug/app-debug.apk`。
  - 测试打印 `SNHOST … share <single|multiple|text> <文字> <标题> [文件名=样例…]`，脚本把样例文件（`tool/samples.py` 用 ffmpeg 现生成的图片，`t:` 是给定的内容，`rand:<MiB>` 是随机内容的大文件）经 `run-as` 放进探针，再让它分享；`raw=<地址>` 额外塞一个原样的地址（测 `file://` 被拒收，探针照恶意 App 的做法关掉了系统的检查）。
  - 另用 `notifications`（允许显示通知）、`permission-allow`（在系统问能不能显示通知的框里点「允许」，找 `permission_allow_button`）、`keep-alive`（上传的前台服务开没开、进程冻没冻住、通知栏里那一条的标题，看 `dumpsys activity services`、`dumpsys notification`）、`wait-frozen`（等 App 被冻住再带回前台）。
  - 走一遍：文字和标题；四个文件加一个 `file://` 地址；第一次加附件时的通知询问（点「允许」，截图）；200 MiB 的大文件保存后在后台传完（前台服务开着、没被冻住，传完就关）；开着服务回到桌面 2 分多钟不被冻住、关掉后被冻住（`SN_KEEP_ALIVE_CHECK=false` 跳过这 5 分钟左右）；取消；私密笔记本；最后扫一遍 App 的全部文件。
  - 系统 WebView 低于 126 的设备（Android 10 的模拟器是 91）上正文由 Dart 版拼成 Markdown 笔记：测试看保存页的提示、存好的源码、附件传上去、笔记页的提示（截图 `receive-no-webview`、`receive-no-webview-note`），再试保活。
- 通知的授权（M12 阶段 6）：Android 13 起 App 第一次加附件时会问能不能显示通知，没人点测试就停在系统的询问框上。`tool/screens.py` 在 `flutter test` 装好 App（打印 `Installing ….apk`）之后先 `pm grant` 允许，所有带附件的集成测试照常跑；要看这个询问时加 `--ask-notifications`。
- 续传：`integration_test/upload_resume_test.dart` 分两次跑，都加 `--no-uninstall`，`--dart-define=SN_PHASE=1`、`2`。第一次插入 96 MiB 的文件，服务端收到第一片后打印 `SNKILL <包名>`，`tool/screens.py` 用 `adb shell am force-stop` 结束 App（测试也跟着结束，这一次以失败告终是预期的）；第二次 App 重开、自己接着传。
- 截图要带附件的几张（图片按钮的来源面板、断网时等着上传、上传被拒绝的通知、设置里的附件一节）时，实例带 `--attachments`，`tool/screens.py` 加 `--port`。实例没启用附件时这几张跳过。
- 集成测试在设备上用 `tester.longPress` 长按一行、弹出面板、再关掉之后，这一行的 `tester.tap` 不再触发（别的行照常）；同样的步骤在部件测试里、在普通 App 里用 adb 真的触摸都正常，是测试的模拟长按在设备上的问题，写测试时绕开。集成测试的绑定默认也不把 adb 的真实触摸交给 App（`shouldPropagateDevicePointerEvents` 默认是 false）。
- 私密附件（M11 阶段 6）：`integration_test/vault_attachments_test.dart` 经 `tool/screens.py --port <端口>` 跑（`SNPUSH` 放视频样例，`SNBACK` 从别的应用回来），实例带 `--attachments`，每次用全新的。「Web」一侧是手机上另一个会话，自己用二级密码解锁、在本机加密后传附件。走一遍：阅读时私密的图片显示、约 3 MB 的视频能拖到最后一块里（边下边解，不进缓存；样例 `chunks.mp4` 由 `tool/samples.py` 生成）；插入的图片、视频只传密文，「Web」解开和原来的一样；文件卡片先说明会以明文交出去；上锁后编辑页清理过、交出去的副本删掉，扫一遍 App 的数据目录找不到这几个附件的明文（测试自己放的视频样例先删掉）。部件测试 `test/vault_attachments_test.dart` 用真的加解密，`sn_store` 的 `vault_attachments_test.dart` 测上传队列。部件测试里上锁时的清理碰到真的文件读写会在假时钟下卡住，所以那几处删目录用同步的写法；回环服务的解密要边 pump 边放开真实时间（测试里的 `io`），不能整个包在 `runAsync` 里（里面查本地库会和假时钟互相等）。
- 私密页面的保护（M11 阶段 7）：`integration_test/vault_guard_test.dart` 经 `tool/screens.py --port <端口>` 跑，模拟器要 Android 14 起、设了锁屏密码、录了指纹（`securenote-m9`）。先构建、装好无障碍探针（M9 写的，搬到了 `apps/mobile/tool/a11y_probe`，用 App 的 Gradle 包装器，不用另外下载）：`apps/mobile/android/gradlew -p apps/mobile/tool/a11y_probe assembleDebug`，`adb install -r apps/mobile/tool/a11y_probe/app/build/outputs/apk/debug/app-debug.apk`。同一个实例可以重复跑（私密笔记本建过了就用同一个二级密码解锁，标题带这一轮的编号）。测试打印 `SNHOST <包名> <名字> <查询> [参数]`，`tool/screens.py` 在电脑上用 adb 查完，结果经 `run-as` 写回 App 的 `cache/host/<名字>.json`：`window`（窗口有没有 `FLAG_SECURE`，看 `dumpsys window`）、`black`（设备里截的屏中间一段是不是全黑）、`ime`（输入法拿到的输入框设置，看 `dumpsys input_method`）、`a11y <组件>|off`（开关探针的服务）、`probe <标记>`（让探针把无障碍树打到日志里，看有没有这个标记；WebView 的树要查过一次才建好，测试查两遍）、`finish-activities 1|0`（「不保留活动」，测 Activity 重建）、`screenshot`（用户截屏）。走一遍：截屏保护跟着私密页面；截屏的询问、允许一次、按指纹、截完恢复；从私密笔记直接进最近任务卡片上是锁；Activity 重建后保护还在；开着探针的普通服务时盖住、提示，探针读不到私密笔记的标记（标为敏感），普通笔记的读得到（对照）；指纹、二级密码两种验证；上锁后再进来又问，解锁页上写着；冒充的服务没有「继续」；「去关闭」回来直接进去；输入法的设置；息屏立即上锁。
  - 截屏要用电源键加音量减（`input keycombination KEYCODE_POWER KEYCODE_VOLUME_DOWN`）。M9 用的 `KEYCODE_SYSRQ` 在 App 有焦点时先交给了 App（Flutter 当作 Print Screen 键收下），系统不截，Android 17 的镜像上实测。组合键偶尔不被认成截屏，`screens.py` 看到没存下图就再按，最多三次；测试期间系统截屏存下的图，结束时删掉。
  - 私密页面开着截屏保护，设备里截屏是黑的：`SNSHOT` 在模拟器上改为从电脑上截（`adb emu screenrecord screenshot`）。真机上私密页面的截图仍是黑的。
  - 部件测试 `test/vault_guard_test.dart` 的窗口、无障碍平台是假的（`test/support/fake_guard.dart`），覆盖页面范围、遮罩的几种情况（含截屏预览、放开期间）、息屏、截屏的询问和放开、无障碍的各种服务和验证、输入法；`test/a11y_trust_test.dart` 测可不可信的判断。
- 验收（M11 阶段 9，路线图的验收标准：断网时可以用指纹解锁，并查看已同步的私密笔记；上锁后本地没有明文残留）：`uv run --no-project python3.13 tool/acceptance.py --vault`。实例带附件，跑的是 `integration_test/vault_acceptance_test.dart`，核对都在测试里做，截图在 `build/screens/vault-acceptance-api<API 级别>[-device]/`。
  - 「Web」一侧是 `tool/web-actor.ts` 的 `vault-seed`、`vault-dump`，直接调 Web 的代码（`vault-setup.ts` 的 `prepareVault`、`vault-library.ts` 的 `VaultLibrary`、`vault-attachments.ts`、`upload.ts`），只补上 Node 里发请求的那一层：「Web 一侧解开一致」核对的是 Web 的实现，不只是两边共用的加密向量。`vault-seed` 建私密笔记本、一个文件夹、两篇富文本笔记和一张加密上传的图；名称、标题、正文、图片的字节、二级密码每次都随机，测试拿它们当明文的标记。
  - 测试走一遍：App 登录，用二级密码解锁（真的 Argon2id）、同步下来，看图；打开指纹解锁；立即上锁（服务端也上锁）；断网，按指纹解开、看图（缓存里的密文现解密），改一篇、插入一张图；联网，用设备凭据续上服务端的解锁态，图传上去、改动推上去；`vault-dump` 用二级密码解开，文件夹、两篇笔记、两张图都和 App 里的一致。
  - 上锁后找明文：本地库的每张表的每一列（库整个是加密的，读文件看不出来，要从库里读），全文索引用 `MATCH` 查；电脑上用 `run-as` 把 App 的数据目录（含 WebView 的目录、缓存、临时目录）、设备加密的目录、外部存储里 App 的目录整个读出来（`tool/screens.py` 的 `scan`），文字按 UTF-8 和 UTF-16LE 找（WebView 的存储用 UTF-16），图片找明文中间的一段字节；logcat 的整个缓冲区。对照：测试故意放一个 UTF-8、一个 UTF-16 的文件，往 logcat 写一行，这几个要找得到，证明真的读到了、编码也对。
  - 真机：`ANDROID_SERIAL` 设成手机，指纹由人来按（`tool/screens.py` 打印提示，测试最多等 5 分钟）；熄屏会让私密笔记本上锁，熄屏时间临时调成 30 分钟，结束后改回原来的值；私密页面开着截屏保护，设备里截的图是黑的。
  - 没有指纹硬件的设备只用二级密码：断网时解不开、解锁页说明要联网，联网解开后再断网，接着看和改。有指纹硬件、但系统建不出要按指纹的密钥的模拟器加 `--password-only`，照这条路跑：Android 10 的镜像（`securenote-api29`，另试过 `google_apis_playstore` 的）就是这样，它的指纹 HAL 存不下录入的指纹（日志里 `Could not open fingerprints storage`），`authenticatorId` 总是 0，App 打开指纹解锁时提示先录指纹（2026-12-08 查到的）。这是模拟器的问题，真机没有前 Android 10 的指纹解锁算没验证。
  - 在别的模拟器上走指纹：`adb shell locksettings set-pin 1111`，系统设置里录 1 号手指（`am start -a android.settings.FINGERPRINT_ENROLL`，确认 PIN 后按提示 `adb emu finger touch 1`），再锁屏、在锁屏界面用 PIN 解一次锁（照真手机开机后的样子；Android 12 上开机以来只用 PIN 解过锁正是要覆盖的情况，[15](15-mobile-client.md) 第 6.1 节），然后跑；跑完 `locksettings clear --old 1111`，指纹跟着删掉。2026-12-08 在 Android 12、14、15、17 上通过。系统的 WebView 太旧、没有编辑器时（Android 14 模拟器上的是 113），笔记页只有说明，改动和插入图片走同一套加密写入（`saveContent`、上传队列），不经过编辑器。
- 普通区与私密笔记本之间移动（M11 阶段 8）：`integration_test/zone_move_test.dart` 经 `tool/screens.py --port <端口>` 跑，实例要带 `--attachments`（备份放在存储桶里），每次用全新的实例（私密笔记本建在服务端上）。「Web」是这台手机上另一个会话：在普通区放一篇带图片的笔记（给它建分享、做一份备份）、一个文件夹（子文件夹、回收站里的一篇）、一篇引用了不存在的附件的笔记，在私密笔记本里放一篇带附件的。App 移入那篇（顺带删除全部备份）、移入文件夹、移入附件丢了的那篇（结果里的提示）、移出私密的那篇；每一步由「Web」核对服务端：原来的笔记和附件 404（安全清除）、分享撤销、备份删了，另一边拉到的新条目用 Vault Key 解开和原来的一样，服务端存的附件是密文。最后扫一遍 App 的目录，找不到移入的那篇的明文。部件测试 `test/zone_move_test.dart` 覆盖失败的几种情况（有没推上去的改动、新建被拒绝、删除没推上去）、再次验证、笔记页里移、移的时候离开 App；`sn_store` 的 `test/zone_move_test.dart` 测本地库这一层。
- 本地库的密钥只在手机解锁时可用（M12 阶段 4，D44）：
  - `integration_test/device_key_test.dart` 只测 Keystore 的那把密钥：解锁、锁着、再解锁，`SN_CLEAR_PIN=1` 时还去掉、再设回锁屏密码。每一步打印 `SNPROBE`，各版本的结果记在 [15](15-mobile-client.md) 第 4.7 节末尾的表里。
  - `integration_test/local_data_test.dart` 对着实例走一遍：
    1. 断网新建一个文件夹，息屏：App 的进程里没有打开着的库文件，记下 1 个没推上去；
    2. 锁着时跑后台同步的入口：跳过；
    3. 解锁：库打开，推上去；
    4. `SN_CLEAR_PIN=1` 时去掉锁屏密码，分两段，各自之后设回锁屏密码（又包起来，首页的提示消失）：
       - 照真实的顺序：解锁着、App 在后台时去掉，再回到 App。库开着，用手里的库密钥换成明文（Keystore 那把被删了也一样），改动推上去，首页提示这一项暂时不起作用；
       - 库关着时：息屏，锁着时去掉，再亮屏。密钥还在、能用的（Android 15、17）换成明文、推上去；被删了（Android 12、14）或者还在但解不开（Android 10）的，库删掉重建、通知写明丢了 1 个。
  - 两条都经 `tool/screens.py --port <端口>` 跑，加 `--dart-define=SN_PIN=<锁屏密码>`。新加的查询：
    - `unlock [PIN]`：亮屏、叫出输锁屏密码的界面、输 PIN，确认锁屏界面关掉了；没关掉就划一下，再不行熄屏再亮屏重来，三次都不行就报错（App 被挡在锁屏后面不出帧，测试里等界面的地方会一直等）；
    - `pin set|clear <PIN>`：`locksettings`；
    - `fds`：`run-as` 看 `/proc/<pid>/fd` 里打开着的 `.sn` 文件。
  - 去掉锁屏密码时系统会删掉录过的指纹，`SN_CLEAR_PIN=1` 只在没录指纹的模拟器上跑：Android 10、12、14、15 是 `securenote-api29`、`securenote-api31`、`securenote-m9-api34`、`securenote-api35`（先设 PIN，跑完去掉），Android 17 是专门建的 `securenote-d44-api37`（PIN 1111）。2026-12-06 五个版本都通过了。
  - 真机：`ANDROID_SERIAL` 设成手机，不传 `SN_PIN`、不加 `SN_CLEAR_PIN`；息屏由 adb 按，要解锁时 `tool/screens.py` 打印提示，由人用指纹或锁屏密码解开（`unlock` 在真机上等锁屏界面消失，最多 2 分钟）。
  - 测试给自己设了 15 分钟的总超时；等库的状态时直接读 provider 的当前值，不等它的 future（库正在重建时那个 future 可能等不到）。
  - 部件测试：
    - `test/local_data_test.dart`：息屏关库（有没上传的先同步一次；断网时照常关库、记下 1 个）、关着时写入等着、解锁后打开并同步、开着的笔记页原样还在；设置关着、没设锁屏密码时不关；设置的说明和开关；去掉锁屏密码后首页的提示；重建后的通知。
    - `test/store_keys_test.dart`：两种存法和换存法，含去掉锁屏密码的几种情况；没有锁屏密码时还解不开、报「锁着」，按失效处理。
    - `test/store_opener_test.dart`：锁着、密钥失效、以前的明文密钥。
    - 都用假的 Keystore `test/support/fake_device_keystore.dart`，它照实测的表现。
    - `sn_store` 的 `test/suspendable_test.dart` 测可以暂停的连接。
  - 部件测试的本地库现在是连接可以关掉、再打开的内存库（`sn_store` 的 `testing.dart` 里的 `suspendableMemoryStore`）。部件测试里息屏之后要 `unlockPhone()`，库才重新打开，否则查库的操作一直等着。
- Android 14、17 的模拟器上截的图整体暗约 7.5%（白色截出来是 236），键盘弹出时截的也不暗；阶段 5 就有，和 App 无关，像是模拟器合成画面的方式。看截图时心里有数。
- 开发机同时连着真机（无线调试）时 adb 会报「多台设备」，命令前设 `ANDROID_SERIAL=emulator-5554`。
- **发布版的走查**（M12 阶段 7，每次发布前，[16](16-deployment.md) 第 14.2 节）：集成测试只能跑调试版，R8 的混淆、资源压缩只在发布版里有，所以把 `tool/release.py build` 出来的安装包装到模拟器上，用 adb 手动走一遍。发布版只允许 HTTPS，但 App 自己的网络请求由 Dart 发、不受这条限制，`http://localhost` 的本地实例照样连得上。adb 输入不了中文，起实例和造数据时设 `SN_TEST_PASSWORD=<只有 ASCII 的密码>`（`tool/test-password.ts`），两边用同一个。2026-12-06 在 Android 17 的模拟器上走过：
  - 连接、登录、同步下来「Web」写的笔记（`tool/web-actor.ts compat-seed`）；阅读视图、编辑、保存后服务端读到改动；
  - 私密笔记本：用二级密码解锁，私密笔记和加密的图片显示出来；打开指纹解锁，断网时用指纹解开；
  - 接收分享：分享探针发文字和两个文件，存成笔记，两个附件传完；
  - 锁屏、解锁后本地库照常打开；等 15 分钟一次的后台同步跑一次（`WM-WorkerWrapper` 报 `SUCCESS`，实例收到请求）；
  - logcat 里 App 的进程没有 `ClassNotFoundException`、`MissingPluginException` 之类的错误。
- 2026-12-08（1.0.0 的 arm64 包）在真机（Android 17）上照上面走了一遍：用 `upgrade-seed` 造的数据（普通区带图的笔记、私密笔记本带加密的图），编辑后服务端读到改动；私密页面截屏是黑的（禁止截屏生效）；打开指纹解锁时先向服务端登记设备凭据再按指纹，断网时按真指纹解开；分享探针发文字和两个文件，存成笔记、两个附件传完；锁屏后由人解锁，本地库打开，私密笔记本已上锁、自动弹指纹框；结束 App 进程后 7 分钟后台同步跑了一次（`SecureNote background sync: ok`）；App 的进程没有报错。另在 Android 12 的模拟器上（设 PIN、录指纹，开机后只用 PIN 解过锁，正是发布前修过的那种情形，[15](15-mobile-client.md) 第 6.1 节）走了登录、同步、旧 WebView 下的纯文本、二级密码解锁、打开指纹解锁、断网指纹解锁，都正常。真机上用 adb 打字时，手机上的第三方输入法会把字母当拼音转换，打英文时临时用 `ime set` 换成 Gboard，打完换回来。设置里带开关的行，当时点文字那里不会切换、只有点开关本身才行（用 adb 按无障碍节点的中心点去点会点空）；之后改成了共用的 `SwitchTile`（`lib/core/ui/grouped_list.dart`），点整行都能切换，部件测试 `test/switch_tile_test.dart`。
- 集成测试的绑定默认只在测试主动 pump 时出帧：测试里用 `Future.delayed` 等的时候屏幕不更新，要截图看过程时把 `framePolicy` 设成 `fullyLive`。
- 集成测试的绑定默认只把测试代码合成的触摸交给 App，设备上的真实触摸（电脑上用 `adb shell input` 点 App 自己的界面）到不了，WebView 里的长按、点按也就没有反应；要用 adb 点 App 的测试把 `shouldPropagateDevicePointerEvents` 设成 `true`（`ime_test.dart`）。系统的界面（键盘、系统的对话框）是别的窗口，不受影响。
- 后台同步（workmanager 的周期任务）要手动看（阶段 4 做过一次）：集成测试加 `--no-uninstall` 跑完登录，App 留在模拟器上。`flutter test` 结束时会强制停止 App，系统随之清掉它排着的任务，要先打开一次 App，WorkManager 才重新排上。然后按 Home、`adb shell am kill cc.maxsky.securenote` 杀掉进程（不能用 force-stop），等它按时跑（周期 15 分钟），看 logcat 里的 `SecureNote background sync:`。`cmd jobscheduler run -f -n androidx.work.systemjobscheduler <包名> <任务 id>` 强制执行没用：WorkManager 发现还没到时间，会推迟，什么都不做。
- 部件测试里的假时钟：真实的文件读写不会完成，本地库用 drift 的内存库（`NativeDatabase.memory()`，同一个 isolate 里同步执行），登出时删库也换成假的。drift 的 `watch()` 在测试代码里直接 `.first` 等不到结果，测试里查库用 `get()`。平台通道没有另一侧，排序的通道换成退回的比较规则。测试结束前先把界面换掉再 pump 一下，关库、取消定时器时留下的零延时定时器要在检查「还有没走完的定时器」之前走完。

`mobile.yml` 的步骤：构建编辑页的 WebView 入口（`yarn build:mobile-editor`），装 Flutter（从官方仓库按版本标签取，不用第三方的 action）；Flutter、pub 的下载、Gradle、原生库的构建钩子的产物各自缓存（钩子的产物是 sqlite3 从 GitHub 发布页下载的 SQLite3MultipleCiphers 和现编的 libsodium，按锁文件、pubspec 和 Flutter 版本缓存，命中时不再下载；2026-12-01 有一次下载被 GitHub 回了「618 jwt:expired」，整个工作流失败。只由这里存、Gradle 的键变了先取上一份，见上面）；`dart format` 检查；**生成的代码是否最新**（运行 `apps/mobile/tool/generate.sh`：接口客户端、界面语言、Riverpod 和 drift 的生成代码都入库，重新生成后和入库的不一样就失败）；`flutter analyze`；上面第一行的测试；照 OTPWard 的 `rust-toolchain.toml` 装 Rust 工具链（构建 APK 时由它的构建钩子编译）；构建 debug APK；Kotlin 的单元测试（`:sn_device:testDebugUnitTest`，root 提示的证书链核对，见上面）；Gradle 的缓存要存新的一份时腾磁盘空间。

M9 的中文输入法 12 项清单 M12 阶段 8（2026-12-07）改写成了本机的集成测试 `ime_test.dart`（见上面），不进 CI：要模拟器和真的输入法。编辑器、输入法相关的改动之后在本机跑。搜狗、百度、讯飞等有国产手机时用同一个测试跑（键位文件照 `tool/ime_keys/` 里现有的那份写）。

M10 结束时（2026-12-01）的快照，之后的数字以 CI 和本机的输出为准：App 的部件测试和单元测试 113 条，本地包 `sn_crypto` 121 条、`sn_api` 15 条、`sn_store` 75 条（另有对真实本地实例的 1 条），编辑器包里桥的网页一侧 9 条。集成测试在 Android 17 模拟器上全部通过（截图浅色、深色各一遍）；真机（Android 17）上跑过连接、同步、编辑器、附件和验收；Android 14、8 的模拟器上跑过平台通道、连接、同步和截图，编辑器和附件因为系统 WebView 低于 126 只测纯文本和提示；Android 8 上另跑过分享和应用锁（PIN）。

M11 结束时（2026-12-05）的快照：App 的部件测试和单元测试 179 条，本地包 `sn_crypto` 132 条、`sn_api` 15 条、`sn_store` 112 条（另有对真实本地实例的 1 条）。M11 的验收在 Android 17 的模拟器、Android 8 的模拟器（只用二级密码，没有编辑器）和真机（Android 17，真的指纹）上通过；各阶段的集成测试（私密笔记本的界面、指纹解锁、私密附件、私密页面的保护、移动）在 Android 17 的模拟器上通过。

**生产的上线（`release` 分支）**

- 2026-11-29 起，实例（`securenote`）和官网（`securenote-site`）都由 Workers Builds 从 `release` 分支部署，控制台里的生产分支是 `release`。推 dev、master 只触发上面的工作流，不上线。
- 改了要部署的东西（服务端、前端、它们用到的包、`wrangler.jsonc`、迁移、官网），本机检查全部通过后推 master，等 master 上这次触发的工作流全部通过（E2E 的移动视口要手动跑一次，见上面），再把 master 快进到 `release`：`git push origin master:release`。`release` 只快进到这样的提交，不单独触发 CI。只改文档的提交不推 `release`。
- 查 CI（本机 2026-12-03 起装好了 `gh` 并已登录）：`gh run list --branch master --limit 8`，看这次提交触发的每个工作流都是 success；失败时 `gh run view <id> --log-failed`，失败现场用 `gh run download <id>` 下载。部署本身的结果 gh 查不到，在 Cloudflare 的控制台里看。
- 推 `release` 之前，在汇报里写明查的是哪个提交、哪几个工作流通过了。
- 本机照跑各工作流的检查：`bash scripts/ci-local.sh [server web site docs mobile joint e2e audit desktop | all] [--install]`，不带名字时跑 server、web、site、docs、mobile、joint。步骤和各工作流一样，每步一行结果，日志在 `${TMPDIR:-/tmp}/securenote-ci/`；和 CI 不同的是 joint、e2e 用仓库根目录已有的 `.dev.vars`，e2e 两个视口一起跑、用这一次 build-web 的产物（`yarn e2e --skip-build`），不再构建一遍。同时跑两份 ci-local（或者 ci-local 和 `yarn e2e`）时要注意：build-web 会重新生成 `apps/web/.output`，正在跑的端到端、联合测试用的就是它。2026-12 的 Actions 额度（每月 2000 分钟）12-08 用完，这个月用它代替 CI 做推 `release` 之前的检查，汇报里写明跑的是哪几个、都通过了。

**依赖覆盖（等上游改了就删）**

根目录 `package.json` 的 `resolutions` 里有两类覆盖。第一类是 CI 的依赖漏洞扫描报了高危、而上游的最新版还没修时加的；第二类是为了不打包两份 KaTeX。每次依赖检查时顺带看一眼上游，满足条件就删掉对应的行，再跑一遍三个工作流的扫描命令。

| 覆盖 | 为什么 | 什么时候删 |
|---|---|---|
| `@mapbox/node-pre-gyp/tar` 换成 8.1.12（和 `node-gyp` 用的是同一个版本，树里只有一份 tar） | GHSA-25mm-r35j-6hgm：同步解包遇到出错的条目后一直不结束，7.5.22 起到 8.0 之前都有，只有 tar 8 修了。node-pre-gyp 经 Nuxt 构建用的 `@vercel/nft` 进来，最新版（2.0.3）还要求 tar 7。tar 8 是新的接口，但这里用到 tar 的代码不会运行（nft 只用 node-pre-gyp 找二进制文件的位置），用的也是异步解包，本来就碰不到这个漏洞 | `@mapbox/node-pre-gyp` 改用 tar 8 |
| `miniflare/ws` 换成 8.23.4 | GHSA-25qv-j4h4-x525 等四条：构造的 WebSocket 数据能让进程卡住、崩溃或耗尽内存，8.23.4 修完。wrangler 4.177.0 带的 miniflare 钉着 8.23.1，只在本机开发、测试的模拟环境里用，不进部署的 Worker | wrangler 带的 miniflare 改用 8.23.4 以上 |
| `mermaid/katex` 换成 0.19.4（和编辑器包用的同一个版本） | Mermaid 12.4 依赖 `^0.18.0`，构建里原来有两份 KaTeX：编辑器的 0.19.4，和 Mermaid 只在图表文字里写了 `$$公式$$` 时才动态加载的 0.18.11（约 250 KB，压缩后约 75 KB）。2026-12-03 定的：去掉 Mermaid 那份。Mermaid 只调用 `renderToString`（MathML 输出，不设 `strict`）；0.19.0 唯一的破坏性改动是 strict 模式下缺字的提示方式，碰不到。而且它画出来的公式在 `foreignObject` 里，清理 SVG 时本来就去掉了（[13](13-editor-spec.md) 第 4.5 节），换版本不影响显示。编辑器包 `viewer.spec.ts` 的「图表的文字里写公式」确认图照常画出来 | Mermaid 改成依赖 `^0.19`，或者编辑器包的 KaTeX 升到 Mermaid 依赖的范围之外又回到范围之内（两边一致了） |

**CI 上偶发卡住的端到端**

- 现象：2026-12-01 的一次「端到端（移动）」里，「私密附件：上传的是密文…」连续两次超时，卡在私密笔记本里点「新建富文本笔记」之后编辑页没出来（前面的解锁成功了，没有报错）。之后的两次都通过。原因没找到。
- 本机 7 次都复现不了：正常速度、`taskpolicy -b` 放到慢核心上（整套慢一倍）、`TZ=UTC`。
- `.results` 是点开头的目录，upload-artifact 默认跳过隐藏文件，所以加了 `include-hidden-files: true`，失败现场才传得上去。
- 再出现时：下载 `e2e-results-mobile`，看截图、`error-context.md` 和 `wrangler-mobile.log`（新建笔记时的 `sync/push` 有没有回应）。
- 2026-12-07 复查（M12 阶段 8，维护者定的七项之一）：之后 E2E 工作流跑了二十来次，这条一次都没再出现；这期间的几次失败各有原因（一次是 CI 上装浏览器依赖出错，另几次是响应头、「从备份恢复私密笔记」的按钮被顶栏挡住这些当时真的有的问题），都修了。当时的调用记录是：移动视口在私密笔记本里点了「新建富文本笔记」，等编辑页等了两分钟。查下来网页的接口请求没有超时，服务端的一次请求卡住时页面会一直等，和这个现象对得上，但没有现场证实不了。改成接口请求等响应头最多 30 秒（`shell/core/api.ts` 的 `withTimeout`，和 App 的接收超时一样），到时按连不上处理：保存原样重发、新建提示连不上。再出现的话，用例会以「连不上」的提示失败，不再是一直等到超时，`wrangler-mobile.log` 里能看到是哪个请求没回来。用模拟时钟的用例（闲置自动锁屏）因此要先等接口请求都回来再快进（`e2e/support.ts` 的 `clockForwarder`），不然一次快进 30 秒会把半路的请求判成超时。

## 10. 新旧版本兼容

M12 阶段 3 起（D44）。接口这一层由契约兼容检查管（第 9 节），真的拿两个版本的程序对接用 `apps/mobile/tool/compat.py`，在模拟器上跑（在 `apps/mobile` 里，`flutter`、`adb` 在 PATH 里）：

```sh
uv run --no-project python3.13 tool/compat.py [--server-ref <版本>] [--app-ref <版本>] \
    [--expect works|server-too-old|app-too-old] [--keep]
```

- **实例**：`tool/test-instance.ts --ref <版本>` 起那个版本的，开着附件。做法和网页的升级测试一样（`apps/web/e2e/worktree.mjs` 两边共用）：把那个版本检出到系统临时目录，装依赖、构建网页，用它自己的迁移、配置和 wrangler。
- **App**：带 `--app-ref` 时在系统临时目录建那个版本的工作树，装依赖、构建编辑器的网页，把当前的 `integration_test/compat_test.dart` 拷进去一起构建，装的就是那个版本的调试版。跑之前、跑完都卸掉设备上的 App。
- **用例**：`compat_test.dart` 只用各个版本都有的东西（App 的入口、界面上的 key 和提示文字、截图和「Web」的标记），不引用 App 内部的代码，所以能和旧版本一起编译；改它时要保证还能和基准版本（见下）一起编译。三种期望：
  - `works`：实例那个版本的「Web」（`tool/web-actor.ts compat-seed`）在普通区写一篇，建好私密笔记本、写两篇（一篇带图）。App 连接、登录，普通区那篇同步下来、摘要对，打开它；新建一个文件夹，服务端读得到；用二级密码解锁私密笔记本，两篇同步下来、摘要解开了，打开带图的那篇。
  - `server-too-old`、`app-too-old`：连接时出现对应的提示，一直不出现登录页；再从实例的日志核对 App 只请求了 `GET /api/v1/meta`，没有登录、没有写入。
- 截图在 `build/screens/compat-app-<版本>-server-<版本>/`。`--keep` 留下两个工作树，下次同一个版本直接用。

M12 跑的三组：

| App | 实例 | 期望 | 什么时候 | 结果 |
|---|---|---|---|---|
| 当前 | `v1.0.0-rc.1` | `server-too-old` | 阶段 3 | 通过（2026-12-05）：连接页提示先更新实例，一直没出现登录页；实例的日志里 App 只请求了 `GET /api/v1/meta` |
| M11 完成时 | 当前 | `works` | 阶段 3 | 通过（2026-12-05）：连接、登录、普通区同步下来并打开、新建的文件夹推到了服务端、二级密码解锁私密笔记本、带图的那篇显示出图 |
| M11 完成时 | 当前（版本号改成 1.0.0 之后） | `app-too-old` | 阶段 8 | 通过（2026-12-08）：连接页提示先更新 App，一直没出现登录页；实例的日志里 App 只请求了 `GET /api/v1/meta`。同一天当前的 App 连 `v1.0.0-rc.1` 的实例又跑了一次 `server-too-old`，照样通过 |

每次发布前跑两组，都应该是 `works`（[16](16-deployment.md) 第 6.3 节）：`--app-ref <基准版本>`（旧 App 连新实例）、`--server-ref <基准版本>`（新 App 连旧实例）。基准版本现在是 `v1.1.0`。

### 同一台手机上升级

M12 阶段 8 起。上面的兼容测试每次都先卸掉 App；真实的升级是覆盖安装、本地数据留着，用 `apps/mobile/tool/upgrade.py` 测。设备要设了锁屏密码（库密钥要包起来）：

```sh
uv run --no-project python3.13 tool/upgrade.py [--app-ref <旧版本>] [--keep]
```

1. 起一个全新的、开着附件的实例（当前版本），卸掉设备上的 App。
2. 旧版本（默认是基准版本，现在是 `v1.1.0`）：建工作树（和兼容测试同一套），把 `integration_test/upgrade_seed_test.dart` 拷进去，在那里 `flutter test --no-uninstall`。
   - 「Web」（`tool/web-actor.ts upgrade-seed`）建普通区的文件夹、一篇引用普通图片（明文上传）的笔记、一篇空着的笔记，再建私密笔记本（一篇带加密的图）。
   - App 登录、同步，把两张图取进缓存，用二级密码解锁私密笔记本。
   - 趁联网在私密笔记本里建一个文件夹、推上去；断网：普通区建一个文件夹（私密笔记本这时不能写，核对它拒绝），在空着的那篇里插入一个随机内容的文件（排着等上传）。
   - 对照：App 的目录里找得到普通图片和那个文件的明文。旧版本是 1.0.0 起的（已经有 D44：库密钥包起来、附件缓存加密），对照换成找不到明文：工具看旧版本的代码里有没有 `lib/data/store/store_keys.dart`，经 `--dart-define=SN_OLD_ENCRYPTED` 告诉两步测试。要核对的东西写进 App 的文档目录。
3. 第一步结束时还断着网，工具马上去掉端口转发，免得旧版本的后台同步在两步之间把改动推上去。
4. 新版本：`flutter test integration_test/upgrade_check_test.dart`，覆盖安装，开始时断着网。
   - 对照：旧版本存的库密钥是明文（1.0.0 起的旧版本存的就是包好的）。
   - 打开 App 不用重新连接、登录；库密钥换成了包好的形式。
   - 文件夹、笔记、私密笔记本的内容都在；断网时的改动、上传队列里的文件还排着。
   - 升级前缓存的普通附件（明文）删掉了，离线时就找不到。
   - 联网：普通区的改动和那个文件推上去；私密笔记本用二级密码解锁后，旧版本建的文件夹还在。服务端读到两个新建的文件夹，那篇的正文引用了插入的文件，文件的内容和插入时的一样。
   - 本机读得到三个附件（普通的图重新下载进加密的缓存），缓存里的普通附件都有自己的钥匙；App 的目录里三个附件的明文都找不到。
5. 截图在 `build/screens/upgrade-<旧版本>/`。结束时卸掉 App、停掉实例；`--keep` 留下旧版本的工作树（兼容测试也能接着用）。

这几项里，要旧版本的实例或网页的（`compat.py --server-ref`、`yarn e2e:upgrade`）共用临时目录里的同一个工作树，不能同时跑。

`upgrade_seed_test.dart` 和 `compat_test.dart` 一样，改它时要保证还能和基准版本一起编译。

结果（2026-12-07，Android 17 的模拟器 `securenote-m9`，M11 完成时的版本升到阶段 8 开工时的代码）：通过。旧版本留下 3 个没推上去的改动（普通区的文件夹、私密的文件夹、插入文件后那篇的正文）和 1 个排着的文件；新版本打开时还登录着，库密钥包上了；离线时三个附件的明文就都找不到了（排着的那个文件在上传之前就地加密，离线时也会做）；联网后全部推上去，服务端的内容和手机上的一致。私密笔记本断网时不能写（D46），它的文件夹趁联网建。

每次发布前也跑一次（不带 `--app-ref` 时默认就是基准版本，见第 2 步）。
