// 应用外壳的中文文案。英文版在 en.ts，结构必须一样（docs/14-web-client.md 第 10 节）
export default {
    bootFailedTitle: '无法启动',
    retry: '重试',
    /** Cloudflare 的区域代码（D1、R2） */
    regions: {
        WEUR: '西欧',
        EEUR: '东欧',
        APAC: '亚太',
        OC: '大洋洲',
        WNAM: '北美西部',
        ENAM: '北美东部',
    },
    loadFailed: { title: '页面没有加载完', message: '请检查网络后重试。' },
    session: {
        title: '当前会话',
        device: '设备',
        expiresAt: '会话到期',
        logout: '登出',
        loggingOut: '正在登出…',
        loggedOut: '已登出',
        logoutConfirmTitle: '还有未保存的改动',
        logoutAnyway: '仍然登出',
    },
    setupTokenReminder: {
        title: '认领完成',
        message: '请到 Cloudflare 控制台删除 SETUP_TOKEN，它已不再需要。',
        confirm: '知道了',
    },
    access: {
        title: '需要重新验证',
        message: 'Cloudflare Access 的验证已过期，请刷新页面。未保存的改动留在本机草稿里。',
        reload: '刷新',
        later: '稍后',
    },
    update: {
        title: '有新版本',
        message: '服务端已更新。保存好内容后刷新页面，即可使用新版本。',
        reload: '刷新',
        later: '稍后',
    },
    writeProtection: {
        label: (wait: string) => `写保护中，${wait}后恢复`,
        detail: '今日写入额度已用完，恢复前无法保存，读取不受影响。可在设置里调高每日写入预算。',
    },
    quotaExhausted: {
        label: (wait: string) => `今日额度已用完，${wait}后恢复`,
        detail: 'Cloudflare 免费计划的数据库每日额度用完了。改动先存在本机，恢复后自动保存。',
    },
    vault: {
        entry: '私密笔记本',
    },
    sider: {
        folders: '文件夹（展开左栏）',
    },
    home: {
        lockHint: (keys: string) => `锁屏（${keys}）`,
        helpHint: (keys: string) => `快捷键（${keys}）`,
    },
    devtools: {
        title: '请关闭开发者工具',
        message: '检测到开发者工具已打开。关闭后即可继续使用，未保存的内容不会丢失。',
    },
    mobile: {
        tabs: { notes: '笔记', settings: '设置' },
        lock: '锁屏',
        back: '返回',
        cancel: '取消',
    },
    /** 「什么时候再试」：没有恢复时间时是「稍后」，有的话是「3 小时后」 */
    when: {
        later: '稍后',
        after: (duration: string) => `${duration}后`,
    },
    errors: {
        unexpected: '发生意外错误，请刷新页面后重试。',
        network: '连接服务器失败，请检查网络。',
        unexpectedResponse: '服务器响应异常，请稍后重试。',
        rateLimited: '操作太频繁，请一分钟后再试。',
        lockedOut: (when: string) => `失败次数过多，请${when}再试。`,
        loginDisabled: (when: string) => `今日的密码登录已暂停。请用已登录的设备，或${when}再试。`,
        notConfigured: '机密 INSTANCE_SECRET 或 SETUP_TOKEN 未配置或太短，请在 Cloudflare 控制台设置。',
        wrongOrigin: '请通过实例的规范地址访问。',
        accessRequired: 'Cloudflare Access 的验证已过期，请刷新页面。',
        writeProtected: (when: string) => `今日写入额度已用完，${when}恢复。在此之前无法保存。`,
        databaseFull: '数据库已满，无法保存。请删除一些笔记并清空回收站。',
        budgetExhausted: (when: string) => `今日额度已用完，请${when}再试。`,
        quotaExhausted: (when: string) => `Cloudflare 今日的数据库额度已用完，${when}恢复。`,
        unauthenticated: '登录已失效，请重新登录。',
        vaultLocked: '私密笔记本已上锁，请重新解锁。',
        undecryptable: '无法解密：密文可能已损坏，或不属于这个私密笔记本。',
        tooLarge: '内容超出长度上限，无法保存。',
        invalidRequest: '请求未被接受，请刷新页面后重试。',
        internal: '服务器内部错误，请稍后重试。',
        unknown: (code: string) => `操作失败（${code}），请稍后重试。`,
    },
};
