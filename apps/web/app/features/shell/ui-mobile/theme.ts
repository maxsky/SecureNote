// 设计变量 → Vant 的主题变量（由 van-config-provider 写成 CSS 变量）。
import type { ConfigProviderThemeVars } from 'vant';
import { DESIGN_TOKENS } from '../core/theme';
import { currentLocale } from '../../../utils/helper/locale';

export const vantThemeVars: ConfigProviderThemeVars = {
    primaryColor: DESIGN_TOKENS.primaryColor,
    radiusMd: DESIGN_TOKENS.borderRadius,
    fontSizeMd: DESIGN_TOKENS.fontSize,
    // 输入行左边的标签：英文比中文长，默认的 6.2em 会把「Master password」折成两行
    ...(currentLocale === 'en' ? { fieldLabelWidth: '9.5em' } : {}),
};
