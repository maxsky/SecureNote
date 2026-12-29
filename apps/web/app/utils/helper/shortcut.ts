// 快捷键的写法、显示和匹配。
//
// 写法和服务端的偏好一致：若干个修饰键加一个键，用加号连起来，修饰键按 Mod、Alt、Shift 的顺序，例如 Mod+Shift+L。
// Mod 在 macOS 上是 Command，在别的系统上是 Ctrl。键按物理位置认（KeyboardEvent.code），不受输入法和键盘布局影响：
// macOS 上按住 Option 时 event.key 会变成别的字符，按位置认就没有这个问题。

export interface ShortcutParts {
    mod: boolean;
    alt: boolean;
    shift: boolean;
    /** 大写字母、数字、F1–F12，或者 / Enter Esc 这类显示用的键名 */
    key: string;
}

/** 能设成锁屏快捷键的写法：和服务端的校验一致。 */
const CONFIGURABLE = /^(?:Mod\+)?(?:Alt\+)?(?:Shift\+)?(?:[A-Z0-9]|F(?:[1-9]|1[0-2]))$/;

export function isMacPlatform(): boolean {
    if (typeof navigator === 'undefined') return false;
    const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
    return /mac|iphone|ipad/i.test(platform || navigator.platform || navigator.userAgent);
}

/** 写法是否可以用作锁屏快捷键：顺序对，至少一个修饰键（F1–F12 除外）。 */
export function isConfigurableShortcut(text: string): boolean {
    if (!CONFIGURABLE.test(text)) return false;
    return text.includes('+') || /^F\d+$/.test(text);
}

export function parseShortcut(text: string): ShortcutParts {
    const tokens = text.split('+');
    // 最后一段是键本身；「Mod++」这种写法不会出现，键名里也不含加号
    const key = tokens.pop() ?? '';
    return { mod: tokens.includes('Mod'), alt: tokens.includes('Alt'), shift: tokens.includes('Shift'), key };
}

/** 显示用：拆成一个个键帽。macOS 上用符号。 */
export function formatShortcut(text: string, mac = isMacPlatform()): string[] {
    const { mod, alt, shift, key } = parseShortcut(text);
    const caps: string[] = [];
    if (mod) caps.push(mac ? '⌘' : 'Ctrl');
    if (alt) caps.push(mac ? '⌥' : 'Alt');
    if (shift) caps.push(mac ? '⇧' : 'Shift');
    caps.push(key);
    return caps;
}

/** 按键的物理位置换成写法里的键名。不认识的返回 null。 */
export function keyOfCode(code: string): string | null {
    if (/^Key[A-Z]$/.test(code)) return code.slice(3);
    if (/^Digit\d$/.test(code)) return code.slice(5);
    if (/^F(?:[1-9]|1[0-2])$/.test(code)) return code;
    if (code === 'Slash') return '/';
    if (code === 'Enter' || code === 'NumpadEnter') return 'Enter';
    if (code === 'Escape') return 'Esc';
    return null;
}

/** 这次按键是不是这个快捷键。修饰键必须完全一致：Ctrl+Shift+L 不会被 Ctrl+L 触发，反过来也一样。 */
export function matchesShortcut(event: KeyboardEvent, text: string, mac = isMacPlatform()): boolean {
    const wanted = parseShortcut(text);
    const modPressed = mac ? event.metaKey : event.ctrlKey;
    // 另一个「Mod」（macOS 上的 Ctrl、别的系统上的 Win 键）按着时不算
    const otherPressed = mac ? event.ctrlKey : event.metaKey;
    return (
        modPressed === wanted.mod &&
        !otherPressed &&
        event.altKey === wanted.alt &&
        event.shiftKey === wanted.shift &&
        keyOfCode(event.code) === wanted.key
    );
}

/**
 * 录入快捷键：把一次按键变成写法。只按了修饰键时返回 null（还没按完）；
 * 写法不能用作锁屏快捷键时（例如没有修饰键的字母）返回 'invalid'。
 */
export function shortcutFromEvent(event: KeyboardEvent, mac = isMacPlatform()): string | 'invalid' | null {
    if (['Control', 'Meta', 'Alt', 'Shift'].includes(event.key)) return null;
    const key = keyOfCode(event.code);
    if (key === null) return 'invalid';
    const parts: string[] = [];
    if (mac ? event.metaKey : event.ctrlKey) parts.push('Mod');
    if (event.altKey) parts.push('Alt');
    if (event.shiftKey) parts.push('Shift');
    parts.push(key);
    const text = parts.join('+');
    if ((mac ? event.ctrlKey : event.metaKey) || !isConfigurableShortcut(text)) return 'invalid';
    return text;
}
