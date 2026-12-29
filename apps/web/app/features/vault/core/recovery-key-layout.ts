// 恢复密钥在屏幕上和打印纸上的排法（docs/14-web-client.md 第 6 节）。
//
// 一组一格：序号（1–11，就是抄写确认里的「第 N 组」）加这一组的 5 个字符，不带组间的短横线。
// 首选 3 列（11 组排成 3、3、3、2 四行），一行放不下 3 格时退回 2 列，2 列也放不下时整体等比缩小。
// 放不放得下由 CSS 容器查询按容器的宽度和字号判断：尺寸都用 em，字号用 rem，
// 浏览器调大字号、缩放时跟着变，不写死屏幕尺寸。不支持容器查询的浏览器（iOS 16 以前）一直是 2 列。
//
// 纯函数和常量，不依赖 Vue 和浏览器。屏幕上的格子（vault/ui/RecoveryKeyGrid.vue）和打印的恢复密钥单共用。
import { RECOVERY_KEY_GROUP_CHARS } from '@securenote/crypto/lite';
import { recoveryKeyGroups } from './recovery-sheet';

/** 显示用的一格：序号和这一组的字符 */
export interface RecoveryKeyCell {
    /** 从 1 开始，和抄写确认里的「第 N 组」是同一个数 */
    no: number;
    group: string;
}

/** 按顺序从左到右、从上到下排的格子。显示时不带组间的短横线 */
export function recoveryKeyCells(recoveryKey: string): RecoveryKeyCell[] {
    return recoveryKeyGroups(recoveryKey).map((group, index) => ({ no: index + 1, group }));
}

/** 列数：首选几列，一行放不下时退回几列（退回的也放不下时整体等比缩小，不再减少列数） */
export const RECOVERY_KEY_COLUMNS = { preferred: 3, fallback: 2 } as const;

/** 恢复密钥用的等宽字体 */
export const RECOVERY_KEY_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

/**
 * 每格各部分的尺寸，单位都是恢复密钥字号的 em。格子的样式和列数的判断都按它们算，两边对得上。
 * 恢复密钥的字号是 1rem（打印纸上另定），跟着浏览器的字号设置变
 */
export const RECOVERY_KEY_METRICS = {
    /**
     * 等宽字一个字的宽度，按常见等宽字体里偏宽的取（SF Mono 0.618em，Menlo、DejaVu Sans Mono 0.602em，Consolas 0.55em）：
     * 估宽了只是早一点退回 2 列、等比缩小时多留一点边，估窄了会挤出容器
     */
    charWidth: 0.62,
    letterSpacing: 0.12,
    /** 这一组的框：左右、上下的内边距 */
    boxPaddingX: 0.3,
    boxPaddingY: 0.15,
    /** 序号的字号 */
    numberSize: 0.7,
    /** 序号槽的宽度，按序号自己的字号算，放得下两位数 */
    numberSlot: 1.3,
    /** 序号和这一组之间 */
    numberGap: 0.4,
    /** 列之间：每格在列里居中，宽的时候空隙比这个大；它只管刚好放得下的时候不挨着 */
    columnGap: 0.5,
    rowGap: 0.6,
} as const;

type Metrics = typeof RECOVERY_KEY_METRICS;

/** 一格（序号 + 这一组的框）至少多宽，单位 em */
export function cellWidthEm(metrics: Metrics = RECOVERY_KEY_METRICS): number {
    const { charWidth, letterSpacing, boxPaddingX, numberSize, numberSlot, numberGap } = metrics;
    // 字距在最后一个字后面也有一份，前面再缩进同样的宽度，字在框里才居中
    const box = RECOVERY_KEY_GROUP_CHARS * (charWidth + letterSpacing) + letterSpacing + 2 * boxPaddingX;
    return numberSize * numberSlot + numberGap + box;
}

/** 排成 columns 列，容器至少多宽，单位 em */
export function gridWidthEm(columns: number, metrics: Metrics = RECOVERY_KEY_METRICS): number {
    return columns * cellWidthEm(metrics) + (columns - 1) * metrics.columnGap;
}

/** 格子各部分的类名，屏幕上和打印纸上同一套 */
export const RECOVERY_KEY_CLASS = {
    root: 'sn-rk',
    grid: 'sn-rk-grid',
    cell: 'sn-rk-cell',
    number: 'sn-rk-no',
    group: 'sn-rk-group',
} as const;

/** 序号的颜色由各自的界面给，写在这个 CSS 变量里 */
export const RECOVERY_KEY_NUMBER_COLOR = '--sn-rk-number-color';

const em = (value: number): string => `${Math.ceil(value * 1000) / 1000}em`;

/**
 * 这一组的框的样式（CSS 属性写成连字符的形式）。屏幕上写在元素的 style 里，
 * 盖过界面库给框（Naive UI 的 code、Vant 的 tag）定的内边距和字号；打印纸上写成类的规则
 */
export const RECOVERY_KEY_GROUP_STYLE: Readonly<Record<string, string>> = {
    flex: 'none',
    'font-family': RECOVERY_KEY_FONT,
    'font-size': '1em',
    'line-height': '1.5',
    'letter-spacing': em(RECOVERY_KEY_METRICS.letterSpacing),
    'text-indent': em(RECOVERY_KEY_METRICS.letterSpacing),
    padding: `${em(RECOVERY_KEY_METRICS.boxPaddingY)} ${em(RECOVERY_KEY_METRICS.boxPaddingX)}`,
    'white-space': 'nowrap',
};

const declarations = (style: Readonly<Record<string, string>>): string =>
    Object.entries(style)
        .map(([name, value]) => `${name}: ${value};`)
        .join(' ');

/**
 * 格子的样式表：两列起步，容器放得下首选的列数时换成首选的列数；退回的列数也放不下时，
 * 字号按容器的宽度等比缩小（100cqi 是容器的宽度）。序号放在固定宽度的槽里右对齐，同一列的各组左边对齐；
 * 每格「序号 + 这一组」在自己那一列里居中，各列等宽铺满容器，右边不留白
 */
export function recoveryKeyGridCss(): string {
    const { root, grid, cell, number, group } = RECOVERY_KEY_CLASS;
    const { preferred, fallback } = RECOVERY_KEY_COLUMNS;
    const m = RECOVERY_KEY_METRICS;
    const fallbackWidth = Math.ceil(gridWidthEm(fallback) * 1000) / 1000;
    return [
        `.${root} { container-type: inline-size; font-size: 1rem; }`,
        `.${grid} { display: grid; grid-template-columns: repeat(${fallback}, minmax(0, 1fr)); ` +
            `gap: ${em(m.rowGap)} ${em(m.columnGap)}; font-size: min(1em, 100cqi / ${fallbackWidth}); }`,
        `@container (min-width: ${em(gridWidthEm(preferred))}) { ` +
            `.${grid} { grid-template-columns: repeat(${preferred}, minmax(0, 1fr)); } }`,
        `.${cell} { display: flex; justify-content: center; align-items: baseline; gap: ${em(m.numberGap)}; ` +
            'min-width: 0; white-space: nowrap; }',
        `.${number} { flex: none; width: ${m.numberSlot}em; font-size: ${m.numberSize}em; text-align: right; ` +
            `font-variant-numeric: tabular-nums; user-select: none; color: var(${RECOVERY_KEY_NUMBER_COLOR}, inherit); }`,
        `.${group} { ${declarations(RECOVERY_KEY_GROUP_STYLE)} }`,
    ].join('\n');
}
