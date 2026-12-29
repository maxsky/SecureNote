// @vitest-environment jsdom
// iOS 的智能标点（src/core/smart-punctuation.ts）：只认「刚按的是直引号、短横线键，进来的却是弯引号、长破折号」，
// 换回直引号和 --。中文输入法打的“”（有没有组字都一样）、粘贴的，一律不动。
import { describe, expect, it } from 'vitest';
import { hasSmartPunctuation, SmartPunctuationGuard, undoSmartPunctuationAtCaret } from '../src/core/smart-punctuation';

const key = (k: string, init: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, ...init });

describe('智能标点', () => {
    it('按的是直引号、短横线键，进来的却是弯引号、长破折号：换回去', () => {
        const guard = new SmartPunctuationGuard();
        guard.keydown(key('"'));
        expect(guard.take('“')).toBe('"');
        guard.keydown(key('"'));
        expect(guard.take('”')).toBe('"');
        guard.keydown(key("'"));
        expect(guard.take('’')).toBe("'");
        guard.keydown(key('-'));
        expect(guard.take('—')).toBe('--');
    });

    it('中文输入法打的“”不换：交给输入法的键（229、Process）、组字中、按的本来就是“”、没有按键', () => {
        const guard = new SmartPunctuationGuard();
        guard.keydown(key('"', { isComposing: true }));
        expect(guard.take('“')).toBeNull();
        guard.keydown(key('Process'));
        expect(guard.take('“')).toBeNull();
        guard.keydown(key('Unidentified'));
        expect(guard.take('”')).toBeNull();
        guard.keydown(key('“'));
        expect(guard.take('“')).toBeNull();
        // 没有按键就进来的文字（软键盘的中文标点、粘贴、听写）
        expect(guard.take('“')).toBeNull();
        // 中文输入法的破折号是两个长破折号一起进来
        guard.keydown(key('-'));
        expect(guard.take('——')).toBeNull();
    });

    it('一次按键只对应一段文字：用过就忘', () => {
        const guard = new SmartPunctuationGuard();
        guard.keydown(key('"'));
        expect(guard.take('x')).toBeNull();
        expect(guard.take('“')).toBeNull();
        guard.keydown(key('a'));
        expect(guard.take('“')).toBeNull();
    });

    it('有没有智能标点会换出来的字符：图表出错时据此提示', () => {
        expect(hasSmartPunctuation('A —> B[“同步”]')).toBe(true);
        expect(hasSmartPunctuation('A --> B["同步"] 「引号」 – 连接号')).toBe(false);
    });

    function typed(value: string, keyEvent: KeyboardEvent | null, init: InputEventInit) {
        const field = document.createElement('textarea');
        document.body.append(field);
        field.value = value;
        field.setSelectionRange(value.length, value.length);
        const guard = new SmartPunctuationGuard();
        if (keyEvent) guard.keydown(keyEvent);
        const changed = undoSmartPunctuationAtCaret(field, new InputEvent('input', init), guard);
        const result = { changed, value: field.value, caret: field.selectionStart };
        field.remove();
        return result;
    }

    it('输入框：刚进来的智能标点换回去，光标跟着到后面；别的情况不动', () => {
        expect(typed('a —', key('-'), { inputType: 'insertText', data: '—' })).toEqual({
            changed: true,
            value: 'a --',
            caret: 4,
        });
        expect(typed('\\text{“', key('"'), { inputType: 'insertText', data: '“' })).toEqual({
            changed: true,
            value: '\\text{"',
            caret: 7,
        });
        // 中文输入法、粘贴
        expect(typed('“你好', null, { inputType: 'insertText', data: '“' }).changed).toBe(false);
        expect(typed('“', key('Process'), { inputType: 'insertText', data: '“' }).changed).toBe(false);
        expect(typed('“', key('"'), { inputType: 'insertText', data: '“', isComposing: true }).changed).toBe(false);
        expect(typed('a “b”', key('"'), { inputType: 'insertFromPaste' }).changed).toBe(false);
    });

    it('输入框：智能标点换长破折号时先删掉前一个 -，删除不用掉按键', () => {
        const field = document.createElement('textarea');
        document.body.append(field);
        const guard = new SmartPunctuationGuard();
        field.value = 'a-';
        field.setSelectionRange(2, 2);
        guard.keydown(key('-'));
        // 删掉前一个 -
        field.value = 'a';
        field.setSelectionRange(1, 1);
        expect(
            undoSmartPunctuationAtCaret(field, new InputEvent('input', { inputType: 'deleteContentBackward' }), guard),
        ).toBe(false);
        // 再插入 —
        field.value = 'a—';
        field.setSelectionRange(2, 2);
        expect(
            undoSmartPunctuationAtCaret(field, new InputEvent('input', { inputType: 'insertText', data: '—' }), guard),
        ).toBe(true);
        expect(field.value).toBe('a--');
        field.remove();
    });
});
