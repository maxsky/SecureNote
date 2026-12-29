// 给 JavaScriptCore 用的入口：Swift 只传字符串（apps/desktop/macos/Sources/Kit/Reader/NoteParser.swift）。
import { type Reader, readMarkdown, readRich } from '../src/reader';

let reader: Reader | null = null;

Object.assign(globalThis, {
    snOpen(format: string, content: string) {
        reader = format === 'markdown' ? readMarkdown(content) : readRich(content);
    },
    /** 下一批的 JSON，完了是空字符串 */
    snNext(minChars: number): string {
        const batch = reader?.(minChars) ?? null;
        if (!batch) reader = null;
        return batch ? JSON.stringify(batch) : '';
    },
});
