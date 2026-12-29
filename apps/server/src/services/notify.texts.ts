// 通知邮件的文字，中文和英文各一份，按偏好里的语言选（docs/14-web-client.md 第 9 节）。
// 只写发生了什么、当前的数字，以及去设置页的链接。不写笔记的标题和内容、任何密钥和令牌、分享链接、完整的 IP
// （docs/16-deployment.md 第 5.3 节）。设备名是登录时浏览器自己报的，IP 只有网段。
import type { EmailContent } from '../infra/email-template';
import type { Preferences } from '../settings';

export type NotifyEvent =
    | { kind: 'test' }
    | { kind: 'new_device'; device: string; method: 'password' | 'passkey'; ipSegment: string }
    | { kind: 'password_changed'; device: string }
    | { kind: 'password_reset'; ipSegment: string }
    | { kind: 'breaker_tripped'; requests: number; threshold: number }
    | { kind: 'backup_failing'; startedAt: number; failures: number }
    | { kind: 'backup_abandoned'; startedAt: number }
    | { kind: 'backup_skipped'; usedBytes: number; quotaBytes: number }
    | { kind: 'write_protected'; used: number; budget: number; resetsAt: number }
    | { kind: 'requests_exhausted'; used: number; budget: number; resetsAt: number }
    | { kind: 'db_warn'; bytes: number; warnBytes: number; maxBytes: number }
    | { kind: 'storage_warn'; usedBytes: number; quotaBytes: number };

export type NotifyKind = NotifyEvent['kind'];
export type Language = Preferences['language'];

/** 这一封是今天的最后一封（到了每日上限）时，上限是几封；不是时为 null */
export type CapNote = { max: number } | null;

export interface ComposeContext {
    language: Language;
    /** 实例的访问地址，邮件里的链接都指向它 */
    origin: string;
    cap: CapNote;
}

interface Described {
    title: string;
    intro: string;
    rows: [string, string][];
    action: { label: string; path: string };
}

interface Formatters {
    time: (ms: number) => string;
    bytes: (n: number) => string;
    count: (n: number) => string;
}

const formatters = (language: Language): Formatters => {
    const number = new Intl.NumberFormat(language);
    return {
        // 统一写成 UTC：服务端不知道主人在哪个时区，每日额度也是按 UTC 零点重置的
        time: (ms) => `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
        bytes: (n) =>
            n >= 1e9
                ? `${number.format(Math.round(n / 1e8) / 10)} GB`
                : `${number.format(Math.round(n / 1e5) / 10)} MB`,
        count: (n) => number.format(n),
    };
};

function describeZh(event: NotifyEvent, f: Formatters): Described {
    const sessions = { label: '查看登录的设备', path: '/settings/security/sessions' };
    switch (event.kind) {
        case 'test':
            return {
                title: '测试邮件',
                intro: '邮件通知配置好了。实例出现需要你知道的情况时，会发到这个邮箱。',
                rows: [],
                action: { label: '通知设置', path: '/settings/notifications' },
            };
        case 'new_device':
            return {
                title: '新设备登录',
                intro: '一台之前没登录过的设备登录了你的笔记本。如果不是你，在「登录的设备」里移除它，并修改主密码。',
                rows: [
                    ['设备', event.device],
                    ['方式', event.method === 'passkey' ? 'Passkey' : '主密码'],
                    ['IP 段', event.ipSegment],
                ],
                action: sessions,
            };
        case 'password_changed':
            return {
                title: '主密码已修改',
                intro: '主密码刚被修改，其它设备都已退出登录。如果不是你，用 RESET_TOKEN 重置主密码。',
                rows: [['设备', event.device]],
                action: sessions,
            };
        case 'password_reset':
            return {
                title: '主密码已重置',
                intro: '有人用 RESET_TOKEN 重置了主密码，所有设备都已退出，Passkey 已删除。是你的话，记得在 Cloudflare 控制台删掉 RESET_TOKEN；不是你的话，部署的机密已经泄露。',
                rows: [['IP 段', event.ipSegment]],
                action: { label: '登录', path: '/login' },
            };
        case 'breaker_tripped':
            return {
                title: '分享熔断已触发',
                intro: '今天分享页的请求数到了熔断阈值，分享接口已在 Cloudflare 边缘封禁，UTC 零点后自动解除。也可以在设置 · 分享里手动解除。',
                rows: [
                    ['今天的分享请求', f.count(event.requests)],
                    ['熔断阈值', f.count(event.threshold)],
                ],
                action: { label: '分享设置', path: '/settings/shares' },
            };
        case 'backup_failing':
            return {
                title: '定期备份出错',
                intro: `一份定期备份已经出错 ${event.failures} 次，会继续自动重试。一直不成功的话，检查附件存储是否可用。`,
                rows: [['开始于', f.time(event.startedAt)]],
                action: { label: '备份设置', path: '/settings/backups' },
            };
        case 'backup_abandoned':
            return {
                title: '定期备份已放弃',
                intro: '一份定期备份三天都没做完，已放弃并删掉它的文件，下次重新开始。',
                rows: [['开始于', f.time(event.startedAt)]],
                action: { label: '备份设置', path: '/settings/backups' },
            };
        case 'backup_skipped':
            return {
                title: '定期备份因空间不足被跳过',
                intro: '附件存储剩下的空间放不下一份备份。删掉一些附件或旧备份，或者调高附件总容量。',
                rows: [
                    ['已用', f.bytes(event.usedBytes)],
                    ['总容量', f.bytes(event.quotaBytes)],
                ],
                action: { label: '备份设置', path: '/settings/backups' },
            };
        case 'write_protected':
            return {
                title: '今天的写入额度用完了',
                intro: '今天写入的行数到了预算，笔记暂时只能看、不能改，UTC 零点后恢复。',
                rows: [
                    ['已写入', `${f.count(event.used)} / ${f.count(event.budget)}`],
                    ['恢复时间', f.time(event.resetsAt)],
                ],
                action: { label: '查看用量', path: '/settings/usage' },
            };
        case 'requests_exhausted':
            return {
                title: '今天的请求额度用完了',
                intro: '今天的请求数到了预算，搜索和同步检查暂停，打开和保存笔记不受影响。UTC 零点后恢复。',
                rows: [
                    ['请求数', `${f.count(event.used)} / ${f.count(event.budget)}`],
                    ['恢复时间', f.time(event.resetsAt)],
                ],
                action: { label: '查看用量', path: '/settings/usage' },
            };
        case 'db_warn':
            return {
                title: '数据库快满了',
                intro: '数据库的大小到了预警线，到上限后不能再新建笔记。清空回收站、删掉不需要的笔记可以腾出空间。',
                rows: [
                    ['当前大小', f.bytes(event.bytes)],
                    ['预警线', f.bytes(event.warnBytes)],
                    ['上限', f.bytes(event.maxBytes)],
                ],
                action: { label: '查看用量', path: '/settings/usage' },
            };
        case 'storage_warn':
            return {
                title: '附件存储快满了',
                intro: '附件已用的空间超过了总容量的 80%，满了之后不能再上传。',
                rows: [
                    ['已用', f.bytes(event.usedBytes)],
                    ['总容量', f.bytes(event.quotaBytes)],
                ],
                action: { label: '附件存储', path: '/settings/storage' },
            };
    }
}

function describeEn(event: NotifyEvent, f: Formatters): Described {
    const sessions = { label: 'Review signed-in devices', path: '/settings/security/sessions' };
    switch (event.kind) {
        case 'test':
            return {
                title: 'Test email',
                intro: "Email notifications are set up. You'll get an email here when something on your instance needs your attention.",
                rows: [],
                action: { label: 'Notification settings', path: '/settings/notifications' },
            };
        case 'new_device':
            return {
                title: 'New device signed in',
                intro: "A device that hasn't signed in before just signed in to your notebook. If it wasn't you, remove it under Signed-in devices and change your master password.",
                rows: [
                    ['Device', event.device],
                    ['Method', event.method === 'passkey' ? 'Passkey' : 'Master password'],
                    ['IP range', event.ipSegment],
                ],
                action: sessions,
            };
        case 'password_changed':
            return {
                title: 'Master password changed',
                intro: "Your master password was just changed and all other devices were signed out. If it wasn't you, reset it with RESET_TOKEN.",
                rows: [['Device', event.device]],
                action: sessions,
            };
        case 'password_reset':
            return {
                title: 'Master password reset',
                intro: "Someone reset the master password with RESET_TOKEN. All devices were signed out and passkeys were deleted. If it was you, delete RESET_TOKEN in the Cloudflare dashboard. If it wasn't, your deployment secrets have leaked.",
                rows: [['IP range', event.ipSegment]],
                action: { label: 'Sign in', path: '/login' },
            };
        case 'breaker_tripped':
            return {
                title: 'Share circuit breaker tripped',
                intro: "Share requests today reached the breaker threshold, so shares are blocked at Cloudflare's edge until 00:00 UTC. You can also lift it under Settings › Shares.",
                rows: [
                    ['Share requests today', f.count(event.requests)],
                    ['Threshold', f.count(event.threshold)],
                ],
                action: { label: 'Share settings', path: '/settings/shares' },
            };
        case 'backup_failing':
            return {
                title: 'Scheduled backup is failing',
                intro: `A scheduled backup has failed ${event.failures} times and will keep retrying. If it never succeeds, check that attachment storage is available.`,
                rows: [['Started', f.time(event.startedAt)]],
                action: { label: 'Backup settings', path: '/settings/backups' },
            };
        case 'backup_abandoned':
            return {
                title: 'Scheduled backup abandoned',
                intro: "A scheduled backup didn't finish within three days, so it was abandoned and its files deleted. The next one starts over.",
                rows: [['Started', f.time(event.startedAt)]],
                action: { label: 'Backup settings', path: '/settings/backups' },
            };
        case 'backup_skipped':
            return {
                title: 'Scheduled backup skipped: not enough space',
                intro: "There isn't enough attachment storage left for a backup. Delete some attachments or old backups, or raise the storage limit.",
                rows: [
                    ['Used', f.bytes(event.usedBytes)],
                    ['Limit', f.bytes(event.quotaBytes)],
                ],
                action: { label: 'Backup settings', path: '/settings/backups' },
            };
        case 'write_protected':
            return {
                title: "Today's write budget is used up",
                intro: 'Rows written today reached the budget, so notes are read-only until 00:00 UTC.',
                rows: [
                    ['Rows written', `${f.count(event.used)} / ${f.count(event.budget)}`],
                    ['Resets at', f.time(event.resetsAt)],
                ],
                action: { label: 'View usage', path: '/settings/usage' },
            };
        case 'requests_exhausted':
            return {
                title: "Today's request budget is used up",
                intro: 'Requests today reached the budget, so search and sync checks are paused until 00:00 UTC. Opening and saving notes still works.',
                rows: [
                    ['Requests', `${f.count(event.used)} / ${f.count(event.budget)}`],
                    ['Resets at', f.time(event.resetsAt)],
                ],
                action: { label: 'View usage', path: '/settings/usage' },
            };
        case 'db_warn':
            return {
                title: 'Database almost full',
                intro: "The database reached its warning size. Once it hits the limit, you can't create notes. Empty the trash or delete notes you don't need to free up space.",
                rows: [
                    ['Size', f.bytes(event.bytes)],
                    ['Warning at', f.bytes(event.warnBytes)],
                    ['Limit', f.bytes(event.maxBytes)],
                ],
                action: { label: 'View usage', path: '/settings/usage' },
            };
        case 'storage_warn':
            return {
                title: 'Attachment storage almost full',
                intro: "Attachments use more than 80% of the storage limit. Once it's full, you can't upload more.",
                rows: [
                    ['Used', f.bytes(event.usedBytes)],
                    ['Limit', f.bytes(event.quotaBytes)],
                ],
                action: { label: 'Attachment storage', path: '/settings/storage' },
            };
    }
}

/** 拼出一封邮件的内容。 */
export function composeEmail(event: NotifyEvent, context: ComposeContext, now: number): EmailContent {
    const f = formatters(context.language);
    const zh = context.language === 'zh-CN';
    const described = zh ? describeZh(event, f) : describeEn(event, f);
    const host = new URL(context.origin).host;
    // 每封都写上时间（测试邮件除外）：邮件可能晚到，也可能被转发
    const rows: [string, string][] =
        event.kind === 'test'
            ? [[zh ? '实例' : 'Instance', host]]
            : [...described.rows, [zh ? '时间' : 'Time', f.time(now)]];
    const cap = context.cap;
    const note = !cap
        ? undefined
        : zh
          ? `今天已经发了 ${cap.max} 封通知，到了每日上限，之后的不再发邮件，可以在设置页查看。`
          : `This is notification ${cap.max} today, the daily limit. Further ones won't be emailed; check the settings page instead.`;
    return {
        lang: context.language,
        subject: `${described.title} · SecureNote`,
        title: described.title,
        intro: described.intro,
        rows,
        note,
        action: { label: described.action.label, url: context.origin + described.action.path },
        footer: zh
            ? [
                  `这封邮件来自你的 SecureNote 实例 ${host}。`,
                  event.kind === 'test'
                      ? '通知的开关在设置 · 邮件通知里。'
                      : '不想收到这一类通知，可以在设置 · 邮件通知里关掉。',
              ]
            : [
                  `Sent by your SecureNote instance at ${host}.`,
                  event.kind === 'test'
                      ? 'Notification switches are under Settings › Email notifications.'
                      : 'To stop this kind of email, turn it off under Settings › Email notifications.',
              ],
    };
}
