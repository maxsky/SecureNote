// 自定义颜色在明暗两种主题下的调整（src/core/colors.ts），以及预设色值和样式文件一致。
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import {
    contrastRatio,
    ensureContrast,
    highlightColorFor,
    MIN_CONTRAST,
    PRESET_SWATCHES,
    swatchColor,
    textColorFor,
    THEME_REFERENCE,
} from '../src/core/colors';

const HEX = /^#[0-9a-f]{6}$/;

/** 色相（HSL 的角度），用来确认调整只改了明暗 */
function hue(hex: string): number {
    const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    if (max === min) return 0;
    const d = max - min;
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return (h * 60 + 360) % 360;
}

const hueDistance = (a: number, b: number) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

describe('对比度', () => {
    test('黑白是 21，同色是 1', () => {
        expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
        expect(contrastRatio('#336699', '#336699')).toBeCloseTo(1, 5);
    });
});

describe('自定义的文字颜色', () => {
    test('够清楚的原样显示', () => {
        expect(textColorFor('#336699', 'light')).toBe('#336699');
        expect(textColorFor('#ffcc00', 'dark')).toBe('#ffcc00');
        expect(textColorFor('#ABCDEF', 'dark')).toBe('#abcdef');
    });

    test('浅色主题下挑的深色到深色主题里变亮，色相不变，对比度刚好够', () => {
        for (const color of ['#1f3a93', '#000000', '#5a1010', '#0b4f2a', '#3d1a6e']) {
            const dark = textColorFor(color, 'dark');
            expect(dark).toMatch(HEX);
            const ratio = contrastRatio(dark, THEME_REFERENCE.dark.background);
            expect(ratio).toBeGreaterThanOrEqual(MIN_CONTRAST);
            // 不是一下子变成白色：只比要求多一点
            expect(ratio).toBeLessThan(MIN_CONTRAST + 0.6);
            if (color !== '#000000') expect(hueDistance(hue(dark), hue(color))).toBeLessThan(12);
        }
    });

    test('浅色主题下一律原样显示，即使对比度不够', () => {
        for (const color of ['#ffff00', '#aaffaa', '#ffd8d3', '#ffffff', '#ff0000']) {
            expect(textColorFor(color, 'light')).toBe(color);
        }
        expect(textColorFor('#FFCC00', 'light')).toBe('#ffcc00');
    });

    test('高彩度的颜色调明度时降彩度，结果仍是合法的 #rrggbb', () => {
        for (const color of ['#0000ff', '#ff0000', '#00ff00', '#ff00ff']) {
            const out = textColorFor(color, 'dark');
            expect(out).toMatch(HEX);
            expect(contrastRatio(out, THEME_REFERENCE.dark.background)).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
    });
});

describe('自定义的高亮颜色', () => {
    test('和这个主题的正文颜色比：浅色的高亮到深色主题里变暗', () => {
        for (const color of ['#ffcc00', '#ffeeaa', '#d6e8ff', '#ffffff']) {
            const dark = highlightColorFor(color, 'dark');
            expect(contrastRatio(dark, THEME_REFERENCE.dark.text)).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
        expect(highlightColorFor('#ffeeaa', 'light')).toBe('#ffeeaa');
    });

    test('浅色主题下一律原样显示；深色的高亮在深色主题里够清楚，也原样', () => {
        expect(highlightColorFor('#1d3a5f', 'light')).toBe('#1d3a5f');
        expect(highlightColorFor('#ffcc00', 'light')).toBe('#ffcc00');
        expect(highlightColorFor('#1d3a5f', 'dark')).toBe('#1d3a5f');
    });
});

describe('ensureContrast', () => {
    test('参照色是浅色时往暗里调', () => {
        const out = ensureContrast('#ffff00', '#ffffff');
        expect(contrastRatio(out, '#ffffff')).toBeGreaterThanOrEqual(MIN_CONTRAST);
    });

    test('目标达不到时给出最接近的（最亮或最暗）', () => {
        // 和中灰比，任何颜色都到不了 21
        const out = ensureContrast('#336699', '#777777', 21);
        expect(out).toMatch(HEX);
    });
});

describe('预设的色值', () => {
    const css = readFileSync(new URL('../src/styles/editor.css', import.meta.url), 'utf8');
    /** 取一个选择器块里的 CSS 变量 */
    function variables(selector: string): Record<string, string> {
        const start = css.indexOf(`${selector} {`);
        const block = css.slice(start, css.indexOf('}', start));
        return Object.fromEntries([...block.matchAll(/(--sn-[\w-]+):\s*(#[0-9a-f]{6})/g)].map((m) => [m[1], m[2]]));
    }
    const themes = { light: variables('.sn-root'), dark: variables(".sn-root[data-theme='dark']") };

    test('和 styles/editor.css 里的变量一致', () => {
        for (const theme of ['light', 'dark'] as const) {
            for (const [name, value] of Object.entries(PRESET_SWATCHES.text[theme])) {
                expect(themes[theme][`--sn-color-${name}`], `${theme} text ${name}`).toBe(value);
            }
            for (const [name, value] of Object.entries(PRESET_SWATCHES.highlight[theme])) {
                const variable = name === 'yellow' ? '--sn-highlight' : `--sn-hl-${name}`;
                expect(themes[theme][variable], `${theme} highlight ${name}`).toBe(value);
            }
        }
    });

    test('比较用的参照色和样式文件一致', () => {
        expect(themes.light['--sn-text']).toBe(THEME_REFERENCE.light.text);
        expect(themes.dark['--sn-text']).toBe(THEME_REFERENCE.dark.text);
        expect(themes.dark['--sn-raised']).toBe(THEME_REFERENCE.dark.background);
    });

    test('工具栏的色块：预设查表，自定义的和笔记里一样调整过', () => {
        expect(swatchColor('red', 'text', 'dark')).toBe('#ff7b72');
        expect(swatchColor('yellow', 'highlight', 'light')).toBe('#fff1a8');
        expect(swatchColor('#1f3a93', 'text', 'dark')).toBe(textColorFor('#1f3a93', 'dark'));
        expect(swatchColor(null, 'text', 'light')).toBeUndefined();
    });
});
