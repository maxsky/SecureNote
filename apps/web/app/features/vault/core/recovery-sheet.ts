// 「恢复密钥单」的内容，以及抄写确认（docs/06-crypto-spec.md 第 4.1 节）。显示的排法在 recovery-key-layout.ts。
//
// 恢复密钥只显示一次，四种保存方式（下载、打印、复制、用自己的邮件应用发送）全部在浏览器里完成：
// 这里只生成文字和一个 mailto: 链接，不发任何请求。服务端从不接触恢复密钥。
// 纯函数，不依赖 Vue 和浏览器。
import { RECOVERY_KEY_CHARS, RECOVERY_KEY_GROUP_CHARS } from '@securenote/crypto/lite';
import { formatDateTime } from '../../../utils/helper/time';
import { VAULT_TEXT } from './texts';

export interface RecoverySheetInput {
    /** 显示用的恢复密钥：11 组，每组 5 个字符，用短横线连接 */
    recoveryKey: string;
    /** 实例的地址（location.origin） */
    origin: string;
    /** 生成的时间，Unix 毫秒 */
    generatedAt: number;
}

export interface RecoverySheet {
    title: string;
    /** 逐项列出的内容：恢复密钥、实例地址、生成日期 */
    fields: { label: string; value: string }[];
    /** 用途说明，一段一条 */
    notes: readonly string[];
    /** 整张单子的纯文本：下载的文件、复制到邮件正文里的都是它 */
    text: string;
    /** 下载时的文件名 */
    fileName: string;
    /** 打开主人自己的邮件应用、正文已填好的链接。收件人留空，由主人自己填 */
    mailto: string;
}

const pad = (value: number): string => value.toString().padStart(2, '0');

export function buildRecoverySheet(input: RecoverySheetInput): RecoverySheet {
    const text = VAULT_TEXT.sheet;
    const fields = [
        { label: text.recoveryKey, value: input.recoveryKey },
        { label: text.instance, value: input.origin },
        { label: text.generatedAt, value: formatDateTime(input.generatedAt) },
    ];
    const body = [
        text.title,
        '',
        ...fields.map((field) => `${field.label}：${field.value}`),
        '',
        ...text.notes.map((note) => `- ${note}`),
        '',
    ].join('\n');
    const date = new Date(input.generatedAt);
    const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
    return {
        title: text.title,
        fields,
        notes: text.notes,
        text: body,
        fileName: `securenote-recovery-key-${stamp}.txt`,
        mailto: `mailto:?subject=${encodeURIComponent(text.title)}&body=${encodeURIComponent(body)}`,
    };
}

// ---------------------------------------------------------------- 抄写确认

/** 恢复密钥一共多少组。 */
export const RECOVERY_KEY_GROUPS = RECOVERY_KEY_CHARS / RECOVERY_KEY_GROUP_CHARS;

/** 确认时要求输入几组 */
export const CONFIRM_GROUP_COUNT = 3;

/** 把恢复密钥拆成一组一组的。 */
export function recoveryKeyGroups(recoveryKey: string): string[] {
    return recoveryKey.split('-');
}

/**
 * 随机挑出要用户输入的几组，返回它们的序号（从 0 开始，从小到大）。
 * `random` 只为测试时固定结果。
 */
export function pickConfirmGroups(
    count: number = CONFIRM_GROUP_COUNT,
    total: number = RECOVERY_KEY_GROUPS,
    random: () => number = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32,
): number[] {
    const remaining = Array.from({ length: total }, (_, index) => index);
    const picked: number[] = [];
    while (picked.length < Math.min(count, total)) {
        const at = Math.min(remaining.length - 1, Math.floor(random() * remaining.length));
        picked.push(...remaining.splice(at, 1));
    }
    return picked.sort((a, b) => a - b);
}

/**
 * 把用户输入的一组写成规范的样子：去掉空白和短横线，字母大写，
 * 并按 Crockford Base32 的约定把 O 当作 0、把 I 和 L 当作 1（与解锁时的解析一致）。
 */
export function normalizeGroup(input: string): string {
    return input.replace(/[\s-]/g, '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
}

/** 用户输入的这一组和恢复密钥里的第 index 组是否相同。 */
export function matchesGroup(recoveryKey: string, index: number, input: string): boolean {
    const expected = recoveryKeyGroups(recoveryKey)[index];
    return expected !== undefined && normalizeGroup(input) === expected;
}
