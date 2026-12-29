// 创建私密笔记本时在本机做的检查和准备：二级密码的校验与强度、恢复密钥单的内容、抄写确认。
import { describe, expect, it } from 'vitest';
import {
    buildRecoverySheet,
    CONFIRM_GROUP_COUNT,
    matchesGroup,
    normalizeGroup,
    pickConfirmGroups,
    RECOVERY_KEY_GROUPS,
    recoveryKeyGroups,
} from '../app/features/vault/core/recovery-sheet';
import {
    describeVaultPasswordStrength,
    validateVaultPassword,
    VAULT_PASSWORD_MIN_CHARS,
} from '../app/features/vault/core/vault-setup';
import { estimatePasswordStrength } from '../app/utils/helper/password-strength';
import { formatDateTime } from '../app/utils/helper/time';

const RECOVERY_KEY = '0A1B2-C3D4E-5F6G7-H8J9K-MNPQR-STVWX-YZ012-34567-89ABC-DEFGH-JKMN0';

describe('二级密码的校验', () => {
    const errors = (password: string, passwordConfirm = password) =>
        validateVaultPassword({ password, passwordConfirm });

    it('不能为空，至少 8 个字符', () => {
        expect(VAULT_PASSWORD_MIN_CHARS).toBe(8);
        expect(errors('')).toEqual({ password: '请输入二级密码' });
        expect(errors('1234567')).toEqual({ password: '二级密码至少 8 个字符' });
        expect(errors('12345678')).toEqual({});
    });

    it('长度按 Unicode 字符计，不是按字节，也不是按 UTF-16 的单元', () => {
        // 7 个汉字是 21 个字节，但只有 7 个字符
        expect(errors('一二三四五六七')).toEqual({ password: '二级密码至少 8 个字符' });
        expect(errors('一二三四五六七八')).toEqual({});
        // 一个表情符号占两个 UTF-16 单元：7 个表情是 14 个单元，仍然只有 7 个字符
        expect(errors('😀'.repeat(7))).toEqual({ password: '二级密码至少 8 个字符' });
        expect(errors('😀'.repeat(8))).toEqual({});
    });

    it('两次输入必须一致；口令原样使用，首尾的空格也算数', () => {
        expect(errors('correct horse', 'correct horse ')).toEqual({ passwordConfirm: '两次输入的二级密码不一致' });
        expect(errors(' 12345678 ', ' 12345678 ')).toEqual({});
        // 密码本身不合格时不再报「不一致」
        expect(errors('short', 'other')).toEqual({ password: '二级密码至少 8 个字符' });
    });
});

describe('二级密码的强度', () => {
    const level = (password: string) => estimatePasswordStrength(password).level;

    it('最常见的口令、成串的数字和字母都是「偏弱」', () => {
        for (const weak of [
            '',
            '12345678',
            '87654321',
            'abcdefgh',
            'aaaaaaaa',
            'password',
            'Password123',
            'password123!',
            'qwertyuiop',
            'asdfghjkl',
            'iloveyou',
            'Abcd1234',
            '11112222',
        ]) {
            expect(level(weak), weak).toBe('weak');
        }
    });

    it('够长、够杂的是「强」；中间的是「一般」', () => {
        for (const strong of ['correct horse battery staple', 'Tr7!kq#Wm2$zPx9v', '春眠不觉晓处处闻啼鸟']) {
            expect(level(strong), strong).toBe('strong');
        }
        for (const fair of ['kx7mq2vz9', 'Blue-Ox4']) {
            expect(level(fair), fair).toBe('fair');
        }
    });

    it('越长越强；进度条不超过 100', () => {
        const bits = (password: string) => estimatePasswordStrength(password).bits;
        expect(bits('kx7mq2vz9w')).toBeGreaterThan(bits('kx7mq2vz'));
        expect(bits('kx7mq2vz!')).toBeGreaterThan(bits('kx7mq2vzq'));
        expect(estimatePasswordStrength('x'.repeat(4)).percent).toBeLessThan(20);
        expect(estimatePasswordStrength('correct horse battery staple and more').percent).toBe(100);
    });

    it('带着给用户看的说明', () => {
        expect(describeVaultPasswordStrength('12345678').label).toBe('偏弱');
        expect(describeVaultPasswordStrength('kx7mq2vz9').label).toBe('一般');
        expect(describeVaultPasswordStrength('correct horse battery staple').label).toBe('强');
    });

    it('强度条的色调：偏弱红色、一般黄色、强绿色', () => {
        expect(describeVaultPasswordStrength('12345678').tone).toBe('error');
        expect(describeVaultPasswordStrength('kx7mq2vz9').tone).toBe('warning');
        expect(describeVaultPasswordStrength('correct horse battery staple').tone).toBe('success');
    });
});

describe('恢复密钥单', () => {
    const generatedAt = new Date(2026, 10, 27, 16, 30).getTime();
    const sheet = buildRecoverySheet({
        recoveryKey: RECOVERY_KEY,
        origin: 'https://notes.example.com',
        generatedAt,
    });

    it('包含恢复密钥、实例地址、生成日期和用途说明', () => {
        expect(sheet.title).toBe('SecureNote 私密笔记本恢复密钥');
        expect(sheet.fields).toEqual([
            { label: '恢复密钥', value: RECOVERY_KEY },
            { label: '实例地址', value: 'https://notes.example.com' },
            { label: '生成日期', value: formatDateTime(generatedAt) },
        ]);
        expect(sheet.text).toContain(`恢复密钥：${RECOVERY_KEY}`);
        expect(sheet.text).toContain('实例地址：https://notes.example.com');
        expect(sheet.text).toContain('生成日期：2026-11-27 16:30');
        expect(sheet.text).toContain('用恢复密钥解锁');
        expect(sheet.text).toContain('无法找回');
        expect(sheet.notes.length).toBeGreaterThanOrEqual(3);
        for (const note of sheet.notes) expect(sheet.text).toContain(note);
        expect(sheet.text.startsWith('SecureNote 私密笔记本恢复密钥\n')).toBe(true);
    });

    it('下载的文件名带日期，不带恢复密钥', () => {
        expect(sheet.fileName).toBe('securenote-recovery-key-20261127.txt');
    });

    it('邮件是一个 mailto: 链接：收件人留空，正文是整张单子，不指向任何网址', () => {
        expect(sheet.mailto.startsWith('mailto:?subject=')).toBe(true);
        const query = new URLSearchParams(sheet.mailto.slice('mailto:?'.length));
        expect(query.get('subject')).toBe(sheet.title);
        expect(query.get('body')).toBe(sheet.text);
        // 换行和中文都编码过，不会把链接截断
        expect(sheet.mailto).not.toMatch(/[\n ]/);
        expect(sheet.mailto).not.toContain('http://');
        expect(sheet.mailto).not.toContain('https://');
    });
});

describe('抄写确认', () => {
    it('恢复密钥是 11 组，每组 5 个字符', () => {
        expect(RECOVERY_KEY_GROUPS).toBe(11);
        expect(recoveryKeyGroups(RECOVERY_KEY)).toHaveLength(11);
        expect(recoveryKeyGroups(RECOVERY_KEY)[1]).toBe('C3D4E');
    });

    it('随机挑出不重复的几组，从小到大', () => {
        for (let round = 0; round < 50; round++) {
            const picks = pickConfirmGroups();
            expect(picks).toHaveLength(CONFIRM_GROUP_COUNT);
            expect(new Set(picks).size).toBe(CONFIRM_GROUP_COUNT);
            expect([...picks].sort((a, b) => a - b)).toEqual(picks);
            for (const index of picks) {
                expect(index).toBeGreaterThanOrEqual(0);
                expect(index).toBeLessThan(RECOVERY_KEY_GROUPS);
            }
        }
        // 固定随机数时结果是确定的；随机数取到边界也不越界
        expect(pickConfirmGroups(3, 11, () => 0)).toEqual([0, 1, 2]);
        expect(pickConfirmGroups(3, 11, () => 0.999999)).toEqual([8, 9, 10]);
        expect(pickConfirmGroups(3, 11, () => 1)).toEqual([8, 9, 10]);
        expect(pickConfirmGroups(5, 3, () => 0)).toEqual([0, 1, 2]);
    });

    it('输入不分大小写，忽略空白和短横线，O 当作 0、I 和 L 当作 1', () => {
        expect(normalizeGroup(' c3d4e ')).toBe('C3D4E');
        expect(normalizeGroup('c3-d4 e')).toBe('C3D4E');
        expect(normalizeGroup('oO1iIlL')).toBe('0011111');
        expect(matchesGroup(RECOVERY_KEY, 1, 'c3d4e')).toBe(true);
        expect(matchesGroup(RECOVERY_KEY, 0, 'oa1b2')).toBe(true);
        expect(matchesGroup(RECOVERY_KEY, 0, 'OAIB2')).toBe(true);
    });

    it('输错了、输成别的组、没输：都对不上', () => {
        expect(matchesGroup(RECOVERY_KEY, 1, 'C3D4F')).toBe(false);
        expect(matchesGroup(RECOVERY_KEY, 1, '0A1B2')).toBe(false);
        expect(matchesGroup(RECOVERY_KEY, 1, '')).toBe(false);
        expect(matchesGroup(RECOVERY_KEY, 1, 'C3D4')).toBe(false);
        expect(matchesGroup(RECOVERY_KEY, 11, 'C3D4E')).toBe(false);
    });
});
