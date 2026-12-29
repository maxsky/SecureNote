// 公式写错时给人看的话（docs/13-editor-spec.md 4.5 节）。KaTeX 的原文是英文，还把出错的那段逐字加了下划线，
// 又长又难读：常见的错换成一句短话，其余的只说在第几个字符附近；原文留给悬停提示。
import { TEXT } from '../core/strings';

export interface MathProblem {
    /** 显示在公式的位置 */
    message: string;
    /** KaTeX 的原文，悬停时看 */
    detail: string;
}

/** 按 KaTeX 0.19 的原文认。升级后措辞变了，认不出的会落到「第几个字符附近」，不会出错 */
const RULES: readonly [RegExp, (...parts: string[]) => string][] = [
    [/^Undefined control sequence: (.+)$/s, TEXT.math.unsupported],
    [/^No such environment: (.+)$/s, TEXT.math.unsupportedEnvironment],
    [/^Mismatch: \\begin\{(.*)\} matched by \\end\{(.*)\}$/s, TEXT.math.mismatch],
    [/^Expected 'EOF', got '(.+)'$/s, TEXT.math.extra],
    [/^Extra (\})$/, TEXT.math.extra],
    [/^Expected '(.+)', got '.*'$/s, TEXT.math.missing],
    [/^Unexpected end of input in a macro argument, expected '(.+)'$/s, TEXT.math.missing],
    [/^Expected group after '(.+)'$/s, TEXT.math.missingAfter],
    [/^Expected group as argument to '(.+)'$/s, TEXT.math.missingArgument],
    [/^Double (?:super|sub)script$/, () => TEXT.math.doubleScript],
    [/^Can't use function '(.+)' in text mode$/s, TEXT.math.notInText],
    [/^Can't use function '(.+)' in math mode$/s, TEXT.math.onlyInText],
    [/^Invalid color: '(.*)'$/s, TEXT.math.badColor],
    [/^Too many expansions/, () => TEXT.math.tooManyExpansions],
];

/** 出错的命令可能是用户写的很长一段，截短了再显示 */
const short = (text: string) => (text.length > 24 ? `${text.slice(0, 24)}…` : text);

export function describeMathError(error: unknown): MathProblem {
    const { rawMessage, position, message } = error as { rawMessage?: string; position?: number; message?: string };
    const raw = rawMessage ?? message ?? String(error);
    const at = typeof position === 'number' ? position + 1 : null;
    const detail = at === null ? raw : `${raw} (position ${at})`;
    for (const [pattern, say] of RULES) {
        const found = pattern.exec(raw);
        if (found) return { message: say(...found.slice(1).map(short)), detail };
    }
    return { message: at === null ? TEXT.math.wrong : TEXT.math.wrongAt(at), detail };
}

/** 因为安全设置而不执行的命令（KaTeX 的 trust） */
export function describeBlocked(command: string): MathProblem {
    const message =
        command === '\\href' || command === '\\url'
            ? TEXT.math.noLinks
            : command === '\\includegraphics'
              ? TEXT.math.noImages
              : TEXT.math.unsupported(command);
    return { message, detail: `${command} is disabled` };
}
