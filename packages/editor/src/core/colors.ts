/**
 * 自定义颜色（#rrggbb）在明暗两种主题下的显示色值。
 *
 * 预设的颜色存名字，两种主题各有一组色值（styles/editor.css）。自定义的颜色存的是用户挑的那一个：
 * - 浅色主题：一律原样显示。挑颜色时看到的就是浅色主题下的样子，挑的是什么就显示什么。
 * - 深色主题：浅色主题下挑的深色文字到了深色背景上看不清，所以按对比度调整。文字颜色和深色背景比，
 *   高亮（背景色）和深色主题的正文颜色比；对比度够（WCAG 的 4.5:1）就原样显示，不够就保持色相，
 *   在 OKLCH 里只改明度（必要时降低彩度以留在 sRGB 里），改到刚好够为止。
 * 存储的还是原来的颜色，换回浅色主题又是原样。
 */

export type ColorTheme = 'light' | 'dark';

/** 正文要达到的对比度：WCAG AA 对普通文字的要求 */
export const MIN_CONTRAST = 4.5;

/**
 * 比较用的参照色。背景取各主题下编辑区可能出现的背景里最不利的那个：
 * 浅色主题是纯白；深色主题取浮层的背景（styles/editor.css 的 --sn-raised），比页面背景略亮。
 * 正文颜色就是 --sn-text。
 */
export const THEME_REFERENCE: Record<ColorTheme, { background: string; text: string }> = {
    light: { background: '#ffffff', text: '#1f2328' },
    dark: { background: '#262c36', text: '#e6edf3' },
};

type Rgb = [number, number, number];

const parseHex = (hex: string): Rgb => [
    Number.parseInt(hex.slice(1, 3), 16) / 255,
    Number.parseInt(hex.slice(3, 5), 16) / 255,
    Number.parseInt(hex.slice(5, 7), 16) / 255,
];

const toHex = (rgb: Rgb): string =>
    `#${rgb
        .map((channel) =>
            Math.round(Math.min(1, Math.max(0, channel)) * 255)
                .toString(16)
                .padStart(2, '0'),
        )
        .join('')}`;

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** WCAG 的相对亮度 */
function luminance(rgb: Rgb): number {
    const [r, g, b] = rgb.map(toLinear) as Rgb;
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** 两个颜色的对比度（1 到 21） */
export function contrastRatio(a: string, b: string): number {
    const la = luminance(parseHex(a));
    const lb = luminance(parseHex(b));
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// ---------------------------------------------------------------- OKLCH（https://bottosson.github.io/posts/oklab/）

type Lch = [number, number, number];

function toOklch(rgb: Rgb): Lch {
    const [r, g, b] = rgb.map(toLinear) as Rgb;
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

/** OKLCH 转回 sRGB（未裁剪，可能超出 0–1） */
function fromOklch([L, C, h]: Lch): Rgb {
    const A = C * Math.cos(h);
    const B = C * Math.sin(h);
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [
        fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ];
}

const inGamut = (rgb: Rgb): boolean => rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4);

/** 明度定为 L、色相不变：彩度太高出了 sRGB 就降彩度，直到能显示 */
function withLightness([, C, h]: Lch, L: number): string {
    let low = 0;
    let high = C;
    if (inGamut(fromOklch([L, C, h]))) return toHex(fromOklch([L, C, h]));
    for (let i = 0; i < 20; i++) {
        const mid = (low + high) / 2;
        if (inGamut(fromOklch([L, mid, h]))) low = mid;
        else high = mid;
    }
    return toHex(fromOklch([L, low, h]));
}

/**
 * 让 color 和 reference 的对比度至少是 target：够就原样返回；不够就朝远离 reference 的方向改明度，
 * 找到刚好够的那个。reference 是深色时往亮里改，是浅色时往暗里改。
 */
export function ensureContrast(color: string, reference: string, target: number = MIN_CONTRAST): string {
    const hex = color.toLowerCase();
    if (contrastRatio(hex, reference) >= target) return hex;
    const lch = toOklch(parseHex(hex));
    const lighter = luminance(parseHex(reference)) < 0.18;
    // 在「原来的明度」和「最亮 / 最暗」之间二分
    let near = lch[0];
    let far = lighter ? 1 : 0;
    if (contrastRatio(withLightness(lch, far), reference) < target) return withLightness(lch, far);
    for (let i = 0; i < 24; i++) {
        const mid = (near + far) / 2;
        if (contrastRatio(withLightness(lch, mid), reference) >= target) far = mid;
        else near = mid;
    }
    return withLightness(lch, far);
}

/** 自定义的文字颜色在这个主题下显示成什么：浅色主题原样，深色主题按对比度调整 */
export const textColorFor = (color: string, theme: ColorTheme): string =>
    theme === 'light' ? color.toLowerCase() : ensureContrast(color, THEME_REFERENCE.dark.background);

/** 自定义的高亮颜色在这个主题下显示成什么：浅色主题原样，深色主题按对比度调整 */
export const highlightColorFor = (color: string, theme: ColorTheme): string =>
    theme === 'light' ? color.toLowerCase() : ensureContrast(color, THEME_REFERENCE.dark.text);

/** 深色主题下的色值放在这个 CSS 变量里，由 styles/editor.css 在 data-theme='dark' 时用上 */
export const DARK_COLOR_VAR = '--sn-color-dark';

/**
 * 自定义颜色的行内样式：属性本身写原来的颜色（浅色主题下就是它，复制到别处时也是它），深色主题的色值放在变量里。
 * kind 是 'text'（文字颜色）或 'highlight'（背景色）。
 */
export function customColorStyle(
    color: string,
    kind: 'text' | 'highlight',
): { property: string; light: string; dark: string } {
    const adjust = kind === 'text' ? textColorFor : highlightColorFor;
    return {
        property: kind === 'text' ? 'color' : 'background-color',
        light: adjust(color, 'light'),
        dark: adjust(color, 'dark'),
    };
}

/**
 * 预设颜色在两种主题下的色值，和 styles/editor.css 里的 --sn-color-*、--sn-highlight、--sn-hl-* 一致
 *（test/colors.test.ts 核对）。笔记里的预设颜色由样式给出；这里给工具栏画色块用。
 */
export const PRESET_SWATCHES: Record<'text' | 'highlight', Record<ColorTheme, Record<string, string>>> = {
    text: {
        light: {
            red: '#cf222e',
            orange: '#bc4c00',
            yellow: '#9a6700',
            green: '#1a7f37',
            blue: '#0969da',
            purple: '#8250df',
            gray: '#6e7781',
        },
        dark: {
            red: '#ff7b72',
            orange: '#ffa657',
            yellow: '#e3b341',
            green: '#7ee787',
            blue: '#79c0ff',
            purple: '#d2a8ff',
            gray: '#9198a1',
        },
    },
    highlight: {
        light: {
            yellow: '#fff1a8',
            red: '#ffd8d3',
            orange: '#ffe2c2',
            green: '#d3f5dc',
            blue: '#d6e8ff',
            purple: '#eadcff',
            gray: '#e6e8eb',
        },
        dark: {
            yellow: '#6b5a12',
            red: '#5c2522',
            orange: '#5a3618',
            green: '#1f4a2c',
            blue: '#1d3a5f',
            purple: '#3d2a5c',
            gray: '#3a3f47',
        },
    },
};

/**
 * 工具栏上画一个颜色用的色值：预设查表，自定义的按主题调整过（和笔记里显示的一样）。没有颜色时是 undefined
 */
export function swatchColor(value: string | null, kind: 'text' | 'highlight', theme: ColorTheme): string | undefined {
    if (value === null) return undefined;
    const preset = PRESET_SWATCHES[kind][theme][value];
    if (preset) return preset;
    return kind === 'text' ? textColorFor(value, theme) : highlightColorFor(value, theme);
}
