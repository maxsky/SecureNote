// Naive UI 的主题覆盖。颜色和圆角取自 Web（apps/web/app/features/shell/core/theme.ts 的 DESIGN_TOKENS），
// 两边的品牌色一致；正文字号比 Web 大 1 px，官网以阅读为主。字体只用系统自带的，和 assets/css/site.css 一致
import type { GlobalThemeOverrides } from 'naive-ui';

export const BRAND_COLOR = '#2F6FED';

const FONT_FAMILY =
    "'Helvetica Neue', Helvetica, Arial, system-ui, -apple-system, 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans CJK SC', sans-serif";

export const naiveThemeOverrides: GlobalThemeOverrides = {
    common: {
        primaryColor: BRAND_COLOR,
        primaryColorHover: '#5289F1',
        primaryColorPressed: '#2459C4',
        primaryColorSuppl: '#5289F1',
        borderRadius: '6px',
        fontSize: '15px',
        fontFamily: FONT_FAMILY,
    },
    // 帮助的目录：行距收紧，一屏多放几项
    Menu: { itemHeight: '34px' },
    // 列表（「现在的进度」）不要自己的底色：浅色下是白的、和页面一样看不出来，深色下是一块灰的，里面的内容贴着它的边
    List: {
        color: 'transparent',
        colorModal: 'transparent',
        colorPopover: 'transparent',
    },
};
