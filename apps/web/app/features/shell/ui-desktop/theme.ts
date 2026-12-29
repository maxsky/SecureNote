// 设计变量 → Naive UI 的 themeOverrides。
import type { GlobalThemeOverrides } from 'naive-ui';
import { DESIGN_TOKENS } from '../core/theme';

export const naiveThemeOverrides: GlobalThemeOverrides = {
    common: {
        primaryColor: DESIGN_TOKENS.primaryColor,
        primaryColorHover: DESIGN_TOKENS.primaryColorHover,
        primaryColorPressed: DESIGN_TOKENS.primaryColorPressed,
        primaryColorSuppl: DESIGN_TOKENS.primaryColorHover,
        borderRadius: DESIGN_TOKENS.borderRadius,
        fontSize: DESIGN_TOKENS.fontSize,
    },
};
