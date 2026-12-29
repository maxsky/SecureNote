// iOS 的「智能标点」（macOS 也有同名设置）：键盘上按的是直引号、短横线，进来的却是弯引号、长破折号。
// 网页关不掉它：2026-12-02 在 iOS 17 的模拟器上试过，带 autocorrect="off" 的 textarea、input、可编辑区都照样换。
// 在代码里这会改坏源码：Mermaid 的 --> 变成 —>、标签的 "…" 变成 “…”，图表解析失败，代码里的字符串也坏了。
//
// 所以在代码块、行内代码、公式的输入框里，把智能标点换出来的字符换回去（2026-12-02 定的）。正文、标题不动。
// 中文输入法直接打出来的“”——不管有没有组字过程——一律不能改（2026-12-02 特意强调的），粘贴、拖进来的也不改。
//
// 怎么分辨（2026-12-02 在 iOS 17 的 Safari 上看过事件）：智能标点时，keydown 的 key 是直引号 " 或 '（短横线是 -），
// 接着进来的文字却是弯引号（长破折号是先删掉前一个 -、再插入 —）。中文输入法打“”时，keydown 要么被标成交给输入法
// （keyCode 229、key 为 Process），要么按的本来就是“”，要么根本没有 keydown。所以只认「刚按的是直引号、短横线键，
// 进来的却是弯引号、长破折号」这一种，别的都原样保留。

/** 智能标点换出来的字符 → 换回去的写法，以及键盘上按的那个键 */
const SMART: Readonly<Record<string, { plain: string; key: string }>> = {
    '“': { plain: '"', key: '"' },
    '”': { plain: '"', key: '"' },
    '‘': { plain: "'", key: "'" },
    '’': { plain: "'", key: "'" },
    // 智能标点把第二个 - 连同前一个一起换成长破折号，换回去是两个
    '—': { plain: '--', key: '-' },
};

const SMART_CHARS = /[“”‘’—]/;

/** 文字里有没有智能标点会换出来的字符（弯引号、长破折号）。图表出错时用来决定要不要提示 */
export function hasSmartPunctuation(text: string): boolean {
    return SMART_CHARS.test(text);
}

/**
 * 记住最近一次按键，判断接下来进来的文字是不是智能标点换的。每个编辑区一个。
 * 按键和文字一一对应：每进来一段文字就用掉记下的按键，没有对应按键的文字（输入法、粘贴、听写）都不算
 */
export class SmartPunctuationGuard {
    private key: string | null = null;

    /** 在 keydown 时调用 */
    keydown(event: KeyboardEvent): void {
        // 交给输入法处理的键：中文输入法打出来的标点，原样保留
        const ime =
            event.isComposing || event.keyCode === 229 || event.key === 'Process' || event.key === 'Unidentified';
        this.key = ime ? null : event.key;
    }

    /**
     * 进来了一段文字：是智能标点换出来的，返回换回去的写法；不是返回 null。不管是不是，都用掉记下的按键
     */
    take(text: string): string | null {
        const key = this.key;
        this.key = null;
        const smart = SMART[text];
        return smart !== undefined && key === smart.key ? smart.plain : null;
    }
}

/**
 * 输入框（textarea、input）的 input 事件：刚进来的是智能标点换出来的字符时，把光标前面的它换回去。
 * 要在把内容交出去之前调用。换了返回 true
 */
export function undoSmartPunctuationAtCaret(
    field: HTMLTextAreaElement | HTMLInputElement,
    event: Event,
    guard: SmartPunctuationGuard,
): boolean {
    const input = event as InputEvent;
    // 删除之类不用掉按键：智能标点换长破折号时，先删掉前一个 -，再插入 —，两步对应同一次按键
    if (!input.inputType?.startsWith('insert')) return false;
    const plain = input.isComposing ? (guard.take(''), null) : guard.take(input.data ?? '');
    if (plain === null) return false;
    const caret = field.selectionStart;
    if (caret === null || caret === 0 || caret !== field.selectionEnd) return false;
    if (field.value.charAt(caret - 1) !== input.data) return false;
    field.setRangeText(plain, caret - 1, caret, 'end');
    return true;
}
