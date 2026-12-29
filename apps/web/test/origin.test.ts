// 设置 · 访问地址：把输入整理成源。
import { describe, expect, it } from 'vitest';
import { toOrigin } from '../app/features/settings/core/useOriginSection';

describe('访问地址的写法', () => {
    it('只填域名时补上 https；末尾的斜杠去掉；可以带端口', () => {
        expect(toOrigin('note.example.com')).toBe('https://note.example.com');
        expect(toOrigin(' https://Note.Example.com/ ')).toBe('https://note.example.com');
        expect(toOrigin('note.example.com:8443')).toBe('https://note.example.com:8443');
    });

    it('不是 https、带路径、参数、账号的都不行', () => {
        for (const bad of [
            'http://note.example.com',
            'note.example.com/app',
            'note.example.com?a=1',
            'a:b@x.com',
            '',
            '   ',
        ]) {
            expect(toOrigin(bad), bad).toBeNull();
        }
    });
});
