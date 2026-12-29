// 一份设计变量，分别映射到 Naive UI 的 themeOverrides 和 Vant 的 CSS 变量（docs/14-web-client.md 第 3.5 节）。
// 映射写在各自界面的目录里（ui-desktop/theme.ts、ui-mobile/theme.ts），这里只有与界面库无关的取值。

export const DESIGN_TOKENS = {
    primaryColor: '#2F6FED',
    primaryColorHover: '#5289F1',
    primaryColorPressed: '#2459C4',
    borderRadius: '6px',
    fontSize: '14px',
} as const;
