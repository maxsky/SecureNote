// 官网的中文文案。英文版在 en.ts，结构必须一样（英文版的类型由这份推出来，多一条、少一条都编译不过）。
// 反引号包起来的部分显示成行内代码（components/RichText.vue）。
// 写法：一句说清，不解释过程（你 2026-12-14 定的）。meta.title、hero.subtitle 是分享卡片图上的字，改了要重新生成图。
export default {
    meta: {
        title: 'SecureNote：跑在 Cloudflare 免费计划上的自部署笔记',
        description:
            '单用户的自部署笔记系统，只用 Cloudflare 免费计划内的资源。富文本和 Markdown 笔记、带有效期的分享链接、在你自己的设备上加密的私密笔记本，App 里还有端到端加密的验证码器。数据都在你自己的 Cloudflare 账号里。',
        imageAlt: 'SecureNote 的桌面界面',
    },
    header: {
        home: 'SecureNote 首页',
        language: 'English',
        languageLabel: '切换到英文版',
        help: '帮助',
        star: 'Star',
        starLabel: '在 GitHub 上查看源代码、加星标',
        stars: (count: number) => `GitHub 上有 ${count} 个星标`,
    },
    // 带预发布后缀的版本旁边的标签（utils/version.ts）：-rc.N 是发布候选，别的（-beta.N 等）是测试版
    prerelease: {
        rc: '发布候选',
        beta: '测试版',
    },
    hero: {
        version: (version: string) => `Web 版 ${version}`,
        title: '跑在 Cloudflare 免费计划上的自部署笔记',
        subtitle:
            '单用户、无注册、无团队。笔记存在你自己的 Cloudflare 账号里，私密笔记本在你自己的设备上加密，Cloudflare 上只有它的密文。',
        deploy: '部署你自己的',
        source: '查看源代码',
        caption: '桌面界面：带图表的 Markdown 笔记。本页截图都是示例数据。',
    },
    sections: {
        features: '功能',
        data: '数据',
        screenshots: '截图',
        deploy: '部署',
        download: '下载',
        status: '进度',
        faq: '问答',
    },
    features: {
        title: '写、整理、分享，还有私密笔记本和验证码器',
        intro: 'Web 版适配桌面和手机浏览器，支持深色模式和中英文；Android App 连同一个实例。',
        items: {
            notes: {
                title: '富文本和 Markdown',
                body: '所见即所得的富文本，或 Markdown（源码、分栏、预览）。支持表格、代码块、任务列表、LaTeX 公式和 Mermaid 图表。',
            },
            outline: {
                title: '目录和全屏阅读',
                body: '点目录里的标题跳到那一节；全屏阅读只留正文。网页和 App 都有，分享页也有目录。',
            },
            library: {
                title: '文件夹、搜索、回收站',
                body: '嵌套文件夹、置顶、全文搜索，回收站默认保留 30 天。可导出 ZIP、导入 Markdown。',
            },
            sharing: {
                title: '会过期的分享链接',
                body: '普通笔记可分享为只读链接：带有效期，可加密码，随时撤销。',
            },
            vault: {
                title: '私密笔记本',
                body: '用二级密码或 Passkey 打开，App 里可用指纹。内容、标题和文件夹名都在你的设备上加密。',
            },
            otp: {
                title: '验证码器',
                body: '两步验证码，只在 App 里，端到端加密。可从 Google Authenticator、Aegis、2FAS、Ente Auth 等导入。',
            },
            attachments: {
                title: '附件和定期备份（可选）',
                body: '开通 R2 后可放图片、视频、文件，并定期备份。不开通也能用，只是没有附件。',
            },
            limits: {
                title: '自己定的限额',
                body: '存储和每日用量的上限自己定，默认低于免费额度。到上限时按预定方式降级（比如写保护），笔记照样能读。',
            },
        },
    },
    data: {
        title: '数据在你自己的 Cloudflare 账号里',
        intro: '一个实例就是你账号里的一个 Worker 和一个 D1 数据库，用附件时再加一个 R2 存储桶，不经过任何第三方。',
        normal: {
            title: '普通笔记',
            tag: '服务端可读',
            points: [
                '存在 D1 里，不加密，所以能搜索、能分享。',
                '忘了主密码可以通过 Cloudflare 账号重置。',
                '能登录你 Cloudflare 账号的人能读到。',
            ],
        },
        vault: {
            title: '私密笔记本',
            tag: '端到端加密',
            points: [
                '只在你的设备上加解密（XChaCha20-Poly1305，密钥由 Argon2id 派生），Cloudflare 上只有密文。',
                '用二级密码、恢复密钥或 Passkey 打开（App 里可用指纹），打开前连标题都看不到。',
                '不能分享，服务端也不能搜索。二级密码和恢复密钥都丢了就无法找回。',
            ],
        },
        otp: {
            title: '验证码器',
            tag: '端到端加密',
            points: [
                '只在 App 里，没有密码：用指纹或手机的锁屏密码解锁。',
                '服务端只有密文，连分组、排序都看不到。',
                '换手机用恢复密钥或旧手机扫码。手机和恢复密钥都丢了就无法找回。',
            ],
        },
        accountTip: '务必给 Cloudflare 账号开启两步验证：能登录它的人就能读普通笔记、重置主密码。',
    },
    screenshots: {
        title: '界面一览',
        intro: '点击看大图。',
        web: 'Web 版',
        app: 'Android App',
        appNote: '模拟器截图，示例数据。',
        appItems: {
            home: '首页：最新、文件夹和笔记',
            note: '阅读视图，深色',
            edit: '编辑：工具栏在键盘上方',
            video: '笔记里的视频，深色',
            swipe: '左滑：置顶、移动、删除',
            offline: '断网时插入图片，联网后自动上传',
            otp: '验证码器：点一下显示并复制',
            otpAdd: '添加账号，深色',
        },
        items: {
            diagrams: 'Markdown 预览：流程图、思维导图、时序图',
            outline: '目录：点标题跳到那一节',
            reader: '全屏阅读，开着目录',
            dark: '富文本编辑器，深色',
            share: '分享页：只读，带目录',
            vault: '打开后的私密笔记本',
            settings: '设置：偏好',
            images: '外部图片由实例代取，图床看不到你的 IP',
            mobile: '手机浏览器上的界面',
        },
    },
    // 点开截图后的图片预览（lightbox/useLightbox.ts）：按钮的提示文字、读屏软件读的名字、加载失败的提示
    lightbox: {
        dialog: '图片预览',
        carousel: '图片轮播',
        slide: '图片',
        close: '关闭',
        zoom: '缩放',
        previous: '上一张',
        next: '下一张',
        counter: (index: number, total: number) => `第 ${index} 张，共 ${total} 张`,
        error: '图片加载失败',
    },
    deploy: {
        title: '四步部署你自己的一份',
        intro: '只需一个 Cloudflare 账号，免费计划就够。数据库和迁移在部署时自动完成。',
        steps: {
            account: {
                title: '准备账号',
                body: '开启两步验证。要附件再开通 R2（需绑定支付方式，10 GB 内免费）。',
            },
            deploy: {
                title: '部署',
                body: 'fork 仓库，在 Cloudflare 控制台「Workers 和 Pages → 创建 → 导入仓库」选它，构建命令留空，部署命令填 `yarn deploy`。或者用命令行：',
                cli: 'yarn install\nyarn wrangler login\nyarn deploy --r2-location apac\n# 不要附件：yarn deploy --no-r2',
            },
            secrets: {
                title: '添加机密',
                body: '在 Worker 的「设置 → 变量和机密」里添加 `INSTANCE_SECRET`（至少 32 个随机字符）和 `SETUP_TOKEN`（至少 24 个字符）。',
            },
            claim: {
                title: '认领',
                body: '打开实例地址，用 `SETUP_TOKEN` 认领并设置主密码，认领后删掉这个机密。',
            },
        },
        guide: '分步的部署指南',
        readme: 'README 里的部署说明',
    },
    download: {
        title: 'Android App',
        intro: '需要 Android 10 及以上。新版本可以在 App 里更新，也可以到这里下载，直接覆盖安装，数据不丢。',
        pending: '暂未发布。',
        version: (version: string, date: string) => `版本 ${version}，${date} 发布`,
        abi: {
            'arm64-v8a': '64 位',
        },
        button: (label: string, size: string) => `下载 ${label}（${size} MB）`,
        abiNote: '仅支持 64 位（arm64）。',
        install: {
            title: '安装',
            steps: [
                '用手机浏览器打开本页，下载安装包。',
                '打开文件安装。第一次安装时按提示允许浏览器安装未知应用。',
                '打开 App，填实例地址，用主密码登录。',
            ],
        },
        verify: {
            title: '核对安装包',
            body: 'SHA-256 和下面一致才是原版：macOS、Linux 用 `shasum -a 256 文件名`，Windows 用 `Get-FileHash 文件名`。签名证书的指纹用 `apksigner verify --print-certs 文件名` 查看，各版本都一样。',
            sha256: (name: string) => `${name} 的 SHA-256`,
            cert: '签名证书的 SHA-256 指纹',
        },
    },
    status: {
        title: '现在的进度',
        web: {
            name: 'Web 版',
            release: '正式版',
            body: '现在是 1.1 版。',
        },
        android: {
            name: 'Android App',
            state: '已发布',
            body: '现在是 1.1 版，路线图上的四步都已完成：',
            done: '已完成',
            current: '进行中',
            milestones: {
                m10: {
                    title: 'M10 · 基础功能',
                    body: '连接实例、离线读写、同步、编辑器、附件、分享、应用锁。',
                },
                m11: {
                    title: 'M11 · 私密笔记本',
                    body: '手机上加密，指纹解锁，禁止截屏，息屏上锁。',
                },
                m12: {
                    title: 'M12 · 发布 1.0',
                    body: '版本兼容、本地数据保护、接收分享、签名的安装包。',
                },
                m13: {
                    title: 'M13 · 验证码器',
                    body: '端到端加密，指纹解锁，导入导出，换手机。',
                },
            },
        },
        next: {
            name: '接下来',
            body: '暂无日期：',
            developing: '开发中',
            planned: '计划中',
            onHold: '暂缓',
            items: {
                desktop: {
                    title: '桌面版',
                    body: '先做 macOS，目前只能看、不能编辑。',
                },
                ios: {
                    title: 'iOS App',
                    body: '视需求再定，iPhone 上先用网页版。',
                },
            },
        },
        changelog: '更新记录',
        roadmap: '路线图',
    },
    faq: {
        title: '常见问题',
        more: '更多请看帮助',
        items: [
            {
                q: '要花钱吗？',
                a: '不用。只用 Cloudflare 免费计划：Workers、D1，可选 R2（需绑定支付方式，10 GB 内免费）。',
            },
            {
                q: 'Cloudflare 能看到我的笔记吗？',
                a: '普通笔记不加密，能登录你 Cloudflare 账号的人都能读到；私密笔记本和验证码器端到端加密，Cloudflare 上只有密文。',
            },
            {
                q: '能几个人共用一个实例吗？',
                a: '不能，一个实例只服务一个人。',
            },
            {
                q: '忘了主密码怎么办？',
                a: '给 Worker 临时加一个 `RESET_TOKEN` 机密，打开 `/recover` 重置，用完删掉。',
            },
            {
                q: '有手机 App 吗？',
                a: '有 Android App（Android 10 及以上），在上面下载。桌面版在开发中，iOS 版暂缓，iPhone 上可以用网页版。',
            },
        ],
    },
    footer: {
        license: 'SecureNote 是自由软件，按 GNU AGPL 第 3 版或（由你选择）任何更新的版本发布（AGPL-3.0-or-later）。',
        privacy:
            '本站不用 Cookie，访问统计用 Cloudflare 自带的 Web Analytics（不用 Cookie）；Cloudflare 识别机器人时会存一个 Cookie（cf_clearance）。不加载第三方脚本、字体和图片；页头的星标数由你的浏览器直接向 GitHub 获取，不带 Cookie 和来源页。',
        source: '源代码',
        licenseLink: '许可证',
        thirdParty: '开源许可',
        changelog: '更新记录',
        copyright: '© 2026 Max Sky',
    },
    // 页脚的「开源许可」打开的弹窗（components/LicensesDialog.vue）：本站打包进去的第三方库
    licenses: {
        title: '开源许可',
        intro: '本站用到的开源软件，点开看许可全文。',
        failed: '连接服务器失败，没能加载开源许可。',
        retry: '重试',
        close: '关闭',
    },
    // 帮助中心（components/Help*.vue）。文章在 content/help/，目录在 utils/help.ts
    help: {
        metaTitle: '帮助 · SecureNote',
        description: 'SecureNote 的使用说明：部署和维护实例、写笔记、分享、私密笔记本、验证码器、App 和安全设置。',
        pageTitle: (title: string) => `${title} · SecureNote 帮助`,
        title: '帮助',
        intro: '部署、使用和维护 SecureNote 的分步说明。',
        contents: '目录',
        home: '帮助首页',
        failed: '连接服务器失败，没能加载这篇文章。',
        retry: '重试',
        groups: {
            start: '开始使用',
            notes: '写笔记和分享',
            vault: '私密笔记本',
            otp: '验证码器',
            app: 'App',
            security: '安全和登录',
            maintain: '维护实例',
        },
    },
    notFound: {
        metaTitle: '页面不存在 · SecureNote',
        title: '页面不存在',
        body: '链接可能写错了，或者页面已经移走。',
        home: '回到首页',
    },
};
