// 编辑页的两条小规则：什么样的新笔记算「空的」（空着离开就不留下），底部留白的取值（2026-12-12 定的）。
import { describe, expect, it } from 'vitest';
import { normalizeEndSpace } from '../app/features/notes/core/end-space';
import { isBlankDocument, isBlankTitle } from '../app/features/notes/core/note-blank';

describe('空的新笔记', () => {
    it('标题只有空白算空', () => {
        expect(isBlankTitle('')).toBe(true);
        expect(isBlankTitle('  \t ')).toBe(true);
        expect(isBlankTitle(' a ')).toBe(false);
    });

    it('正文只看字面：只有空白算空；分隔线、空的待办、有附件引用都算写了东西', () => {
        expect(isBlankDocument({ markdown: '' })).toBe(true);
        expect(isBlankDocument({ markdown: '\n\n  \n', attachmentIds: [] })).toBe(true);
        expect(isBlankDocument({ markdown: '---' })).toBe(false);
        expect(isBlankDocument({ markdown: '- [ ] ' })).toBe(false);
        expect(isBlankDocument({ markdown: '', attachmentIds: ['a'] })).toBe(false);
    });
});

describe('底部留白的取值', () => {
    it('10 到 90，按 10 取整；认不出来的用默认的 50', () => {
        expect(normalizeEndSpace(50)).toBe(50);
        expect(normalizeEndSpace(44)).toBe(40);
        expect(normalizeEndSpace(45)).toBe(50);
        expect(normalizeEndSpace(0)).toBe(10);
        expect(normalizeEndSpace(5)).toBe(10);
        expect(normalizeEndSpace(100)).toBe(90);
        expect(normalizeEndSpace('70')).toBe(50);
        expect(normalizeEndSpace(Number.NaN)).toBe(50);
        expect(normalizeEndSpace(undefined)).toBe(50);
    });
});
