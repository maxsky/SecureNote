// 恢复密钥在屏幕上和打印纸上的排法：格子、列数的判断、样式表。排出来的样子由端到端测试量（e2e/support.ts 的 expectRecoveryKeyLayout）。
import { describe, expect, it } from 'vitest';
import {
    cellWidthEm,
    gridWidthEm,
    RECOVERY_KEY_CLASS,
    RECOVERY_KEY_COLUMNS,
    RECOVERY_KEY_GROUP_STYLE,
    RECOVERY_KEY_METRICS,
    recoveryKeyCells,
    recoveryKeyGridCss,
} from '../app/features/vault/core/recovery-key-layout';
import { matchesGroup, RECOVERY_KEY_GROUPS } from '../app/features/vault/core/recovery-sheet';
import { VAULT_TEXT } from '../app/features/vault/core/texts';

const RECOVERY_KEY = '0A1B2-C3D4E-5F6G7-H8J9K-MNPQR-STVWX-YZ012-34567-89ABC-DEFGH-JKMN0';

describe('恢复密钥的格子', () => {
    const cells = recoveryKeyCells(RECOVERY_KEY);

    it('每组一格：序号从 1 开始，字符不带短横线，按顺序拼起来就是原来那一串', () => {
        expect(cells).toHaveLength(RECOVERY_KEY_GROUPS);
        expect(cells.map((cell) => cell.no)).toEqual(
            Array.from({ length: RECOVERY_KEY_GROUPS }, (_, index) => index + 1),
        );
        expect(cells[0]).toEqual({ no: 1, group: '0A1B2' });
        expect(cells[10]).toEqual({ no: 11, group: 'JKMN0' });
        for (const cell of cells) expect(cell.group).toMatch(/^[0-9A-Z]{5}$/);
        expect(cells.map((cell) => cell.group).join('-')).toBe(RECOVERY_KEY);
    });

    it('序号就是抄写确认里的「第 N 组」', () => {
        for (const cell of cells) {
            expect(matchesGroup(RECOVERY_KEY, cell.no - 1, cell.group)).toBe(true);
        }
        expect(VAULT_TEXT.recovery.group(cells[4]!.no)).toBe('第 5 组');
    });
});

describe('列数', () => {
    it('首选 3 列，放不下时退回 2 列', () => {
        expect(RECOVERY_KEY_COLUMNS).toEqual({ preferred: 3, fallback: 2 });
    });

    it('一格的宽度按各部分加起来：序号槽、间距、5 个字加字距、框的内边距', () => {
        const m = RECOVERY_KEY_METRICS;
        const box = 5 * (m.charWidth + m.letterSpacing) + m.letterSpacing + 2 * m.boxPaddingX;
        expect(cellWidthEm()).toBeCloseTo(m.numberSize * m.numberSlot + m.numberGap + box, 10);
        expect(gridWidthEm(1)).toBeCloseTo(cellWidthEm(), 10);
        expect(gridWidthEm(3)).toBeCloseTo(3 * cellWidthEm() + 2 * m.columnGap, 10);
        expect(gridWidthEm(3)).toBeGreaterThan(gridWidthEm(2));
    });

    it('正常字号（16px）：360 宽起的手机（正文宽度是屏幕宽减 64px）放得下 3 列，320 宽只放得下 2 列', () => {
        const contentWidth = (screen: number) => screen - 64;
        expect(gridWidthEm(3) * 16).toBeLessThanOrEqual(contentWidth(360));
        expect(gridWidthEm(3) * 16).toBeGreaterThan(contentWidth(320));
        expect(gridWidthEm(2) * 16).toBeLessThanOrEqual(contentWidth(320));
    });
});

describe('样式表', () => {
    const css = recoveryKeyGridCss();
    const { root, grid, cell, number, group } = RECOVERY_KEY_CLASS;

    it('容器按宽度查询，字号用 rem：浏览器调大字号时一起变大', () => {
        expect(css).toContain(`.${root} { container-type: inline-size; font-size: 1rem; }`);
    });

    it('两列起步；容器至少有 3 列的宽度时（按 em 算，跟着字号变）换成 3 列', () => {
        expect(css).toMatch(new RegExp(`\\.${grid} \\{[^}]*grid-template-columns: repeat\\(2, minmax\\(0, 1fr\\)\\)`));
        const query =
            /@container \(min-width: ([\d.]+)em\) \{ \.sn-rk-grid \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\); \} \}/.exec(
                css,
            );
        expect(query).not.toBeNull();
        const threshold = Number(query![1]);
        expect(threshold).toBeGreaterThanOrEqual(gridWidthEm(3));
        expect(threshold).toBeLessThan(gridWidthEm(3) + 0.001);
    });

    it('两列也放不下时，字号按容器的宽度等比缩小，不再减少列数', () => {
        const shrink = /font-size: min\(1em, 100cqi \/ ([\d.]+)\)/.exec(css);
        expect(shrink).not.toBeNull();
        expect(Number(shrink![1])).toBeGreaterThanOrEqual(gridWidthEm(2));
        expect(Number(shrink![1])).toBeLessThan(gridWidthEm(2) + 0.001);
        expect(css).not.toContain('repeat(1,');
    });

    it('每格居中；序号在固定宽度的槽里右对齐、等宽数字、不能选中', () => {
        expect(css).toMatch(new RegExp(`\\.${cell} \\{[^}]*justify-content: center`));
        const rule = new RegExp(`\\.${number} \\{([^}]*)\\}`).exec(css)![1]!;
        expect(rule).toContain(`width: ${RECOVERY_KEY_METRICS.numberSlot}em`);
        expect(rule).toContain('text-align: right');
        expect(rule).toContain('font-variant-numeric: tabular-nums');
        expect(rule).toContain('user-select: none');
    });

    it('这一组的框：屏幕上写在 style 里的和打印纸上的类规则是同一套，内边距和字距按尺寸表', () => {
        expect(RECOVERY_KEY_GROUP_STYLE['letter-spacing']).toBe(`${RECOVERY_KEY_METRICS.letterSpacing}em`);
        expect(RECOVERY_KEY_GROUP_STYLE['text-indent']).toBe(RECOVERY_KEY_GROUP_STYLE['letter-spacing']);
        expect(RECOVERY_KEY_GROUP_STYLE.padding).toBe(
            `${RECOVERY_KEY_METRICS.boxPaddingY}em ${RECOVERY_KEY_METRICS.boxPaddingX}em`,
        );
        expect(RECOVERY_KEY_GROUP_STYLE['white-space']).toBe('nowrap');
        for (const [name, value] of Object.entries(RECOVERY_KEY_GROUP_STYLE)) {
            expect(css).toMatch(new RegExp(`\\.${group} \\{[^}]*${name}: ${value.replace(/[.()"]/g, '\\$&')};`));
        }
    });
});
